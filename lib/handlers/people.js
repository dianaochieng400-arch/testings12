// Users department: list accounts with plan, sign-up day and last login; block or unblock an account.
// Allowed for the main admin and for staff who have the Users department.
const L = require('../core');
const admin = require('firebase-admin');
const planNames = (sub, now) => {
  const out = [];
  if ((sub.creatorUntil || 0) > now) out.push('Content Creators');
  if ((sub.agentUntil || 0) > now) out.push('AI agents');
  if ((sub.aiUntil || 0) > now) out.push('Go AI');
  const accs = Object.values(sub.appAcc || {}).filter(a => a.until > now).length, cr = (sub.appCredits || []).filter(c => c.until > now).length;
  if (accs || cr) out.push('App developers (' + accs + ' account' + (accs === 1 ? '' : 's') + (cr ? ', ' + cr + ' unused' : '') + ')');
  return out;
};
module.exports = async (req, res) => {
  if (L.initError) return res.status(500).json({ error: L.initError });
  if (!L.originOk(req)) return res.status(403).json({ error: 'This address is not allowed to use the service.' });
  if (req.method !== 'POST') return res.status(200).send('People API is live. It accepts POST requests only.');
  try {
    const u = await admin.auth().verifyIdToken((req.headers.authorization || '').replace('Bearer ', ''), true);
    let ok = u.uid === L.SUPER;
    if (!ok) { const d = (await L.db.collection('admins').doc(u.uid).get()).data() || {}; ok = (d.depts || []).includes('users'); }
    if (!ok) return res.status(403).json({ error: 'Not allowed.' });
    const b = req.body || {};
    if (b.action === 'list') {
      const page = await admin.auth().listUsers(500, b.next || undefined), now = Date.now();
      const emails = page.users.map(x => String(x.email || '').toLowerCase());
      const subs = {};
      await Promise.all(emails.map(async e => { if (e) subs[e] = ((await L.db.collection('subscribers').doc(e).get()).data()) || {}; }));
      return res.json({
        users: page.users.map((x, i) => ({
          uid: x.uid, email: x.email || '', disabled: !!x.disabled, main: x.uid === L.SUPER,
          created: Date.parse(x.metadata.creationTime) || 0, lastLogin: Date.parse(x.metadata.lastSignInTime) || 0, lastActive: Date.parse(x.metadata.lastRefreshTime) || 0,
          plans: planNames(subs[emails[i]] || {}, now),
        })),
        next: page.pageToken || null,
      });
    }
    if (b.action === 'block' || b.action === 'unblock') {
      const uid = String(b.uid || '');
      if (!uid || uid === L.SUPER) return res.status(400).json({ error: 'This account cannot be blocked.' });
      const block = b.action === 'block';
      await admin.auth().updateUser(uid, { disabled: block });
      if (block) { await admin.auth().revokeRefreshTokens(uid); await L.db.collection('blocked').doc(uid).set({ at: Date.now(), by: u.uid }); }
      else await L.db.collection('blocked').doc(uid).delete();
      return res.json({ ok: true });
    }
    res.status(400).json({ error: 'Unknown action.' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error. Try again.' });
  }
};
