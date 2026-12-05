from __future__ import annotations

import json
import math
import shutil
import subprocess
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple


class AudioExtractionError(RuntimeError):
    """Raised when audio retrieval or extraction fails cleanly."""


def check_disk_space_mb(target_dir: Path) -> float:
    target_dir.mkdir(parents=True, exist_ok=True)
    usage = shutil.disk_usage(str(target_dir))
    return usage.free / (1024 * 1024)


def probe_media(ffprobe_path: str, input_path: str) -> Dict[str, Any]:
    cmd = [
        ffprobe_path,
        "-v",
        "quiet",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        input_path,
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        raise AudioExtractionError(
            f"FFprobe failed on {input_path}: {proc.stderr.strip() or 'unsupported format'}"
        )
    try:
        return json.loads(proc.stdout)
    except json.JSONDecodeError as exc:
        raise AudioExtractionError(f"Invalid FFprobe JSON output: {exc}") from exc


def detect_obs_audio_tracks(probe_data: Dict[str, Any]) -> List[Dict[str, Any]]:
    """
    Detect multiple audio tracks when a local OBS recording is provided:
    Track 1: Full stream mix
    Track 2: Microphone
    Track 3: Game audio
    Track 4: Discord
    """
    audio_streams = [
        s for s in probe_data.get("streams", []) if s.get("codec_type") == "audio"
    ]
    default_names = ["mix", "mic", "game", "discord"]
    tracks: List[Dict[str, Any]] = []
    for idx, stream in enumerate(audio_streams):
        tags = stream.get("tags") or {}
        title = (tags.get("title") or tags.get("handler_name") or "").strip().lower()
        if "mic" in title:
            role = "mic"
        elif "game" in title or "desktop" in title:
            role = "game"
        elif "discord" in title or "voice" in title or "comms" in title:
            role = "discord"
        elif idx < len(default_names):
            role = default_names[idx]
        else:
            role = f"track_{idx + 1}"
        tracks.append(
            {
                "stream_index": stream.get("index", idx),
                "audio_index": idx,
                "role": role,
                "title": tags.get("title") or f"Track {idx + 1}",
                "codec": stream.get("codec_name", "unknown"),
                "sample_rate": int(stream.get("sample_rate") or 48000),
                "channels": int(stream.get("channels") or 2),
            }
        )
    return tracks


def resolve_youtube_audio_source(
    ytdlp_path: str, video_url: str, output_dir: Path
) -> Tuple[Path, float]:
    """
    Download only the audio stream locally using yt-dlp (resumable with -c).
    Respects DRM, private video, and YouTube access controls.
    """
    output_dir.mkdir(parents=True, exist_ok=True)
    free_mb = check_disk_space_mb(output_dir)
    if free_mb < 512:
        raise AudioExtractionError(
            f"Insufficient disk space ({free_mb:.0f} MB free). At least 512 MB required."
        )

    # First check if a completed audio file already exists for resumption
    for candidate in output_dir.glob("source_audio.*"):
        if candidate.suffix not in {".part", ".ytdl", ".tmp"} and candidate.stat().st_size > 0:
            probe = probe_media("ffprobe", str(candidate))
            dur = float(probe.get("format", {}).get("duration") or 0.0)
            if dur > 0:
                return candidate, dur

    out_template = str(output_dir / "source_audio.%(ext)s")
    cmd = [
        ytdlp_path,
        "--no-playlist",
        "--continue",
        "--no-warnings",
        "--js-runtimes",
        "node",
        "-f",
        "bestaudio[ext=m4a]/bestaudio/best",
        "--retries",
        "5",
        "--fragment-retries",
        "5",
        "--socket-timeout",
        "30",
        "-o",
        out_template,
        video_url,
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        err_lower = proc.stderr.lower()
        if "drm" in err_lower or "copyright" in err_lower:
            raise AudioExtractionError(
                "Media is protected by DRM or copyright restrictions."
            )
        if "private video" in err_lower or "sign in" in err_lower or "cookies" in err_lower:
            raise AudioExtractionError(
                "Video requires authentication or is private/restricted."
            )
        if "unavailable" in err_lower or "does not exist" in err_lower:
            raise AudioExtractionError("Livestream or video is unavailable.")
        if "403" in err_lower or "expired" in err_lower:
            raise AudioExtractionError(
                "Media stream URL expired or access denied (HTTP 403). Retry inspection."
            )
        raise AudioExtractionError(
            f"Audio retrieval failed: {proc.stderr.strip()[-400:] or f'exit {proc.returncode}'}"
        )

    downloaded = [
        p
        for p in output_dir.glob("source_audio.*")
        if p.suffix not in {".part", ".ytdl", ".tmp"} and p.stat().st_size > 0
    ]
    if not downloaded:
        raise AudioExtractionError("yt-dlp completed but no audio file was created.")

    audio_path = downloaded[0]
    probe = probe_media("ffprobe", str(audio_path))
    dur = float(probe.get("format", {}).get("duration") or 0.0)
    return audio_path, dur


def extract_speech_and_analysis_audio(
    ffmpeg_path: str,
    ffprobe_path: str,
    source_path: Path,
    job_dir: Path,
    progress_cb: Optional[Callable[[str], None]] = None,
) -> Dict[str, Any]:
    """
    Extracts:
    1) Speech-friendly 16kHz mono PCM WAV (preserving dynamic range, no clipping normalization).
    2) Retains reference to original source audio (or multi-track OBS streams if present).
    Resumable: skips extraction if target files already exist and probe cleanly.
    """
    if not source_path.exists():
        raise AudioExtractionError(f"Source media file not found: {source_path}")

    free_mb = check_disk_space_mb(job_dir)
    if free_mb < 512:
        raise AudioExtractionError(
            f"Insufficient disk space ({free_mb:.0f} MB free) for audio extraction."
        )

    probe_data = probe_media(ffprobe_path, str(source_path))
    duration = float(probe_data.get("format", {}).get("duration") or 0.0)
    tracks = detect_obs_audio_tracks(probe_data)
    if not tracks:
        raise AudioExtractionError("No audio streams detected in source media.")

    audio_dir = job_dir / "audio"
    audio_dir.mkdir(parents=True, exist_ok=True)
    speech_wav = audio_dir / "speech_16k_mono.wav"

    # Extract Track 1 (or primary audio) as 16kHz mono WAV for VAD / Whisper / Pyannote
    if not speech_wav.exists() or speech_wav.stat().st_size == 0:
        if progress_cb:
            progress_cb("Extracting 16kHz mono speech WAV via FFmpeg")
        cmd = [
            ffmpeg_path,
            "-hide_banner",
            "-y",
            "-i",
            str(source_path),
            "-map",
            "0:a:0",
            "-vn",
            "-acodec",
            "pcm_s16le",
            "-ar",
            "16000",
            "-ac",
            "1",
            str(speech_wav),
        ]
        proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
        if proc.returncode != 0 or not speech_wav.exists():
            raise AudioExtractionError(
                f"FFmpeg audio extraction failed: {proc.stderr.strip()[-400:]}"
            )

    # Extract separate OBS tracks if multi-track recording exists
    extracted_tracks: Dict[str, str] = {"original": str(source_path), "speech_16k": str(speech_wav)}
    if len(tracks) > 1:
        for tr in tracks:
            role = tr["role"]
            track_wav = audio_dir / f"track_{tr['audio_index']}_{role}_16k.wav"
            if not track_wav.exists() or track_wav.stat().st_size == 0:
                if progress_cb:
                    progress_cb(f"Extracting OBS audio track {tr['audio_index'] + 1} ({role})")
                cmd = [
                    ffmpeg_path,
                    "-hide_banner",
                    "-y",
                    "-i",
                    str(source_path),
                    "-map",
                    f"0:a:{tr['audio_index']}",
                    "-vn",
                    "-acodec",
                    "pcm_s16le",
                    "-ar",
                    "16000",
                    "-ac",
                    "1",
                    str(track_wav),
                ]
                subprocess.run(cmd, capture_output=True, text=True, check=False)
            if track_wav.exists() and track_wav.stat().st_size > 0:
                extracted_tracks[role] = str(track_wav)

    if duration <= 0:
        speech_probe = probe_media(ffprobe_path, str(speech_wav))
        duration = float(speech_probe.get("format", {}).get("duration") or 0.0)

    return {
        "duration": duration,
        "speech_wav": str(speech_wav),
        "original_source": str(source_path),
        "tracks": tracks,
        "extracted_tracks": extracted_tracks,
        "is_multitrack": len(tracks) > 1,
    }


def prepare_audio_chunks(
    ffmpeg_path: str,
    speech_wav: Path,
    total_duration: float,
    job_dir: Path,
    chunk_duration_seconds: int = 60,
    overlap_seconds: int = 5,
    progress_cb: Optional[Callable[[int, int, str], None]] = None,
) -> List[Dict[str, Any]]:
    """
    Splits speech_16k_mono.wav into resumable overlapping chunks preserving original timestamps.
    Example with chunk=60s, overlap=5s:
      Chunk 0: [0.0, 65.0)
      Chunk 1: [60.0, 125.0)
      ...
    Step advance is chunk_duration_seconds; each chunk includes +overlap_seconds tail
    so speech/events crossing chunk boundaries are never chopped off.
    """
    if total_duration <= 0:
        raise AudioExtractionError("Cannot chunk audio with zero duration.")

    chunk_dur = max(10, int(chunk_duration_seconds))
    overlap = max(0, min(int(overlap_seconds), chunk_dur // 2))
    chunks_dir = job_dir / "chunks"
    chunks_dir.mkdir(parents=True, exist_ok=True)

    total_chunks = max(1, math.ceil(total_duration / chunk_dur))
    manifest: List[Dict[str, Any]] = []

    for idx in range(total_chunks):
        start_time = float(idx * chunk_dur)
        nominal_end = min(total_duration, start_time + chunk_dur)
        end_time = min(total_duration, nominal_end + overlap)
        dur = max(0.0, end_time - start_time)
        if dur < 0.25 and idx > 0:
            break

        chunk_path = chunks_dir / f"chunk_{idx:05d}.wav"
        if not chunk_path.exists() or chunk_path.stat().st_size < 100:
            cmd = [
                ffmpeg_path,
                "-hide_banner",
                "-y",
                "-ss",
                f"{start_time:.3f}",
                "-t",
                f"{dur:.3f}",
                "-i",
                str(speech_wav),
                "-acodec",
                "pcm_s16le",
                "-ar",
                "16000",
                "-ac",
                "1",
                str(chunk_path),
            ]
            proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
            if proc.returncode != 0 or not chunk_path.exists():
                raise AudioExtractionError(
                    f"Failed preparing audio chunk {idx}: {proc.stderr.strip()[-300:]}"
                )

        if progress_cb:
            progress_cb(idx + 1, total_chunks, f"{start_time:.0f}s - {end_time:.0f}s")

        manifest.append(
            {
                "chunk_index": idx,
                "start_time": round(start_time, 3),
                "nominal_end_time": round(nominal_end, 3),
                "end_time": round(end_time, 3),
                "duration": round(dur, 3),
                "file_path": str(chunk_path),
            }
        )

    return manifest
