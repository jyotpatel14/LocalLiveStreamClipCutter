from __future__ import annotations

import uuid
from typing import Any, Callable, Dict, List, Optional

from ..config import DEFAULT_CATEGORIES
from ..models import (
    AcousticChunkMetrics,
    AnalysisConfigPayload,
    AudioEventRecord,
    HighlightCandidate,
    SpeakerProfile,
    TranscriptSegment,
)
from .ollama_client import OllamaClient


WINDOW_SYSTEM_PROMPT = """You are a local video, podcast, and livestream highlight analyst.
Analyze a short time window combining multilingual transcript (English, Hindi, Gujarati, Hinglish, slang, profanity), speaker IDs, acoustic measurements, and detected sound events.
Do NOT invent events that are not supported by the transcript or audio data.
Do NOT assume an explosion or loud sound automatically means a jumpscare; verify with vocal reaction and conversation context.
Quiet but funny, sarcastic, emotional, or engaging conversations (jokes, roasts, funny stories, debates, laughter) are high-value highlights even without loud explosions.
For podcasts/talk shows/group streams, look for witty banter, group laughter, punchlines, heated disagreements, surprising stories, and strong reactions.

Return a JSON object with exact schema:
{
  "window_summary": "1-2 sentence summary of what happens in this window",
  "moments": [
    {
      "event_time": 124.5,
      "suggested_start": 114.5,
      "suggested_end": 145.0,
      "title": "Short descriptive title",
      "category": "One of: Jumpscare | Funny moment | Unexpected event | Rage / frustration | Celebration | Epic gameplay | Boss fight | Discord interaction | Argument | Interesting conversation | Emotional reaction | Other",
      "what_happened": "Objective description of the moment",
      "why_detected": "Signals that triggered detection (speech + acoustic/event)",
      "what_speakers_said": "Brief quote/paraphrase of key speaker lines",
      "audio_events_summary": "Summary of relevant sound events or vocal intensity",
      "why_interesting": "Why a viewer would enjoy this clip",
      "humor_or_emotion_score": 0-100,
      "conversational_score": 0-100,
      "event_significance_score": 0-100,
      "prompt_relevance": 0.0-1.0,
      "confidence": 0.0-1.0
    }
  ]
}
If nothing notable occurs in this window, return {"window_summary": "...", "moments": []}.
"""

PROMPT_SYNTHESIS_SYSTEM = """You are refining highlight discovery for a livestream based on an optional user context prompt.
When the user prompt mentions a pattern (for example, talking about jumpscares right after experiencing one, or laughing with Discord friends):
- Identify where speakers mention or react to that theme.
- Look backward up to 45 seconds for triggering audio events or quiet suspense.
- Look forward up to 45 seconds for follow-up jokes, commentary, or reactions.
- Return a JSON object:
{
  "additional_or_refined_moments": [
    {
      "event_time": 0.0,
      "suggested_start": 0.0,
      "suggested_end": 30.0,
      "title": "...",
      "category": "...",
      "what_happened": "...",
      "why_detected": "...",
      "what_speakers_said": "...",
      "audio_events_summary": "...",
      "why_interesting": "...",
      "prompt_relevance": 0.0-1.0,
      "confidence": 0.0-1.0
    }
  ]
}
"""


