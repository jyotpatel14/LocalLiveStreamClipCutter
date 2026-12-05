from __future__ import annotations

import math
from typing import Any, Dict, List

from ..models import TranscriptSegment
from ..storage import JobStore
from .ollama_client import OllamaClient


def cosine_similarity(a: List[float], b: List[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if na == 0.0 or nb == 0.0:
        return 0.0
    return dot / (na * nb)


def index_job_transcripts(
    store: JobStore,
    job_id: str,
    ollama: OllamaClient,
    embedding_model: str = "nomic-embed-text:latest",
) -> int:
    """Compute and persist local Nomic embeddings for transcript segments."""
    segments = store.get_transcripts(job_id)
    if not segments:
        return 0

    existing = {e["segment_id"] for e in store.get_embeddings(job_id)}
    pending: List[TranscriptSegment] = [s for s in segments if s.id not in existing and s.text.strip()]
    if not pending:
        return len(existing)

    batch_size = 16
    indexed = len(existing)
    for i in range(0, len(pending), batch_size):
        batch = pending[i : i + batch_size]
        texts = [f"[{s.language}] {s.text}" for s in batch]
        vectors = ollama.embed(embedding_model, texts)
        for seg, vec in zip(batch, vectors):
            if vec:
                store.save_embedding(job_id, seg.id, embedding_model, vec)
                indexed += 1
    return indexed


def semantic_search_transcript(
    store: JobStore,
    job_id: str,
    query: str,
    ollama: OllamaClient,
    embedding_model: str = "nomic-embed-text:latest",
    top_k: int = 10,
) -> List[Dict[str, Any]]:
    """
    Search transcript segments semantically using local nomic-embed-text embeddings.
    If embeddings aren't computed yet, builds them lazily on demand.
    """
    segments = store.get_transcripts(job_id)
    if not segments:
        return []

    index_job_transcripts(store, job_id, ollama, embedding_model)
    stored_vecs = {e["segment_id"]: e["vector"] for e in store.get_embeddings(job_id)}
    query_vec = ollama.embed(embedding_model, [query])[0]

    scored: List[Dict[str, Any]] = []
    for seg in segments:
        vec = stored_vecs.get(seg.id)
        if not vec:
            continue
        sim = cosine_similarity(query_vec, vec)
        scored.append(
            {
                "segment_id": seg.id,
                "start": seg.start,
                "end": seg.end,
                "text": seg.text,
                "language": seg.language,
                "speakerId": seg.speakerId,
                "similarity": round(sim, 4),
            }
        )

    scored.sort(key=lambda x: x["similarity"], reverse=True)
    return scored[:top_k]
