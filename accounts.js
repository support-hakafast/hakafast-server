'use strict';
// Organizer accounts. Every championship and timing event belongs to exactly one of them.
const crypto = require('crypto');
const security = require('./security');

const DOC_ID = 'accounts';

function createAccounts(storage) {
  let doc = { id: DOC_ID, users: [] };
  const ready = storage.load()
    .then((docs) => { doc = docs.find((d) => d.id === DOC_ID) || doc; })
    .catch((err) => console.error('[accounts] load failed:', err.message));
  // A database outage must not take the server down: the account then lives until a restart.
  const persist = () => storage.save(doc).catch((err) => console.error('[accounts] save failed:', err.message));
  const limit = security.createRateLimiter({ windowMs: 60_000, max: 10 });
  const expired = (u) => Boolean(u.expires) && u.expires < Date.now();
  const publicUser = (u) => ({ id: u.id, email: u.email, guest: Boolean(u.guest), ingestToken: u.ingestToken });
  const byId = (id) => doc.users.find((u) => u.id === id && !expired(u)) || null;

  const userOf = (req) => byId(req.session?.ownerId);
  const byIngestToken = (token) => doc.users.find((u) => !expired(u) && security.timingSafeEqualStr(token, u.ingestToken)) || null;

  async function requireUser(req, res, next) {
    await ready;
    const user = userOf(req);
    if (!user) return res.status(401).json({ success: false, error: 'login_required' });
    req.user = user;
    return next();
  }

  function signIn(req, res, user) {
    req.session.regenerate((err) => {
      if (err) return res.status(500).json({ success: false, error: 'session' });
      req.session.ownerId = user.id;
      req.session.cookie.maxAge = 30 * 24 * 60 * 60 * 1000;
      return res.json({ success: true, user: publicUser(user) });
    });
  }

  /** A one-day account with no email or password, for trying the system. */
  async function createGuest(req) {
    const user = { id: crypto.randomUUID(), email: '', guest: true, expires: Date.now() + 24 * 60 * 60 * 1000, ingestToken: crypto.randomBytes(24).toString('hex') };
    doc.users = [...doc.users.filter((u) => !expired(u)), user];
    await persist();
    await new Promise((resolve, reject) => req.session.regenerate((err) => (err ? reject(err) : resolve())));
    req.session.ownerId = user.id;
    return user;
  }

  function register(app) {
    app.get('/api/account/me', async (req, res) => {
      await ready;
      const user = userOf(req);
      res.json({ success: true, user: user ? publicUser(user) : null });
    });

    app.post('/api/account/register', async (req, res) => {
      await ready;
      if (!limit(req.socket.remoteAddress)) return res.status(429).json({ success: false, error: 'rate_limited' });
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');
      if (!/^[^\s@]+@[^\s@]+$/.test(email)) return res.json({ success: false, error: 'bad_email' });
      if (password.length < 8) return res.json({ success: false, error: 'short_password' });
      if (doc.users.some((u) => u.email === email)) return res.json({ success: false, error: 'email_taken' });
      const user = { id: crypto.randomUUID(), email, password: security.hashPassword(password), ingestToken: crypto.randomBytes(24).toString('hex') };
      doc.users.push(user);
      await persist();
      return signIn(req, res, user);
    });

    app.post('/api/account/login', async (req, res) => {
      await ready;
      const email = String(req.body?.email || '').trim().toLowerCase();
      if (!limit(`${req.socket.remoteAddress}|${email}`)) return res.status(429).json({ success: false, error: 'rate_limited' });
      const user = doc.users.find((u) => u.email === email);
      if (!user || !security.verifyPassword(req.body?.password, user.password)) return res.json({ success: false, error: 'bad_login' });
      return signIn(req, res, user);
    });

    app.post('/api/account/logout', (req, res) => req.session.destroy(() => res.json({ success: true })));
  }

  return { register, requireUser, userOf, byIngestToken, createGuest, ready };
}

module.exports = { createAccounts };
