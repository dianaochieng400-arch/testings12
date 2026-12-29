// One function for every admin-only action (Vercel's free plan allows at most 12 functions). Each action still checks who is calling.
const H = { 'admin-users': require('../lib/handlers/admin-users'), people: require('../lib/handlers/people'), 'storage-admin': require('../lib/handlers/storage-admin'), 'firebase-admin': require('../lib/handlers/firebase-admin'), health: require('../lib/handlers/health') };
module.exports = (req, res) => {
  const h = H[String((req.query && req.query.fn) || '')];
  if (!h) return res.status(404).json({ error: 'Not found' });
  return h(req, res);
};
