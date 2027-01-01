#!/usr/bin/env python3
"""Korean voice calls with an AI conversation partner.

The browser does speech recognition and speech synthesis. This server turns text into replies.
It keeps no state: the browser sends the transcript with every request.
"""

import json
import os
from typing import List

import anthropic
from flask import Flask, Response, jsonify, render_template, request
from pydantic import BaseModel

import prompts

MODEL = os.environ.get("KOREAN_CALL_MODEL", "claude-opus-5-6")
PORT = int(os.environ.get("PORT", "5050"))

MAX_TURNS = 200
MAX_CHARS = 2000
MAX_NOTES = 12

app = Flask(__name__)
app.json.ensure_ascii = False
# Keep scenes and levels in the order prompts.py lists them.
app.jinja_env.policies["json.dumps_kwargs"] = {"sort_keys": False}


class BadInput(ValueError):
    pass


class Word(BaseModel):
    korean: str
    romanization: str
    english: str


class Translation(BaseModel):
    english: str
    words: List[Word]


class Suggestion(BaseModel):
    korean: str
    romanization: str
    english: str


class Hint(BaseModel):
    suggestions: List[Suggestion]


class Correction(BaseModel):
    said: str
    better: str
    why: str


class Phrase(BaseModel):
    korean: str
    english: str


class Review(BaseModel):
    summary: str
    corrections: List[Correction]
    phrases: List[Phrase]
    remember: List[str]


_client = None


def client() -> anthropic.Anthropic:
    global _client
    if _client is None:
        _client = anthropic.Anthropic()
    return _client


def model_args(effort: str) -> dict:
    args = {"model": MODEL, "max_tokens": 16000, "output_config": {"effort": effort}}
    # If a safety classifier declines a turn, retry it on another model. Haiku does not support this.
    if "haiku" not in MODEL:
        args["betas"] = ["server-side-fallback-2026-07-01"]
        args["fallbacks"] = "default"
    return args


def body() -> dict:
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise BadInput("Send a JSON object.")
    return data


def choice(data: dict, key: str, options: dict) -> str:
    value = data.get(key)
    if not isinstance(value, str) or value not in options:
        raise BadInput(f"Unknown {key}.")
    return value


def line(value) -> str:
    if not isinstance(value, str) or not value.strip():
        raise BadInput("Every line needs text.")
    if len(value) > MAX_CHARS:
        raise BadInput(f"Lines can have at most {MAX_CHARS} characters.")
    return value.strip()


def transcript(data: dict) -> List[dict]:
    turns = data.get("turns")
    if not isinstance(turns, list):
        raise BadInput("turns must be a list.")
    if len(turns) > MAX_TURNS:
        raise BadInput("This call is too long to continue. Hang up to get your review.")
    clean = []
    for turn in turns:
        if not isinstance(turn, dict) or turn.get("who") not in ("me", "partner"):
            raise BadInput("Each turn needs a speaker.")
        clean.append({"who": turn["who"], "text": line(turn.get("text"))})
    return clean


def as_script(turns: List[dict]) -> str:
    names = {"me": "Learner", "partner": "Partner"}
    return "\n".join(f"{names[t['who']]}: {t['text']}" for t in turns)


def explain(error: Exception) -> str:
    """Say what went wrong and what to do about it."""
    if isinstance(error, (anthropic.AuthenticationError, anthropic.PermissionDeniedError)):
        return "Claude rejected your credentials. Check ANTHROPIC_API_KEY, then restart the server."
    if isinstance(error, anthropic.NotFoundError):
        return f"The model {MODEL} is not available to your account. Set KOREAN_CALL_MODEL to another one."
    if isinstance(error, anthropic.RateLimitError):
        return "You have hit your Claude rate limit. Wait a minute, then try again."
    if isinstance(error, anthropic.BadRequestError):
        return f"Claude rejected the request: {error.message}"
    if isinstance(error, anthropic.APIStatusError):
        return "Claude is having trouble right now. Try again in a moment."
    if isinstance(error, anthropic.APIConnectionError):
        return "The server cannot reach Claude. Check your internet connection."
    # The SDK raises a plain TypeError when it finds no credentials.
    if isinstance(error, TypeError) and "authentication" in str(error):
        return "No Claude credentials found. Set ANTHROPIC_API_KEY, then restart the server."
    return "Something went wrong. Try again."


