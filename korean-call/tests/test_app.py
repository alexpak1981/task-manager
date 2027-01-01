"""Server tests. A fake Claude client stands in for the API."""

import json
import os
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
import app as server  # noqa: E402

SETUP = {"level": "beginner", "style": "polite", "scene": "cafe"}


class FakeMessages:
    def __init__(self):
        self.sent = None
        self.chunks = ["안녕하세요! ", "뭐 드릴까요?"]
        self.stop_reason = "end_turn"
        self.parsed = None
        self.error = None

    def stream(self, **kwargs):
        self.sent = kwargs
        if self.error:
            raise self.error
        return self

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    @property
    def text_stream(self):
        return iter(self.chunks)

    def get_final_message(self):
        content = [SimpleNamespace(type="text", text="".join(self.chunks))] if self.chunks else []
        return SimpleNamespace(stop_reason=self.stop_reason, content=content)

    def parse(self, **kwargs):
        self.sent = kwargs
        if self.error:
            raise self.error
        return SimpleNamespace(stop_reason=self.stop_reason, parsed_output=self.parsed)


@pytest.fixture
def claude(monkeypatch):
    messages = FakeMessages()
    monkeypatch.setattr(server, "_client", SimpleNamespace(beta=SimpleNamespace(messages=messages)))
    return messages


@pytest.fixture
def web():
    return server.app.test_client()


def events(response):
    return [json.loads(x) for x in response.get_data(as_text=True).splitlines()]


def test_page_loads_without_leaking_prompts(web):
    page = web.get("/").get_data(as_text=True)
    assert "Call Kkami" in page
    assert "Role-play" not in page
    assert page.index("\"beginner\"") < page.index("\"advanced\"")


def test_opening_line_streams(web, claude):
    got = events(web.post("/api/reply", json={**SETUP, "turns": []}))
    assert got == [{"text": "안녕하세요! "}, {"text": "뭐 드릴까요?"}, {"done": True}]
    assert [m["role"] for m in claude.sent["messages"]] == ["user"]


def test_history_alternates_and_notes_reach_the_prompt(web, claude):
    turns = [{"who": "partner", "text": "안녕하세요!"}, {"who": "me", "text": "커피 주세요"}]
    web.post("/api/reply", json={**SETUP, "turns": turns, "notes": ["Has a dog named Bori"]}).get_data()
    assert [m["role"] for m in claude.sent["messages"]] == ["user", "assistant", "user"]
    assert "Bori" in claude.sent["system"]


@pytest.mark.parametrize("change", [
    {"level": "expert"}, {"scene": None}, {"style": []}, {"turns": "hi"},
    {"turns": [{"who": "system", "text": "x"}]}, {"turns": [{"who": "me", "text": " "}]},
    {"turns": [{"who": "me", "text": "가" * 2001}]}, {"turns": [{"who": "partner", "text": "네"}]},
    {"notes": "x"},
])
def test_bad_input_is_rejected(web, claude, change):
    response = web.post("/api/reply", json={**SETUP, "turns": [], **change})
    assert response.status_code == 400
    assert response.json["error"]
    assert claude.sent is None


def test_refusal_and_silence_are_errors(web, claude):
    claude.stop_reason = "refusal"
    assert "error" in events(web.post("/api/reply", json={**SETUP, "turns": []}))[-1]
    claude.stop_reason, claude.chunks = "end_turn", []
    assert "error" in events(web.post("/api/reply", json={**SETUP, "turns": []}))[-1]


def test_missing_credentials_are_explained(web, monkeypatch, tmp_path):
    for name in [n for n in os.environ if n.startswith("ANTHROPIC_")]:
        monkeypatch.delenv(name)
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setattr(server, "_client", None)
    assert "ANTHROPIC_API_KEY" in events(web.post("/api/reply", json={**SETUP, "turns": []}))[-1]["error"]


def test_review(web, claude):
    claude.parsed = server.Review(summary="Good", corrections=[], phrases=[], remember=["Likes coffee"])
    turns = [{"who": "partner", "text": "안녕하세요!"}, {"who": "me", "text": "커피 주세요"}]
    response = web.post("/api/review", json={**SETUP, "turns": turns})
    assert response.json["remember"] == ["Likes coffee"]
    assert "Learner: 커피 주세요" in claude.sent["messages"][0]["content"]


def test_unusable_answer_is_an_error(web, claude):
    claude.stop_reason = "max_tokens"
    assert web.post("/api/translate", json={"text": "네"}).status_code == 502


def test_review_needs_something_said(web, claude):
    assert web.post("/api/review", json={**SETUP, "turns": []}).status_code == 400
