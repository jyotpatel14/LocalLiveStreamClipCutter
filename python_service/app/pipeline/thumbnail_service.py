from __future__ import annotations

import io
import json
import subprocess
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse

import httpx
import numpy as np
from PIL import Image

from ..models import ThumbnailGenerateRequest, ThumbnailStyleAnalyzeRequest


def analyze_channel_thumbnail_style(
    req: ThumbnailStyleAnalyzeRequest,
) -> Dict[str, Any]:
    """
    Analyzes public channel thumbnails (from YouTube Data API URLs or local files)
    to extract a reusable style profile: color palette, contrast, saturation,
    brightness, and composition regions.
    """
    images: List[Image.Image] = []

    for p in req.local_image_paths[:10]:
        path = Path(p)
        if path.exists():
            try:
                images.append(Image.open(path).convert("RGB"))
            except Exception:
                pass

    if req.thumbnail_urls:
        with httpx.Client(timeout=15.0) as client:
            for url in req.thumbnail_urls[:8]:
                try:
                    resp = client.get(url)
                    if resp.status_code == 200:
                        images.append(Image.open(io.BytesIO(resp.content)).convert("RGB"))
                except Exception:
                    pass

    if not images:
        return {
            "channel_id": req.channel_id,
            "channel_title": req.channel_title,
            "sample_count": 0,
            "dominant_colors": ["#FF2D55", "#0C0F17", "#F59E0B"],
            "avg_brightness": 0.45,
            "avg_contrast": 0.65,
            "avg_saturation": 0.6,
            "text_placement": "upper-left or bold center-bottom",
            "composition": "high-contrast subject focus with vibrant edge lighting",
            "branding_notes": "Default gaming highlight style profile (no sample thumbnails loaded)",
        }

    brightness_vals: List[float] = []
    contrast_vals: List[float] = []
    saturation_vals: List[float] = []
    color_buckets: Dict[tuple[int, int, int], int] = {}

    for img in images:
        small = img.resize((96, 54))
        arr = np.asarray(small, dtype=np.float32) / 255.0
        lum = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]
        brightness_vals.append(float(np.mean(lum)))
        contrast_vals.append(float(np.std(lum)))

        cmax = np.max(arr, axis=2)
        cmin = np.min(arr, axis=2)
        sat = np.where(cmax > 0, (cmax - cmin) / np.maximum(cmax, 1e-5), 0.0)
        saturation_vals.append(float(np.mean(sat)))

        # Quantize RGB into 32-step buckets to extract dominant palette
        quant = (np.asarray(small) // 32) * 32 + 16
        flat = quant.reshape(-1, 3)
        for rgb in flat[::4]:
            key = (int(rgb[0]), int(rgb[1]), int(rgb[2]))
            color_buckets[key] = color_buckets.get(key, 0) + 1

    top_colors = sorted(color_buckets.items(), key=lambda kv: kv[1], reverse=True)[:5]
    hex_palette = [f"#{r:02X}{g:02X}{b:02X}" for (r, g, b), _ in top_colors]

    avg_b = round(float(np.mean(brightness_vals)), 3)
    avg_c = round(float(np.mean(contrast_vals)), 3)
    avg_s = round(float(np.mean(saturation_vals)), 3)

    return {
        "channel_id": req.channel_id,
        "channel_title": req.channel_title,
        "sample_count": len(images),
        "dominant_colors": hex_palette,
        "avg_brightness": avg_b,
        "avg_contrast": avg_c,
        "avg_saturation": avg_s,
        "text_placement": "upper-left high-contrast overlay" if avg_b < 0.5 else "bottom-third bold outline",
        "composition": (
            "dramatic dark background with high-contrast focal subject"
            if avg_b < 0.45
            else "bright expressive framing with punchy color accents"
        ),
        "branding_notes": (
            f"Analyzed {len(images)} channel thumbnails; "
            f"brightness={avg_b}, contrast={avg_c}, saturation={avg_s}"
        ),
    }


def extract_representative_frames(
    ffmpeg_path: str,
    source: str,
    start_time: float,
    end_time: float,
    output_dir: Path,
    count: int = 4,
) -> List[Path]:
    """Extracts evenly spaced representative gameplay frames from exported clip or stream."""
    output_dir.mkdir(parents=True, exist_ok=True)
    duration = max(1.0, end_time - start_time)
    step = duration / max(1, count + 1)
    frames: List[Path] = []

    for i in range(count):
        ts = start_time + step * (i + 1)
        out_path = output_dir / f"frame_{i + 1:02d}.png"
        cmd = [
            ffmpeg_path,
            "-hide_banner",
            "-y",
            "-ss",
            f"{ts:.3f}",
            "-i",
            source,
            "-vframes",
            "1",
            "-vf",
            "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2",
            str(out_path),
        ]
        proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
        if proc.returncode == 0 and out_path.exists() and out_path.stat().st_size > 0:
            frames.append(out_path)
    return frames


def check_comfyui_health(comfyui_url: str) -> Dict[str, Any]:
    url = comfyui_url.rstrip("/")
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    if host not in {"127.0.0.1", "localhost", "::1"}:
        return {
            "available": False,
            "url": url,
            "models": [],
            "error": f"Local-only policy blocks non-local ComfyUI URL: {url}",
        }
    try:
        with httpx.Client(timeout=1.5) as client:
            stats = client.get(f"{url}/system_stats")
            stats.raise_for_status()
            models: List[str] = []
            try:
                obj_info = client.get(f"{url}/object_info/CheckpointLoaderSimple")
                if obj_info.status_code == 200:
                    data = obj_info.json()
                    ckpt_input = (
                        data.get("CheckpointLoaderSimple", {})
                        .get("input", {})
                        .get("required", {})
                        .get("ckpt_name", [])
                    )
                    if ckpt_input and isinstance(ckpt_input[0], list):
                        models = [str(m) for m in ckpt_input[0]]
            except Exception:
                pass
            return {
                "available": True,
                "url": url,
                "models": models,
                "error": None if models else "ComfyUI is running, but no local checkpoint models were found.",
            }
    except Exception as exc:
        return {
            "available": False,
            "url": url,
            "models": [],
            "error": f"ComfyUI is unavailable at {url}: {exc}. Start local ComfyUI or configure its endpoint.",
        }


def generate_thumbnails_local(
    req: ThumbnailGenerateRequest,
    ffmpeg_path: str,
    workspace_dir: Path,
) -> Dict[str, Any]:
    """
    Generates 3-5 (default 4) 1280x720 thumbnail candidates using local ComfyUI
    conditioned on actual extracted gameplay frames and the saved channel style profile.
    Never falls back to cloud image-generation APIs.
    """
    count = max(3, min(5, req.candidate_count))
    clip_dir = workspace_dir / "thumbnails" / req.clip_id
    frames_dir = clip_dir / "frames"
    out_dir = clip_dir / "candidates"
    out_dir.mkdir(parents=True, exist_ok=True)

    # 1. Extract actual gameplay frames if local video path exists
    frames: List[Path] = []
    if req.video_path and Path(req.video_path).exists():
        # For an already-exported clip, relative timestamps start at 0
        frames = extract_representative_frames(
            ffmpeg_path,
            req.video_path,
            0.0,
            max(1.0, req.end_time - req.start_time) if req.end_time > req.start_time else 10.0,
            frames_dir,
            count=count,
        )

    # 2. Verify local ComfyUI availability and checkpoint model
    health = check_comfyui_health(req.comfyui_url)
    if not health["available"]:
        return {
            "available": False,
            "error": health["error"],
            "extracted_frames": [str(f) for f in frames],
            "candidates": [],
        }

    models = health.get("models") or []
    ckpt_name = req.local_image_model if req.local_image_model in models else (models[0] if models else "")
    if not ckpt_name:
        return {
            "available": False,
            "error": (
                "Local ComfyUI is reachable, but no local image checkpoint model is installed "
                "in ComfyUI/models/checkpoints. Thumbnail generation is unavailable until configured."
            ),
            "extracted_frames": [str(f) for f in frames],
            "candidates": [],
        }

    style = req.style_profile or {}
    palette = ", ".join(style.get("dominant_colors") or ["#FF2D55", "#0C0F17"])
    composition = style.get("composition") or "cinematic gaming highlight framing"
    prompt_text = (
        f"YouTube gaming thumbnail enhancement, faithful to source gameplay frame, "
        f"theme: {req.category}, context: {req.title}, "
        f"color accents {palette}, {composition}, crisp 1280x720 high contrast, no gibberish text"
    )
    negative_prompt = "blurry, watermark, distorted face, unrelated scene, lowres, artifacts"

    comfy_url = req.comfyui_url.rstrip("/")
    candidates: List[Dict[str, Any]] = []

    with httpx.Client(timeout=120.0) as client:
        for idx in range(count):
            seed = int(time.time() * 1000) % 2_147_483_647 + idx * 7919
            source_frame = frames[idx % len(frames)] if frames else None

            if source_frame is not None:
                # Upload gameplay frame to ComfyUI /upload/image for img2img conditioning
                with open(source_frame, "rb") as fh:
                    up_resp = client.post(
                        f"{comfy_url}/upload/image",
                        files={"image": (source_frame.name, fh, "image/png")},
                        data={"overwrite": "true"},
                    )
                up_resp.raise_for_status()
                uploaded_name = up_resp.json().get("name", source_frame.name)
                workflow = _build_comfy_img2img_workflow(
                    ckpt_name=ckpt_name,
                    image_name=uploaded_name,
                    prompt=prompt_text,
                    negative_prompt=negative_prompt,
                    seed=seed,
                    denoise=0.42,
                    prefix=f"yt_thumb_{req.clip_id}_{idx}",
                )
            else:
                workflow = _build_comfy_txt2img_workflow(
                    ckpt_name=ckpt_name,
                    prompt=prompt_text,
                    negative_prompt=negative_prompt,
                    width=req.width,
                    height=req.height,
                    seed=seed,
                    prefix=f"yt_thumb_{req.clip_id}_{idx}",
                )

            q_resp = client.post(f"{comfy_url}/prompt", json={"prompt": workflow})
            q_resp.raise_for_status()
            prompt_id = q_resp.json()["prompt_id"]

            # Poll ComfyUI /history/{prompt_id}
            out_info = _wait_for_comfy_output(client, comfy_url, prompt_id)
            if not out_info:
                continue

            img_resp = client.get(
                f"{comfy_url}/view",
                params={
                    "filename": out_info["filename"],
                    "subfolder": out_info.get("subfolder", ""),
                    "type": out_info.get("type", "output"),
                },
            )
            img_resp.raise_for_status()

            ext = "jpg" if req.output_format.lower() in {"jpg", "jpeg"} else "png"
            dest_path = out_dir / f"thumb_{idx + 1}_{uuid.uuid4().hex[:6]}.{ext}"
            img = Image.open(io.BytesIO(img_resp.content)).convert("RGB")
            img = img.resize((req.width, req.height), Image.Resampling.LANCZOS)
            img.save(dest_path, format="JPEG" if ext == "jpg" else "PNG", quality=94)

            candidates.append(
                {
                    "id": f"thumb_{uuid.uuid4().hex[:8]}",
                    "clip_id": req.clip_id,
                    "file_path": str(dest_path),
                    "source_frame_path": str(source_frame) if source_frame else None,
                    "width": req.width,
                    "height": req.height,
                    "format": ext,
                    "selected": idx == 0,
                    "model_used": ckpt_name,
                }
            )

    return {
        "available": True,
        "error": None,
        "extracted_frames": [str(f) for f in frames],
        "candidates": candidates,
    }


def _wait_for_comfy_output(
    client: httpx.Client, comfy_url: str, prompt_id: str, timeout_sec: float = 120.0
) -> Optional[Dict[str, Any]]:
    deadline = time.time() + timeout_sec
    while time.time() < deadline:
        resp = client.get(f"{comfy_url}/history/{prompt_id}")
        if resp.status_code == 200:
            data = resp.json()
            entry = data.get(prompt_id)
            if entry and entry.get("outputs"):
                for node_out in entry["outputs"].values():
                    imgs = node_out.get("images") or []
                    if imgs:
                        return imgs[0]
        time.sleep(0.75)
    return None


def _build_comfy_img2img_workflow(
    ckpt_name: str,
    image_name: str,
    prompt: str,
    negative_prompt: str,
    seed: int,
    denoise: float,
    prefix: str,
) -> Dict[str, Any]:
    return {
        "1": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": ckpt_name}},
        "2": {"class_type": "LoadImage", "inputs": {"image": image_name}},
        "3": {"class_type": "VAEEncode", "inputs": {"pixels": ["2", 0], "vae": ["1", 2]}},
        "4": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["1", 1]}},
        "5": {"class_type": "CLIPTextEncode", "inputs": {"text": negative_prompt, "clip": ["1", 1]}},
        "6": {
            "class_type": "KSampler",
            "inputs": {
                "seed": seed,
                "steps": 18,
                "cfg": 6.5,
                "sampler_name": "euler",
                "scheduler": "normal",
                "denoise": denoise,
                "model": ["1", 0],
                "positive": ["4", 0],
                "negative": ["5", 0],
                "latent_image": ["3", 0],
            },
        },
        "7": {"class_type": "VAEDecode", "inputs": {"samples": ["6", 0], "vae": ["1", 2]}},
        "8": {"class_type": "SaveImage", "inputs": {"filename_prefix": prefix, "images": ["7", 0]}},
    }


def _build_comfy_txt2img_workflow(
    ckpt_name: str,
    prompt: str,
    negative_prompt: str,
    width: int,
    height: int,
    seed: int,
    prefix: str,
) -> Dict[str, Any]:
    return {
        "1": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": ckpt_name}},
        "2": {"class_type": "EmptyLatentImage", "inputs": {"width": width, "height": height, "batch_size": 1}},
        "3": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["1", 1]}},
        "4": {"class_type": "CLIPTextEncode", "inputs": {"text": negative_prompt, "clip": ["1", 1]}},
        "5": {
            "class_type": "KSampler",
            "inputs": {
                "seed": seed,
                "steps": 20,
                "cfg": 7.0,
                "sampler_name": "euler",
                "scheduler": "normal",
                "denoise": 1.0,
                "model": ["1", 0],
                "positive": ["3", 0],
                "negative": ["4", 0],
                "latent_image": ["2", 0],
            },
        },
        "6": {"class_type": "VAEDecode", "inputs": {"samples": ["5", 0], "vae": ["1", 2]}},
        "7": {"class_type": "SaveImage", "inputs": {"filename_prefix": prefix, "images": ["6", 0]}},
    }
