// Firebase settings, for the main admin only.
//  status: which project the server and the page use, and whether automatic saving to Vercel is set up
//  apply:  saves the Firebase web settings and the service account as Vercel variables, then starts a new deployment
// The service account is sent to Vercel as a "sensitive" variable and is never stored by this app or sent back to the browser.
const L = require('../core');
const admin = require('firebase-admin');
const KEYS = ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId', 'measurementId'];
const env = process.env;
const auto = () => !!(env.DEPLOY_API_TOKEN && env.DEPLOY_PROJECT_ID);
const q = () => (env.DEPLOY_TEAM_ID ? '&teamId=' + encodeURIComponent(env.DEPLOY_TEAM_ID) : '');
async function setVar(key, value, sensitive) {
  const r = await fetch('https://api.vercel.com/v10/projects/' + encodeURIComponent(env.DEPLOY_PROJECT_ID) + '/env?upsert=true' + q(), {
    method: 'POST', headers: { Authorization: 'Bearer ' + env.DEPLOY_API_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ key, value, type: sensitive ? 'sensitive' : 'plain', target: ['production', 'preview'] }),
  });
  if (!r.ok) { const t = await r.text().catch(() => ''); throw new Error(key + ': Vercel answered ' + r.status + ' ' + t.slice(0, 160)); }
}
module.exports = async (req, res) => {
  if (L.initError) return res.status(500).json({ error: L.initError });
  if (!L.originOk(req)) return res.status(403).json({ error: 'This address is not allowed to use the service.' });
  if (req.method !== 'POST') return res.status(200).send('Firebase admin API is live. It accepts POST requests only.');
  try {
    const u = await admin.auth().verifyIdToken((req.headers.authorization || '').replace('Bearer ', ''), true);
    if (u.uid !== L.SUPER) return res.status(403).json({ error: 'Only the main admin can do this.' });
    const b = req.body || {};
    if (b.action === 'status') {
      let fromEnv = false; try { const c = JSON.parse(env.FIREBASE_WEB_CONFIG || 'null'); fromEnv = !!(c && c.projectId); } catch (e) { /* not set */ }
      return res.json({ serverProject: L.projectId, webConfigFromVercel: fromEnv, auto: auto(), hook: !!env.DEPLOY_HOOK_URL, hosts: L.hosts(), appCheck: !!env.APPCHECK_SITE_KEY });
    }
    if (b.action === 'apply') {
      const w = {}; for (const k of KEYS) if (b.webConfig && typeof b.webConfig[k] === 'string') w[k] = b.webConfig[k].trim().slice(0, 200);
      if (!/^AIza[\w-]{30,}$/.test(w.apiKey || '')) return res.status(400).json({ error: 'The web settings need an apiKey that starts with AIza.' });
      if (!/^[a-z0-9-]{4,40}$/.test(w.projectId || '')) return res.status(400).json({ error: 'The web settings need a projectId.' });
      if (!/^\d+:\d+:web:[0-9a-f]+$/.test(w.appId || '')) return res.status(400).json({ error: 'The web settings need an appId for a web app (it contains :web:).' });
      let sa = null;
      if (b.serviceAccount) {
        try { sa = typeof b.serviceAccount === 'string' ? JSON.parse(b.serviceAccount) : b.serviceAccount; } catch (e) { return res.status(400).json({ error: 'The service account is not valid JSON.' }); }
        if (!sa.project_id || !sa.client_email || !String(sa.private_key || '').includes('PRIVATE KEY')) return res.status(400).json({ error: 'The service account key is incomplete.' });
        if (sa.project_id !== w.projectId) return res.status(400).json({ error: 'The service account belongs to project "' + sa.project_id + '" but the web settings are for "' + w.projectId + '". They must be the same project.' });
      }
      const hosts = (Array.isArray(b.hosts) ? b.hosts : []).map(x => String(x).trim().toLowerCase()).filter(Boolean);
      if (hosts.some(x => !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(x)) || hosts.length > 20) return res.status(400).json({ error: 'The allowed addresses must be plain website names such as aiappadvice.top, one per line.' });
      const ack = String(b.appCheckKey || '').trim();
      if (ack && !/^[\w-]{20,80}$/.test(ack)) return res.status(400).json({ error: 'The App Check site key does not look right.' });
      const vars = { FIREBASE_WEB_CONFIG: JSON.stringify(w), ...(sa ? { FIREBASE_SERVICE_ACCOUNT: JSON.stringify(sa) } : {}), ...(hosts.length ? { ALLOWED_HOSTS: hosts.join(',') } : {}), ...(ack ? { APPCHECK_SITE_KEY: ack } : {}) };
      if (!auto()) return res.json({ manual: true, webConfig: vars.FIREBASE_WEB_CONFIG, message: 'Automatic saving to Vercel is not set up, so copy the settings into Vercel yourself (see below).' });
      await setVar('FIREBASE_WEB_CONFIG', vars.FIREBASE_WEB_CONFIG, false);
      if (sa) await setVar('FIREBASE_SERVICE_ACCOUNT', vars.FIREBASE_SERVICE_ACCOUNT, true);
      if (vars.ALLOWED_HOSTS) await setVar('ALLOWED_HOSTS', vars.ALLOWED_HOSTS, false);
      if (vars.APPCHECK_SITE_KEY) await setVar('APPCHECK_SITE_KEY', vars.APPCHECK_SITE_KEY, false);
      let redeploy = false;
      if (env.DEPLOY_HOOK_URL && /^https:\/\/api\.vercel\.com\//.test(env.DEPLOY_HOOK_URL)) { const r = await fetch(env.DEPLOY_HOOK_URL, { method: 'POST' }).catch(() => ({ ok: false })); redeploy = !!r.ok; }
      return res.json({ ok: true, saved: Object.keys(vars), redeploy, message: redeploy ? 'Saved. A new deployment has started. It takes a minute or two, then sign in again.' : 'Saved. Now redeploy in Vercel (Deployments, the three dots, Redeploy) so the new settings apply.' });
    }
    res.status(400).json({ error: 'Unknown action.' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message || 'Server error. Try again.').slice(0, 300) });
  }
};
