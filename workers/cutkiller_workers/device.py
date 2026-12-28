"""Where the speech models run: an NVIDIA GPU when one is usable, else the CPU.

CUTKILLER_DEVICE=cpu|cuda forces the choice. On CUDA, Whisper runs in float16
(several times faster than int8 on CPU) and the aligner moves to the GPU.
"""

from __future__ import annotations

import os
from collections.abc import Callable
from functools import cache
from typing import Any


@cache
def device() -> str:
    forced = os.environ.get("CUTKILLER_DEVICE", "").strip().lower()
    if forced in ("cpu", "cuda"):
        return forced
    try:
        import ctranslate2

        count = ctranslate2.get_cuda_device_count()
    except Exception:  # noqa: BLE001 - no CUDA runtime is the common case
        count = 0
    return "cuda" if count > 0 else "cpu"


def torch_device() -> str:
    """Where PyTorch runs: the default install ships its CPU build, which cannot use the card Whisper uses."""
    if device() != "cuda":
        return "cpu"
    import torch

    return "cuda" if torch.cuda.is_available() else "cpu"


def from_disk(load: Callable[..., Any]) -> Any:
    """Loads a pinned Hugging Face model without asking anything of the network when it is here.

    Asked all the same, a busy server (HTTP 429) made every run wait 30 to 60 s. A model that
    is not here, or half here, fails in as many ways as there are models (a TypeError for the
    translator): any failure is followed by a download."""
    try:
        return load(local_files_only=True)
    except Exception:  # noqa: BLE001 - what is really wrong comes back from the second load
        return load()


def whisper_compute_type(requested: str | None) -> str:
    """int8 on CPU (fast, accurate enough), float16 on GPU, unless the request names one."""
    if requested:
        return requested
    return "float16" if device() == "cuda" else "int8"
