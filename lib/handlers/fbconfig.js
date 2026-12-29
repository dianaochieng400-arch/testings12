// Serves the public Firebase web settings to the pages as a tiny script. The settings are not secret (they only name the project).
// They come from the Vercel variable FIREBASE_WEB_CONFIG, which the main admin can set from the admin page. Without it the pages use the settings built into them.
const KEYS = ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId', 'measurementId'];
module.exports = (req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=30, s-maxage=30');
  let out = null;
  try {
    const c = JSON.parse(process.env.FIREBASE_WEB_CONFIG || 'null');
    if (c && c.apiKey && c.projectId && c.appId) { out = {}; for (const k of KEYS) if (typeof c[k] === 'string') out[k] = c[k].slice(0, 200); }
  } catch (e) { out = null; }
  const L = require('../core'), ck = /^[\w-]{20,80}$/.test(process.env.APPCHECK_SITE_KEY || '') ? process.env.APPCHECK_SITE_KEY : null;
  res.status(200).send('window.__FBCFG=' + JSON.stringify(out).replace(/</g, '\\u003c') + ';window.__HOSTS=' + JSON.stringify(L.hosts()) + ';window.__APPCHECK=' + JSON.stringify(ck) + ';');
};
module.exports.KEYS = KEYS;
