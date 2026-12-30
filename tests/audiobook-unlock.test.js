/* POST /api/audiobook-unlock — the Dear Me audiobook code check.
 * The endpoint stores only SHA-256 hashes (env var) and never sees a
 * stored plaintext code; these tests pin the contract the app relies on:
 * a good code answers 200 { ok: true }, a wrong code answers 401 with a
 * plain message, no configured hashes answers 503, and non-POST is 405. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');

const handler = require('../api/audiobook-unlock');
const { hashCode, normalizeCode } = handler;

const sha256 = (value) => createHash('sha256').update(value, 'utf8').digest('hex');

const mockResponse = () => {
  const res = {
    statusCode: 0,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; }
  };
  return res;
};

const post = async (payload) => {
  const res = mockResponse();
  await handler({ method: 'POST', body: payload }, res);
  return res;
};

test.beforeEach(() => {
  process.env.CARINE_AUDIOBOOK_CODE_HASHES = [sha256('DM-TEST-2026'), sha256('CARINE-FAN-7')].join(',');
});
test.afterEach(() => {
  delete process.env.CARINE_AUDIOBOOK_CODE_HASHES;
});

test('hashing normalizes case and surrounding spaces', () => {
  assert.equal(normalizeCode('  dm-test-2026 '), 'DM-TEST-2026');
  assert.equal(hashCode('dm-test-2026'), sha256('DM-TEST-2026'));
  assert.equal(hashCode(' DM-TEST-2026 '), sha256('DM-TEST-2026'));
});

test('a valid code unlocks, in any case', async () => {
  const res = await post({ code: 'dm-test-2026' });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { ok: true });
  const second = await post({ code: ' CARINE-FAN-7 ' });
  assert.equal(second.statusCode, 200, 'every configured hash is accepted, not just the first');
});

test('a wrong code is refused with a plain message and no ok flag', async () => {
  const res = await post({ code: 'NOT-A-CODE' });
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.ok, undefined);
  assert.match(res.body.error, /did not work/);
});

test('an empty or missing code is a 400, never an unlock', async () => {
  for (const payload of [{}, { code: '' }, { code: '   ' }]) {
    const res = await post(payload);
    assert.equal(res.statusCode, 400, JSON.stringify(payload));
  }
});

test('a string body is parsed the same as an object body', async () => {
  const res = await post(JSON.stringify({ code: 'DM-TEST-2026' }));
  assert.equal(res.statusCode, 200);
});

test('no configured hashes answers 503 so the app can be honest', async () => {
  delete process.env.CARINE_AUDIOBOOK_CODE_HASHES;
  const res = await post({ code: 'DM-TEST-2026' });
  assert.equal(res.statusCode, 503);
  assert.match(res.body.error, /not set up yet/);
});

test('malformed entries in the env var are ignored, not trusted', async () => {
  process.env.CARINE_AUDIOBOOK_CODE_HASHES = 'not-a-hash, ' + sha256('DM-TEST-2026');
  const good = await post({ code: 'DM-TEST-2026' });
  assert.equal(good.statusCode, 200);
  const bad = await post({ code: 'not-a-hash' });
  assert.equal(bad.statusCode, 401, 'a malformed stored entry can never match');
});

test('non-POST is refused', async () => {
  const res = mockResponse();
  await handler({ method: 'GET' }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.Allow, 'POST');
});
