function projectCreationOrigin(req, res, next) {
  const origin = req.headers.origin;
  // Non-browser clients still pass through the existing authentication middleware.
  if (!origin) {
    if (req.headers['sec-fetch-site'] === 'cross-site') return res.status(403).json({ message:'Untrusted project creation origin.' });
    return next();
  }
  const allowed = new Set(['http://localhost:3000', 'http://127.0.0.1:3000', ...(process.env.PROJECT_CREATION_ORIGINS || process.env.FRONTEND_URL || '').split(',').map(value => value.trim()).filter(Boolean)]);
  if (!allowed.has(origin)) return res.status(403).json({ message:'Untrusted project creation origin.' });
  return next();
}
module.exports = projectCreationOrigin;
