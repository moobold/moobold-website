// /api/subscribe.js  (POST)
// "Stay in the loop" sign-up. Takes an email (required) and a WhatsApp number
// (optional), then:
//   1. emails Moobold (OWNER_EMAIL) a "new subscriber" alert, so nothing is lost
//   2. emails the subscriber a short welcome with how to opt out
// Needs RESEND_API_KEY (+ FROM_EMAIL / OWNER_EMAIL). Without it we answer with
// an error, so a sign-up is never silently dropped.
//
// Body: { email, whatsapp?, website? }   ("website" is a hidden honeypot field)

import { send, emailEnabled, siteUrl, esc_ as esc } from './_notify.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const seen = new Map(); // light per-instance throttle: ip -> timestamps
function tooMany(ip) {
  const now = Date.now();
  const hits = (seen.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  hits.push(now);
  seen.set(ip, hits);
  return hits.length > 5;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, message: 'Method not allowed' });
  }
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  body = body || {};

  // Bots fill the hidden field; pretend success and do nothing.
  if (body.website) return res.status(200).json({ ok: true });

  const email = String(body.email || '').trim().slice(0, 200).toLowerCase();
  const whatsapp = String(body.whatsapp || '').replace(/[^\d+\s-]/g, '').trim().slice(0, 25);
  if (!EMAIL_RE.test(email)) {
    return res.status(400).json({ ok: false, message: 'Please enter a valid email address.' });
  }
  const ip = String((req.headers['x-forwarded-for'] || '').split(',')[0] || req.socket?.remoteAddress || '');
  if (tooMany(ip)) {
    return res.status(429).json({ ok: false, message: 'Too many attempts. Please try again in a few minutes.' });
  }
  if (!emailEnabled()) {
    return res.status(500).json({ ok: false, message: 'Sign-up is not available right now. Please message us on WhatsApp instead.' });
  }

  const owner = process.env.OWNER_EMAIL || 'mooboldHQ@gmail.com';
  try {
    await send({
      to: owner,
      subject: `New subscriber: ${email}`,
      replyTo: email,
      text: `New Moobold updates sign-up\n\nEmail: ${email}\nWhatsApp: ${whatsapp || '(not given)'}\nTime: ${new Date().toISOString()}\n`,
      html: `<p><b>New Moobold updates sign-up</b></p><p>Email: ${esc(email)}<br>WhatsApp: ${esc(whatsapp || '(not given)')}<br>Time: ${esc(new Date().toISOString())}</p>`,
    });
  } catch (e) {
    console.error('subscribe owner mail failed', e && e.message);
    return res.status(502).json({ ok: false, message: 'We could not save your sign-up. Please try again, or message us on WhatsApp.' });
  }

  // Welcome email is best-effort: the sign-up already reached us.
  try {
    const site = siteUrl();
    await send({
      to: email,
      subject: "You're on the Moobold list",
      replyTo: owner,
      text: `Welcome to Moobold.\n\nYou'll hear from us about new releases, offers and openings. We keep it occasional, and we never share your details.\n\nTo stop, just reply to this email with "stop".\n\n${site}\n`,
      html: `<div style="font-family:Arial,sans-serif;max-width:520px;color:#111"><h2 style="margin:0 0 12px">Welcome to Moobold.</h2><p>You'll hear from us about new releases, offers and openings. We keep it occasional, and we never share your details.</p><p style="color:#555">To stop, just reply to this email with "stop".</p><p><a href="${esc(site)}" style="color:#111">${esc(site.replace(/^https?:\/\//, ''))}</a></p></div>`,
    });
  } catch (e) {
    console.error('subscribe welcome mail failed', e && e.message);
  }
  return res.status(200).json({ ok: true });
}
