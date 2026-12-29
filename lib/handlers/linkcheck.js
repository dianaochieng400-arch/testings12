// Link Shield: checks a link before the user opens it. Uses Google Safe Browsing when SAFE_BROWSING_KEY is set, plus simple warning signs.
const cache = new Map();
const SHORTENERS = /^(bit\.ly|tinyurl\.com|t\.co|goo\.gl|ow\.ly|is\.gd|buff\.ly|rebrand\.ly|cutt\.ly|shorturl\.at|tiny\.cc|rb\.gy)$/i;
const FILES = /\.(apk|exe|msi|dmg|scr|bat|cmd|jar|pkg|zip|rar|7z|iso)(\?|#|$)/i;
function signs(u) {
  const r = [];
  if (u.protocol !== 'https:') r.push('The link is not secure (it does not use https).');
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(u.hostname) || u.hostname.includes(':')) r.push('The link uses a number instead of a website name.');
  if (u.username || u.href.includes('@')) r.push('The link hides the real website behind an @ sign.');
  if (/(^|\.)xn--/i.test(u.hostname)) r.push('The website name uses look-alike characters.');
  if (SHORTENERS.test(u.hostname)) r.push('This is a shortened link, so the real website is hidden.');
  if (FILES.test(u.pathname)) r.push('The link starts a file download.');
  if (u.hostname.split('.').length >= 6) r.push('The website name is unusually long.');
  return r;
}
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const raw = String((req.query && req.query.u) || (req.body && req.body.u) || '').slice(0, 1000);
    let u;
    try { u = new URL(raw); } catch (e) { return res.json({ verdict: 'warn', reasons: ['This does not look like a valid link.'] }); }
    const hit = cache.get(u.href);
    if (hit && Date.now() - hit.t < 600000) return res.json(hit.v);
    const reasons = signs(u);
    let verdict = reasons.length ? 'warn' : 'safe';
    const key = process.env.SAFE_BROWSING_KEY;
    if (key) {
      try {
        const r = await fetch('https://safebrowsing.googleapis.com/v4/threatMatches:find?key=' + encodeURIComponent(key), {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ client: { clientId: 'ai-appadvice', clientVersion: '1.0' }, threatInfo: { threatTypes: ['MALWARE', 'SOCIAL_ENGINEERING', 'UNWANTED_SOFTWARE', 'POTENTIALLY_HARMFUL_APPLICATION'], platformTypes: ['ANY_PLATFORM'], threatEntryTypes: ['URL'], threatEntries: [{ url: u.href }] } }),
        });
        const j = await r.json();
        if (j.matches && j.matches.length) { verdict = 'block'; reasons.unshift('Google Safe Browsing lists this link as dangerous (' + [...new Set(j.matches.map(m => m.threatType.toLowerCase().replace(/_/g, ' ')))].join(', ') + ').'); }
      } catch (e) { /* if the check fails we fall back to the warning signs */ }
    }
    const v = { verdict, reasons };
    cache.set(u.href, { t: Date.now(), v });
    if (cache.size > 500) cache.delete(cache.keys().next().value);
    res.json(v);
  } catch (e) {
    res.json({ verdict: 'safe', reasons: [] });
  }
};