def build_analysis_windows(
    transcripts: List[TranscriptSegment],
    acoustics: List[AcousticChunkMetrics],
    events: List[AudioEventRecord],
    speakers: List[SpeakerProfile],
    total_duration: float,
    window_seconds: float = 180.0,
    stride_seconds: float = 150.0,
) -> List[Dict[str, Any]]:
    """
    Combines transcripts, speaker display names, acoustics, and audio events into
    manageable overlapping windows so 4-8 hour recordings never overflow LLM context.
    """
    if total_duration <= 0:
        max_t = max(
            [s.end for s in transcripts] + [a.end for a in acoustics] + [60.0]
        )
        total_duration = max_t

    speaker_names = {sp.id: sp.display_name for sp in speakers}
    windows: List[Dict[str, Any]] = []
    t = 0.0
    idx = 0

    while t < total_duration:
        w_start = t
        w_end = min(total_duration, t + window_seconds)

        w_segs = [s for s in transcripts if s.end >= w_start and s.start <= w_end]
        w_ac = [a for a in acoustics if a.end >= w_start and a.start <= w_end]
        w_ev = [e for e in events if e.end >= w_start and e.start <= w_end]

        if w_segs or w_ev or any(a.sudden_spike_score > 0.4 for a in w_ac):
            lines: List[str] = []
            for s in w_segs:
                sp_label = speaker_names.get(s.speakerId, s.speakerId)
                lines.append(
                    f"[{s.start:.1f}s - {s.end:.1f}s] ({s.language}, {sp_label}): {s.text}"
                )

            ac_notes = [
                f"[{a.start:.1f}-{a.end:.1f}s {a.track_name}] peak={a.db_peak}dB, "
                f"spike={a.sudden_spike_score}, pitch_std={a.pitch_std_hz}Hz, "
                f"rate={a.speaking_rate_wps}wps, label={a.vocal_intensity_label}"
                + (f", spikes@{a.spike_timestamps}" if a.spike_timestamps else "")
                for a in w_ac
            ]

            ev_notes = [
                f"[{e.start:.1f}-{e.end:.1f}s] {e.event_type} ({e.raw_label}, conf={e.confidence})"
                for e in w_ev
            ]

            windows.append(
                {
                    "window_id": f"win_{idx:04d}",
                    "start": round(w_start, 2),
                    "end": round(w_end, 2),
                    "transcript_lines": lines,
                    "acoustic_notes": ac_notes,
                    "event_notes": ev_notes,
                    "languages": sorted({s.language for s in w_segs if s.language}),
                    "speakers": sorted(
                        {speaker_names.get(s.speakerId, s.speakerId) for s in w_segs}
                    ),
                    "segments": w_segs,
                    "acoustics": w_ac,
                    "events": w_ev,
                }
            )
            idx += 1

        if w_end >= total_duration:
            break
        t += stride_seconds

    return windows


def _snap_boundaries(
    raw_start: float,
    raw_end: float,
    event_time: float,
    transcripts: List[TranscriptSegment],
    total_duration: float,
    cfg: AnalysisConfigPayload,
) -> tuple[float, float]:
    """
    Applies configurable padding (before=10s, after=15s), enforces min/max duration
    (10s..90s), and snaps to nearby sentence boundaries to avoid abrupt mid-word cuts.
    """
    start = min(raw_start, event_time - cfg.context_padding_before_seconds)
    end = max(raw_end, event_time + cfg.context_padding_after_seconds)
    start = max(0.0, start)
    end = min(total_duration, end)

    # Snap start slightly earlier to include complete opening sentence
    for seg in transcripts:
        if start - 4.0 <= seg.start <= start + 2.5:
            start = min(start, seg.start)
            break

    # Snap end slightly later to finish closing sentence
    for seg in reversed(transcripts):
        if end - 2.5 <= seg.end <= end + 4.0:
            end = max(end, seg.end)
            break

    dur = end - start
    if dur < cfg.min_clip_duration_seconds:
        pad = (cfg.min_clip_duration_seconds - dur) / 2.0
        start = max(0.0, start - pad)
        end = min(total_duration, start + cfg.min_clip_duration_seconds)
    elif dur > cfg.max_clip_duration_seconds:
        # Keep centered around event_time
        half = cfg.max_clip_duration_seconds / 2.0
        start = max(0.0, event_time - min(half, cfg.context_padding_before_seconds + 20.0))
        end = min(total_duration, start + cfg.max_clip_duration_seconds)

    return round(start, 2), round(end, 2)


def _compute_multifactor_score(
    moment: Dict[str, Any],
    w_acoustics: List[AcousticChunkMetrics],
    w_events: List[AudioEventRecord],
    w_segments: List[TranscriptSegment],
    has_user_prompt: bool,
) -> int:
    """
    0-100 multi-factor score balancing:
    - vocal reactions & acoustic intensity (never sole factor)
    - speech semantics & humor/emotion
    - conversational interaction (multi-speaker exchanges)
    - event significance & contextual completeness
    - user prompt relevance
    """
    humor_emotion = float(moment.get("humor_or_emotion_score", 60)) / 100.0
    conversational = float(moment.get("conversational_score", 55)) / 100.0
    event_sig = float(moment.get("event_significance_score", 60)) / 100.0
    prompt_rel = float(moment.get("prompt_relevance", 0.0))
    confidence = float(moment.get("confidence", 0.7))

    max_spike = max((a.sudden_spike_score for a in w_acoustics), default=0.0)
    has_vocal_intensity = any(
        a.vocal_intensity_label in {"screaming_or_loud_reaction", "excited_shouting_or_laughter"}
        for a in w_acoustics
    )
    vocal_factor = min(1.0, max_spike * 0.7 + (0.3 if has_vocal_intensity else 0.1))

    unique_speakers = len({s.speakerId for s in w_segments})
    interaction_bonus = min(1.0, 0.35 + 0.25 * max(0, unique_speakers - 1))
    event_factor = min(1.0, len(w_events) * 0.25) if w_events else 0.2

    raw = (
        0.26 * humor_emotion
        + 0.20 * event_sig
        + 0.16 * conversational
        + 0.14 * vocal_factor
        + 0.10 * interaction_bonus
        + 0.08 * event_factor
        + 0.06 * confidence
    )
    if has_user_prompt:
        raw = raw * 0.78 + prompt_rel * 0.22

    return max(0, min(100, int(round(raw * 100))))


