"""Local speech with Kokoro (Apache 2.0). Nothing that is said leaves this machine."""

import base64
import hashlib
import io
import json
import os
import re
import threading
from pathlib import Path
from typing import Any

from voice.visemes import mouth_track

RATE = 24_000
MAX_SOUNDS = 500  # the model accepts 510 tokens at a time
VOICES = {
    "moderator": "bf_emma",
    "marketing": "af_heart",
    "sales": "am_fenrir",
    "product": "bm_george",
    "teamlead": "af_bella",
    "engineer": "am_puck",
}
# The voices cannot act, but pace carries a good part of a mood.
PACE = {"eager": 1.12, "worried": 1.08, "firm": 1.0, "calm": 0.98, "thoughtful": 0.93}
VERSION = "2"  # change it to drop cached audio after changing voices or pace


def speakable(text: str) -> str:
    """Spell out what a speech model stumbles over."""
    text = re.sub(r"(\d)\s*[-–‑]\s*([$€£]?\d)", r"\1 to \2", text)
    for symbol, word in (("$", "dollars"), ("€", "euros"), ("£", "pounds")):
        amount = r"(\d[\d,.]*\d|\d)(\s*(?:million|billion|thousand|[kKMB]\b))?"
        text = re.sub(re.escape(symbol) + r"\s*" + amount, rf"\1\2 {word}", text)
        text = text.replace(symbol, f" {word} ")
    for pattern, word in ((r"(\d)\s*[kK]\b", "thousand"), (r"(\d)\s*M\b", "million")):
        text = re.sub(pattern, rf"\1 {word}", text)
    text = text.replace("%", " percent").replace("&", " and ").replace("/", " or ")
    return re.sub(r"\s+", " ", text.replace("‑", "-")).strip()


class Speaker:
    def __init__(self, model_dir: Path, cache_dir: Path) -> None:
        self.model_dir = model_dir
        self.cache_dir = cache_dir
        cache_dir.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()  # one sentence at a time: it already uses several cores
        self._loaded: tuple[Any, Any, Any] | None = None

    def _load(self) -> tuple[Any, Any, Any]:
        if self._loaded is None:
            import numpy as np
            import onnxruntime as ort
            from kokoro_onnx.tokenizer import Tokenizer

            options = ort.SessionOptions()
            options.intra_op_num_threads = int(os.environ.get("VOICE_THREADS", "4"))
            session = ort.InferenceSession(
                str(self.model_dir / "kokoro.onnx"), options, providers=["CPUExecutionProvider"]
            )
            self._loaded = session, np.load(self.model_dir / "voices.bin"), Tokenizer()
        return self._loaded

    def warm(self) -> None:
        with self._lock:
            self._load()

    def speak(self, speaker: str, text: str, mood: str) -> dict[str, Any]:
        """{"audio": data URL, "seconds", "mouth": [[start, viseme], ...]}"""
        voice, pace = VOICES[speaker], PACE.get(mood, 1.03)
        key = hashlib.sha256(f"{VERSION}|{voice}|{pace}|{text}".encode()).hexdigest()[:32]
        file = self.cache_dir / f"{key}.json"
        if not file.exists():
            with self._lock:
                if not file.exists():
                    made = self._synthesize(voice, speakable(text), pace)
                    part = file.with_suffix(".part")
                    part.write_text(json.dumps(made))
                    part.rename(file)  # never leaves a half-written answer behind
        return json.loads(file.read_text())

    def _synthesize(self, voice: str, text: str, pace: float) -> dict[str, Any]:
        import numpy as np
        import soundfile as sf

        session, voices, tokenizer = self._load()
        sounds = tokenizer.phonemize(text, "en-gb" if voice[0] == "b" else "en-us")
        known = [s for s in sounds if s in tokenizer.vocab][:MAX_SOUNDS]
        tokens = [0, *(tokenizer.vocab[s] for s in known), 0]
        style = voices[voice][min(len(known), 509)].astype(np.float32).reshape(1, -1)
        audio, durations = session.run(
            None,
            {
                "input_ids": np.array([tokens], dtype=np.int64),
                "style": style,
                "speed": np.array([pace], dtype=np.float32),
            },
        )
        wave, spans = audio.squeeze(), durations.squeeze().tolist()
        # Cut most of the silence around the line: people in a conversation do not leave gaps.
        frame = len(wave) / sum(spans)
        before, after = max(0.0, spans[0] - 3), max(0.0, spans[-1] - 7)
        wave = wave[int(before * frame) : len(wave) - int(after * frame)]
        spans[0] -= before
        spans[-1] -= after
        seconds = len(wave) / RATE
        out = io.BytesIO()
        sf.write(out, wave, RATE, format="MP3")
        return {
            "audio": "data:audio/mpeg;base64," + base64.b64encode(out.getvalue()).decode(),
            "seconds": round(seconds, 3),
            "mouth": mouth_track(["", *known, ""], spans, seconds),
        }
