'use strict';
// "Quick test": a one-day race with no sign-up, fed by a double-click file at the track.
const fs = require('fs');
const path = require('path');
const security = require('./security');

/** A .cmd file that is also PowerShell: nothing to install on the track computer. */
function connectorFile({ api, token, eventId }) {
  const template = fs.readFileSync(path.join(__dirname, 'relay-agent', 'connect-template.ps1'), 'utf8');
  const head = [
    '<# :',
    '@echo off',
    'set "HF_SELF=%~f0"',
    'powershell -NoProfile -ExecutionPolicy Bypass -Command "iex ([IO.File]::ReadAllText($env:HF_SELF))"',
    'pause',
    'goto :eof',
    '#>',
    `$api = '${api}'`,
    `$token = '${token}'`,
    `$eventId = '${eventId}'`,
  ].join('\n');
  return `${head}\n${template}`.replace(/\r?\n/g, '\r\n');
}

function registerQuickTest(app, { accounts, relay, pool }) {
  // says whether accounts and races survive a restart of the server
  app.get('/api/health', async (req, res) => {
    if (!process.env.DATABASE_URL) return res.json({ ok: true, storage: 'files' });
    try {
      await pool.query('SELECT 1');
      return res.json({ ok: true, storage: 'postgres' });
    } catch (err) {
      // the code only (ENOTFOUND, 28P01...): never the connection string
      return res.status(503).json({ ok: false, storage: 'postgres', error: String(err.code || 'unknown') });
    }
  });

  const limit = security.createRateLimiter({ windowMs: 60_000, max: 6 });
  const fail = (res, status, error) => res.status(status).json({ success: false, error });

  app.post('/api/quick/start', async (req, res) => {
    await accounts.ready;
    // Render sits behind a proxy: the last forwarded address is the one it saw itself
    const from = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',').pop().trim();
    if (!limit(from)) return fail(res, 429, 'rate_limited');
    const user = accounts.userOf(req) || await accounts.createGuest(req);
    const made = await relay.createQuick(user, { name: req.body?.name, track: req.body?.track });
    return res.json({ success: true, ...made });
  });

  app.get('/api/quick/mine', accounts.requireUser, async (req, res) => res.json({ success: true, events: await relay.listQuick(req.user.id) }));

  app.get('/api/quick/connect/:eventId', accounts.requireUser, async (req, res) => {
    if (!await relay.ownsEvent(req.user.id, req.params.eventId)) return fail(res, 404, 'not_found');
    const host = String(req.get('host') || '').replace(/[^a-zA-Z0-9.:-]/g, '');
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol).split(',')[0] === 'https' ? 'https' : 'http';
    res.setHeader('Content-Disposition', 'attachment; filename="hakafast-connect.cmd"');
    res.type('application/octet-stream');
    return res.send(connectorFile({ api: `${proto}://${host}`, token: req.user.ingestToken, eventId: req.params.eventId }));
  });

  // made-up race, to try the whole chain without a track
  app.get('/api/quick/sample', (req, res) => res.type('text/plain').sendFile(path.join(__dirname, 'relay-agent', 'sample-endurance.log')));
}

module.exports = { registerQuickTest, connectorFile };
