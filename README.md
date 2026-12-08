# Moobold — Site + Payments

Static site (`index.html`) with Vercel serverless functions (`/api`) for
Paystack subscription payments. No framework or build step — deploy this
folder as-is.

## What's in here

- `index.html` — the site, including the Distribution package subscriptions.
- `api/verify.js` — server-side payment verification, called by the page
  right after a customer pays.
- `api/paystack-webhook.js` — receives Paystack's own webhook events and
  checks their signature.
- `agreement.html` — the page where an artist reads their agreement and clicks agree or decline.
- `api/register.js`, `api/agreement.js`, `api/agreement-response.js`, `api/_agreement.js` — the register → agreement → agree/decline flow (see "Artist agreement flow" below).
- `agreements/` — printable, fillable PDFs: artist distribution agreement and production services agreement.
- `api/_notify.js` — sends the customer's receipt email and a new-payment
  alert to you (uses Resend; skipped if not configured).
- `terms.html`, `privacy.html` — legal pages linked from the footer.
- `img/` — all site images (including `og-image.png`, the link-preview card).
- `api/check-plans.js` — one-time self-check that your two subscription
  plans are set up in GHS at the right amounts. Delete it once you've
  confirmed they look right.
- `package.json` — minimal; no dependencies to install.

## 1. Deploy to Vercel

1. https://vercel.com/new → import this folder.
2. Vercel detects the `api/` folder automatically.

## 2. Environment variable

In Vercel → Project → Settings → Environment Variables:

| Name | Value |
|---|---|
| `PAYSTACK_SECRET_KEY` | your Paystack secret key (`sk_test_...` while testing, `sk_live_...` once live) |

Optional, for payment emails (create a free account at resend.com and verify moobold.com):

| Name | Value |
|---|---|
| `RESEND_API_KEY` | your Resend API key |
| `FROM_EMAIL` | `Moobold <hello@moobold.com>` |
| `OWNER_EMAIL` | where new-payment alerts go (default `mooboldHQ@gmail.com`) |

Without `RESEND_API_KEY` payments still work; no emails are sent.

Redeploy after adding them — Vercel doesn't apply new variables to an
already-built deployment. The secret key must only ever live here, never
in `index.html`.

## 3. Register the webhook with Paystack

Paystack Dashboard → Settings → API Keys & Webhooks:

```
https://moobold.com/api/paystack-webhook
```

(Use whichever domain the site is actually served from.)

## 4. Check your subscription plans

After deploying, open `/api/check-plans` once. It confirms both plan
codes are GHS, ¢200 / ¢350, billed yearly.

## 5. Test before going live

Run a full payment with your Paystack **test** keys first, confirm the
page shows "Payment verified", then switch the secret key in Vercel and
the public key in `index.html` to live.

## Open item

Two different Paystack public keys have appeared in earlier versions of
`index.html` (they differed by one character, `...e9031a66fb` vs
`...e9831a66fb`). Confirm the one in the `PAYSTACK_PUBLIC_KEY` constant
matches your Paystack dashboard exactly, or every payment attempt will fail.

## Artist agreement flow

1. The artist pays (Paystack). The confirmation box asks them to register their
   full legal name and artist name (plus the second artist on Pro). The receipt
   email has the same "register" link (`/?register=<reference>`).
2. `/api/register` re-checks the payment with Paystack, then emails the artist a
   personal link to `agreement.html` with **Review and agree** / **Review and
   decline** buttons, and emails you the registration.
3. On `agreement.html` the artist reads the agreement (their details are filled
   in), types their full name and clicks **I agree**, or clicks **Decline**.
4. `/api/agreement-response` emails the record (name, package, reference, time,
   IP, device) to you and to the artist. **That email is your signed record**,
   so keep these emails. Nothing is stored in a database. If you later want a
   dashboard of agreements, add a database (e.g. Supabase) behind
   `api/agreement-response.js`.

Required in Vercel for this flow: `RESEND_API_KEY` (and `FROM_EMAIL`). Optional:
`AGREEMENT_SECRET` (any long random string used to sign agreement links; falls
back to `PAYSTACK_SECRET_KEY`) and `SITE_URL` (default `https://moobold.com`).
Without `RESEND_API_KEY`, agreement responses are refused rather than lost.

If you change the agreement wording, edit `tools/agreements_content.py`, run
`python3 tools/build_agreement_page.py` and `python3 tools/build_pdfs.py`
(keeps the web page and the PDFs identical).

## Production: "Start a project" flow

On the Production section, **Start a Project** opens a pop-up: email + phone →
budget → the production agreement with the fee, deposit and balance filled in
(type full name, **I agree** or **Decline**) → Paystack payment of a **50% deposit** (the balance is due before final
delivery, as the agreement says). Acceptance is recorded with the payment: the
typed name, time and agreement version are saved in the Paystack transaction
metadata and included in the receipt email to the client and the alert email to
you. If the client declines, nothing is charged and `api/production.js` emails
you. Edit the minimum budget (GHS 100) or deposit share (50%) in `index.html`
(search for `proj-budget` and `0.5`).

## Turning on emails
1. Create a free account at resend.com, add the domain `moobold.com` and add the DNS records it shows (until verified, Resend only delivers to your own address).
2. Create an API key in Resend.
3. In Vercel → Project → Settings → Environment Variables add:
   - `RESEND_API_KEY` (required)
   - `FROM_EMAIL` e.g. `Moobold <hello@moobold.com>`
   - `OWNER_EMAIL` (optional, default mooboldHQ@gmail.com)
   - `SITE_URL` (optional, default https://moobold.com)
   - `AGREEMENT_SECRET` (optional long random string)
   - `CRON_SECRET` (required for renewal reminders, any long random string)
4. Redeploy.

## Renewal reminders
`vercel.json` runs `/api/renewal-reminders` daily at 08:00 UTC. It reads active Paystack subscriptions and emails each artist 14 days and 3 days before renewal, plus a summary to you. Needs `CRON_SECRET`, `PAYSTACK_SECRET_KEY`, `RESEND_API_KEY`.

## Contact fallback
Visitors without WhatsApp can use Instagram (ig.me/m/moobold). Instagram can't prefill text, so the enquiry is copied to the clipboard first.

## Campaign flow (PR & marketing)
"Start a Campaign" works like "Start a Project": contact details, budget (our fee), the PR & Marketing Campaign Agreement with the fee filled in, then a 50% deposit via Paystack (`metadata.type = 'campaign'`). Decline emails only you (`/api/production` with `service: 'campaign'`). Fillable PDF: `agreements/moobold-campaign-agreement.pdf` (rebuild with `python3 -I tools/build_pdfs.py`; content in `tools/agreements_content.py`).

## Artist development ("Work With Us")
Same flow as Start a Project: budget (our fee), Artist Development Agreement, 50% deposit (`metadata.type = 'artist'`), balance halfway through the programme. Non-exclusive, no commission or rights transfer unless agreed separately in writing. PDF: `agreements/moobold-artist-development-agreement.pdf`.

## WhatsApp quick message
A floating "message us" button (and the contact-section WhatsApp button / FAQ link) opens a pop-up: topic, name, optional note. WhatsApp opens with a ready-written message; Instagram fallback copies it and opens ig.me/m/moobold.

## Keeping secrets private
Never commit or upload `.env` files: set variables in Vercel -> Settings -> Environment Variables instead. `.vercelignore` stops `.env*`/dotfiles from being deployed, `.gitignore` keeps them out of Git, and `vercel.json` returns 404 for any URL containing a dotfile (e.g. `/.env`, `/.git/config`).
