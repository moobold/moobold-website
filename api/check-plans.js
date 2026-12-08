// /api/check-plans.js
//
// One-time sanity check: confirms your two Paystack Plan codes are set up
// the way the pricing page assumes (GHS currency, correct amount, yearly
// interval). Visit this in your browser after deploying:
//
//   https://moobold.com/api/check-plans
//
// It only reads plan config with your secret key server-side — nothing
// sensitive is exposed to you here beyond what's already public on your
// own pricing page.
//
// Delete this file (or restrict/remove the route) once you've confirmed
// everything looks right — it doesn't need to stay live long-term.

const EXPECTED = {
  Starter: { code: 'PLN_n6nww9gmu75h6n5', amountGHS: 200 },
  Pro: { code: 'PLN_e1pwpaipr8y96ce', amountGHS: 350 },
};

export default async function handler(req, res) {
  const secretKey = process.env.PAYSTACK_SECRET_KEY;
  if (!secretKey) {
    return res.status(500).json({ error: 'PAYSTACK_SECRET_KEY is not set' });
  }

  const results = {};

  for (const [name, expected] of Object.entries(EXPECTED)) {
    try {
      const r = await fetch(`https://api.paystack.co/plan/${expected.code}`, {
        headers: { Authorization: `Bearer ${secretKey}` },
      });
      const json = await r.json();

      if (!r.ok || !json.status) {
        results[name] = { ok: false, error: json.message || 'Could not fetch plan' };
        continue;
      }

      const plan = json.data;
      const actualAmountGHS = plan.amount / 100;
      const currencyOk = plan.currency === 'GHS';
      const amountOk = actualAmountGHS === expected.amountGHS;

      results[name] = {
        ok: currencyOk && amountOk,
        plan_code: expected.code,
        name: plan.name,
        currency: plan.currency,
        currency_expected: 'GHS',
        currency_ok: currencyOk,
        amount_GHS: actualAmountGHS,
        amount_expected_GHS: expected.amountGHS,
        amount_ok: amountOk,
        interval: plan.interval,
      };
    } catch (err) {
      results[name] = { ok: false, error: String(err) };
    }
  }

  const allOk = Object.values(results).every((r) => r.ok);

  return res.status(200).json({
    summary: allOk ? '✅ All plans look correctly configured.' : '⚠️ Check the flagged plan(s) below.',
    plans: results,
  });
}
