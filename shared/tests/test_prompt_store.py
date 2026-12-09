from experts_shared import prompt_store


def test_uses_local_default_when_langfuse_unconfigured() -> None:
    assert prompt_store.get_prompt_text("p", "local {x}") == "local {x}"


def test_uses_langfuse_version_when_available(monkeypatch) -> None:
    class P:
        prompt = "managed {x}"

    class C:
        def get_prompt(self, name, **kw):
            assert kw["label"] == "production" and kw["fallback"] == "local"
            return P()

    monkeypatch.setattr(prompt_store, "get_langfuse", lambda: C())
    assert prompt_store.get_prompt_text("p", "local") == "managed {x}"


def test_falls_back_when_langfuse_errors(monkeypatch) -> None:
    class C:
        def get_prompt(self, *a, **k):
            raise ConnectionError("down")

    monkeypatch.setattr(prompt_store, "get_langfuse", lambda: C())
    assert prompt_store.get_prompt_text("p", "local") == "local"


def test_sync_pushes_all_prompts(monkeypatch) -> None:
    pushed = []

    class C:
        def create_prompt(self, **kw):
            pushed.append(kw["name"])

    monkeypatch.setattr(prompt_store, "get_langfuse", lambda: C())
    assert prompt_store.sync_prompts({"a": "1", "b": "2"}) == ["a", "b"]
    assert pushed == ["a", "b"]
