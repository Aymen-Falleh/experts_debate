"""From the sounds of a sentence to mouth shapes over time."""

import unicodedata
from collections.abc import Iterable

# Index in the Oculus viseme set, which the characters' faces use:
# sil PP FF TH DD kk CH SS nn RR aa E I O U
_SHAPES = {
    1: "pbmɸβ",
    2: "fvʋ",
    3: "θð",
    4: "tdɾɖʈ",
    5: "kɡŋgxhɣ",
    6: "ʧʤʃʒ",
    7: "szʦʣ",
    8: "nlɲɫ",
    9: "ɹrɚɜɻʁ",
    10: "aɑɐæʌəI",
    11: "ɛeA",
    12: "iɪjᵻɨ",
    13: "oɔɒOQ",
    14: "uʊwWY",
}
SHAPE_OF = {sound: shape for shape, sounds in _SHAPES.items() for sound in sounds}


def mouth_track(
    sounds: Iterable[str], durations: Iterable[float], seconds: float
) -> list[list[float]]:
    """[[start in seconds, viseme], ...] covering the whole clip, one entry per change."""
    track: list[list[float]] = []
    spans = list(zip(sounds, durations, strict=True))
    total = sum(d for _, d in spans) or 1.0
    at = 0.0
    for sound, length in spans:
        start, at = at / total * seconds, at + length
        if sound in ("ˈ", "ˌ") or (sound and unicodedata.combining(sound)):
            continue  # stress marks: the previous shape simply holds
        shape = track[-1][1] if sound == "ː" and track else SHAPE_OF.get(sound, 0)
        if not track or track[-1][1] != shape:
            track.append([round(start, 3), shape])
    return track
