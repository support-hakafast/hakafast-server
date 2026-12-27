/**
 * Championship API authorization check — run: node scripts/verify-championship-auth.js
 * Boots server.js against a temporary data dir, so real data is never touched.
 */
const { spawn } = require('child_process');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = 5000 + Math.floor(Math.random() * 1000) + 1000;
const BASE = `http://127.0.0.1:${PORT}/api/championships`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-champ-'));
const file = path.join(dir, 'championships.json');
fs.writeFileSync(file, JSON.stringify([{ id: 'legacy', name: 'Legacy', adminPassword: 'old-plain', rounds: [] }]));

const server = spawn(process.execPath, ['server.js'], {
  cwd: path.join(__dirname, '..'),
  env: { ...process.env, PORT: String(PORT), HF_DATA_DIR: dir, DATABASE_URL: '' },
  stdio: 'ignore',
});

const stored = (id) => JSON.parse(fs.readFileSync(file, 'utf8')).find((c) => c.id === id);
const ROOT = BASE.replace('/api/championships', '');
let cookie = '';
async function call(method, url, body, headers = {}) {
  const res = await fetch(ROOT + url, { method, headers: { 'Content-Type': 'application/json', cookie, ...headers }, body: body && JSON.stringify(body) });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  return { status: res.status, ...(await res.json()) };
}
const send = (method, url, body) => call(method, `/api/championships${url}`, body);
const save = (championship) => send('POST', '', { championship });
const list = async () => (await call('GET', '/api/championships')).championships;
async function signUp(email) {
  cookie = '';
  const r = await call('POST', '/api/account/register', { email, password: 'long-enough-pw' });
  assert.strictEqual(r.success, true, 'register');
  return { cookie, token: r.user.ingestToken };
}

async function main() {
  for (let i = 0; ; i++) {
    try { await fetch(BASE); break; } catch (e) {
      if (i > 100) throw e;
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  assert.strictEqual((await save({ id: 'x', name: 'Anon' })).status, 401, 'anonymous write');
  assert.deepStrictEqual(await list(), [], 'anonymous sees nothing');

  const alice = await signUp('alice@example.test');
  assert.strictEqual((await save({ id: 'a1', name: 'Alice Cup' })).success, true);
  assert.deepStrictEqual((await list()).map((c) => c.id), ['a1'], 'legacy stays hidden');
  const link = await call('POST', '/api/relay/admin/link', { championshipId: 'a1', championshipName: 'Alice Cup', roundKey: 'r1' });
  assert.strictEqual(link.success, true);

  // A second organizer on the same server can neither see nor touch any of it.
  const bob = await signUp('bob@example.test');
  assert.deepStrictEqual(await list(), []);
  assert.strictEqual((await save({ id: 'a1', name: 'Hijack' })).status, 404);
  assert.strictEqual((await send('DELETE', '/a1')).status, 404);
  assert.deepStrictEqual((await call('GET', '/api/relay/admin/championships')).championships, []);
  assert.strictEqual((await call('POST', '/api/relay/admin/link', { championshipId: 'a1', roundKey: 'r1' })).status, 404);
  assert.strictEqual((await call('POST', `/api/relay/admin/events/${link.eventId}/sessions`, { name: 'x', type: 'practice' })).status, 404);
  assert.strictEqual((await call('PUT', `/api/relay/admin/events/${link.eventId}/teams`, { teams: [] })).status, 404);
  const feed = (token) => call('POST', '/api/ingest/rmonitor', { eventId: link.eventId, records: [] }, { authorization: `Bearer ${token}` });
  assert.strictEqual((await feed(bob.token)).status, 404, 'another organizer’s token cannot feed the event');
  assert.strictEqual((await feed('nope')).status, 401);
  assert.strictEqual((await feed(alice.token)).status, 200);

  // Claiming a championship from before accounts needs its password.
  assert.strictEqual((await send('POST', '/claim', { name: 'Legacy', password: 'wrong' })).success, false);
  assert.strictEqual((await send('POST', '/claim', { name: 'Legacy', password: 'old-plain' })).success, true);
  assert.deepStrictEqual((await list()).map((c) => c.id), ['legacy']);
  assert.ok(!stored('legacy').adminPassword);
  cookie = alice.cookie;
  assert.deepStrictEqual((await list()).map((c) => c.id), ['a1'], 'claimed championship belongs to bob only');

  // UI flow: event plans are never sent by GET, so a reloaded page posts them back as null.
  const plan = (n) => ({ title: n });
  const rnd = (id, extra) => ({ id, label: id, ...extra });
  await save({
    id: 'plans', name: 'Plans',
    rounds: [rnd('r1', { eventPlan: plan('one') }), rnd('r2', { eventPlan: plan('two') })],
    divisions: [{ id: 'd1', name: 'D1', rounds: [rnd('r3', { eventPlan: plan('three') })] }],
  });
  const reload = async () => {
    const c = (await list()).find((x) => x.id === 'plans');
    const all = [...c.rounds, ...c.divisions.flatMap((d) => d.rounds)];
    assert.ok(all.every((x) => !('eventPlan' in x)), 'GET must not expose event plans');
    all.forEach((x) => { x.eventPlan = null; }); // what normalizeRound() does in the browser
    return c;
  };
  const planOf = (id) => {
    const c = stored('plans');
    return [...c.rounds, ...c.divisions.flatMap((d) => d.rounds)].find((x) => x.id === id)?.eventPlan;
  };

  let champ = await reload();
  champ.name = 'Plans renamed';
  await save(champ);
  for (const [id, n] of [['r1', 'one'], ['r2', 'two'], ['r3', 'three']]) {
    assert.deepStrictEqual(planOf(id), plan(n), `${id} plan must survive an unrelated edit`);
  }

  champ = await reload();
  champ.rounds[0].label = 'Changed';
  champ.rounds[1].eventPlan = plan('replaced');
  champ.divisions[0].rounds[0].label = 'Changed too';
  await save(champ);
  assert.strictEqual(stored('plans').rounds[0].label, 'Changed');
  assert.deepStrictEqual(planOf('r1'), plan('one'));
  assert.deepStrictEqual(planOf('r2'), plan('replaced'), 'a new plan replaces the old one');
  assert.strictEqual(stored('plans').divisions[0].rounds[0].label, 'Changed too');
  assert.deepStrictEqual(planOf('r3'), plan('three'));

  champ = await reload();
  champ.rounds.shift();
  champ.divisions[0].rounds = [];
  await save(champ);
  assert.deepStrictEqual(stored('plans').rounds.map((x) => x.id), ['r2'], 'deleted round stays deleted');
  assert.deepStrictEqual(stored('plans').divisions[0].rounds, []);
  assert.deepStrictEqual(planOf('r2'), plan('replaced'));

  // Guessing is cut off.
  let r;
  for (let i = 0; i < 12; i++) r = await call('POST', '/api/account/login', { email: 'alice@example.test', password: `guess${i}` });
  assert.strictEqual(r.status, 429, 'repeated failures must be rate limited');

  console.log('championship auth: OK');
}

main()
  .catch((e) => { console.error(e.message); process.exitCode = 1; })
  .finally(() => {
    server.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
    server.kill();
  });
