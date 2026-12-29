// Tells the page which country the visitor is in, from the connection itself (Vercel adds this header). Nothing is stored.
module.exports = (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const c = String(req.headers['x-vercel-ip-country'] || '').toUpperCase();
  res.json({ country: /^[A-Z]{2}$/.test(c) ? c : null });
};
