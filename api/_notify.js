// /api/_notify.js
// Shared helper that sends the payment receipt (to the customer) and a
// "new payment" alert (to Moobold) by email through Resend (resend.com).
// Files starting with "_" are not exposed as API routes on Vercel.
//
// Env vars (Vercel -> Project -> Settings -> Environment Variables):
//   RESEND_API_KEY  required to send anything; if missing, sending is skipped
//   FROM_EMAIL      e.g.  Moobold <hello@moobold.com>  (domain must be verified in Resend)
//   OWNER_EMAIL     where new-payment alerts go (default: mooboldHQ@gmail.com)

const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const esc_ = esc;
export const emailEnabled = () => Boolean(process.env.RESEND_API_KEY);

export async function send({ to, subject, html, text, replyTo }) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: process.env.FROM_EMAIL || 'Moobold <onboarding@resend.dev>',
      to: [to],
      subject,
      html,
      text,
      ...(replyTo ? { reply_to: replyTo } : {}),
    }),
  });
  if (!res.ok) {
    throw new Error(`Resend ${res.status}: ${await res.text()}`);
  }
}

export const siteUrl = () => (process.env.SITE_URL || 'https://moobold.com').replace(/\/$/, '');
const registerUrl = (ref) => `${siteUrl()}/?register=${encodeURIComponent(ref)}#distribution`;

export function describePayment(tx) {
  const fields = (tx.metadata && tx.metadata.custom_fields) || [];
  const pkg = (fields.find((f) => f.variable_name === 'package') || {}).value || (tx.plan && tx.plan.name) || 'Distribution package';
  const phone = (tx.metadata && tx.metadata.phone) || (fields.find((f) => f.variable_name === 'phone') || {}).value || '';
  const md = tx.metadata || {};
  const production = md.type === 'production' || md.type === 'campaign' || md.type === 'artist';
  const campaign = md.type === 'campaign';
  const artist = md.type === 'artist';
  return {
    kind: production ? (artist ? 'artist' : campaign ? 'campaign' : 'production') : 'distribution',
    budget: production ? Number(md.budget) || 0 : 0,
    balance: production ? Number(md.balance) || 0 : 0,
    clientName: production ? String(md.client_name || '') : '',
    agreedAt: production ? String(md.agreed_at || '') : '',
    agreementVersion: production ? String(md.agreement_version || '') : '',
    pkg: artist ? 'Artist development deposit' : campaign ? 'Campaign deposit' : production ? 'Production deposit' : pkg,
    phone,
    amount: (tx.amount / 100).toFixed(2),
    currency: tx.currency || 'GHS',
    reference: tx.reference,
    channel: tx.channel,
    email: tx.customer && tx.customer.email,
    paidAt: tx.paid_at || tx.paidAt || new Date().toISOString(),
  };
}

