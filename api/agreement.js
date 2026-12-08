// /api/agreement.js  (GET ?t=<token>)
// Returns the registration details behind an agreement link so the
// agreement page can fill them in. Invalid or tampered tokens are rejected.

import { verifyToken } from './_agreement.js';

export default function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ ok: false });
  }
  const d = verifyToken(req.query.t);
  if (!d) return res.status(400).json({ ok: false, message: 'This agreement link is not valid.' });
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({
    ok: true,
    data: {
      artistName: d.fullName, stageName: d.stageName, secondArtist: d.secondArtist,
      email: d.email, phone: d.phone, pkg: d.pkg, reference: d.ref, date: d.registeredAt,
    },
  });
}
