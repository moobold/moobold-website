// /api/production.js  (POST)
// Called when a production client DECLINES the production agreement.
// Emails Moobold so you can follow up. Nothing is charged at that point.
// (Acceptance is recorded with the payment itself: it travels in the Paystack
// transaction metadata and in the receipt/alert emails.)
//
// Body: { action: 'decline', email, phone, name?, reason? }
// Only Moobold is emailed (never the address supplied), so this endpoint
// can't be used to send mail to other people.

import { clean } from './_agreement.js';
import { send, emailEnabled, esc_ as esc } from './_notify.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false });
  }
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  body = body || {};
  if (body.action !== 'decline') return res.status(400).json({ ok: false, message: 'Unknown action.' });

  const svc = ['campaign', 'artist'].includes(body.service) ? body.service : 'production';
  const camp = svc === 'campaign';
  const agr = svc === 'artist' ? 'Artist Development Agreement' : camp ? 'PR & Marketing Campaign Agreement' : 'Production Services Agreement';
  const email = clean(body.email, 120);
  const phone = clean(body.phone, 30);
  const name = clean(body.name, 120);
  const reason = clean(body.reason, 500);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^0\d{9}$/.test(phone)) {
    return res.status(400).json({ ok: false, message: 'Missing contact details.' });
  }
  console.log('[production] declined', JSON.stringify({ service: svc, email, phone, name, reason, at: new Date().toISOString() }));

  if (emailEnabled()) {
    const owner = process.env.OWNER_EMAIL || 'mooboldHQ@gmail.com';
    const text =
      `A ${svc === 'artist' ? 'artist development' : svc} client DECLINED the ${agr} (nothing was charged).\n\n` +
      `Name: ${name || '-'}\nEmail: ${email}\nPhone: ${phone}\nReason: ${reason || '(none given)'}\n` +
      `Time (UTC): ${new Date().toISOString()}`;
    try {
      await send({ to: owner, subject: `${svc === 'artist' ? 'Artist development' : svc === 'campaign' ? 'Campaign' : 'Production'} agreement declined`, html: `<pre style="font-family:Arial,sans-serif;white-space:pre-wrap">${esc(text)}</pre>`, text, replyTo: email });
    } catch (err) {
      console.error('[production] email failed:', err);
    }
  }
  return res.status(200).json({ ok: true });
}