export async function sendPaymentEmails(tx) {
  if (!emailEnabled()) {
    console.log('[notify] RESEND_API_KEY not set — skipping emails');
    return;
  }
  const p = describePayment(tx);
  const owner = process.env.OWNER_EMAIL || 'mooboldHQ@gmail.com';
  const results = [];

  if (p.kind === 'production' || p.kind === 'campaign' || p.kind === 'artist') {
    const camp = p.kind === 'campaign';
    const art = p.kind === 'artist';
    const noun = art ? 'artist development programme' : camp ? 'campaign' : 'project';
    const agrName = art ? 'Artist Development Agreement' : camp ? 'PR & Marketing Campaign Agreement' : 'Production Services Agreement';
    const nextWhat = art ? 'to agree your goals, plan and start date.' : camp ? 'to agree the campaign goals, deliverables and dates.' : 'to agree the brief, deliverables and dates.';
    const fmt = (n) => Number(n).toFixed(2);
    const lines =
      `Deposit paid: ${p.currency} ${p.amount}\n${art ? 'Programme budget (Moobold fee)' : camp ? 'Campaign budget (Moobold fee)' : 'Project budget'}: ${p.currency} ${fmt(p.budget)}\n` +
      `Balance due ${art ? 'halfway through the programme' : camp ? 'before campaign launch' : 'before final delivery'}: ${p.currency} ${fmt(p.balance)}\nReference: ${p.reference}`;
    const agreed = `${agrName} (version ${p.agreementVersion || '-'}) accepted by ${p.clientName || '-'} on ${p.agreedAt || '-'}.`;
    if (p.email) {
      const text =
        `Hi${p.clientName ? ' ' + p.clientName : ''},\n\nThanks for starting a ${noun} with Moobold. We've received your deposit.\n\n${lines}\n\n${agreed}\n\n` +
        `Next: we'll contact you${p.phone ? ' on ' + p.phone : ''} on WhatsApp ${nextWhat}\n` +
        `Questions? Reply to this email or message us on WhatsApp: https://wa.me/233555984307\n\n— Moobold`;
      const html =
        `<div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;color:#000000">` +
        `<h2 style="margin:0 0 8px">Deposit received</h2>` +
        `<p>Thanks for starting a ${noun} with <strong>Moobold</strong>. We've received your deposit.</p>` +
        `<pre style="font-family:Arial,sans-serif;font-size:14px;white-space:pre-wrap">${esc(lines)}</pre>` +
        `<p style="font-size:13px;color:#595959">${esc(agreed)}</p>` +
        `<p><strong>Next:</strong> we'll contact you${p.phone ? ' on ' + esc(p.phone) : ''} on WhatsApp ${nextWhat}</p>` +
        `<p>Questions? Reply to this email or <a href="https://wa.me/233555984307">message us on WhatsApp</a>.</p>` +
        `<p style="color:#595959">— Moobold</p></div>`;
      results.push(send({ to: p.email, subject: `Your Moobold ${art ? 'artist development' : noun} deposit receipt`, html, text }));
    }
    const ownerText = `New ${art ? 'ARTIST DEVELOPMENT' : camp ? 'CAMPAIGN' : 'PRODUCTION'} deposit\n\nClient: ${p.clientName || '-'}\nEmail: ${p.email}\nPhone: ${p.phone || '-'}\nChannel: ${p.channel}\n${lines}\n\n${agreed}`;
    results.push(send({ to: owner, subject: `New ${art ? 'artist development' : camp ? 'campaign' : 'production'} deposit: ${p.currency} ${p.amount} (budget ${fmt(p.budget)})`, html: `<pre style="font-family:Arial,sans-serif;white-space:pre-wrap">${esc(ownerText)}</pre>`, text: ownerText, replyTo: p.email }));
    const settledP = await Promise.allSettled(results);
    settledP.forEach((r) => r.status === 'rejected' && console.error('[notify] email failed:', r.reason));
    return;
  }

  if (p.email) {
    const text =
      `Hi,\n\nThanks for subscribing to Moobold ${p.pkg}. We've received your payment.\n\n` +
      `Package: ${p.pkg}\nAmount: ${p.currency} ${p.amount}\nReference: ${p.reference}\n\n` +
      `Next step: complete your registration so we can send you your distribution agreement to accept: ${registerUrl(p.reference)}\n` +
      `Questions? Reply to this email or message us on WhatsApp: https://wa.me/233555984307\n\n— Moobold`;
    const html =
      `<div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;color:#000000">` +
      `<h2 style="margin:0 0 8px">Payment received</h2>` +
      `<p>Thanks for subscribing to <strong>Moobold ${esc(p.pkg)}</strong>. We've received your payment.</p>` +
      `<table style="border-collapse:collapse;margin:16px 0;font-size:14px">` +
      `<tr><td style="padding:4px 16px 4px 0;color:#595959">Package</td><td>${esc(p.pkg)}</td></tr>` +
      `<tr><td style="padding:4px 16px 4px 0;color:#595959">Amount</td><td>${esc(p.currency)} ${esc(p.amount)}</td></tr>` +
      `<tr><td style="padding:4px 16px 4px 0;color:#595959">Reference</td><td>${esc(p.reference)}</td></tr></table>` +
      `<p><strong>Next step:</strong> complete your registration so we can send you your distribution agreement to accept.</p>` +
      `<p><a href="${esc(registerUrl(p.reference))}" style="background:#000000;color:#ffffff;padding:12px 22px;text-decoration:none;font-weight:bold;display:inline-block">Register and get my agreement</a></p>` +
      `<p>Questions? Reply to this email or <a href="https://wa.me/233555984307">message us on WhatsApp</a>.</p>` +
      `<p style="color:#595959">— Moobold</p></div>`;
    results.push(send({ to: p.email, subject: `Your Moobold ${p.pkg} receipt`, html, text }));
  }

  const ownerText =
    `New Moobold payment\n\nPackage: ${p.pkg}\nAmount: ${p.currency} ${p.amount}\nChannel: ${p.channel}\n` +
    `Customer email: ${p.email}\nCustomer phone: ${p.phone || '-'}\nReference: ${p.reference}`;
  results.push(
    send({
      to: owner,
      subject: `New payment: ${p.pkg} — ${p.currency} ${p.amount}`,
      html: `<pre style="font-family:Arial,sans-serif">${esc(ownerText)}</pre>`,
      text: ownerText,
    })
  );

  const settled = await Promise.allSettled(results);
  settled.forEach((r) => r.status === 'rejected' && console.error('[notify] email failed:', r.reason));
}
