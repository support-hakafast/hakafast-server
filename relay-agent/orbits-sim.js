// Orbits simulator for demos and testing: a timing screen in the browser that sends a real RMonitor feed.
//   node relay-agent/orbits-sim.js            then open http://localhost:8090
// Made-up data. Not MYLAPS software.
'use strict';
const http = require('http');
const net = require('net');

const WEB_PORT = Number(process.argv[2]) || 8090;
const HEAT_SECONDS = 8 * 60;
const DRIVERS = [['7', 'דן', 'כהן'], ['12', 'נועה', 'לוי'], ['23', 'איתי', 'מזרחי'], ['31', 'מאיה', 'פרץ'], ['44', 'יוסי', 'ביטון'], ['58', 'רון', 'אברהם']];

const state = { feed: false, port: 50000, error: '', heat: 0, running: false, flag: '', elapsed: 0, cars: [], passings: [] };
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
const flag = () => (state.flag || '').padEnd(6);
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
  state.flag = 'Green';
  state.passings = [];
  state.elapsed = 0;
  state.cars = DRIVERS.map(([n, first, last]) => ({ n, name: `${first} ${last}`, laps: 0, total: 0, last: 0, best: 0, next: lapTime() }));
  snapshot(clients);
}

setInterval(() => {
  if (state.running) {
    state.elapsed += 1;
    for (const car of state.cars) {
      while (!car.done && car.total + car.next <= state.elapsed * 1000) {
        car.total += car.next;
        car.laps += 1;
        car.last = car.next;
        car.best = Math.min(car.best || car.next, car.next);
        car.next = lapTime() * (state.flag === 'Green' ? 1 : 1.6);
        car.next = Math.round(car.next);
        car.done = state.flag === 'Finish';
        state.passings.push({ n: car.n, name: car.name, laps: car.laps, lap: car.last, elapsed: car.total, at: new Date().toTimeString().slice(0, 8), flag: state.flag, best: car.last === car.best, hits: 90 + Math.floor(Math.random() * 90), strength: 100 + Math.floor(Math.random() * 30) });
        state.passings = state.passings.slice(-60);
        const position = ranking().indexOf(car) + 1;
        send(`$J,"${car.n}","${clock(car.last)}","${clock(car.total)}"`);
        send(`$G,${position},"${car.n}",${car.laps},"${clock(car.total)}"`);
        send(`$H,${position},"${car.n}",${car.laps},"${clock(car.best)}"`);
      }
    }
    if (state.elapsed >= HEAT_SECONDS) state.flag = 'Finish';
    if (state.cars.every((c) => c.done)) state.running = false;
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

const PAGE = `<!doctype html><html dir="ltr"><meta charset="utf-8"><title>Orbits 5 simulator (HAKAFAST test tool)</title>
<style>
*{box-sizing:border-box}body{margin:0;font:12px Segoe UI,Tahoma,sans-serif;background:#fff;color:#111;height:100vh;display:flex;flex-direction:column}
.menu{background:#f0f0f0;border-bottom:1px solid #ccc;padding:2px 8px;display:flex;gap:14px}
.head{display:flex;gap:24px;align-items:center;padding:6px 10px}
.sim{background:#ffd400;font-weight:700;padding:6px 10px;line-height:1.2}
.head .r{margin-left:auto;text-align:right}
nav{background:#000;display:flex}nav button{background:none;border:0;color:#fff;font:700 12px Segoe UI,sans-serif;padding:6px 34px;cursor:pointer}nav button.on{background:#d9230f}
main{flex:1;display:flex;min-height:0}
aside{width:170px;border-right:1px solid #ccc;flex:none;overflow:auto}
aside h3{background:#000;color:#fff;font-size:12px;margin:0;padding:4px 8px}
aside button{display:block;width:100%;text-align:left;background:#fff;border:0;border-bottom:1px solid #eee;padding:5px 8px;font:inherit;cursor:pointer}aside button:hover{background:#e8f0fe}
aside b{display:block;padding:5px 8px}
.page{flex:1;display:flex;flex-direction:column;min-width:0}.page[hidden]{display:none}
.run{display:flex;gap:40px;align-items:center;padding:6px 10px;background:#eee;font-weight:700}
.flags{padding:5px;display:flex;gap:4px;border-bottom:1px solid #ccc}.flags button{font:700 18px Segoe UI;width:44px;height:30px;border:1px solid #bbb;background:#fafafa;cursor:pointer}.flags button.on{border:2px inset #333;background:#ddd}
.split{flex:1;display:flex;min-height:0}.split>div{overflow:auto;flex:1}.split>div+div{border-left:4px solid #ddd}
table{width:100%;border-collapse:collapse;white-space:nowrap}th{position:sticky;top:0;background:#f0f0f0;border:1px solid #ccc;font-weight:400}td,th{padding:1px 6px;text-align:left}
td.no{background:#1a8f1a;color:#fff;text-align:right}td.best{background:#1a8f1a;color:#fff}
.chart{height:150px;border-top:4px solid #ddd;overflow:auto;display:flex;gap:4px;padding:4px}
.col{flex:none;width:36px;text-align:center}.col h4{margin:0;background:#888;color:#fff}.col span{display:block;border:2px solid #1a8f1a;margin-top:2px;font-weight:700}
fieldset{margin:8px 0}dialog{width:380px;border:1px solid #888}dialog h4{margin:0 0 8px}.feedrow{display:flex;gap:30px;align-items:center;padding:16px;border-bottom:1px solid #ddd}.feedrow b{width:130px}.feedrow span{flex:1}.feedrow i{width:14px;height:14px;border-radius:50%;background:#d9230f}.feedrow i.on{background:#1a8f1a}input[type=number]{width:80px}.err{color:#c00;font-weight:700}
footer{border-top:1px solid #ccc;background:#f0f0f0;padding:2px 8px}
</style>
<div class="menu"><span>File</span><span>View</span><span>Scoreboard</span><span>Tools</span><span>Help</span></div>
<div class="head"><div class="sim" dir="rtl">מדמה לבדיקות · לא תוכנת MYLAPS<br>נתונים מומצאים</div>
<div><b id="date"></b><br><b id="clock"></b></div><div><b>Demo Kart Track</b><br><b>Official practice</b></div>
<div class="r">Orbits 5 layout<br>HAKAFAST test tool</div></div>
<nav><button>Setup</button><button>Registration</button><button id="t1" class="on">Timing</button><button id="t2">Distribution</button><button>Processing</button><button>Championship</button></nav>
<main>
<aside id="a1"><h3>Select a Run</h3><b id="runsel">-</b><h3>Timing tasks</h3><button id="new">Create a new run</button><button>Edit run details</button><button>Clear results</button><h3>View tasks</h3><button>Show passing monitor</button><button>Show track chart</button><h3>Publish tasks</h3><button>Export passings</button><button>Print results</button></aside>
<aside id="a2" hidden><h3>Scoreboard tasks</h3><button id="settings">Scoreboard settings</button><button>Hold Scoreboard feed</button><button>Refresh Scoreboard feed</button><button>Reset Scoreboard feed</button><h3>MYLAPS.com tasks</h3><button>Upload to MYLAPS.com</button></aside>
<div class="page" id="timing">
<div class="run"><span id="run">No run</span><span>Elapsed <span id="elapsed">0:00</span></span></div>
<div class="flags"><button data-f="Green" title="Green flag" style="color:#1a8f1a">&#9873;</button><button data-f="Yellow" title="Yellow flag" style="color:#e0a800">&#9873;</button><button data-f="Red" title="Red flag" style="color:#d9230f">&#9873;</button><button data-f="Finish" title="Finish flag">&#127937;</button><button id="stop" title="Stop" style="color:#d9230f">&#9940;</button></div>
<div class="split"><div><table><thead><tr><th>#</th><th>No.</th><th>Name</th><th>Laps</th><th>Lap Tm</th><th>Elapsed Tm</th><th>Passing Tm</th><th>Hits</th><th>Strength</th></tr></thead><tbody id="passings"></tbody></table></div>
<div><table><thead><tr><th>Pos</th><th>No.</th><th>Name</th><th>Last Tm</th><th>Best Tm</th><th>Laps</th><th>Total Tm</th><th>Diff</th></tr></thead><tbody id="rows"></tbody></table></div></div>
<div class="chart" id="chart"></div>
</div>
<div class="page" id="dist" hidden>
<div class="run"><span>Select a run for on the scoreboard</span></div>
<div class="feedrow"><b>Scoreboard feed</b><span id="host"></span><i id="dot"></i></div>
<div class="feedrow"><b>XML Export</b><span></span><i></i></div>
<div class="feedrow"><b>Web feed</b><span>Status: Idle</span><i></i></div>
<p class="err" id="err" dir="rtl"></p>
<dialog id="dlg"><h4>Scoreboard Settings</h4>
<p><label><input type="checkbox" id="feed"> <b>Enable Scoreboard Feed</b></label></p>
<fieldset><legend>Host Information</legend>
<p><label>TCP/IP Port: <input type="number" id="port" value="50000" min="1024" max="65535"></label></p>
<p>IP address: <span id="ips"></span></p></fieldset>
<p style="text-align:right"><button id="ok">OK</button> <button id="cancel">Cancel</button></p></dialog>
</div></main>
<footer id="status"></footer>
<script>
const $ = (id) => document.getElementById(id);
const tab = (n) => { for (const [k, v] of [['timing', 1], ['a1', 1], ['dist', 2], ['a2', 2]]) $(k).hidden = v !== n; $('t1').className = n === 1 ? 'on' : ''; $('t2').className = n === 2 ? 'on' : ''; };
$('t1').onclick = () => tab(1); $('t2').onclick = () => tab(2);
const post = (body) => fetch('/cmd', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(refresh);
$('new').onclick = () => post({ action: 'start' });
$('stop').onclick = () => post({ action: 'stop' });
document.querySelectorAll('[data-f]').forEach((b) => { b.onclick = () => post({ action: 'flag', flag: b.dataset.f }); });
let feed = {};
$('settings').onclick = () => { $('feed').checked = feed.on; $('port').value = feed.port; $('dlg').showModal(); };
$('cancel').onclick = () => $('dlg').close();
$('ok').onclick = () => { $('dlg').close(); post({ action: 'feed', on: $('feed').checked, port: Number($('port').value) }); };
const t = (ms) => { if (!ms) return ''; const m = Math.floor(ms / 60000); const sec = ((ms % 60000) / 1000).toFixed(3); return m ? m + ':' + sec.padStart(6, '0') : sec; };
const row = (cells, classes = {}) => { const tr = document.createElement('tr'); cells.forEach((v, i) => { const td = tr.insertCell(); td.textContent = v; if (classes[i]) td.className = classes[i]; }); return tr; };
async function refresh() {
  const s = await (await fetch('/state')).json();
  $('date').textContent = new Date().toLocaleDateString('he-IL'); $('clock').textContent = new Date().toTimeString().slice(0, 8);
  $('run').textContent = $('runsel').textContent = s.heat ? 'Heat ' + s.heat + (s.running ? '' : ' (stopped)') : 'No run';
  $('elapsed').textContent = Math.floor(s.elapsed / 60) + ':' + String(s.elapsed % 60).padStart(2, '0');
  document.querySelectorAll('[data-f]').forEach((b) => { b.className = s.running && s.flag === b.dataset.f ? 'on' : ''; });
  $('passings').replaceChildren(...s.passings.slice().reverse().map((p, i) => row([s.passings.length - i, p.n, p.name, p.laps, t(p.lap), t(p.elapsed), p.at, p.hits, p.strength], { 1: 'no', 4: p.best ? 'best' : '' })));
  const lead = s.cars[0];
  $('rows').replaceChildren(...s.cars.map((c, i) => row([i + 1, c.n, c.name, t(c.last), t(c.best), c.laps, t(c.total), i && c.best && lead.best ? t(c.best - lead.best) : ''], { 1: 'no' })));
  const most = Math.max(0, ...s.cars.map((c) => c.laps));
  $('chart').replaceChildren(...Array.from({ length: most }, (_, i) => { const d = document.createElement('div'); d.className = 'col'; const h = document.createElement('h4'); h.textContent = i + 1; d.append(h, ...s.cars.filter((c) => c.laps > i).map((c) => { const x = document.createElement('span'); x.textContent = c.n; return x; })); return d; }));
  feed = { on: s.feed, port: s.port };
  $('dot').className = s.feed ? 'on' : '';
  $('host').textContent = 'Host: ' + (s.ips[0] || 'localhost') + ':' + s.port;
  $('err').textContent = s.error; $('ips').textContent = s.ips.join(', ');
  $('status').textContent = s.feed ? 'Scoreboard feed: port ' + s.port + ', ' + s.clients + ' connected' : 'Scoreboard feed: disabled (Distribution tab, Scoreboard settings)';
}
setInterval(refresh, 1000); refresh();
</script></html>`;

http.createServer((req, res) => {
  if (req.url === '/state') {
    const ips = Object.values(require('os').networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal).map((i) => i.address);
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify({ ...state, cars: ranking(), clients: clients.size, ips }));
  }
  if (req.url === '/cmd' && req.method === 'POST' && req.headers['content-type'] === 'application/json') {
    let body = '';
    req.on('data', (d) => { body += d; });
    return req.on('end', () => {
      let cmd = {};
      try { cmd = JSON.parse(body); } catch { /* ignored */ }
      if (cmd.action === 'start') startHeat();
      if (cmd.action === 'flag' && state.heat && ['Green', 'Yellow', 'Red', 'Finish'].includes(cmd.flag)) {
        state.flag = cmd.flag;
        state.running = true;
      }
      if (cmd.action === 'stop') state.running = false;
      if (cmd.action === 'feed') setFeed(Boolean(cmd.on), cmd.port > 1023 && cmd.port < 65536 ? cmd.port : 0);
      setTimeout(() => res.end(), 100);
    });
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.end(PAGE);
}).listen(WEB_PORT, '127.0.0.1', () => console.log(`[orbits-sim] open http://localhost:${WEB_PORT}`));
