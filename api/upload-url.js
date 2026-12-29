// Gives a signed address so the browser can upload a video straight to the storage the admin chose.
const L = require('../lib/core');
const admin = require('firebase-admin');
const { presignPut } = require('../lib/storage');
const EXT = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'video/x-matroska': 'mkv', 'video/ogg': 'ogv' };
module.exports = async (req, res) => {
  if (L.initError) return res.status(500).json({ error: L.initError });
  if (!L.originOk(req)) return res.status(403).json({ error: 'This address is not allowed to use the service.' });
  if (req.method !== 'POST') return res.status(200).send('Upload API is live. It accepts POST requests only.');
  try {
    const u = await admin.auth().verifyIdToken((req.headers.authorization || '').replace('Bearer ', ''), true);
    if ((await L.db.collection('blocked').doc(u.uid).get()).exists) return res.status(403).json({ error: 'This account has been blocked.' });
    const cfg = await L.storageConfig(), b = req.body || {}, ct = String(b.contentType || '').split(';')[0].toLowerCase(), size = Math.floor(+b.size || 0);
    if (cfg.provider === 'firebase') return res.json({ provider: 'firebase' });
    if (!EXT[ct]) return res.status(400).json({ error: 'This video format is not supported. Use MP4 or WebM.' });
    if (size < 1 || size > cfg.maxMB * 1048576) return res.status(400).json({ error: 'Videos can be up to ' + cfg.maxMB + ' MB.' });
    const c = cfg[cfg.provider];
    if (!c || !c.keyId || !c.secret || !c.bucket || (cfg.provider === 'alibaba' && !c.endpoint)) return res.status(503).json({ error: 'The storage service is not set up yet.' });
    const key = 'videos/' + u.uid + '/' + Date.now() + '-' + require('crypto').randomBytes(6).toString('hex') + '.' + EXT[ct];
    const p = presignPut(cfg.provider, c, key, ct, size);
    res.json({ provider: cfg.provider, method: 'PUT', url: p.url, headers: p.headers, publicUrl: p.publicUrl });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error. Try again.' });
  }
};