def _deduplicate_candidates(
    candidates: List[HighlightCandidate],
) -> List[HighlightCandidate]:
    """Merge or suppress heavily overlapping candidates (>55% overlap)."""
    ordered = sorted(candidates, key=lambda c: c.score, reverse=True)
    kept: List[HighlightCandidate] = []

    for cand in ordered:
        merged = False
        for existing in kept:
            overlap = min(cand.end, existing.end) - max(cand.start, existing.start)
            if overlap <= 0:
                continue
            min_dur = max(1.0, min(cand.duration, existing.duration))
            if overlap / min_dur >= 0.55:
                # Merge source references if same moment
                existing.source_window_ids = sorted(
                    set(existing.source_window_ids + cand.source_window_ids)
                )
                merged = True
                break
        if not merged:
            kept.append(cand)

    kept.sort(key=lambda c: c.score, reverse=True)
    return kept


class HighlightDiscoveryEngine:
    """Hierarchical local Qwen highlight discovery engine."""

    def __init__(self, ollama: OllamaClient) -> None:
        self.ollama = ollama

    def analyze_window(
        self,
        model: str,
        window: Dict[str, Any],
        user_prompt: Optional[str],
    ) -> Dict[str, Any]:
        transcript_block = "\n".join(window["transcript_lines"][:120]) or "(No speech detected)"
        acoustics_block = "\n".join(window["acoustic_notes"][:20]) or "(No acoustic spikes)"
        events_block = "\n".join(window["event_notes"][:30]) or "(No classified sound events)"

        prompt_section = (
            f"Optional User Context Prompt: {user_prompt}\n"
            if user_prompt
            else "No specific user prompt provided; discover general highlights.\n"
        )

        user_msg = (
            f"Time Window: {window['start']}s to {window['end']}s\n"
            f"{prompt_section}\n"
            f"--- TRANSCRIPT ---\n{transcript_block}\n\n"
            f"--- ACOUSTIC METRICS ---\n{acoustics_block}\n\n"
            f"--- SOUND EVENTS ---\n{events_block}\n"
        )
        return self.ollama.generate_json(model, WINDOW_SYSTEM_PROMPT, user_msg, temperature=0.2)

    def apply_user_prompt_context(
        self,
        model: str,
        user_prompt: str,
        window_observations: List[Dict[str, Any]],
        transcripts: List[TranscriptSegment],
        acoustics: List[AcousticChunkMetrics],
        events: List[AudioEventRecord],
    ) -> List[Dict[str, Any]]:
        """
        Backward/forward contextual search guided by user prompt:
        Combines LLM window summaries with acoustic spikes and event markers
        to recover moments referenced after-the-fact (e.g. discussing a jumpscare).
        """
        if not user_prompt or not user_prompt.strip():
            return []

        summaries = [
            f"[{w['start_time']:.1f}-{w['end_time']:.1f}s] "
            f"{w['observation'].get('window_summary', '')} | "
            f"moments={len(w['observation'].get('moments', []))}"
            for w in window_observations
        ]

        # Also pull prominent acoustic spikes/events as temporal anchors
        anchors = [
            f"Spike @{t}s (track={a.track_name}, label={a.vocal_intensity_label})"
            for a in acoustics
            for t in a.spike_timestamps
        ][:60]
        ev_anchors = [
            f"Event [{e.start:.1f}-{e.end:.1f}s]: {e.event_type} ({e.raw_label})"
            for e in events
            if e.event_type != "silence"
        ][:60]

        # Include transcript lines mentioning emotional/reaction keywords or high speech energy
        user_msg = (
            f"User Goal Prompt: {user_prompt}\n\n"
            f"Window Summaries:\n" + "\n".join(summaries[:60]) + "\n\n"
            f"Acoustic Spike Anchors:\n" + ("\n".join(anchors) or "None") + "\n\n"
            f"Sound Event Anchors:\n" + ("\n".join(ev_anchors) or "None")
        )
        res = self.ollama.generate_json(
            model, PROMPT_SYNTHESIS_SYSTEM, user_msg, temperature=0.25
        )
        return res.get("additional_or_refined_moments", []) or []

    def synthesize_and_rank_candidates(
        self,
        job_id: str,
        window_observations: List[Dict[str, Any]],
        prompt_moments: List[Dict[str, Any]],
        transcripts: List[TranscriptSegment],
        acoustics: List[AcousticChunkMetrics],
        events: List[AudioEventRecord],
        speakers: List[SpeakerProfile],
        total_duration: float,
        cfg: AnalysisConfigPayload,
        user_prompt: Optional[str],
        progress_cb: Optional[Callable[[str], None]] = None,
    ) -> List[HighlightCandidate]:
        speaker_names = {sp.id: sp.display_name for sp in speakers}
        raw_moments: List[tuple[str, Dict[str, Any]]] = []

        for w in window_observations:
            wid = w["window_id"]
            for m in w["observation"].get("moments", []) or []:
                raw_moments.append((wid, m))

        for pm in prompt_moments:
            raw_moments.append(("prompt_synthesis", pm))

        enabled_cats = set(cfg.enabled_categories) if cfg.enabled_categories else set(DEFAULT_CATEGORIES)
        candidates: List[HighlightCandidate] = []

        for idx, (wid, m) in enumerate(raw_moments):
            if progress_cb and idx % 5 == 0:
                progress_cb(f"Scoring candidate {idx + 1}/{len(raw_moments)}")

            event_t = float(m.get("event_time") or m.get("suggested_start") or 0.0)
            raw_start = float(m.get("suggested_start") or max(0.0, event_t - cfg.context_padding_before_seconds))
            raw_end = float(m.get("suggested_end") or min(total_duration, event_t + cfg.context_padding_after_seconds))

            start, end = _snap_boundaries(
                raw_start, raw_end, event_t, transcripts, total_duration, cfg
            )
            dur = round(max(1.0, end - start), 2)

            w_segs = [s for s in transcripts if s.end >= start and s.start <= end]
            w_ac = [a for a in acoustics if a.end >= start and a.start <= end]
            w_ev = [e for e in events if e.end >= start and e.start <= end]

            category = str(m.get("category") or "Other").strip()
            if category not in DEFAULT_CATEGORIES:
                category = "Other"
            if enabled_cats and category not in enabled_cats and "Other" not in enabled_cats:
                continue

            score = _compute_multifactor_score(
                m, w_ac, w_ev, w_segs, bool(user_prompt and user_prompt.strip())
            )
            if score < cfg.highlight_threshold:
                continue

            langs = sorted({s.language for s in w_segs if s.language and s.language != "unknown"}) or ["en"]
            sp_list = sorted({speaker_names.get(s.speakerId, s.speakerId) for s in w_segs}) or ["Speaker 1"]
            excerpt = " ".join(s.text for s in w_segs[:6]).strip()[:420]

            candidates.append(
                HighlightCandidate(
                    id=f"cand_{uuid.uuid4().hex[:10]}",
                    job_id=job_id,
                    title=str(m.get("title") or f"{category} Highlight")[:100],
                    start=start,
                    end=end,
                    duration=dur,
                    score=score,
                    category=category,
                    languages=langs,
                    speakers=sp_list,
                    transcript_excerpt=excerpt,
                    what_happened=str(m.get("what_happened") or ""),
                    why_detected=str(m.get("why_detected") or ""),
                    what_speakers_said=str(m.get("what_speakers_said") or excerpt[:200]),
                    audio_events_summary=str(
                        m.get("audio_events_summary")
                        or ", ".join(sorted({e.event_type for e in w_ev}))
                        or "Speech & vocal dynamics"
                    ),
                    why_interesting=str(m.get("why_interesting") or ""),
                    confidence=round(float(m.get("confidence") or 0.75), 3),
                    prompt_relevance=round(float(m.get("prompt_relevance") or 0.0), 3),
                    source_window_ids=[wid],
                )
            )

        return _deduplicate_candidates(candidates)
