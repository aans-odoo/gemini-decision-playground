require('dotenv').config();
const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const UPSTREAM = 'https://generativelanguage.googleapis.com/v1beta/decisions';

// Inline media (images, audio, PDF) is sent base64-encoded, so allow large bodies.
app.use(express.json({ limit: '60mb' }));
app.use(express.static(path.join(__dirname, 'public')));

/* ------------------------------------------------------------------ */
/*  API key ring with round-robin rotation                            */
/*  Supports: GEMINI_API_KEYS (JSON array of strings or {email,key}   */
/*  objects) or a single GEMINI_API_KEY. Keys never leave the server. */
/* ------------------------------------------------------------------ */
function parseKeys() {
  const raw = process.env.GEMINI_API_KEYS;
  const single = process.env.GEMINI_API_KEY;
  const out = [];

  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      list.forEach((k) => {
        if (typeof k === 'string' && k) out.push({ email: null, key: k });
        else if (k && k.key) out.push({ email: k.email || null, key: k.key });
      });
    } catch (e) {
      console.warn('GEMINI_API_KEYS is not valid JSON, ignoring it:', e.message);
    }
  }

  if (!out.length && single) out.push({ email: null, key: single });
  return out;
}

const KEYS = parseKeys();
const STATS = KEYS.map(() => ({ uses: 0, errors: 0, lastStatus: null, lastAt: null }));
let ring = 0;

function takeKey() {
  const idx = ring;
  ring = (ring + 1) % KEYS.length;
  return idx;
}

function mask(key) {
  if (!key) return '';
  return key.slice(0, 4) + '••••••••' + key.slice(-4);
}

app.get('/api/keys', (_req, res) => {
  const next = KEYS.length ? ring % KEYS.length : 0;
  res.json({
    count: KEYS.length,
    next,
    keys: KEYS.map((k, i) => ({
      email: k.email,
      masked: mask(k.key),
      next: i === next,
      ...STATS[i],
    })),
  });
});

/* ------------------------------------------------------------------ */
/*  Proxy to the Gemini Decisions API                                 */
/*  On 429 / 5xx / network errors the request is retried once per     */
/*  remaining key, so one rate-limited key does not fail the call.    */
/* ------------------------------------------------------------------ */
app.post('/api/decision', async (req, res) => {
  if (!KEYS.length) {
    return res.status(400).json({
      error: {
        message:
          'No GEMINI_API_KEY / GEMINI_API_KEYS configured. Copy .env.example to .env, add at least one key and restart the server.',
      },
    });
  }

  let lastError = null;
  for (let attempt = 1; attempt <= KEYS.length; attempt++) {
    const idx = takeKey();
    const stat = STATS[idx];
    const t0 = Date.now();
    try {
      const upstream = await fetch(UPSTREAM, {
        method: 'POST',
        headers: { 'x-goog-api-key': KEYS[idx].key, 'Content-Type': 'application/json' },
        body: JSON.stringify(req.body),
        signal: AbortSignal.timeout(180000),
      });
      const body = await upstream.text();
      stat.uses++;
      stat.lastStatus = upstream.status;
      stat.lastAt = Date.now();
      if (!upstream.ok) stat.errors++;

      const retryable = upstream.status === 429 || upstream.status >= 500;
      if (retryable && attempt < KEYS.length) {
        lastError = `HTTP ${upstream.status}`;
        continue;
      }

      res.set({
        'x-key-index': String(idx),
        'x-attempts': String(attempt),
        'x-latency-ms': String(Date.now() - t0),
        'Access-Control-Expose-Headers': 'x-key-index, x-attempts, x-latency-ms',
      });
      return res.status(upstream.status).type('application/json').send(body || '{}');
    } catch (err) {
      stat.uses++;
      stat.errors++;
      stat.lastStatus = 'network';
      stat.lastAt = Date.now();
      lastError = err.message;
    }
  }

  res.status(502).json({ error: { message: `Upstream request failed on every key (${lastError})` } });
});

app.listen(PORT, () => {
  console.log(`Decision playground -> http://localhost:${PORT}`);
  console.log(`API keys configured: ${KEYS.length} (round-robin ${KEYS.length > 1 ? 'ON' : 'off'})`);
});
