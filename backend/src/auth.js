import jwt from 'jsonwebtoken';
export const sign = (u) => jwt.sign(u, process.env.JWT_SECRET, { expiresIn: '7d' });
export function requireAuth(req, res, next) {
  try { req.user = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), process.env.JWT_SECRET); next(); }
  catch { res.status(401).json({ error: 'Please sign in with Google.' }); }
}
export const requireAdmin = (req, res, next) =>
  req.user?.admin ? next() : res.status(403).json({ error: 'Owner access only.' });
