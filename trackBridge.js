'use strict';
// "Connect to the track" buttons, for a server running on the organizer's own laptop.
// Finds Orbits on the local network and runs the relay agent, so nobody types an IP or a command.
const { spawn } = require('child_process');
const net = require('net');
const os = require('os');
const path = require('path');

const PORTS = [50000, 60000];
const AGENT_DIR = path.join(__dirname, 'relay-agent');

// virtual adapters (VirtualBox, VMware, WSL) are not reachable from phones
const lanAddresses = () => Object.entries(os.networkInterfaces())
  .filter(([name]) => !/virtualbox|vmware|vethernet|wsl|hyper-v/i.test(name))
  .flatMap(([, list]) => list)
  .filter((i) => i && i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.') && !i.address.startsWith('192.168.56.')) // VirtualBox default
  .map((i) => i.address);

const isPrivate = (host) => net.isIPv4(host) && /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);

/** Resolves to null when the port is closed, else whether RMonitor lines arrived. */
function probe(host, port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    let open = false;
    let text = '';
    const done = () => { socket.destroy(); resolve(open ? { host, port, sending: /^\$[A-Z]/m.test(text) } : null); };
    socket.setTimeout(600, done);
    socket.on('connect', () => { open = true; socket.setTimeout(0); setTimeout(done, 3000); });
    socket.on('data', (d) => { text += d; if (/^\$[A-Z]/m.test(text)) done(); });
    socket.on('error', done);
  });
}

async function scan() {
  const hosts = new Set(['127.0.0.1']);
  lanAddresses().filter(isPrivate).forEach((ip) => {
    const base = ip.slice(0, ip.lastIndexOf('.'));
    for (let i = 1; i < 255; i += 1) hosts.add(`${base}.${i}`);
  });
  Object.values(os.networkInterfaces()).flat().filter((i) => i && !i.internal).forEach((i) => hosts.delete(i.address)); // 127.0.0.1 covers this computer
  const targets = [...hosts].flatMap((host) => PORTS.map((port) => [host, port]));
  const found = [];
  let next = 0;
  await Promise.all(Array.from({ length: 128 }, async () => {
    while (next < targets.length) {
      const hit = await probe(...targets[next++]);
      if (hit) found.push(hit);
    }
  }));
  return found.sort((a, b) => Number(b.sending) - Number(a.sending));
}

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

function registerTrackBridge(app, { accounts, ownsEvent, logDir }) {
  const running = new Map(); // ownerId → connection
  const stop = (ownerId) => {
    running.get(ownerId)?.children.forEach((c) => c.kill());
    running.delete(ownerId);
  };
  process.on('exit', () => running.forEach((_, id) => stop(id)));

  // Only the person sitting at this computer may scan its network or start processes on it.
  const isLocal = (req) => process.env.NODE_ENV !== 'production'
    && !req.headers['x-forwarded-for']
    && /^(::1|127\.|::ffff:127\.)/.test(req.socket.remoteAddress || '');
  const local = [accounts.requireUser, (req, res, next) => (isLocal(req) ? next() : res.status(403).json({ success: false, error: 'not_local' }))];

  app.get('/api/track/status', accounts.requireUser, (req, res) => {
    const c = running.get(req.user.id);
    const port = req.socket.localPort;
    res.json({
      success: true,
      local: isLocal(req),
      lanUrls: process.env.NODE_ENV === 'production' ? [] : lanAddresses().map((ip) => `http://${ip}:${port}`),
      connection: c ? { eventId: c.eventId, source: c.source, demo: c.demo, state: c.state, log: isLocal(req) ? c.log : [] } : null,
    });
  });

  app.post('/api/track/scan', ...local, async (req, res) => res.json({ success: true, found: await scan() }));

  app.post('/api/track/stop', ...local, (req, res) => { stop(req.user.id); res.json({ success: true }); });

  app.post('/api/track/connect', ...local, async (req, res) => {
    const { eventId, demo } = req.body || {};
    let { host, port } = req.body || {};
    if (!ownsEvent(req.user.id, eventId)) return res.status(404).json({ success: false, error: 'not_found' });
    if (!demo && (!isPrivate(host) || !(Number(port) > 0 && Number(port) < 65536))) return res.json({ success: false, error: 'bad_address' });
    stop(req.user.id);
    const connection = { eventId, demo: Boolean(demo), state: 'connecting', log: [], children: [] };
    running.set(req.user.id, connection);
    const note = (chunk) => String(chunk).split('\n').filter(Boolean).forEach((line) => {
      connection.log = [...connection.log, line.trim()].slice(-12);
      if (line.includes('[orbits] connected')) connection.state = 'connected';
      else if (line.includes('disconnected') || line.startsWith('[send]')) connection.state = line.includes('restored') ? 'connected' : 'error';
    });
    const run = (script, args, env) => {
      const child = spawn(process.execPath, [path.join(AGENT_DIR, script), ...args], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
      child.stdout.on('data', note);
      child.stderr.on('data', note);
      child.on('error', (err) => { connection.state = 'error'; note(err.message); });
      connection.children.push(child);
    };
    if (demo) {
      host = '127.0.0.1';
      port = await freePort();
      run('fake-orbits.js', [String(port), '10']);
      await new Promise((r) => setTimeout(r, 500));
    }
    connection.source = `${host}:${port}`;
    // the token goes through the environment so it never shows in the process list
    run('relay-agent.js', ['--host', host, '--port', String(port), '--api', `http://127.0.0.1:${req.socket.localPort}`, '--event-id', eventId, '--log-dir', logDir], { HF_INGEST_TOKEN: req.user.ingestToken });
    return res.json({ success: true });
  });
}

module.exports = { registerTrackBridge };
