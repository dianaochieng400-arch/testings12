// Storage department: choose where uploaded videos go (Firebase, Yandex Object Storage or Alibaba Cloud OSS) and save the keys.
// Secret keys are encrypted before they are stored and are never sent back to the browser.
const L = require('../core');
const admin = require('firebase-admin');
const { presignPut } = require('../storage');
const BUCKET = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/, ENDPOINT = /^[a-z0-9.-]+\.aliyuncs\.com$/, HTTPS = /^https:\/\/[^\s]+$/;
const clip = (s, n) => String(s || '').trim().slice(0, n);
module.exports = async (req, res) => {
  if (L.initError) return res.status(500).json({ error: L.initError });
  if (!L.originOk(req)) return res.status(403).json({ error: 'This address is not allowed to use the service.' });
  if (req.method !== 'POST') return res.status(200).send('Storage admin API is live. It accepts POST requests only.');
  try {
    const u = await admin.auth().verifyIdToken((req.headers.authorization || '').replace('Bearer ', ''), true);
    let ok = u.uid === L.SUPER;
    if (!ok) { const d = (await L.db.collection('admins').doc(u.uid).get()).data() || {}; ok = (d.depts || []).includes('storage'); }
    if (!ok) return res.status(403).json({ error: 'Not allowed.' });
    const b = req.body || {}, cfgRef = L.db.collection('config');
    const pub = (await cfgRef.doc('storage').get()).data() || {}, keys = (await cfgRef.doc('storageKeys').get()).data() || {};
    const view = () => ({
      provider: pub.provider || 'firebase', maxMB: +pub.maxMB || 200, advertMaxSec: +pub.advertMaxSec || 30, postMaxSec: +pub.postMaxSec || 0,
      yandex: { keyId: (keys.yandex || {}).keyId || '', bucket: (keys.yandex || {}).bucket || '', publicBase: (keys.yandex || {}).publicBase || '', hasSecret: !!(keys.yandex || {}).secretEnc },
      alibaba: { keyId: (keys.alibaba || {}).keyId || '', bucket: (keys.alibaba || {}).bucket || '', endpoint: (keys.alibaba || {}).endpoint || '', publicBase: (keys.alibaba || {}).publicBase || '', hasSecret: !!(keys.alibaba || {}).secretEnc },
    });
    if (b.action === 'get') return res.json(view());
    if (b.action === 'save') {
      const provider = ['firebase', 'yandex', 'alibaba'].includes(b.provider) ? b.provider : 'firebase', y = b.yandex || {}, a = b.alibaba || {}, ky = keys.yandex || {}, ka = keys.alibaba || {};
      const ny = { keyId: clip(y.keyId, 80), bucket: clip(y.bucket, 63), publicBase: clip(y.publicBase, 200), secretEnc: y.secret ? L.encrypt(clip(y.secret, 200)) : ky.secretEnc };
      const na = { keyId: clip(a.keyId, 80), bucket: clip(a.bucket, 63), endpoint: clip(a.endpoint, 100), publicBase: clip(a.publicBase, 200), secretEnc: a.secret ? L.encrypt(clip(a.secret, 200)) : ka.secretEnc };
      if (ny.bucket && !BUCKET.test(ny.bucket)) return res.status(400).json({ error: 'The Yandex bucket name is not valid.' });
      if (na.bucket && !BUCKET.test(na.bucket)) return res.status(400).json({ error: 'The Alibaba bucket name is not valid.' });
      if (na.endpoint && !ENDPOINT.test(na.endpoint)) return res.status(400).json({ error: 'The Alibaba endpoint must look like oss-cn-hangzhou.aliyuncs.com.' });
      for (const x of [ny, na]) if (x.publicBase && !HTTPS.test(x.publicBase)) return res.status(400).json({ error: 'The public address must start with https://' });
      if (provider === 'yandex' && !(ny.keyId && ny.bucket && ny.secretEnc)) return res.status(400).json({ error: 'Yandex needs the access key ID, the secret key and the bucket name.' });
      if (provider === 'alibaba' && !(na.keyId && na.bucket && na.endpoint && na.secretEnc)) return res.status(400).json({ error: 'Alibaba needs the access key ID, the secret key, the bucket name and the endpoint.' });
      const lim = { maxMB: Math.min(2000, Math.max(5, +b.maxMB || 200)), advertMaxSec: Math.min(600, Math.max(5, +b.advertMaxSec || 30)), postMaxSec: Math.min(3600, Math.max(0, +b.postMaxSec || 0)) };
      Object.assign(pub, { provider, ...lim, at: Date.now() });
      await cfgRef.doc('storage').set({ provider, ...lim, at: Date.now() });
      await cfgRef.doc('storageKeys').set({ yandex: ny, alibaba: na, at: Date.now() });
      Object.assign(keys, { yandex: ny, alibaba: na });
      await L.storageConfig(true);
      return res.json({ ok: true, ...view() });
    }
    if (b.action === 'test') {
      const cfg = await L.storageConfig(true), prov = ['yandex', 'alibaba'].includes(b.provider) ? b.provider : cfg.provider;
      if (prov === 'firebase') return res.json({ ok: true, message: 'Firebase Storage is selected. Nothing to test here.' });
      const c = cfg[prov];
      if (!c || !c.keyId || !c.secret || !c.bucket || (prov === 'alibaba' && !c.endpoint)) return res.json({ ok: false, message: 'Save the keys first, then test.' });
      const key = 'healthcheck/ping-' + Date.now() + '.txt', p = presignPut(prov, c, key, 'text/plain', 2);
      const put = await fetch(p.url, { method: 'PUT', headers: p.headers, body: 'ok' }).catch(e => ({ status: 0, err: e.message }));
      if (!put.status || put.status >= 300) return res.json({ ok: false, message: 'The storage service answered ' + (put.status || put.err) + (put.status === 403 ? ' (the keys are wrong, or they may not write to this bucket).' : put.status === 404 ? ' (the bucket was not found).' : '.') });
      const get = await fetch(p.publicUrl).catch(() => ({ status: 0 }));
      return res.json({ ok: true, message: 'Writing works.' + (get.status === 200 ? ' The file can be read publicly.' : ' But the file cannot be read publicly yet (status ' + (get.status || 'no answer') + '). Make the bucket public for reading, or videos will not play.') });
    }
    res.status(400).json({ error: 'Unknown action.' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error. Try again.' });
  }
};
