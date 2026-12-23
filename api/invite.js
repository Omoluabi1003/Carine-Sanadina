/* POST /api/invite — delivers a Carine Sanadina speaking/media invitation.
 *
 * Modeled on /api/subscribe: same Vercel handler shape, same provider
 * (Buttondown, BUTTONDOWN_API_KEY), same JSON error contract.
 *
 * Delivery mechanism, stated plainly: the endpoint asks Buttondown to send
 * an email carrying the invitation to the operator inbox that runs Carine's
 * properties (etlgisconsulting@outlook.com — the address her Buttondown
 * account and site already use). If the key is missing or Buttondown
 * refuses the send, the endpoint answers with fallback: 'mailto' and the
 * app offers the visitor a pre-filled email compose with the same fields,
 * so an invitation is never a silent dead end. */
const BUTTONDOWN_API_BASE = 'https://api.buttondown.com/v1';
const OPERATOR_INBOX = 'etlgisconsulting@outlook.com';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const sendJson = (response, status, payload) => {
  response.status(status).json(payload);
};

module.exports = async (request, response) => {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return sendJson(response, 405, { error: 'Method not allowed' });
  }

  let payload = {};
  try {
    payload = typeof request.body === 'string' ? JSON.parse(request.body) : (request.body || {});
  } catch (_) {
    payload = {};
  }

  const clean = (value) => String(value == null ? '' : value).trim().slice(0, 2000);
  const invitation = {
    type: clean(payload.type),
    name: clean(payload.name),
    email: clean(payload.email),
    date: clean(payload.date),
    location: clean(payload.location),
    message: clean(payload.message)
  };

  if (!invitation.type) {
    return sendJson(response, 400, { error: 'Please choose an invitation type.' });
  }
  if (!EMAIL_PATTERN.test(invitation.email)) {
    return sendJson(response, 400, { error: 'Please enter a valid email address.' });
  }

  const apiKey = process.env.BUTTONDOWN_API_KEY;
  if (!apiKey) {
    response.setHeader('Cache-Control', 'no-store');
    return sendJson(response, 503, { error: 'Invitation sending is not configured yet.', fallback: 'mailto' });
  }

  const subject = `New invitation for Carine Sanadina — ${invitation.type}`;
  const body = [
    `A new invitation was submitted from Carine Sanadina's app.`,
    '',
    `Type: ${invitation.type}`,
    `Name: ${invitation.name || '—'}`,
    `Email: ${invitation.email}`,
    `Preferred date: ${invitation.date || '—'}`,
    `Location: ${invitation.location || '—'}`,
    '',
    'About the gathering:',
    invitation.message || '—',
    '',
    'Reply to the sender at ' + invitation.email + '.',
    'Reminder: every booking requires a separate written agreement.'
  ].join('\n');

  try {
    const upstream = await fetch(`${BUTTONDOWN_API_BASE}/emails`, {
      method: 'POST',
      headers: {
        Authorization: 'Token ' + apiKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        subject,
        body,
        recipients: [OPERATOR_INBOX],
        status: 'about_to_send'
      })
    });

    if (upstream.ok) {
      return sendJson(response, 200, { ok: true, delivered: 'email' });
    }

    const detail = await upstream.text().catch(() => '');
    console.error('[api/invite] Buttondown returned', upstream.status, detail.slice(0, 200));
    response.setHeader('Cache-Control', 'no-store');
    return sendJson(response, 502, { error: 'Unable to send your invitation right now.', fallback: 'mailto' });
  } catch (error) {
    console.error('[api/invite]', error);
    response.setHeader('Cache-Control', 'no-store');
    return sendJson(response, 502, { error: 'Unable to send your invitation right now.', fallback: 'mailto' });
  }
};
