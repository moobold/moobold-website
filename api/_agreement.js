// /api/_agreement.js
// Stateless signed tokens for the artist agreement link. The token carries the
// artist's registration details and an HMAC signature, so no database is needed
// and the details can't be altered by the person holding the link.
//
// Env: AGREEMENT_SECRET (any long random string). Falls back to PAYSTACK_SECRET_KEY.

import crypto from 'crypto';

const secret = () => process.env.AGREEMENT_SECRET || process.env.PAYSTACK_SECRET_KEY || '';
const b64 = (buf) => Buffer.from(buf).toString('base64url');

export function signToken(payload) {
  const s = secret();
  if (!s) throw new Error('No AGREEMENT_SECRET / PAYSTACK_SECRET_KEY configured');
  const body = b64(JSON.stringify(payload));
  const sig = b64(crypto.createHmac('sha256', s).update(body).digest());
  return `${body}.${sig}`;
}

export function verifyToken(token) {
  const s = secret();
  if (!s || typeof token !== 'string' || token.length > 4000) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expected = b64(crypto.createHmac('sha256', s).update(body).digest());
  const a = Buffer.from(sig);
  const e = Buffer.from(expected);
  if (a.length !== e.length || !crypto.timingSafeEqual(a, e)) return null;
  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

export const clean = (v, max = 120) =>
  String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