def ask(schema, system: str, content: str, effort: str = "low"):
    """Get one structured answer."""
    try:
        response = client().beta.messages.parse(
            system=system,
            messages=[{"role": "user", "content": content}],
            output_format=schema,
            **model_args(effort),
        )
        if response.stop_reason == "end_turn" and response.parsed_output is not None:
            return jsonify(response.parsed_output.model_dump())
        app.logger.warning("No usable answer: %s", response.stop_reason)
        return jsonify(error="Claude did not give a usable answer. Try again."), 502
    except Exception as error:
        app.logger.exception("Claude request failed")
        return jsonify(error=explain(error)), 502


@app.errorhandler(BadInput)
def bad_input(error):
    return jsonify(error=str(error)), 400


@app.get("/")
def index():
    def public(options):
        return {k: {f: v for f, v in o.items() if f != "prompt"} for k, o in options.items()}

    return render_template(
        "index.html",
        config={
            "levels": public(prompts.LEVELS),
            "styles": public(prompts.STYLES),
            "scenes": public(prompts.SCENES),
        },
    )


@app.post("/api/reply")
def reply():
    """Stream the partner's next line as JSON lines: {"text"}, then {"done"} or {"error"}."""
    data = body()
    turns = transcript(data)
    if turns and turns[-1]["who"] != "me":
        raise BadInput("It is the learner's turn.")
    notes = data.get("notes") or []
    if not isinstance(notes, list):
        raise BadInput("notes must be a list.")
    system = prompts.partner_prompt(
        choice(data, "level", prompts.LEVELS),
        choice(data, "style", prompts.STYLES),
        choice(data, "scene", prompts.SCENES),
        [line(n) for n in notes[-MAX_NOTES:]],
    )
    messages = [{"role": "user", "content": prompts.CALL_STARTS}] + [
        {"role": "user" if t["who"] == "me" else "assistant", "content": t["text"]} for t in turns
    ]

    def events():
        try:
            with client().beta.messages.stream(
                system=system,
                messages=messages,
                cache_control={"type": "ephemeral"},
                **model_args("low"),
            ) as stream:
                for text in stream.text_stream:
                    yield {"text": text}
                final = stream.get_final_message()
            if final.stop_reason == "refusal":
                yield {"error": "까미 can't talk about that. Try another topic."}
            elif not any(b.type == "text" and b.text.strip() for b in final.content):
                yield {"error": "까미 went quiet. Try again."}
            else:
                yield {"done": True}
        except Exception as error:
            app.logger.exception("Claude stream failed")
            yield {"error": explain(error)}

    return Response(
        (json.dumps(e, ensure_ascii=False) + "\n" for e in events()),
        mimetype="application/x-ndjson",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )


@app.post("/api/translate")
def translate():
    return ask(Translation, prompts.TRANSLATE, line(body().get("text")))


@app.post("/api/hint")
def hint():
    data = body()
    turns = transcript(data)
    if not turns:
        raise BadInput("The call has not started.")
    system = prompts.HINT.format(
        level=prompts.LEVELS[choice(data, "level", prompts.LEVELS)]["prompt"],
        style=prompts.STYLES[choice(data, "style", prompts.STYLES)]["prompt"],
    )
    scene = prompts.SCENES[choice(data, "scene", prompts.SCENES)]
    return ask(Hint, system, f"Scene: {scene['en']}\n\n{as_script(turns[-12:])}")


@app.post("/api/review")
def review():
    data = body()
    turns = transcript(data)
    if not any(t["who"] == "me" for t in turns):
        raise BadInput("There is nothing to review yet.")
    system = prompts.REVIEW.format(
        level=prompts.LEVELS[choice(data, "level", prompts.LEVELS)]["prompt"],
        style=prompts.STYLES[choice(data, "style", prompts.STYLES)]["prompt"],
    )
    scene = prompts.SCENES[choice(data, "scene", prompts.SCENES)]
    return ask(Review, system, f"Scene: {scene['en']}\n\n{as_script(turns)}", effort="medium")


if __name__ == "__main__":
    # Local only: anyone who can reach this port can spend your Claude credits.
    app.run(host="127.0.0.1", port=PORT, threaded=True)
