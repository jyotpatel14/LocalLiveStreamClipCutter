from __future__ import annotations

import json
import re
import time
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse

import httpx


class OllamaUnavailableError(RuntimeError):
    """Raised when local Ollama cannot be reached or required model is missing."""


class OllamaClient:
    """
    Strictly local Ollama HTTP client (http://127.0.0.1:11434).
    Supports health checks, model detection, JSON validation, retries,
    timeouts, and VRAM unloading (keep_alive=0). Never uses cloud fallbacks.
    """

    def __init__(
        self,
        base_url: str = "http://127.0.0.1:11434",
        timeout_seconds: float = 180.0,
        local_only_mode: bool = True,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.timeout_seconds = timeout_seconds
        self.local_only_mode = local_only_mode
        self._validate_local_endpoint()

    def _validate_local_endpoint(self) -> None:
        if not self.local_only_mode:
            return
        parsed = urlparse(self.base_url)
        host = (parsed.hostname or "").lower()
        if host not in {"127.0.0.1", "localhost", "::1"}:
            raise OllamaUnavailableError(
                f"Local-only privacy mode blocks non-local Ollama URL: {self.base_url}"
            )

    def check_health(self) -> Dict[str, Any]:
        self._validate_local_endpoint()
        try:
            with httpx.Client(timeout=2.0) as client:
                resp = client.get(f"{self.base_url}/api/tags")
                resp.raise_for_status()
                data = resp.json()
                models = [m.get("name", "") for m in data.get("models", [])]
                return {
                    "available": True,
                    "base_url": self.base_url,
                    "models": models,
                    "error": None,
                }
        except Exception as exc:
            return {
                "available": False,
                "base_url": self.base_url,
                "models": [],
                "error": (
                    f"Ollama is unavailable at {self.base_url}: {exc}. "
                    "Ensure Ollama is running locally (`ollama serve`)."
                ),
            }

    def list_models(self) -> List[Dict[str, Any]]:
        self._validate_local_endpoint()
        try:
            with httpx.Client(timeout=8.0) as client:
                resp = client.get(f"{self.base_url}/api/tags")
                resp.raise_for_status()
                return resp.json().get("models", [])
        except Exception as exc:
            raise OllamaUnavailableError(
                f"Failed to query local Ollama models at {self.base_url}: {exc}"
            ) from exc

    def has_model(self, model_name: str) -> bool:
        models = [m.get("name", "") for m in self.list_models()]
        return model_name in models or any(
            m.split(":")[0] == model_name.split(":")[0] and (":" not in model_name or m == model_name)
            for m in models
        )

    def resolve_model(self, preferred: str, fallback: Optional[str] = None) -> str:
        models = [m.get("name", "") for m in self.list_models()]
        if preferred in models:
            return preferred
        if fallback and fallback in models:
            return fallback
        if models:
            # Never download models automatically; fail cleanly if preferred & fallback are both absent
            raise OllamaUnavailableError(
                f"Required local model '{preferred}' (or fallback '{fallback}') not found in Ollama. "
                f"Available local models: {', '.join(models)}"
            )
        raise OllamaUnavailableError("No models are installed in local Ollama.")

    def unload_model(self, model: str) -> None:
        """Ask Ollama to unload model weights from VRAM cleanly."""
        try:
            with httpx.Client(timeout=10.0) as client:
                client.post(
                    f"{self.base_url}/api/generate",
                    json={"model": model, "prompt": "", "keep_alive": 0},
                )
        except Exception:
            pass

    def generate_json(
        self,
        model: str,
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.2,
        max_retries: int = 2,
        keep_alive: str = "90s",
    ) -> Dict[str, Any]:
        self._validate_local_endpoint()
        last_err: Optional[Exception] = None

        for attempt in range(max_retries + 1):
            use_json_format = attempt < max_retries
            try:
                payload: Dict[str, Any] = {
                    "model": model,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                    "stream": False,
                    "think": False,
                    "keep_alive": keep_alive,
                    "options": {
                        "temperature": temperature,
                        "num_ctx": 4096,
                    },
                }
                if use_json_format:
                    payload["format"] = "json"

                with httpx.Client(timeout=self.timeout_seconds) as client:
                    resp = client.post(f"{self.base_url}/api/chat", json=payload)
                    resp.raise_for_status()
                    data = resp.json()

                msg = data.get("message") or {}
                raw_text = (
                    msg.get("content")
                    or msg.get("thinking")
                    or data.get("response")
                    or ""
                )
                if not str(raw_text).strip():
                    raise ValueError(
                        f"Model '{model}' returned empty response (done_reason={data.get('done_reason')})"
                    )
                return self._parse_json_response(str(raw_text))
            except httpx.ConnectError as exc:
                raise OllamaUnavailableError(
                    f"Cannot connect to local Ollama at {self.base_url}. Start Ollama and retry."
                ) from exc
            except Exception as exc:
                last_err = exc
                if attempt < max_retries:
                    time.sleep(1.0 * (attempt + 1))

        raise RuntimeError(
            f"Ollama JSON generation failed after {max_retries + 1} attempts: {last_err}"
        )

    def embed(
        self,
        model: str,
        texts: List[str],
        keep_alive: str = "2m",
    ) -> List[List[float]]:
        self._validate_local_endpoint()
        vectors: List[List[float]] = []
        with httpx.Client(timeout=60.0) as client:
            for txt in texts:
                resp = client.post(
                    f"{self.base_url}/api/embeddings",
                    json={"model": model, "prompt": txt, "keep_alive": keep_alive},
                )
                resp.raise_for_status()
                vec = resp.json().get("embedding") or []
                vectors.append(vec)
        return vectors

    @staticmethod
    def _parse_json_response(raw_text: str) -> Dict[str, Any]:
        cleaned = raw_text.strip()
        # Strip <think>...</think> reasoning blocks emitted by Qwen3 / Qwen3.5
        cleaned = re.sub(r"<think>.*?</think>", "", cleaned, flags=re.DOTALL).strip()
        # Strip markdown fences if present
        if cleaned.startswith("```"):
            cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
            cleaned = re.sub(r"\s*```$", "", cleaned).strip()

        try:
            parsed = json.loads(cleaned)
            if isinstance(parsed, dict):
                return parsed
            return {"items": parsed}
        except json.JSONDecodeError:
            match = re.search(r"\{.*\}", cleaned, flags=re.DOTALL)
            if match:
                parsed = json.loads(match.group(0))
                if isinstance(parsed, dict):
                    return parsed
            raise ValueError(f"Model did not return valid JSON object: {cleaned[:200]}")
