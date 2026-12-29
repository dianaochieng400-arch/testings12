// Buy Me a Coffee webhook. URL: https://YOUR-SITE/api/bmc-webhook
// The plan is chosen by the amount paid: Plus (monthly), Pro (every 3 months), Go AI (yearly). Prices come from the admin page.
const L = require('../lib/core');
module.exports = async (req, res) => {
  if (L.initError) return res.status(500).json({ error: L.initError });
  if (req.method !== 'POST') return res.status(200).send('Buy Me a Coffee webhook is live. It accepts POST requests only.');
  try {
    const raw = await L.raw(req), sig = String(req.headers['x-signature-sha256'] || '');
    const secrets = [...(await L.bmcSecrets()), process.env.BMC_SECRET].filter(Boolean);
    if (!secrets.length) return res.status(503).send('Card payments are not set up yet.');
    if (!secrets.some(S => L.same(sig, L.hmac(S, raw)))) return res.status(401).send('bad signature');
    const b = JSON.parse(raw.toString() || '{}'), d = b.data || {}, email = d.supporter_email || d.payer_email;
    if (email) {
      const amt = +(d.amount || 0), P = await L.pricing();
      const fit = P.plans.filter(p => amt >= p.price * 0.95).sort((x, y) => y.price - x.price)[0];
      if (fit && b.type === 'membership.cancelled') await L.revoke(email, fit.tier);
      else if (fit && ['membership.started', 'membership.updated'].includes(b.type)) {
        const key = b.event_id || d.id;
        if (key && !(await L.once('bmc_' + key))) return res.status(200).send('duplicate');
        await L.grant(email, { via: 'bmc', plan: fit.tier + ':' + fit.months }, Math.round(fit.months * 30.4375), fit.tier);
      }
    }
    res.status(200).send('ok');
  } catch (e) { console.error(e); res.status(500).send('error'); }
};
module.exports.config = { api: { bodyParser: false } };
