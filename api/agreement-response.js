// /api/agreement-response.js  (POST)
// Records the artist's decision (agree / decline). The record is emailed to
// Moobold and to the artist (timestamp, IP, device), and logged.
//
// Body: { t, decision: 'accept' | 'decline', typedName?, reason? }

import { verifyToken, clean } from './_agreement.js';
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
  const d = verifyToken(body.t);
  if (!d) return res.status(400).json({ ok: false, message: 'This agreement link is not valid.' });

  const decision = body.decision === 'accept' ? 'accept' : body.decision === 'decline' ? 'decline' : null;
  if (!decision) return res.status(400).json({ ok: false, message: 'Missing decision.' });
  const typedName = clean(body.typedName);
  const reason = clean(body.reason, 500);
  if (decision === 'accept' && typedName.length < 2) {
    return res.status(400).json({ ok: false, message: 'Please type your full name to agree.' });
  }

  if (!emailEnabled()) {
    // We refuse to "accept" something we can't record.
    console.error('[agreement] RESEND_API_KEY not set — cannot record response');
    return res.status(503).json({ ok: false, message: "We couldn't record your response right now. Please message us on WhatsApp." });
  }

  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
  const ua = clean(req.headers['user-agent'], 200);
  const when = new Date().toISOString();
  const verb = decision === 'accept' ? 'ACCEPTED' : 'DECLINED';
  const record =
    `Artist Distribution Agreement ${verb}\n\n` +
    `Artist: ${d.fullName} (${d.stageName})\n${d.secondArtist ? 'Second artist: ' + d.secondArtist + '\n' : ''}` +
    `Package: ${d.pkg}\nEmail: ${d.email}\nPhone: ${d.phone || '-'}\nPayment reference: ${d.ref}\n` +
    (decision === 'accept' ? `Typed signature: ${typedName}\n` : `Reason: ${reason || '(none given)'}\n`) +
    `Time (UTC): ${when}\nIP: ${ip}\nDevice: ${ua}\nAgreement version: 2026-10`;
  console.log('[agreement]', JSON.stringify({ ref: d.ref, decision, typedName, when, ip }));

  try {
    const owner = process.env.OWNER_EMAIL || 'mooboldHQ@gmail.com';
    const pre = (t) => `<pre style="font-family:Arial,sans-serif;white-space:pre-wrap">${esc(t)}</pre>`;
    const artistText =
      decision === 'accept'
        ? `Hi ${d.fullName},\n\nThanks — you've agreed to the Moobold Artist Distribution Agreement. This email is your record.\n\n${record}\n\nWe'll be in touch to collect your songs, cover art and release details. Questions? Reply here or WhatsApp us: https://wa.me/233555984307\n\n— Moobold`
        : `Hi ${d.fullName},\n\nWe've noted that you declined the Moobold Artist Distribution Agreement. We won't distribute any music until an agreement is in place. If this was a mistake, or you'd like to talk it through, reply to this email or WhatsApp us: https://wa.me/233555984307\n\n${record}\n\n— Moobold`;
    const results = await Promise.allSettled([
      send({
        to: owner,
        subject: `Agreement ${verb.toLowerCase()}: ${d.stageName} (${d.pkg})`,
        html: pre(record), text: record, replyTo: d.email,
      }),
      send({
        to: d.email,
        subject: decision === 'accept' ? 'Your agreement with Moobold — confirmed' : 'You declined the Moobold agreement',
        html: pre(artistText), text: artistText,
      }),
    ]);
    if (results[0].status === 'rejected') throw results[0].reason;
    return res.status(200).json({ ok: true, decision });
  } catch (err) {
    console.error('Agreement record error:', err);
    return res.status(500).json({ ok: false, message: "We couldn't record your response. Please try again or message us on WhatsApp." });
  }
}
