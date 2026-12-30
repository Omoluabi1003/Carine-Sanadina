/* POST /api/audiobook-unlock — checks a Dear Me audiobook unlock code.
 *
 * Modeled on /api/subscribe and /api/invite: same Vercel handler shape,
 * same JSON error contract.
 *
 * How it works, stated plainly: the app sends { code }. The server hashes
 * the code with SHA-256 and compares the hash against the comma-separated
 * list of code hashes in the CARINE_AUDIOBOOK_CODE_HASHES environment
 * variable. Plaintext codes are never stored on the server, never sent
 * back, and never appear in this repo. A match answers { ok: true } and
 * the app remembers the unlock on that device. No match answers 401 with
 * a plain message. If the env var is not set, the endpoint answers 503 so
 * the app can say codes are not set up yet instead of guessing.
 *
 * Issuing a code after a Stripe pre-order payment: pick a code, hash it
 * (for example: printf '%s' 'THE-CODE' | shasum -a 256), add the hash to
 * CARINE_AUDIOBOOK_CODE_HASHES in the Vercel project settings, then send
 * the buyer the plaintext code. Codes are typed in any case; leading and
 * trailing spaces are ignored. */
const { createHash, timingSafeEqual } = require('node:crypto');

const sendJson = (response, status, payload) => {
  response.status(status).json(payload);
};

const normalizeCode = (value) => String(value == null ? '' : value).trim().toUpperCase();

const hashCode = (code) => createHash('sha256').update(normalizeCode(code), 'utf8').digest('hex');

const hashMatches = (candidateHash, storedHash) => {
  const candidate = Buffer.from(candidateHash, 'utf8');
  const stored = Buffer.from(String(storedHash || '').trim().toLowerCase(), 'utf8');
  if (candidate.length !== stored.length) return false;
  return timingSafeEqual(candidate, stored);
};

module.exports = async (request, response) => {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return sendJson(response, 405, { error: 'Method not allowed' });
  }

  response.setHeader('Cache-Control', 'no-store');

  const storedHashes = String(process.env.CARINE_AUDIOBOOK_CODE_HASHES || '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => /^[a-f0-9]{64}$/.test(entry));

  if (!storedHashes.length) {
    return sendJson(response, 503, { error: 'Unlock codes are not set up yet.' });
  }

  let code = '';
  try {
    const body = typeof request.body === 'string' ? JSON.parse(request.body) : (request.body || {});
    code = normalizeCode(body.code);
  } catch (_) {
    code = '';
  }

  if (!code) {
    return sendJson(response, 400, { error: 'Please enter your code.' });
  }

  const candidateHash = hashCode(code);
  const matched = storedHashes.some((storedHash) => hashMatches(candidateHash, storedHash));

  if (matched) {
    return sendJson(response, 200, { ok: true });
  }

  return sendJson(response, 401, { error: 'That code did not work. Check the code and try again.' });
};

module.exports.hashCode = hashCode;
module.exports.normalizeCode = normalizeCode;
