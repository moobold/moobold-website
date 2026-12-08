// /api/register.js  (POST)
// Called after a successful payment. The artist submits their legal name, stage
// name (and second artist on Pro). We re-check the payment with Paystack, then
// create their personal agreement link and email it to them.
//
// Body: { reference, fullName, stageName, secondArtist? }

import { signToken, clean } from './_agreement.js';
import { send, emailEnabled, describePayment, siteUrl, esc_ as esc } from './_notify.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, message: 'Method not allowed' });
  }
  const secretKey = process.env.PAYSTACK_SECRET_KEY;
  if (!secretKey) return res.status(500).json({ ok: false, message: 'Server not configured' });

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  body = body || {};
  const reference = clean(body.reference, 100);
  const fullName = clean(body.fullName);
  const stageName = clean(body.stageName);
  const secondArtist = clean(body.secondArtist);
  if (!reference || fullName.length < 2 || stageName.length < 1) {
    return res.status(400).json({ ok: false, message: 'Please enter your full name and your artist name.' });
  }

  try {
    const r = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${secretKey}` },
    });
    const data = await r.json();
    if (!r.ok || !data.status || data.data.status !== 'success') {
      return res.status(402).json({ ok: false, message: 'We could not confirm a successful payment for this reference.' });
    }
    const p = describePayment(data.data);
    const payload = {
      ref: p.reference,
      email: p.email,
      phone: p.phone,
      pkg: p.pkg,
      amount: p.amount,
      currency: p.currency,
      paidAt: p.paidAt,
      fullName,
      stageName,
      secondArtist: p.pkg === 'Pro' ? secondArtist : '',
      registeredAt: new Date().toISOString(),
    };
    const token = signToken(payload);
    const link = `${siteUrl()}/agreement.html?t=${token}`;

    let emailed = false;
    if (emailEnabled()) {
      const owner = process.env.OWNER_EMAIL || 'mooboldHQ@gmail.com';
      const btn = (href, label, bg, fg, border) =>
        `<a href="${esc(href)}" style="display:inline-block;margin:0 8px 8px 0;padding:12px 22px;font-weight:bold;text-decoration:none;background:${bg};color:${fg};border:2px solid ${border}">${label}</a>`;
      const html =
        `<div style="font-family:Arial,sans-serif;max-width:540px;margin:0 auto;color:#000000">` +
        `<h2 style="margin:0 0 8px">Your Moobold distribution agreement</h2>` +
        `<p>Hi ${esc(fullName)}, you're registered for <strong>Moobold ${esc(p.pkg)}</strong> as <strong>${esc(stageName)}</strong>.</p>` +
        `<p>Please read your Artist Distribution Agreement and tell us whether you agree to its terms. Nothing is signed until you click <em>I agree</em> on the agreement page.</p>` +
        `<p>${btn(link + '&intent=agree', 'Review and agree', '#000000', '#ffffff', '#000000')}${btn(link + '&intent=decline', 'Review and decline', '#ffffff', '#000000', '#000000')}</p>` +
        `<p style="font-size:13px;color:#595959">Payment reference: ${esc(p.reference)}. Questions? Reply to this email or message us on <a href="https://wa.me/233555984307">WhatsApp</a>.</p>` +
        `<p style="color:#595959">— Moobold</p></div>`;
      const text =
        `Hi ${fullName},\n\nYou're registered for Moobold ${p.pkg} as ${stageName}.\n\n` +
        `Please read your Artist Distribution Agreement and agree or decline here:\n${link}\n\n` +
        `Nothing is signed until you click "I agree" on that page.\nPayment reference: ${p.reference}\n\n— Moobold`;
      const results = await Promise.allSettled([
        send({ to: p.email, subject: 'Your Moobold distribution agreement — please review', html, text }),
        send({
          to: owner,
          subject: `New artist registered: ${stageName} (${p.pkg})`,
          html: `<pre style="font-family:Arial,sans-serif">${esc(`New registration\n\nName: ${fullName}\nStage name: ${stageName}\n${payload.secondArtist ? 'Second artist: ' + payload.secondArtist + '\n' : ''}Package: ${p.pkg}\nEmail: ${p.email}\nPhone: ${p.phone || '-'}\nReference: ${p.reference}\n\nAgreement link (awaiting response):\n${link}`)}</pre>`,
          text: `New registration: ${fullName} (${stageName}), ${p.pkg}, ${p.email}, ${p.phone || '-'}, ref ${p.reference}\n${link}`,
        }),
      ]);
      emailed = results[0].status === 'fulfilled';
      results.forEach((x) => x.status === 'rejected' && console.error('[register] email failed:', x.reason));
    }
    console.log(`[register] ref=${p.reference} pkg=${p.pkg} stage=${stageName} emailed=${emailed}`);
    return res.status(200).json({ ok: true, agreementUrl: link, emailed, email: p.email });
  } catch (err) {
    console.error('Register error:', err);
    return res.status(500).json({ ok: false, message: 'Something went wrong. Please try again.' });
  }
}
