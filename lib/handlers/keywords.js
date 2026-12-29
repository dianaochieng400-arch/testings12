// Short-tail and long-tail keywords for three competitors and your own site (Go AI plan).
// Websites are read safely on the server (public addresses only), then an AI model lists the keywords each business is likely targeting.
// Needs the AI key (Vercel variable AI_API_KEY, or api/ai-key.json) and an active Go AI plan.
const L = require('../core');
const admin = require('firebase-admin');
const { fetchPage, checked, privateIp, looksLikeSite } = require('../net');
function aiKey() {
  if (process.env.AI_API_KEY) return process.env.AI_API_KEY;
  try { return require('../ai-key.json').key || ''; } catch (e) { return ''; }
}
const strip = s => String(s || '').replace(/<[^>]*>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();
function summary(html) {
  const t = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '';
  const meta = n => (html.match(new RegExp('<meta[^>]+name=["\']' + n + '["\'][^>]*content=["\']([^"\']*)["\']', 'i')) || html.match(new RegExp('<meta[^>]+content=["\']([^"\']*)["\'][^>]*name=["\']' + n + '["\']', 'i')) || [])[1] || '';
  const hs = [...html.matchAll(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi)].slice(0, 25).map(m => strip(m[1])).filter(Boolean);
  const body = strip(html.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ')).slice(0, 2500);
  return 'Title: ' + strip(t) + '\nDescription: ' + meta('description') + '\nMeta keywords: ' + meta('keywords') + '\nHeadings: ' + hs.join(' | ') + '\nText: ' + body;
}
const clean = a => (Array.isArray(a) ? a : []).map(x => String(x).toLowerCase().replace(/[#\n]/g, ' ').trim().slice(0, 80)).filter(Boolean).slice(0, 25);
module.exports = async (req, res) => {
  if (L.initError) return res.status(500).json({ error: L.initError });
  if (!L.originOk(req)) return res.status(403).json({ error: 'This address is not allowed to use the service.' });
  if (req.method !== 'POST') return res.status(200).send('Keyword API is live. It accepts POST requests only.');
  try {
    const u = await admin.auth().verifyIdToken((req.headers.authorization || '').replace('Bearer ', ''), true);
    const sub = (await L.db.collection('subscribers').doc(String(u.email).toLowerCase()).get()).data() || {};
    if (!((sub.aiUntil || 0) > Date.now() || await L.testMode())) return res.status(402).json({ error: 'Go AI plan required.' });
    const K = aiKey();
    if (!K) return res.status(503).json({ error: 'not_configured' });
    const items = ((req.body && req.body.items) || []).slice(0, 4).map(x => ({ kind: x && x.kind === 'own' ? 'own' : 'competitor', text: String((x && x.text) || '').trim().slice(0, 1500) }));
    if (!items.some(x => x.text)) return res.json({ results: [] });
    const notes = [];
    const blocks = await Promise.all(items.map(async (it, i) => {
      if (!it.text) { notes[i] = ''; return '(nothing entered)'; }
      if (looksLikeSite(it.text)) {
        const html = await fetchPage(it.text);
        if (html) { notes[i] = ''; return 'Website ' + it.text + '\n' + summary(html); }
        notes[i] = 'We could not read this website, so the keywords come from its address only. Describe the business in the box for better results.';
        return 'Website address only: ' + it.text;
      }
      notes[i] = ''; return 'Description: ' + it.text;
    }));
    const prompt = 'You are an SEO analyst. For each numbered business below, work out the search keywords it is most likely targeting. Give short-tail keywords (one or two words) and long-tail keywords (three to six words). Base them only on the information given. Return ONLY a JSON array with one object per business, in the same order, like [{"short":["..."],"long":["..."]}]. Give 8 to 12 short-tail and 12 to 20 long-tail keywords for each business. Use lowercase and no numbering.\n\n'
      + items.map((it, i) => (i + 1) + '. (' + (it.kind === 'own' ? 'the customer\'s own website' : 'a competitor') + ')\n' + blocks[i]).join('\n\n');
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': K, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: process.env.AI_MODEL || 'claude-haiku-5-5', max_tokens: 3000, messages: [{ role: 'user', content: prompt }] }),
    });
    const j = await r.json();
    if (!r.ok) throw new Error(JSON.stringify(j).slice(0, 200));
    const out = (j.content || []).map(c => c.text || '').join(''), m = out.match(/\[[\s\S]*\]/), arr = JSON.parse(m ? m[0] : '[]');
    res.json({ results: items.map((it, i) => ({ short: it.text ? clean(arr[i] && arr[i].short) : [], long: it.text ? clean(arr[i] && arr[i].long) : [], note: notes[i] || '' })) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error. Try again.' });
  }
};
module.exports._test = { checked, privateIp, looksLikeSite };
