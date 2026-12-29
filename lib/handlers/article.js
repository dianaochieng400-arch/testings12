// Public page for a Go AI / SEO backlink article: /article/<id>
const L = require('../core');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
module.exports = async (req, res) => {
  if (L.initError) return res.status(500).send('This page is not available yet.');
  const id = String((req.query && req.query.id) || '');
  if (!/^[A-Za-z0-9]{10,40}$/.test(id)) return res.status(404).send('Not found');
  try {
    const d = await L.db.collection('articles').doc(id).get();
    if (!d.exists) return res.status(404).send('Not found');
    const a = d.data(), body = String(a.body || '');
    const paras = body.split(/\n{2,}/).map(p => '<p>' + esc(p.trim()).replace(/\n/g, '<br>') + '</p>').join('');
    const desc = esc(body.replace(/\s+/g, ' ').slice(0, 155));
    const site = /^https:\/\/\S+$/.test(a.url || '') ? a.url : '';
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
    res.status(200).send('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
      + '<title>' + esc(a.title) + ' | AI AppAdvice</title><meta name="description" content="' + desc + '">'
      + '<meta property="og:title" content="' + esc(a.title) + '"><meta property="og:description" content="' + desc + '">'
      + '<style>:root{--bg:#fff;--fg:#14212b;--mute:#566b78;--ac:#0b6e4f}@media(prefers-color-scheme:dark){:root{--bg:#0e2230;--fg:#e8f1f2;--mute:#8fb0bd;--ac:#5fd0a5}}'
      + 'body{margin:0;background:var(--bg);color:var(--fg);font:18px/1.6 Georgia,serif}main{max-width:680px;margin:auto;padding:24px 18px}h1{font:700 30px/1.25 system-ui,sans-serif}'
      + 'a{color:var(--ac)}.mute{color:var(--mute);font:14px system-ui,sans-serif}.go{display:inline-block;margin:10px 0;padding:10px 18px;border:2px solid var(--ac);border-radius:10px;font:600 16px system-ui,sans-serif;text-decoration:none}</style></head><body><main>'
      + '<p class="mute"><a href="/">AI AppAdvice</a></p><h1>' + esc(a.title) + '</h1>' + paras
      + (site ? '<p><a class="go" href="' + esc(site) + '" rel="noopener ugc" target="_blank">Visit the website</a></p>' : '')
      + '<p class="mute">Published by a member of AI AppAdvice.</p></main></body></html>');
  } catch (e) {
    console.error(e);
    res.status(500).send('Error');
  }
};
