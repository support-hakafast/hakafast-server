#!/usr/bin/env node
'use strict';
// HAKAFAST Relay Agent: listens (read-only) to the Orbits RMonitor feed and forwards it to HAKAFAST.
// No dependencies; Node 18+.
const net = require('net');
const fs = require('fs');
const path = require('path');
const { parseLine } = require('./rmonitor');

const USAGE = `
  node relay-agent.js --scan 192.168.1.50                              find the RMonitor port
  node relay-agent.js --host 192.168.1.50 --port 50000 --record-only   only save the raw feed
  node relay-agent.js --host 192.168.1.50 --port 50000 --api https://YOUR-SERVER --token TOKEN --event-id ID
  node relay-agent.js --replay logs/file.log --speed 10 --api http://localhost:5000 --token TOKEN --event-id ID

  --session-id ID   pin the feed to one session (normally omit: the admin screen picks the live session)
  --log-dir DIR     raw log folder (default ./logs)
  --encoding NAME   text encoding of the feed (default: UTF-8 or Windows-1255, detected per line)
  The token can also come from the HF_INGEST_TOKEN environment variable.
`;

const args = {};

if (process.argv.includes('--scan')) {
  const host = process.argv[process.argv.indexOf('--scan') + 1];
  if (!host) { console.error('usage: node relay-agent.js --scan ORBITS_IP'); process.exit(1); }
  console.log(`[scan] ${host}: looking for a port that sends RMonitor lines (takes ~5s)`);
  const ports = [50000, 60000, 50001, 50002, 50003, 50004, 50005, 50100, 4000, 3000, 2000];
  Promise.all(ports.map((port) => new Promise((resolve) => {
    const socket = net.connect({ host, port });
    let text = '';
    const done = () => { socket.destroy(); resolve({ port, text }); };
    socket.on('data', (d) => { text += d; });
    socket.on('error', done);
    setTimeout(done, 5000);
  }))).then((results) => {
    const hits = results.filter((r) => /^\$[A-Z]/m.test(r.text));
    console.log(hits.length ? `[scan] RMonitor found on port ${hits.map((h) => h.port).join(', ')}` : '[scan] nothing found. Is the RMonitor output enabled in Orbits, and is this laptop on the same network?');
    process.exit(0);
  });
  return;
}

// --record-only true: just save the raw feed, no server needed
const recordOnly = process.argv.includes('--record-only');
if (recordOnly) process.argv.splice(process.argv.indexOf('--record-only'), 1);
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];

const token = args.token || process.env.HF_INGEST_TOKEN;
const eventId = args['event-id'];
if (recordOnly ? !args.host : (!args.api || !token || !eventId || (!args.host && !args.replay))) {
  console.error(USAGE);
  process.exit(1);
}

const url = recordOnly ? '' : `${args.api.replace(/\/+$/, '')}/api/ingest/rmonitor`;
const queue = [];
const MAX_QUEUE = 200000;
let sending = false;
let sent = 0;
let lastError = '';

function enqueue(line, at) {
  if (recordOnly) return;
  const data = parseLine(line);
  if (!data) return;
  queue.push({ at, data });
  if (queue.length > MAX_QUEUE) queue.splice(0, queue.length - MAX_QUEUE);
}

async function flush() {
  if (sending || !queue.length) return;
  sending = true;
  const batch = queue.slice(0, 500);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ eventId, sessionId: args['session-id'] || undefined, records: batch }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    // remove exactly what was sent (the queue may have been trimmed meanwhile)
    const last = queue.indexOf(batch[batch.length - 1]);
    queue.splice(0, last + 1);
    sent += batch.length;
    if (lastError) console.log('[send] connection to HAKAFAST restored');
    lastError = '';
  } catch (err) {
    if (err.message !== lastError) console.error(`[send] ${err.message} (keeping data, will retry)`);
    lastError = err.message;
    await new Promise((r) => setTimeout(r, 2000));
  } finally {
    sending = false;
  }
}
setInterval(flush, 250);

function connect(logStream) {
  let buffer = '';
  let delay = connect.delay || 1000;
  // without --encoding: read raw bytes, then UTF-8 or Windows-1255 (Hebrew) line by line
  const decoder = args.encoding ? new TextDecoder(args.encoding) : null;
  const strict = new TextDecoder('utf-8', { fatal: true });
  const hebrew = new TextDecoder('windows-1255');
  const readText = (line) => {
    if (args.encoding) return line;
    const bytes = Buffer.from(line, 'latin1');
    try { return strict.decode(bytes); } catch { return hebrew.decode(bytes); }
  };
  const socket = net.connect({ host: args.host, port: Number(args.port || 50000) });
  socket.setTimeout(30000); // Orbits sends a heartbeat every second; silence means a dead link
  socket.on('connect', () => {
    connect.delay = 1000;
    delay = 1000;
    console.log(`[orbits] connected to ${args.host}:${args.port || 50000} (read-only)`);
  });
  socket.on('data', (chunk) => {
    buffer += decoder ? decoder.decode(chunk, { stream: true }) : chunk.toString('latin1');
    const lines = buffer.split(/\r\n|\n|\r/);
    buffer = lines.pop();
    const at = new Date().toISOString();
    for (const line of lines.map(readText)) {
      if (!line.trim()) continue;
      logStream.write(`${at}\t${line}\n`);
      enqueue(line, at);
    }
  });
  socket.on('timeout', () => socket.destroy(new Error('no data for 30s')));
  socket.on('error', (err) => console.error(`[orbits] ${err.message}`));
  socket.on('close', () => {
    console.log(`[orbits] disconnected, retrying in ${delay / 1000}s`);
    connect.delay = Math.min(delay * 2, 10000);
    setTimeout(() => connect(logStream), delay);
  });
}

async function replay() {
  const speed = Number(args.speed || 1);
  let previous = null;
  for (const row of fs.readFileSync(args.replay, 'utf8').split(/\r?\n/)) {
    if (!row.trim()) continue;
    const tab = row.indexOf('\t');
    const at = tab > 0 ? Date.parse(row.slice(0, tab)) : NaN;
    if (previous != null && at > previous) await new Promise((r) => setTimeout(r, Math.min(at - previous, 60000) / speed));
    if (!Number.isNaN(at)) previous = at;
    enqueue(tab > 0 ? row.slice(tab + 1) : row, new Date().toISOString());
  }
  while (queue.length) await new Promise((r) => setTimeout(r, 250));
  console.log(`[replay] done, ${sent} records sent`);
  process.exit(0);
}

if (args.replay) {
  replay();
} else {
  const dir = args['log-dir'] || path.join(__dirname, 'logs');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `rmonitor-${new Date().toISOString().replace(/[:.]/g, '-')}.log`);
  console.log(`[log] raw feed saved to ${file}`);
  connect(fs.createWriteStream(file, { flags: 'a' }));
  setInterval(() => console.log(`[status] sent ${sent}, waiting ${queue.length}`), 30000);
}
