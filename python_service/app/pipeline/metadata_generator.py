from __future__ import annotations

from ..models import GeneratedClipMetadata, MetadataGenerationRequest
from .ollama_client import OllamaClient


METADATA_SYSTEM_PROMPT = """You are a YouTube highlight publishing assistant running locally.
Generate engaging, accurate YouTube metadata grounded STRICTLY in the provided transcript and highlight explanation.
CRITICAL: Do NOT invent gameplay events, bosses, wins, or facts not present in the transcript/explanation.

Return exact JSON:
{
  "title_suggestions": ["title 1", "title 2", "title 3", "title 4"],
  "description": "Multi-line YouTube description grounded in what actually happened",
  "tags": ["tag1", "tag2", "tag3", "tag4", "tag5", "tag6", "tag7", "tag8"],
  "hashtags": ["#gaming", "#livestream", "#highlights"],
  "suggested_youtube_category": "Gaming"
}
"""


def generate_clip_metadata(req: MetadataGenerationRequest) -> GeneratedClipMetadata:
    ollama = OllamaClient(base_url=req.ollama_base_url, local_only_mode=True)
    model = ollama.resolve_model(req.model, req.fallback_model)

    user_prompt = (
        f"Seed Title: {req.title_seed}\n"
        f"Highlight Category: {req.category}\n"
        f"Languages: {', '.join(req.languages) or 'English'}\n"
        f"Speakers: {', '.join(req.speakers) or 'Streamer'}\n"
        f"AI Explanation: {req.explanation}\n"
        f"Transcript Excerpt:\n{req.transcript_excerpt}\n"
    )

    data = ollama.generate_json(model, METADATA_SYSTEM_PROMPT, user_prompt, temperature=0.35)

    titles = [str(t).strip() for t in (data.get("title_suggestions") or []) if str(t).strip()]
    if not titles:
        titles = [req.title_seed or f"{req.category} Highlight"]

    tags = [str(t).strip() for t in (data.get("tags") or []) if str(t).strip()][:15]
    hashtags = [
        str(h).strip() if str(h).strip().startswith("#") else f"#{str(h).strip()}"
        for h in (data.get("hashtags") or [])
        if str(h).strip()
    ][:6]

    return GeneratedClipMetadata(
        title_suggestions=titles[:5],
        description=str(data.get("description") or req.explanation or req.transcript_excerpt),
        tags=tags,
        hashtags=hashtags,
        suggested_youtube_category=str(data.get("suggested_youtube_category") or "Gaming"),
        model_used=model,
    )
