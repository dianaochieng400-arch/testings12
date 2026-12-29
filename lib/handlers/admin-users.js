// Department logins: only the main admin can create, change or remove staff accounts.
// Each staff account sees only the departments it is given.
const L = require('../core');
const admin = require('firebase-admin');
const DEPTS = ['tutorial', 'ads', 'pricing', 'payments', 'advert', 'goai', 'live', 'golive', 'storage', 'appearance', 'users', 'notifications', 'reports', 'contact', 'plans'];
const cleanDepts = a => [...new Set((Array.isArray(a) ? a : []).filter(d => DEPTS.includes(d)))];
module.exports = async (req, res) => {
  if (L.initError) return res.status(500).json({ error: L.initError });
  if (!L.originOk(req)) return res.status(403).json({ error: 'This address is not allowed to use the service.' });
  if (req.method !== 'POST') return res.status(200).send('Admin users API is live. It accepts POST requests only.');
  try {
    const u = await admin.auth().verifyIdToken((req.headers.authorization || '').replace('Bearer ', ''), true);
    if (u.uid !== L.SUPER) return res.status(403).json({ error: 'Only the main admin can do this.' });
    const b = req.body || {}, col = L.db.collection('admins');
    if (b.action === 'list') {
      const s = await col.get();
      return res.json({ staff: s.docs.map(d => ({ uid: d.id, email: d.data().email || '', depts: d.data().depts || [] })) });
    }
    if (b.action === 'create') {
      const email = String(b.email || '').trim().toLowerCase(), password = String(b.password || ''), depts = cleanDepts(b.depts);
      if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
      if (password.length < 8) return res.status(400).json({ error: 'The password must have at least 8 characters.' });
      if (!depts.length) return res.status(400).json({ error: 'Choose at least one department.' });
      let user;
      try { user = await admin.auth().createUser({ email, password }); }
      catch (e) { return res.status(400).json({ error: e.code === 'auth/email-already-exists' ? 'That email already has an account. Use Change departments instead, or choose another email.' : 'Could not create the login.' }); }
      await col.doc(user.uid).set({ email, depts, at: Date.now() });
      return res.json({ ok: true, uid: user.uid });
    }
    if (b.action === 'update') {
      const depts = cleanDepts(b.depts);
      if (!b.uid || b.uid === L.SUPER) return res.status(400).json({ error: 'Bad request.' });
      await col.doc(String(b.uid)).set({ depts }, { merge: true });
      return res.json({ ok: true });
    }
    if (b.action === 'remove') {
      if (!b.uid || b.uid === L.SUPER) return res.status(400).json({ error: 'Bad request.' });
      try { await admin.auth().deleteUser(String(b.uid)); } catch (e) { /* the login may already be gone */ }
      await col.doc(String(b.uid)).delete();
      return res.json({ ok: true });
    }
    res.status(400).json({ error: 'Unknown action.' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error. Try again.' });
  }
};
