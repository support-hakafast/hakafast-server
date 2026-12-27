// Orbits simulator for demos and testing: a timing screen in the browser that sends a real RMonitor feed.
//   node relay-agent/orbits-sim.js            then open http://localhost:8090
// Made-up data. Not MYLAPS software.
'use strict';
const http = require('http');
const net = require('net');

const WEB_PORT = Number(process.argv[2]) || 8090;
const HEAT_SECONDS = 8 * 60;
const DRIVERS = [['7', 'דן', 'כהן'], ['12', 'נועה', 'לוי'], ['23', 'איתי', 'מזרחי'], ['31', 'מאיה', 'פרץ'], ['44', 'יוסי', 'ביטון'], ['58', 'רון', 'אברהם']];

const state = { feed: false, port: 50000, error: '', heat: 0, running: false, elapsed: 0, cars: [] };
const clients = new Set();
let server = null;

// Old timing PCs send Hebrew as Windows-1255
const encode = (text) => Buffer.from([...text].map((c) => {
  const n = c.charCodeAt(0);
  return n >= 0x05d0 && n <= 0x05ea ? n - 0x05d0 + 0xe0 : n < 256 ? n : 63;
}));
const send = (line, to = clients) => to.forEach((s) => s.write(encode(`${line}\r\n`)));

const pad = (n, size = 2) => String(n).padStart(size, '0');
const clock = (ms) => `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}.${pad(ms % 1000, 3)}`;
const lapTime = () => 46000 + Math.floor(Math.random() * 4000);
const ranking = () => [...state.cars].sort((a, b) => (a.best || 9e9) - (b.best || 9e9));
const flag = () => (state.running ? 'Green ' : state.heat ? 'Finish' : '      ');
const heartbeat = () => `$F,9999,"${clock(Math.max(0, HEAT_SECONDS - state.elapsed) * 1000)}","${new Date().toTimeString().slice(0, 8)}","${clock(state.elapsed * 1000)}","${flag()}"`;

function snapshot(to) {
  send(`$I,"${new Date().toTimeString().slice(0, 8)}","sim"`, to);
  send(`$B,${state.heat},"Heat ${state.heat}"`, to);
  DRIVERS.forEach(([n, first, last]) => send(`$A,"${n}","${n}",${100000 + Number(n)},"${first}","${last}","ISR",1`, to));
  ranking().forEach((c, i) => { if (c.laps) send(`$G,${i + 1},"${c.n}",${c.laps},"${clock(c.total)}"`, to); });
}

function startHeat() {
  state.heat += 1;
  state.running = true;
  state.elapsed = 0;
  state.cars = DRIVERS.map(([n, first, last]) => ({ n, name: `${first} ${last}`, laps: 0, total: 0, last: 0, best: 0, next: lapTime() }));
  snapshot(clients);
}

setInterval(() => {
  if (state.running) {
    state.elapsed += 1;
    for (const car of state.cars) {
      while (car.total + car.next <= state.elapsed * 1000) {
        car.total += car.next;
        car.laps += 1;
        car.last = car.next;
        car.best = Math.min(car.best || car.next, car.next);
        car.next = lapTime();
        const position = ranking().indexOf(car) + 1;
        send(`$J,"${car.n}","${clock(car.last)}","${clock(car.total)}"`);
        send(`$G,${position},"${car.n}",${car.laps},"${clock(car.total)}"`);
        send(`$H,${position},"${car.n}",${car.laps},"${clock(car.best)}"`);
      }
    }
    if (state.elapsed >= HEAT_SECONDS) state.running = false;
  }
  send(heartbeat());
}, 1000);

function setFeed(on, port) {
  clients.forEach((s) => s.destroy());
  clients.clear();
  server?.close();
  server = null;
  Object.assign(state, { feed: false, error: '', port: port || state.port });
  if (!on) return;
  server = net.createServer((socket) => {
    clients.add(socket);
    socket.on('error', () => {});
    socket.on('close', () => clients.delete(socket));
    if (state.heat) snapshot([socket]);
  });
  server.on('error', (err) => { state.feed = false; state.error = err.code === 'EADDRINUSE' ? `פורט ${state.port} תפוס, בחרו אחר` : err.message; });
  // exclusive, so a second simulator on the same port is reported instead of silently shared
  server.listen({ port: state.port, host: '0.0.0.0', exclusive: true }, () => { state.feed = true; });
}

