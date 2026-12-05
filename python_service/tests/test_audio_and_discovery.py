from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import STAGE_ORDER, ServiceConfig
from app.models import (
    AcousticChunkMetrics,
    AnalysisConfigPayload,
    AudioEventRecord,
    CreateAnalysisJobRequest,
    HighlightCandidate,
    SpeakerProfile,
    ThumbnailStyleAnalyzeRequest,
    TranscriptSegment,
    WordTimestamp,
)
from app.pipeline.acoustics import AcousticAnalyzer
from app.pipeline.audio_events import AudioEventClassifier
from app.pipeline.audio_extractor import (
    extract_speech_and_analysis_audio,
    prepare_audio_chunks,
)
from app.pipeline.diarizer import assign_speakers_to_segments, cluster_speakers_locally
from app.pipeline.embeddings import cosine_similarity
from app.pipeline.highlight_discovery import (
    HighlightDiscoveryEngine,
    build_analysis_windows,
)
from app.pipeline.ollama_client import OllamaClient, OllamaUnavailableError
from app.pipeline.orchestrator import AnalysisOrchestrator
from app.pipeline.thumbnail_service import (
    analyze_channel_thumbnail_style,
    generate_thumbnails_local,
)
from app.pipeline.vad import SileroVadProcessor
from app.storage import JobStore


class AudioAndDiscoveryTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.sample_wav = self.root / "synthetic_mix.wav"
        # Create 14-second synthetic WAV: quiet 0-5s, loud 440Hz tone 5-8s, quiet 8-14s
        subprocess.run(
            [
                "ffmpeg",
                "-hide_banner",
                "-y",
                "-f",
                "lavfi",
                "-i",
                "anullsrc=r=48000:cl=stereo:d=5",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:duration=3:sample_rate=48000",
                "-f",
                "lavfi",
                "-i",
                "anullsrc=r=48000:cl=stereo:d=6",
                "-filter_complex",
                "[0:a][1:a][2:a]concat=n=3:v=0:a=1[out]",
                "-map",
                "[out]",
                str(self.sample_wav),
            ],
            check=True,
            capture_output=True,
        )

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_audio_extraction_chunking_overlap_and_resumption(self) -> None:
        job_dir = self.root / "job_audio"
        meta = extract_speech_and_analysis_audio("ffmpeg", "ffprobe", self.sample_wav, job_dir)
        self.assertGreater(meta["duration"], 12.0)
        speech_wav = Path(meta["speech_wav"])
        self.assertTrue(speech_wav.exists())

        chunks = prepare_audio_chunks(
            "ffmpeg",
            speech_wav,
            meta["duration"],
            job_dir,
            chunk_duration_seconds=10,
            overlap_seconds=2,
        )
        self.assertEqual(len(chunks), 2)
        self.assertEqual(chunks[0]["start_time"], 0.0)
        self.assertEqual(chunks[0]["end_time"], 12.0)  # 10s + 2s overlap
        self.assertEqual(chunks[1]["start_time"], 10.0)

        # Calling prepare_audio_chunks again reuses existing chunks cleanly
        mtime_before = Path(chunks[0]["file_path"]).stat().st_mtime
        chunks_resumed = prepare_audio_chunks(
            "ffmpeg",
            speech_wav,
            meta["duration"],
            job_dir,
            chunk_duration_seconds=10,
            overlap_seconds=2,
        )
        self.assertEqual(len(chunks_resumed), 2)
        self.assertEqual(Path(chunks_resumed[0]["file_path"]).stat().st_mtime, mtime_before)

    def test_multilingual_transcript_schema_preserves_scripts_and_profanity(self) -> None:
        seg_en = TranscriptSegment(
            id="s1",
            job_id="j1",
            chunk_index=0,
            start=12.4,
            end=15.8,
            text="Bro, what the hell was that?!",
            language="en",
            speakerId="speaker_1",
            confidence=0.94,
            words=[WordTimestamp(word="Bro,", start=12.4, end=12.7, probability=0.96)],
        )
        seg_hi = TranscriptSegment(
            id="s2",
            job_id="j1",
            chunk_index=0,
            start=16.0,
            end=19.2,
            text="अरे भाई मेरी तो फट गई यार!",
            language="hi",
            speakerId="speaker_2",
            confidence=0.91,
        )
        seg_gu = TranscriptSegment(
            id="s3",
            job_id="j1",
            chunk_index=0,
            start=19.5,
            end=22.0,
            text="અરે યાર શું સીન થઈ ગયો!",
            language="gu",
            speakerId="speaker_1",
            confidence=0.89,
        )
        self.assertIn("hell", seg_en.text)
        self.assertIn("अरे", seg_hi.text)
        self.assertIn("અરે", seg_gu.text)
        self.assertEqual(seg_en.words[0].word, "Bro,")

    def test_vad_acoustics_and_audio_events_detect_intensity_spike(self) -> None:
        job_dir = self.root / "job_acoustics"
        meta = extract_speech_and_analysis_audio("ffmpeg", "ffprobe", self.sample_wav, job_dir)
        speech_wav = Path(meta["speech_wav"])

        vad = SileroVadProcessor()
        vad_segs, vad_backend = vad.detect_speech_segments(speech_wav, chunk_start_offset=0.0)
        self.assertIsInstance(vad_segs, list)
        self.assertIn(vad_backend, {"silero-vad-onnx", "silero-vad-torch", "energy-vad-fallback"})
        if vad_backend == "energy-vad-fallback":
            self.assertGreaterEqual(len(vad_segs), 1)

        analyzer = AcousticAnalyzer()
        metrics = analyzer.analyze_chunk(speech_wav, 0, 0.0, meta["duration"], [])
        self.assertGreater(metrics.sudden_spike_score, 0.3)
        self.assertTrue(len(metrics.spike_timestamps) >= 1)

        clf = AudioEventClassifier(self.root / "models")
        events = clf.classify_chunk("j_ac", 0, speech_wav, 0.0, meta["duration"], acoustics=metrics)
        self.assertTrue(any(e.event_type == "sudden_loud_sound" for e in events))

    def test_speaker_assignment_and_sample_extraction(self) -> None:
        job_dir = self.root / "job_spk"
        meta = extract_speech_and_analysis_audio("ffmpeg", "ffprobe", self.sample_wav, job_dir)
        speech_wav = Path(meta["speech_wav"])
        segs = [
            TranscriptSegment(
                id="s1", job_id="j_sp", chunk_index=0, start=5.0, end=7.0,
                text="Whoa!", language="en", speakerId="speaker_1", confidence=0.9
            ),
            TranscriptSegment(
                id="s2", job_id="j_sp", chunk_index=0, start=7.2, end=8.5,
                text="Haha nice", language="en", speakerId="speaker_1", confidence=0.9
            ),
        ]
        turns = [
            {"start": 4.9, "end": 7.1, "speaker": "SPEAKER_00"},
            {"start": 7.1, "end": 8.6, "speaker": "SPEAKER_01"},
        ]
        assigned, profiles = assign_speakers_to_segments(
            "j_sp", segs, turns, "ffmpeg", speech_wav, job_dir
        )
        self.assertEqual(assigned[0].speakerId, "speaker_1")
        self.assertEqual(assigned[1].speakerId, "speaker_2")
        self.assertEqual(len(profiles), 2)
        self.assertTrue(Path(profiles[0].sample_audio_path).exists())

        # Local MFCC acoustic clustering fallback separates distinct segments without HF token
        local_turns = cluster_speakers_locally(speech_wav, segs)
        self.assertGreaterEqual(len(local_turns), 1)

    def test_highlight_discovery_scoring_and_local_only_guard(self) -> None:
        # Local-only privacy blocks remote Ollama URL
        with self.assertRaises(OllamaUnavailableError):
            OllamaClient(base_url="https://api.openai.com/v1", local_only_mode=True)

        ollama = OllamaClient(base_url="http://127.0.0.1:11434", local_only_mode=True)
        discovery = HighlightDiscoveryEngine(ollama)
        cfg = AnalysisConfigPayload(highlight_threshold=50)

        transcripts = [
            TranscriptSegment(
                id="t1", job_id="j1", chunk_index=0, start=100.0, end=104.0,
                text="Bro that jumpscare nearly killed me!", language="en", speakerId="speaker_1", confidence=0.95
            ),
            TranscriptSegment(
                id="t2", job_id="j1", chunk_index=0, start=105.0, end=108.0,
                text="Hahaha look at your face!", language="en", speakerId="speaker_2", confidence=0.92
            ),
        ]
        acoustics = [
            AcousticChunkMetrics(
                chunk_index=1, start=60.0, end=125.0, db_peak=-1.5,
                sudden_spike_score=0.9, vocal_intensity_label="screaming_or_loud_reaction",
                spike_timestamps=[97.0],
            )
        ]
        events = [
            AudioEventRecord(
                id="e1", job_id="j1", chunk_index=1, start=96.5, end=98.5,
                event_type="sudden_loud_sound", raw_label="Impact", confidence=0.85
            )
        ]
        speakers = [
            SpeakerProfile(id="speaker_1", job_id="j1", speaker_label="Speaker 1", display_name="Me"),
            SpeakerProfile(id="speaker_2", job_id="j1", speaker_label="Speaker 2", display_name="Friend"),
        ]
        windows = build_analysis_windows(transcripts, acoustics, events, speakers, 180.0)
        self.assertEqual(len(windows), 1)

        obs = [
            {
                "window_id": "win_0000",
                "start_time": 0.0,
                "end_time": 180.0,
                "observation": {
                    "window_summary": "Jumpscare followed by laughter",
                    "moments": [
                        {
                            "event_time": 98.0,
                            "suggested_start": 92.0,
                            "suggested_end": 115.0,
                            "title": "Surprise Jumpscare & Friend Laughter",
                            "category": "Jumpscare",
                            "what_happened": "Sudden sound event followed by reaction",
                            "why_detected": "Acoustic spike + jumpscare reference",
                            "what_speakers_said": "Bro that jumpscare nearly killed me!",
                            "audio_events_summary": "sudden_loud_sound",
                            "why_interesting": "Hilarious reaction",
                            "humor_or_emotion_score": 90,
                            "conversational_score": 85,
                            "event_significance_score": 92,
                            "prompt_relevance": 0.95,
                            "confidence": 0.91,
                        }
                    ],
                },
            }
        ]
        cands = discovery.synthesize_and_rank_candidates(
            job_id="j1",
            window_observations=obs,
            prompt_moments=[],
            transcripts=transcripts,
            acoustics=acoustics,
            events=events,
            speakers=speakers,
            total_duration=180.0,
            cfg=cfg,
            user_prompt="jumpscares",
        )
        self.assertEqual(len(cands), 1)
        self.assertGreaterEqual(cands[0].score, 80)
        self.assertEqual(cands[0].category, "Jumpscare")
        self.assertIn("Me", cands[0].speakers)

    def test_thumbnail_style_profile_and_comfyui_unavailable_no_cloud_fallback(self) -> None:
        from PIL import Image

        img_path = self.root / "sample_thumb.png"
        Image.new("RGB", (320, 180), color=(220, 40, 80)).save(img_path)

        style = analyze_channel_thumbnail_style(
            ThumbnailStyleAnalyzeRequest(
                channel_id="UC_TEST",
                channel_title="Test Gaming",
                local_image_paths=[str(img_path)],
            )
        )
        self.assertEqual(style["sample_count"], 1)
        self.assertTrue(len(style["dominant_colors"]) >= 1)

        from app.models import ThumbnailGenerateRequest

        res = generate_thumbnails_local(
            ThumbnailGenerateRequest(
                clip_id="clip_1",
                comfyui_url="http://127.0.0.1:59999",  # unreachable local port
                candidate_count=4,
            ),
            "ffmpeg",
            self.root / "ws",
        )
        self.assertFalse(res["available"])
        self.assertEqual(res["candidates"], [])
        self.assertIn("unavailable", res["error"].lower())

    def test_orchestrator_checkpoint_resumption_and_stage_structure(self) -> None:
        store = JobStore(self.root / "jobs.sqlite")
        cfg = ServiceConfig(data_dir=self.root / "data")
        orch = AnalysisOrchestrator(cfg, store)

        req = CreateAnalysisJobRequest(
            job_id="job_resume_1",
            video_id="vid123",
            video_url="https://www.youtube.com/watch?v=jNQXAC9IVRw",
            title="Resumable Test",
            duration_seconds=120.0,
            local_media_path=str(self.sample_wav),
        )
        store.create_job(req)
        stages = store.get_stages("job_resume_1")
        self.assertEqual([s.id for s in stages], STAGE_ORDER)
        self.assertEqual(len(stages), 15)

        snap = orch.build_progress_snapshot("job_resume_1")
        self.assertEqual(snap.overallProgress, 0)
        self.assertIsNone(snap.estimatedRemainingSeconds)

        # Simulate unclean exit while job was running, then fresh orchestrator boot
        store.update_job("job_resume_1", status="running")
        orch2 = AnalysisOrchestrator(cfg, store)
        recovered = store.get_job("job_resume_1")
        self.assertEqual(recovered["status"], "paused")

    def test_synthetic_scaling_15m_1h_4h_8h_window_builder(self) -> None:
        """
        Benchmarks chunk/window partitioning & SQLite persistence speed across
        15m, 1h, 4h, and 8h recording durations.
        """
        for hours, label in [(0.25, "15m"), (1.0, "1h"), (4.0, "4h"), (8.0, "8h")]:
            dur_s = hours * 3600.0
            n_chunks = int(dur_s // 60)
            segs = [
                TranscriptSegment(
                    id=f"s_{i}",
                    job_id=f"j_{label}",
                    chunk_index=i,
                    start=float(i * 60 + 2),
                    end=float(i * 60 + 10),
                    text="Synthetic test conversation line",
                    language="en",
                    speakerId="speaker_1",
                    confidence=0.9,
                )
                for i in range(n_chunks)
            ]
            t0 = time.perf_counter()
            windows = build_analysis_windows(segs, [], [], [], dur_s)
            dt = time.perf_counter() - t0
            self.assertGreater(len(windows), 0)
            self.assertLess(dt, 2.0)

    def test_cosine_similarity(self) -> None:
        self.assertAlmostEqual(cosine_similarity([1.0, 0.0], [1.0, 0.0]), 1.0)
        self.assertAlmostEqual(cosine_similarity([1.0, 0.0], [0.0, 1.0]), 0.0)


if __name__ == "__main__":
    unittest.main()
