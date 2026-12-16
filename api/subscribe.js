const BUTTONDOWN_API_BASE = 'https://api.buttondown.com/v1';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const sendJson = (response, status, payload) => {
  response.status(status).json(payload);
};

module.exports = async (request, response) => {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return sendJson(response, 405, { error: 'Method not allowed' });
  }

  const apiKey = process.env.BUTTONDOWN_API_KEY;
  if (!apiKey) {
    response.setHeader('Cache-Control', 'no-store');
    return sendJson(response, 503, { error: 'Newsletter sign-up is not configured yet.' });
  }

  let email = '';
  try {
    const body = typeof request.body === 'string' ? JSON.parse(request.body) : (request.body || {});
    email = String(body.email || '').trim();
  } catch (_) {
    email = '';
  }

  if (!EMAIL_PATTERN.test(email)) {
    return sendJson(response, 400, { error: 'Please enter a valid email address.' });
  }

  try {
    const upstream = await fetch(`${BUTTONDOWN_API_BASE}/subscribers`, {
      method: 'POST',
      headers: {
        Authorization: `Token ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ email_address: email, type: 'regular' })
    });

    if (upstream.ok) {
      return sendJson(response, 200, { ok: true });
    }

    const detail = await upstream.text().catch(() => '');
    if (upstream.status === 400 && /already/i.test(detail)) {
      // Already on the list — treat as success so the visitor sees the thank-you.
      return sendJson(response, 200, { ok: true, alreadySubscribed: true });
    }

    console.error('[api/subscribe] Buttondown returned', upstream.status, detail.slice(0, 200));
    response.setHeader('Cache-Control', 'no-store');
    return sendJson(response, 502, { error: 'Unable to subscribe you right now.' });
  } catch (error) {
    console.error('[api/subscribe]', error);
    response.setHeader('Cache-Control', 'no-store');
    return sendJson(response, 502, { error: 'Unable to subscribe you right now.' });
  }
};
