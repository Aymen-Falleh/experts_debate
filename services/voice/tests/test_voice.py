import httpx
from voice.engine import PACE, VOICES, speakable
from voice.server import create_app
from voice.visemes import mouth_track

from experts_shared.cast import CAST


def test_everyone_on_stage_has_their_own_voice() -> None:
    assert VOICES.keys() == CAST.keys() and len(set(VOICES.values())) == len(VOICES)
    assert all(0.8 < p < 1.2 for p in PACE.values())


def test_mouth_closes_on_m_and_spans_the_clip() -> None:
    # "mæp": silence, lips together, open, lips together, silence; frames become seconds
    track = mouth_track(["", "m", "ˈ", "æ", "ː", "p", ""], [10, 2, 1, 4, 1, 2, 20], 4.0)
    assert track == [[0.0, 0], [1.0, 1], [1.3, 10], [1.8, 1], [2.0, 0]]


def test_symbols_are_spelled_out() -> None:
    assert speakable("$30-$100/month, up 5%") == "30 dollars to 100 dollars or month, up 5 percent"
    assert speakable("€1.5 million & 3k users") == "1.5 million euros and 3 thousand users"


async def test_only_the_moderator_may_ask() -> None:
    class Engine:
        def warm(self): ...

        def speak(self, speaker, text, mood):
            return {"audio": "", "seconds": 1, "mouth": [], "said": [speaker, text, mood]}

    transport = httpx.ASGITransport(app=create_app(Engine(), "s3cret"))
    async with httpx.AsyncClient(transport=transport, base_url="http://voice.test") as c:
        body = {"speaker": "sales", "text": "Hello", "mood": "eager"}
        assert (await c.post("/speak", json=body)).status_code == 401
        assert (await c.post("/warm")).status_code == 401
        c.headers["x-internal-secret"] = "s3cret"
        assert (await c.post("/speak", json=body)).json()["said"] == ["sales", "Hello", "eager"]
        assert (await c.post("/speak", json={**body, "speaker": "nobody"})).status_code == 422
