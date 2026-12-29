// App developers: one subscription = one store developer account.
//   status:   your registered store accounts and unused App developers credits
//   register: uses one credit to register a store developer account (App Store or Google Play)
//   publish:  lists an app, but only if the store page shows the same developer account that you registered
const L = require('../lib/core');
const admin = require('firebase-admin');
const { fetchPage } = require('../lib/net');

const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '');
const keyOf = (store, name) => store + ':' + norm(name);
const strip = s => String(s || '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();

// Reads the developer name from the app's own store page.
async function developerOf(url) {
  let x;
  try { x = new URL(url); } catch (e) { return { error: 'bad_url' }; }
  const h = x.hostname.replace(/^www\./, '');
  if (h === 'apps.apple.com' || h === 'itunes.apple.com') {
    const id = (x.pathname.match(/\/id(\d{5,})/) || [])[1];
    if (!id) return { error: 'bad_url' };
    const r = ((await (await fetch('https://itunes.apple.com/lookup?id=' + id)).json()).results || [])[0];
    if (!r) return { error: 'not_found' };
    return { store: 'apple', names: [r.sellerName, r.artistName].filter(Boolean), app: r.trackName || '' };
  }
  if (h === 'play.google.com') {
    const id = x.searchParams.get('id');
    if (!id || !/^[\w.]+$/.test(id)) return { error: 'bad_url' };
    const html = await fetchPage('https://play.google.com/store/apps/details?id=' + id + '&hl=en');
    if (!html) return { error: 'unreadable' };
    const names = [];
    for (const m of html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
      try {
        const j = JSON.parse(m[1]), a = j.author || ((j['@graph'] || []).map(g => g.author).find(Boolean));
        const nm = a && (Array.isArray(a) ? a[0].name : a.name);
        if (nm) names.push(nm);
      } catch (e) { /* ignore */ }
    }
    if (!names.length) { const m = html.match(/href="\/store\/apps\/dev(?:eloper)?\?id=[^"]*"[^>]*>(?:<[^>]+>)*([^<]+)</); if (m) names.push(strip(m[1])); }
    if (!names.length) return { error: 'unreadable' };
    return { store: 'google', names, app: strip((html.match(/<title>([^<]*)</) || [])[1] || '') };
  }
  return { error: 'unsupported_store' };
}
// An advert video must be hosted on one of our own storage services.
async function okVideo(u) {
  if (typeof u !== 'string' || !/^https:\/\/[^\s]+$/.test(u) || u.length > 600) return '';
  let h; try { h = new URL(u).hostname; } catch (e) { return ''; }
  const cfg = await L.storageConfig().catch(() => ({})), bases = [cfg.yandex, cfg.alibaba].map(x => { try { return new URL((x || {}).publicBase).hostname; } catch (e) { return ''; } }).filter(Boolean);
  return /(^|\.)firebasestorage\.googleapis\.com$|(^|\.)storage\.googleapis\.com$|\.firebasestorage\.app$|^storage\.yandexcloud\.net$|\.aliyuncs\.com$/.test(h) || bases.includes(h) ? u : '';
}
const https = u => typeof u === 'string' && /^https:\/\/[^\s]+$/.test(u) && u.length <= 600;

module.exports = async (req, res) => {
  if (L.initError) return res.status(500).json({ error: L.initError });
  if (!L.originOk(req)) return res.status(403).json({ error: 'This address is not allowed to use the service.' });
  if (req.method !== 'POST') return res.status(200).send('Apps API is live. It accepts POST requests only.');
  try {
    const u = await admin.auth().verifyIdToken((req.headers.authorization || '').replace('Bearer ', ''), true);
    const ref = L.db.collection('subscribers').doc(String(u.email).toLowerCase()), sub = (await ref.get()).data() || {};
    const now = Date.now(), test = await L.testMode(), b = req.body || {};
    const accounts = Object.entries(sub.appAcc || {}).map(([key, v]) => ({ key, ...v })).filter(a => a.until > now);
    const credits = (sub.appCredits || []).filter(c => c.until > now);

    if (b.action === 'status') {
      return res.json({ accounts: accounts.map(a => ({ key: a.key, store: a.store, name: a.name, until: a.until })), credits: credits.length, test });
    }
    if (b.action === 'register') {
      const store = b.store === 'apple' || b.store === 'google' ? b.store : '', name = String(b.name || '').trim();
      if (!store) return res.status(400).json({ error: 'bad_store' });
      if (name.length < 2 || name.length > 80) return res.status(400).json({ error: 'bad_name' });
      const key = keyOf(store, name);
      if (accounts.some(a => a.key === key)) return res.json({ ok: true, already: true });
      let until, left = sub.appCredits || [];
      if (credits.length) { const c = credits[0]; until = c.until; left = left.filter(x => x !== c && !(x.until === c.until && x.at === c.at)); }
      else if (test) until = now + 30 * 864e5;
      else return res.status(402).json({ error: 'no_credit' });
      await ref.set({ appAcc: { [key]: { store, name, until, at: now } }, appCredits: left }, { merge: true });
      return res.json({ ok: true });
    }
    if (b.action === 'publish') {
      const headline = String(b.headline || '').trim().slice(0, 80), body = String(b.body || '').trim().slice(0, 300), url = String(b.url || '').trim();
      if (!headline || !body || !https(url)) return res.status(400).json({ error: 'bad_input' });
      if (!accounts.length) return res.status(402).json({ error: 'not_registered' });
      const dev = await developerOf(url);
      if (dev.error) return res.status(400).json({ error: dev.error });
      const acc = accounts.find(a => a.store === dev.store && dev.names.some(n => norm(n) === norm(a.name)));
      if (!acc) return res.status(409).json({ error: 'account_mismatch', found: dev.names[0] || '', registered: accounts.map(a => a.name) });
      let startAt = +b.startAt || now, endAt = +b.endAt || startAt + 30 * 864e5;
      startAt = Math.max(startAt, now - 864e5); endAt = Math.min(endAt, acc.until);
      if (endAt <= startAt) return res.status(400).json({ error: 'bad_dates' });
      const countries = (Array.isArray(b.countries) ? b.countries : []).map(String).filter(x => /^[A-Z]{2}$/.test(x)).slice(0, 30);
      const video = await okVideo(b.video);
      const backlinks = (Array.isArray(b.backlinks) ? b.backlinks : []).filter(x => x && https(x.u)).slice(0, 2).map(x => ({ n: String(x.n || x.u).slice(0, 60), u: x.u }));
      await L.db.collection('ads').add({
        owner: u.uid, type: 'app', headline, body, url, image: https(b.image) ? b.image : '', category: String(b.category || 'Any').slice(0, 60),
        keywords: String(b.keywords || '').slice(0, 200), cta: 'Install', until: acc.until, startAt, endAt, paused: false, at: now, appKey: acc.key, store: dev.store,
        ...(backlinks.length ? { backlinks } : {}), ...(countries.length ? { countries } : {}), ...(video ? { video } : {}),
      });
      return res.json({ ok: true });
    }
    res.status(400).json({ error: 'Unknown action.' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error. Try again.' });
  }
};
module.exports._test = { norm, keyOf, developerOf };
