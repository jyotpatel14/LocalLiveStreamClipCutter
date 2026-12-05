# Contextual Highlight Discovery & Prompt Guidance

## 1. Hierarchical Multi-Stage Discovery (`python_service/app/pipeline/highlight_discovery.py`)

4–8 hour transcripts are **never** stuffed into one LLM prompt. Discovery runs hierarchically through local Ollama (`qwen3.5:35b-a3b` or `qwen3:14b`):

1. **Window Construction (`build_analysis_windows`)**: Combines aligned transcript segments, speaker display names, Librosa acoustic metrics, and YAMNet sound events into 180-second windows (150-second stride).
2. **Stage 11 — Window Observation (`conversation_context`)**: Qwen produces structured JSON observations per window (`moments[]` with timestamps, quotes, explanations, and component scores).
3. **Stage 12 — Optional User Context Prompt (`user_context_prompt`)**:
   - When the user enters a prompt (e.g., *"There were a number of jumpscares, and I explicitly mentioned jumpscares shortly after experiencing one"*), Qwen synthesizes window summaries alongside acoustic spike anchors and sound event anchors to perform backward (up to 45s) and forward (up to 45s) contextual resolution.
   - Does not rely solely on keyword matching; combines semantic context with acoustic and conversational evidence.
4. **Stage 13 & 14 — Boundary Snapping, Multi-Factor Scoring & Deduplication**:
   - Applies configurable padding (`before=10s`, `after=15s`, `min=10s`, `max=90s`) and snaps boundaries to complete opening/closing sentences.
   - Computes a **0–100 multi-factor score** weighting humor/emotion (26%), event significance (20%), conversational interaction (16%), vocal dynamics (14%), multi-speaker bonus (10%), audio events (8%), and confidence (6%), blended with `prompt_relevance` (22% weight) when a user prompt is active.
   - Never ranks solely by loudness — quiet witty/sarcastic conversations can score highly.
   - Suppresses heavily overlapping duplicates (>55% overlap).

---

## 2. Optional Semantic Search (`python_service/app/pipeline/embeddings.py`)

- Uses `nomic-embed-text:latest` via local Ollama `/api/embeddings` to vector-index transcript segments on demand and answer semantic search queries in the Discovery dashboard.
