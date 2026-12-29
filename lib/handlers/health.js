// Setup check for the Payments department: shows which Firebase project the server is connected to and which addresses customers will see.
const L = require('../core');
const admin = require('firebase-admin');
module.exports = async (req, res) => {
  if (L.initError) return res.status(200).json({ ok: false, message: L.initError });
  res.setHeader('Cache-Control', 'no-store');
  let u;
  try { u = await admin.auth().verifyIdToken((req.headers.authorization || '').replace('Bearer ', ''), true); }
  catch (e) { return res.status(401).json({ ok: false, step: 'token', serverProject: L.projectId, message: 'The server could not verify your sign-in.' }); }
  try {
    let allowed = u.uid === L.SUPER;
    if (!allowed) { const d = (await L.db.collection('admins').doc(u.uid).get()).data() || {}; allowed = (d.depts || []).includes('payments'); }
    if (!allowed) return res.status(403).json({ ok: false, message: 'Not allowed.' });
    const saved = await L.db.collection('config').doc('wallets').get(), w = await L.walletsAll(true), act = await L.wallets(true);
    const b = (await L.db.collection('config').doc('bmc').get()).data() || {}, s = (await L.db.collection('config').doc('bmcSecrets').get()).data() || {};
    res.json({ ok: true, serverProject: L.projectId, walletsSaved: saved.exists, active: act, counts: { btc: w.btc.length, eth: w.eth.length, bnb: w.bnb.length, usdt: w.usdt.length }, bmcAccounts: (b.accounts || []).length, bmcSecrets: (s.secrets || []).length });
  } catch (e) {
    console.error(e);
    res.status(500).json({ ok: false, serverProject: L.projectId, message: 'The server is connected, but could not read the database: ' + (e.code || e.message) });
  }
};
