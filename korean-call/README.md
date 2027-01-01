# Korean call

Practice spoken Korean on a voice call with Kkami (까미), an AI magpie. You talk, Kkami answers out loud, and you get written corrections when you hang up.

## Run it

You need Python 3.10 or later, an [Anthropic API key](https://platform.claude.com/settings/keys), and Chrome, Edge, or Safari.

```sh
cd korean-call
pip install -r requirements.txt
export ANTHROPIC_API_KEY=your-key
python app.py
```

Open <http://localhost:5050> and allow the microphone. Use headphones if Kkami's voice gets picked up as yours.

## During a call

| Button | What it does |
| --- | --- |
| Microphone | Sends what you said, or cuts in while Kkami talks |
| Repeat, Slower | Plays the last line again |
| English | Shows a translation and a word-by-word breakdown |
| Help me | Suggests three things you could say |
| Type | Switches to typed replies |
| Hang up | Ends the call and opens your review |

Kkami replies when you pause: after 2.6 seconds at Beginner, 2 at Intermediate, and 1.5 at Advanced. Change `pause_ms` in `prompts.py` if you get cut off.

## What to expect

- Corrections cover words and grammar, not pronunciation. Claude sees only the recognized text.
- The voice comes from your browser or system. If more than one Korean voice is installed, pick one on the home screen.
- Firefox has no speech recognition, so you type your replies there.
- To use the app from a phone, serve it over HTTPS. Browsers block the microphone on plain HTTP addresses other than localhost.

## Data and cost

- Your browser's speech service turns your voice into text. Chrome sends the audio to Google.
- The transcript goes to the Claude API. Every reply, translation, hint, and review is billed to your key.
- Past calls and what Kkami remembers stay in your browser's local storage.
- The server has no login and listens only on your computer. Add authentication before you put it online.

## Settings

| Variable | Default | Purpose |
| --- | --- | --- |
| `KOREAN_CALL_MODEL` | `claude-opus-5-6` | Claude model. `claude-haiku-5-5` costs less. |
| `PORT` | `5050` | Server port |

To add a scene, add an entry to `SCENES` in `prompts.py`.

## Test

```sh
pip install pytest
python -m pytest tests
node --test tests/speech.test.mjs
```
