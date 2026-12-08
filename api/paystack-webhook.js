// /api/paystack-webhook.js
//
// Receives Paystack's server-to-server webhook events. This is the source of
// truth for "did this payment actually succeed" — it comes directly from
// Paystack's servers, so it can't be faked by someone tinkering with the
// browser like a client-side "success" callback can.
//
// Setup (one-time):
//   1. Deploy this project to Vercel with PAYSTACK_SECRET_KEY set (see README).
//   2. In your Paystack Dashboard -> Settings -> API Keys & Webhooks,
//      set the Webhook URL to:
//        https://moobold.com/api/paystack-webhook
//   3. Paystack will send a test ping — check Vercel's function logs
//      (Project -> Deployments -> your deployment -> Functions) to confirm
//      it arrived and the signature matched.
//
// IMPORTANT: this handler reads the RAW request body before any JSON
// parsing happens, because Paystack's signature is computed over the exact
// raw bytes they sent. Parsing first and re-stringifying can silently break
// signature verification.

import crypto from 'crypto';
import { sendPaymentEmails } from './_notify.js';

function getRawBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).send('Method not allowed');
  }

  const secretKey = process.env.PAYSTACK_SECRET_KEY;
  if (!secretKey) {
    console.error('PAYSTACK_SECRET_KEY is not set in environment variables');
    // Still return 200 so Paystack doesn't hammer retries over a config
    // problem only you can fix — but nothing was processed.
    return res.status(200).send('ignored: server not configured');
  }

  let rawBody;
  try {
    rawBody = await getRawBody(req);
  } catch (err) {
    console.error('Failed to read webhook body:', err);
    return res.status(400).send('Bad request');
  }

  const signature = req.headers['x-paystack-signature'];
  const expectedSignature = crypto
    .createHmac('sha512', secretKey)
    .update(rawBody)
    .digest('hex');

  if (!signature || signature !== expectedSignature) {
    console.warn('Webhook signature mismatch — rejecting.');
    return res.status(401).send('Invalid signature');
  }

  let event;
  try {
    event = JSON.parse(rawBody);
  } catch (err) {
    console.error('Webhook body was not valid JSON:', err);
    return res.status(400).send('Bad request');
  }

  // Always acknowledge quickly once verified — do slow work (emails, etc.)
  // without making Paystack wait/retry on it.
  res.status(200).send('ok');

  try {
    if (event.event === 'charge.success') {
      const tx = event.data;
      const amountGHS = tx.amount / 100;

      console.log(
        `[paystack] charge.success — ref=${tx.reference} amount=₵${amountGHS} ` +
          `currency=${tx.currency} channel=${tx.channel} email=${tx.customer?.email}`
      );

      // Email the customer a receipt and alert Moobold (needs RESEND_API_KEY — see README).
      await sendPaymentEmails(tx);

      // ---------------------------------------------------------------
      // OPTIONAL: notify yourself instantly. Uncomment and configure ONE
      // of the options below (or wire up your own — e.g. email via
      // Resend/SendGrid, a Slack webhook, Google Sheets, etc).
      // ---------------------------------------------------------------

      // Option A — WhatsApp notification via CallMeBot (free, simple):
      //   1. Save +34 644 59 71 07 to your phone contacts.
      //   2. WhatsApp it: "I allow callmebot to send me messages"
      //   3. You'll receive an apikey — set it as CALLMEBOT_APIKEY in Vercel.
      //
      // const phone = '233555984307'; // your WhatsApp number, no + or leading 0
      // const apikey = process.env.CALLMEBOT_APIKEY;
      // const text = encodeURIComponent(
      //   `New Moobold payment: GHS ${amountGHS} (${tx.channel}) — ref ${tx.reference}`
      // );
      // await fetch(
      //   `https://api.callmebot.com/whatsapp.php?phone=${phone}&text=${text}&apikey=${apikey}`
      // );

      // Option B — log to a Google Sheet, database, or CRM of your choice
      // by calling its API here with `tx`.
    } else {
      // Other events (e.g. subscription.create, invoice.payment_failed)
      // land here too if you're using Paystack Plans. Log them so you can
      // see what's arriving, then branch on event.event as needed.
      console.log(`[paystack] received event: ${event.event}`);
    }
  } catch (err) {
    // Never let a downstream notification failure show up as a webhook
    // failure to Paystack — we've already responded 200 above.
    console.error('Post-verification handling error:', err);
  }
}
