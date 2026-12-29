const admin = require('firebase-admin');
const crypto = require('crypto');
// Service account: from the Vercel variable FIREBASE_SERVICE_ACCOUNT, or from a file named api/service-account.json.
// If it is missing or wrong, we do not crash: every API answers with a clear message (see L.initError).
function loadAccount() {
  let raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (raw) {
    raw = raw.trim();
    let sa;
    try { sa = JSON.parse(raw); if (typeof sa === 'string') sa = JSON.parse(sa); }
    catch (e) {
      try { sa = JSON.parse(Buffer.from(raw, 'base64').toString('utf8')); }
      catch (e2) { throw new Error('The Vercel variable FIREBASE_SERVICE_ACCOUNT is not valid. Paste the whole key file, from the first { to the last }.'); }
    }
    return sa;
  }
  try { return require('./service-account.json'); }
  catch (e0) { /* try the old place */ }
  try { return require('../api/service-account.json'); }
  catch (e) { throw new Error('No Firebase service account was found. In Vercel, add the variable FIREBASE_SERVICE_ACCOUNT with the contents of the key file, then redeploy.'); }
}
let SA = null, initError = null;
try {
  SA = loadAccount();
  if (!SA.project_id || !SA.client_email || !SA.private_key) throw new Error('The service account key is incomplete (it needs project_id, client_email and private_key). In Firebase, open Project settings, Service accounts, and generate a new private key.');
  SA.private_key = String(SA.private_key).replace(/\\n/g, '\n');
  if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.cert(SA) });
} catch (e) {
  initError = String(e.message || e);
}
exports.initError = initError;
exports.projectId = SA && SA.project_id;
const db = initError ? null : admin.firestore();
const DAYS = +(process.env.SUB_DAYS || 365);
exports.db = db;
exports.raw = req => new Promise((ok, no) => { const c = []; req.on('data', d => c.push(d)); req.on('end', () => ok(Buffer.concat(c))); req.on('error', no); });
exports.hmac = (s, b) => crypto.createHmac('sha256', s).update(b).digest('hex');
exports.same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
// Four categories: Content creators ($/year), App developers (one time), AI agents ($/year) and Go AI ($/year). The admin only sets the prices.
let _pc = { t: 0, v: null };
exports.pricing = async () => {
  if (_pc.v && Date.now() - _pc.t < 60000) return _pc.v;
  const d = (await db.collection('config').doc('pricing').get()).data() || {};
  const plans = [
    { tier: 'creator', months: 12, price: +d.creator || 100 },
    { tier: 'app', months: 1200, price: +d.app || 150 },   // one time: 100 years
    { tier: 'agent', months: 12, price: +d.agent || 200 },
    { tier: 'ai', months: 12, price: +d.ai || 2500 },
  ];
  _pc = { t: Date.now(), v: { plans, testMode: d.testMode === true } };
  return _pc.v;
};
exports.testMode = async () => (await exports.pricing()).testMode;
// Wallet addresses are set by the admin (config/wallets). Invalid entries fall back to the defaults below.
const DEFW = { btc: 'bc1q8em9azr36645zy70k33s4csvk8hxn27znu9u4x', eth: '0x663B81b81cBddBFDa30433b2050e24c604b03629', usdt: 'TDFSL8PM64GPjnked4m98bQ3q6wCbsVfgT' };
const RE = { btc: /^(bc1[a-z0-9]{20,80}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/, eth: /^0x[0-9a-fA-F]{40}$/, usdt: /^T[1-9A-HJ-NP-Za-km-z]{33}$/ };
const rot = (n, hours) => (hours > 0 && n > 1 ? Math.floor(Date.now() / (hours * 3600e3)) % n : 0);
exports.rot = rot;
let _wc = { t: 0, v: null };
// config/wallets: { btc:[...], eth:[...], bnb:[...], usdt:[...], rotateHours }. Each coin may hold many addresses; the active one changes every rotateHours.
exports.wallets = async fresh => {
  if (!fresh && _wc.v && Date.now() - _wc.t < 60000) return _wc.v;
  let d = {};
  try { d = (await db.collection('config').doc('wallets').get()).data() || {}; } catch (e) { console.error('wallets read failed, using the built-in addresses', e.message); }
  const h = +d.rotateHours || 0;
  const list = k => [].concat(d[k] || []).map(x => String(x).trim()).filter(x => RE[k === 'bnb' ? 'eth' : k].test(x));
  const pick = k => { const l = list(k); return l.length ? l[rot(l.length, h)] : null; };
  const eth = pick('eth') || DEFW.eth;
  const some = k => { const x = list(k); return x.length ? x : null; };
  const all = { btc: some('btc') || [DEFW.btc], eth: some('eth') || [DEFW.eth], usdt: some('usdt') || [DEFW.usdt] };
  all.bnb = some('bnb') || all.eth;
  _wc = { t: Date.now(), v: { btc: pick('btc') || DEFW.btc, eth, bnb: pick('bnb') || eth, usdt: pick('usdt') || DEFW.usdt }, all };
  return _wc.v;
};
// Every address the admin has configured for each coin (used to tell whether an open order still uses a valid address).
exports.walletsAll = async fresh => { await exports.wallets(fresh); return _wc.all; };
// Buy Me a Coffee: many accounts, each with its own secret. A webhook is accepted if its signature matches any of them.
let _bc = { t: 0, v: null };
exports.bmcSecrets = async () => {
  if (_bc.v && Date.now() - _bc.t < 60000) return _bc.v;
  const d = (await db.collection('config').doc('bmcSecrets').get()).data() || {};
  const list = [].concat(d.secrets || []).map(x => String(x).trim()).filter(Boolean);
  _bc = { t: Date.now(), v: list };
  return list;
};
// Which payment methods the admin has switched on (config/paymode). Crypto is off until the admin turns it on.
let _pm = { t: 0, v: null };
exports.payMode = async () => {
  if (_pm.v && Date.now() - _pm.t < 20000) return _pm.v;
  const d = (await db.collection('config').doc('paymode').get()).data() || {};
  _pm = { t: Date.now(), v: { crypto: d.crypto === true, card: d.card !== false } };
  return _pm.v;
};

// Secrets that the admin saves (storage keys) are encrypted before they reach the database.
// The key comes from STORAGE_ENC_KEY, or else from the service account's private key.
const encKey = () => crypto.createHash('sha256').update('ai-appadvice-secrets|' + (process.env.STORAGE_ENC_KEY || (SA && SA.private_key) || '')).digest();
exports.encrypt = t => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', encKey(), iv), e = Buffer.concat([c.update(String(t), 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), e]).toString('base64'); };
exports.decrypt = b => { const raw = Buffer.from(String(b), 'base64'), d = crypto.createDecipheriv('aes-256-gcm', encKey(), raw.subarray(0, 12)); d.setAuthTag(raw.subarray(12, 28)); return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8'); };
// Which storage the app uses for uploaded videos, with the decrypted keys (server side only).
let _sc = { t: 0, v: null };
exports.storageConfig = async fresh => {
  if (!fresh && _sc.v && Date.now() - _sc.t < 30000) return _sc.v;
  const pub = (await db.collection('config').doc('storage').get()).data() || {}, k = (await db.collection('config').doc('storageKeys').get()).data() || {};
  const open = o => (o && o.secretEnc ? { ...o, secret: exports.decrypt(o.secretEnc) } : o || {});
  _sc = { t: Date.now(), v: { provider: pub.provider || 'firebase', maxMB: +pub.maxMB || 200, advertMaxSec: +pub.advertMaxSec || 30, postMaxSec: +pub.postMaxSec || 0, yandex: open(k.yandex), alibaba: open(k.alibaba) } };
  return _sc.v;
};

// Addresses that may use this app. A browser on any other address (a copied or offline version) is refused by our server.
const hostList = () => String(process.env.ALLOWED_HOSTS || 'aiappadvice.top,www.aiappadvice.top,trial1001.vercel.app').split(',').map(x => x.trim().toLowerCase()).filter(x => /^[a-z0-9.-]+$/.test(x));
exports.hosts = hostList;
exports.originOk = req => { const o = (req.headers && req.headers.origin) || ''; if (!o) return true; try { return hostList().includes(new URL(o).hostname.toLowerCase()); } catch (e) { return false; } };
exports.SUPER = process.env.SUPER_ADMIN_UID || 'qvX3kybbdqhkpDJ65rbHAJsNkSv1';
exports.once = async key => {
  const r = db.collection('payments').doc(key);
  return db.runTransaction(async t => { if ((await t.get(r)).exists) return false; t.set(r, { at: Date.now() }); return true; });
};
// Extends the current plan instead of replacing it, so early renewals do not lose time. Each category has its own end date.
const FIELD = { creator: 'creatorUntil', app: 'appUntil', agent: 'agentUntil', ai: 'aiUntil' };
exports.grant = async (email, extra, days, tier) => {
  const ref = db.collection('subscribers').doc(String(email).toLowerCase()), cur = (await ref.get()).data() || {};
  const ms = (days || DAYS) * 864e5, now = Date.now();
  // App developers: one purchase = one credit = one store developer account (assigned later in the app).
  if (tier === 'app') return ref.set({ ...extra, appCredits: [...(cur.appCredits || []), { until: now + ms, at: now }] }, { merge: true });
  const f = FIELD[tier] || 'creatorUntil';
  return ref.set({ ...extra, [f]: Math.max(now, cur[f] || 0) + ms }, { merge: true });
};
exports.revoke = (email, tier) => db.collection('subscribers').doc(String(email).toLowerCase()).set(tier === 'app' ? { appCredits: [], appAcc: {}, appUntil: 0 } : { [FIELD[tier] || 'creatorUntil']: 0 }, { merge: true });
