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
async function send(method, url, body) {
  const res = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, ...(await res.json()) };
}
const save = (championship, password) => send('POST', '', { championship, password });

async function main() {
  for (let i = 0; ; i++) {
    try { await fetch(BASE); break; } catch (e) {
      if (i > 100) throw e;
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  let r = await send('POST', '', { championships: [] });
  assert.strictEqual(r.success, false, 'anonymous bulk replace must be rejected');
  assert.ok(stored('legacy'), 'bulk replace must not remove data');

  assert.strictEqual((await save({ id: 'legacy', name: 'Hijack' })).success, false, 'edit without password');
  assert.strictEqual((await send('DELETE', '/legacy', {})).success, false, 'delete without password');

  // UI flow: the page posts back adminPassword '' after a reload; the password must survive.
  assert.strictEqual((await save({ id: 'legacy', name: 'Renamed', adminPassword: '' }, 'old-plain')).success, true);
  assert.ok(stored('legacy').adminPassword.startsWith('scrypt$'), 'legacy password gets hashed');
  assert.strictEqual((await send('POST', '/legacy/verify-password', { password: 'old-plain' })).success, true);

  // UI flow: create, edit, change password, delete.
  assert.strictEqual((await save({ id: 'new', name: 'New', adminPassword: 'first-pw' }, '')).success, true);
  assert.ok(!fs.readFileSync(file, 'utf8').includes('first-pw'), 'no plain text on disk');
  const list = await (await fetch(BASE)).json();
  assert.ok(list.championships.every((c) => !('adminPassword' in c)), 'GET must not expose passwords');
  assert.strictEqual(list.championships.find((c) => c.id === 'new').hasPassword, true);
  assert.strictEqual((await save({ id: 'new', name: 'New', adminPassword: 'second-pw' }, 'first-pw')).success, true);
  assert.strictEqual((await send('DELETE', '/new', { password: 'first-pw' })).success, false);
  assert.strictEqual((await send('DELETE', '/new', { password: 'second-pw' })).success, true);

  // Guessing is cut off.
  for (let i = 0; i < 12; i++) r = await send('POST', '/legacy/verify-password', { password: `guess${i}` });
  assert.strictEqual(r.status, 429, 'repeated failures must be rate limited');

  console.log('championship auth: OK');
}

main()
  .catch((e) => { console.error(e.message); process.exitCode = 1; })
  .finally(() => {
    server.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
    server.kill();
  });
