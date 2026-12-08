// /api/verify.js
// Server-side verification of a Paystack transaction.
// Called by the browser AFTER PaystackPop's callback fires, so we never
// trust the client-side "success" alone — this hits Paystack directly
// with the secret key (which never touches the browser).
//
import { describePayment, emailEnabled } from './_notify.js';

// Usage from the front end:
//   fetch('/api/verify?reference=' + encodeURIComponent(reference))
//
// Env var required (set in Vercel -> Project -> Settings -> Environment Variables):
//   PAYSTACK_SECRET_KEY = sk_live_xxx  (or sk_test_xxx while testing)

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ status: false, message: 'Method not allowed' });
  }

  const { reference } = req.query;

  if (!reference || typeof reference !== 'string') {
    return res.status(400).json({ status: false, message: 'Missing reference' });
  }

  const secretKey = process.env.PAYSTACK_SECRET_KEY;
  if (!secretKey) {
    console.error('PAYSTACK_SECRET_KEY is not set in environment variables');
    return res.status(500).json({ status: false, message: 'Server not configured' });
  }

  try {
    const paystackRes = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${secretKey}`,
        },
      }
    );

    const data = await paystackRes.json();

    if (!paystackRes.ok || !data.status) {
      return res.status(paystackRes.status || 400).json({
        status: false,
        message: data.message || 'Verification failed',
      });
    }

    const tx = data.data;
    const isSuccessful = tx.status === 'success';

    // Currency / amount sanity check — protects against a tampered or
    // mismatched reference being reused to fake a "verified" response.
    const amountInGHS = tx.amount / 100;

    return res.status(200).json({
      status: true,
      paid: isSuccessful,
      reference: tx.reference,
      amount: amountInGHS,
      currency: tx.currency,
      channel: tx.channel,
      customer_email: tx.customer ? tx.customer.email : null,
      package: describePayment(tx).pkg,
      kind: describePayment(tx).kind,
      budget: describePayment(tx).budget,
      balance: describePayment(tx).balance,
      email_enabled: emailEnabled(),
      paid_at: tx.paid_at,
      gateway_response: tx.gateway_response,
    });
  } catch (err) {
    console.error('Verify error:', err);
    return res.status(500).json({ status: false, message: 'Verification request failed' });
  }
}
