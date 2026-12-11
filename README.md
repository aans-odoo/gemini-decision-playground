# Gemini Decision 1 Playground

A small web UI playground for the [Gemini Decision 1](https://aistudio.google.com/docs/models/gemini-decision-1) model.

Dark, glassmorphism UI inspired by the reference traffic-dashboard image. Your API key(s) never reach the browser — the Node/Express server proxies to the Gemini Decisions API and round-robins across your keys to avoid rate limits.

## Run

```bash
# 1. Install
npm install

# 2. Configure keys
cp .env.example .env
# edit .env and add at least one GEMINI_API_KEY / GEMINI_API_KEYS

# 3. Start
npm start        # http://localhost:3000
```

## Environment variables

See `.env.example`. Supported:

| Variable | Purpose |
|---|---|
| `PORT` | Server port (default `3000`) |
| `GEMINI_API_KEY` | Single API key |
| `GEMINI_API_KEYS` | JSON array of keys, e.g. `["k1","k2"]`, or objects `[{"email":"a@x.com","key":"k1"}, ...]` |

With multiple keys, each `Decide` call uses the next key in round-robin order. If a key gets HTTP 429 or 5xx, the call is retried on the next key (once per key).

## API

- `POST /api/decision` — proxies to `https://generativelanguage.googleapis.com/v1beta/decisions` with `x-goog-api-key`. Body: `{ model, input, questions }`.
- `GET /api/keys` — key count, next-up key, and per-key call/error stats (keys masked).

Responses carry `x-key-index`, `x-attempts` and `x-latency-ms` headers.

## Questions

Each question has a key (`[A-Za-z0-9_-]`, 1–64 chars, unique), instructions, and a type:

- `noul` — yes/no; no criteria. Answer: `noul` = P(yes).
- `choice` — `criteria` is a map of option name to description (2–255 options). Answer: `choice` + `probabilities`.
- `score` — `criteria` is an array of level descriptions, lowest first (2–255). Answer: `score` (expected level), `legend`, `probabilities`.

Inputs can include attached images, audio, video and PDFs (sent inline as base64).
Runs are kept in browser localStorage; click a run in History to reload it.
