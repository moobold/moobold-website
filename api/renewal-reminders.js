// /api/renewal-reminders.js
// Runs once a day (Vercel Cron, see vercel.json). Looks at your active Paystack
// subscriptions and emails each artist a reminder 14 days and 3 days before
// their package renews, as promised in the Artist Distribution Agreement.
// You also get one summary email listing who was reminded.
//
// No database needed: Paystack already stores each subscription's next
// payment date, and we only send on the exact "14 days left" and "3 days left"
// days, so nobody is reminded twice for the same milestone.
//
// Env vars:
//   CRON_SECRET          required. Any long random string. Vercel sends it with the
//                        daily call; without it this endpoint refuses to run.
//   PAYSTACK_SECRET_KEY  required.   RESEND_API_KEY / FROM_EMAIL / OWNER_EMAIL as usual.

import { send, emailEnabled, esc_ as esc } from './_notify.js';

const REMIND_DAYS = [14, 3];
const DAY = 86400000;
const startOfDay = (d) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
const fmtDate = (d) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

async function paystack(path, key) {
  const r = await fetch(`https://api.paystack.co${path}`, { headers: { Authorization: `Bearer ${key}` } });
  const j = await r.json();
  if (!r.ok || !j.status) throw new Error(`Paystack ${path}: ${j.message || r.status}`);
  return j;
}

async function allSubscriptions(key) {
  const out = [];
  for (let page = 1; page <= 20; page++) {
    const j = await paystack(`/subscription?perPage=100&page=${page}`, key);
    out.push(...(j.data || []));
    if (!j.data || j.data.length < 100) break;
  }
  return out;
}

export default async function handler(req, res) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return res.status(500).json({ ok: false, message: 'CRON_SECRET is not set' });
  if (req.headers.authorization !== `Bearer ${cronSecret}`) return res.status(401).json({ ok: false });

  const key = process.env.PAYSTACK_SECRET_KEY;
  if (!key) return res.status(500).json({ ok: false, message: 'PAYSTACK_SECRET_KEY is not set' });
  if (!emailEnabled()) return res.status(500).json({ ok: false, message: 'RESEND_API_KEY is not set' });

  const today = startOfDay(new Date());
  const reminded = [];
  const failed = [];
  try {
    const subs = await allSubscriptions(key);
    for (const sub of subs) {
      if (sub.status !== 'active' || !sub.next_payment_date || !(sub.customer && sub.customer.email)) continue;
      const next = new Date(sub.next_payment_date);
      const daysLeft = Math.round((startOfDay(next) - today) / DAY);
      if (!REMIND_DAYS.includes(daysLeft)) continue;

      const plan = (sub.plan && sub.plan.name) || 'distribution package';
      const amount = sub.plan && sub.plan.amount ? (sub.plan.amount / 100).toFixed(2) : '';
      const cur = (sub.plan && sub.plan.currency) || 'GHS';
      const name = (sub.customer.first_name || '').trim();
      let manage = '';
      try { manage = (await paystack(`/subscription/${encodeURIComponent(sub.subscription_code)}/manage/link`, key)).data.link || ''; } catch { /* optional */ }

      const when = fmtDate(next);
      const text =
        `Hi${name ? ' ' + name : ''},\n\nA reminder that your Moobold ${plan} renews in ${daysLeft} days, on ${when}` +
        `${amount ? ` (${cur} ${amount})` : ''}.\n\n` +
        `If you pay by card, it renews automatically. If you pay by Mobile Money, you may be asked to approve the payment, so please keep your phone nearby.\n` +
        `${manage ? `\nUpdate your payment details or cancel here: ${manage}\n` : ''}` +
        `\nWant to change or cancel? Reply to this email or message us on WhatsApp: https://wa.me/233555984307 (or Instagram: https://ig.me/m/moobold).\n\n— Moobold`;
      const html =
        `<div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;color:#000000">` +
        `<h2 style="margin:0 0 8px">Your package renews in ${daysLeft} days</h2>` +
        `<p>Hi${name ? ' ' + esc(name) : ''}, a reminder that your <strong>Moobold ${esc(plan)}</strong> renews on <strong>${esc(when)}</strong>${amount ? ` (${esc(cur)} ${esc(amount)})` : ''}.</p>` +
        `<p>If you pay by card, it renews automatically. If you pay by Mobile Money, you may be asked to approve the payment, so please keep your phone nearby.</p>` +
        (manage ? `<p><a href="${esc(manage)}" style="background:#000000;color:#ffffff;padding:12px 22px;text-decoration:none;font-weight:bold;display:inline-block">Update payment details or cancel</a></p>` : '') +
        `<p>Questions? Reply to this email, <a href="https://wa.me/233555984307">message us on WhatsApp</a> or <a href="https://ig.me/m/moobold">Instagram</a>.</p>` +
        `<p style="color:#595959">— Moobold</p></div>`;
      try {
        await send({ to: sub.customer.email, subject: `Your Moobold ${plan} renews in ${daysLeft} days`, html, text });
        reminded.push(`${sub.customer.email} — ${plan} — renews ${when} (${daysLeft} days)`);
      } catch (err) {
        console.error('[reminders] failed for', sub.customer.email, err);
        failed.push(sub.customer.email);
      }
    }
    if (reminded.length || failed.length) {
      const owner = process.env.OWNER_EMAIL || 'mooboldHQ@gmail.com';
      const summary = `Renewal reminders sent today (${new Date().toISOString().slice(0, 10)}):\n\n${reminded.join('\n') || '(none)'}${failed.length ? `\n\nFAILED:\n${failed.join('\n')}` : ''}`;
      await send({ to: owner, subject: `Renewal reminders: ${reminded.length} sent`, html: `<pre style="font-family:Arial,sans-serif;white-space:pre-wrap">${esc(summary)}</pre>`, text: summary }).catch((e) => console.error('[reminders] summary failed', e));
    }
    console.log(`[reminders] checked=${subs.length} sent=${reminded.length} failed=${failed.length}`);
    return res.status(200).json({ ok: true, checked: subs.length, sent: reminded.length, failed: failed.length });
  } catch (err) {
    console.error('[reminders] error:', err);
    return res.status(500).json({ ok: false, message: 'Reminder run failed' });
  }
}