const PAGE = `<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><title>מדמה Orbits</title>
<style>
body{margin:0;background:#3a6ea5;font:13px Tahoma,sans-serif;padding:16px}
.win{background:#d4d0c8;border:2px outset #fff;max-width:760px;margin:auto}
.title{background:linear-gradient(90deg,#0a246a,#a6caf0);color:#fff;font-weight:bold;padding:4px 8px}
.tabs{padding:6px 6px 0;border-bottom:2px outset #fff}
button{font:inherit;background:#d4d0c8;border:2px outset #fff;padding:4px 12px;cursor:pointer}
button:active{border-style:inset} .tabs button.on{font-weight:bold;border-bottom:0}
section{padding:12px} fieldset{border:2px groove #fff}
table{width:100%;border-collapse:collapse;background:#fff;border:2px inset #fff;margin-top:8px}
th{background:#d4d0c8;border:1px outset #fff} td,th{padding:3px 8px;text-align:right}
input[type=number]{width:80px;font:inherit} .err{color:#900;font-weight:bold}
.status{border-top:2px inset #fff;padding:3px 8px}
</style>
<div class="win"><div class="title">מדמה Orbits · להדגמה בלבד, נתונים מומצאים</div>
<div class="tabs"><button id="t1" class="on">Timing</button> <button id="t2">Distribution</button></div>
<section id="timing">
<button id="start">התחלת מקצה חדש</button> <button id="finish">סיום מקצה</button> <b id="heat"></b>
<table><thead><tr><th>מק׳</th><th>קארט</th><th>נהג</th><th>הקפות</th><th>אחרונה</th><th>הטובה</th></tr></thead><tbody id="rows"></tbody></table>
</section>
<section id="dist" hidden>
<fieldset><legend>Scoreboard Settings</legend>
<p><label><input type="checkbox" id="feed"> Enable Scoreboard Feed</label></p>
<p><label>TCP/IP Port <input type="number" id="port" value="50000" min="1024" max="65535"></label></p>
<p>Host Information: <bdi dir="ltr" id="ips"></bdi></p><p class="err" id="err"></p>
</fieldset>
</section>
<div class="status" id="status"></div></div>
<script>
const $ = (id) => document.getElementById(id);
const tab = (n) => { $('timing').hidden = n !== 1; $('dist').hidden = n !== 2; $('t1').className = n === 1 ? 'on' : ''; $('t2').className = n === 2 ? 'on' : ''; };
$('t1').onclick = () => tab(1); $('t2').onclick = () => tab(2);
const post = (body) => fetch('/cmd', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(refresh);
$('start').onclick = () => post({ action: 'start' });
$('finish').onclick = () => post({ action: 'finish' });
$('feed').onchange = () => post({ action: 'feed', on: $('feed').checked, port: Number($('port').value) });
const t = (ms) => ms ? (ms / 1000).toFixed(3) : '';
async function refresh() {
  const s = await (await fetch('/state')).json();
  $('heat').textContent = s.heat ? 'Heat ' + s.heat + (s.running ? ' · ' + s.left : ' · הסתיים') : '';
  $('rows').replaceChildren(...s.cars.map((c, i) => { const tr = document.createElement('tr'); [i + 1, c.n, c.name, c.laps, t(c.last), t(c.best)].forEach((v) => tr.insertCell().textContent = v); return tr; }));
  $('feed').checked = s.feed; if (s.feed) $('port').value = s.port; $('err').textContent = s.error; $('ips').textContent = s.ips.join(', ') + ' : ' + s.port;
  $('status').textContent = s.feed ? 'Scoreboard feed: פעיל, ' + s.clients + ' מחוברים' : 'Scoreboard feed: כבוי. מפעילים בלשונית Distribution';
}
setInterval(refresh, 1000); refresh();
</script></html>`;

http.createServer((req, res) => {
  if (req.url === '/state') {
    const ips = Object.values(require('os').networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal).map((i) => i.address);
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify({ ...state, cars: ranking(), clients: clients.size, ips, left: clock(Math.max(0, HEAT_SECONDS - state.elapsed) * 1000).slice(3, 8) }));
  }
  if (req.url === '/cmd' && req.method === 'POST' && req.headers['content-type'] === 'application/json') {
    let body = '';
    req.on('data', (d) => { body += d; });
    return req.on('end', () => {
      let cmd = {};
      try { cmd = JSON.parse(body); } catch { /* ignored */ }
      if (cmd.action === 'start') startHeat();
      if (cmd.action === 'finish') state.running = false;
      if (cmd.action === 'feed') setFeed(Boolean(cmd.on), cmd.port > 1023 && cmd.port < 65536 ? cmd.port : 0);
      setTimeout(() => res.end(), 100);
    });
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.end(PAGE);
}).listen(WEB_PORT, '127.0.0.1', () => console.log(`[orbits-sim] open http://localhost:${WEB_PORT}`));
