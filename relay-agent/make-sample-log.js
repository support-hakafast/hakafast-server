'use strict';
// Writes sample-endurance.log: a synthetic 6-kart, 20-minute race with pit stops.
const fs = require('fs');
const path = require('path');

const pad = (n, w = 2) => String(n).padStart(w, '0');
const clock = (ms) => `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}.${pad(ms % 1000, 3)}`;
let seed = 7;
const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

const karts = [7, 12, 23, 31, 44, 58].map((n, i) => ({ reg: String(n), n, base: 48000 + i * 350, total: 0, laps: 0, best: Infinity, bestLap: 0 }));
const START = Date.parse('2026-01-01T10:00:00Z');
const out = [];
const add = (ms, line) => out.push([ms, line]);

add(0, '$I,"10:00:00.000","01 jan 26"');
add(0, '$B,5,"Endurance Final"');
for (const k of karts) add(0, `$A,"${k.reg}","${k.n}",${100000 + k.n},"Kart","${k.n}","ISR",1`);

const passings = [];
for (const k of karts) {
  let t = 0;
  for (let lap = 1; ; lap += 1) {
    const pit = lap === 10 + (k.n % 4) ? 42000 : 0;
    const lapMs = Math.round(k.base + rand() * 900 + pit);
    t += lapMs;
    if (t > 20 * 60000) break;
    passings.push({ k, lapMs, t });
  }
}
passings.sort((a, b) => a.t - b.t);
for (const { k, lapMs, t } of passings) {
  k.laps += 1;
  k.total = t;
  if (lapMs < k.best) { k.best = lapMs; k.bestLap = k.laps; }
  const order = [...karts].sort((a, b) => b.laps - a.laps || a.total - b.total);
  add(t, `$J,"${k.reg}","${clock(lapMs)}","${clock(t)}"`);
  order.forEach((o, i) => { if (o.laps) add(t, `$G,${i + 1},"${o.reg}",${o.laps},"${clock(o.total)}"`); });
  add(t, `$H,1,"${k.reg}",${k.bestLap},"${clock(k.best)}"`);
}
for (let s = 0; s <= 1200; s += 1) add(s * 1000, `$F,9999,"${clock((1200 - s) * 1000)}","${clock(36000000 + s * 1000)}","${clock(s * 1000)}","${s === 1200 ? 'Finish' : 'Green'} "`);

out.sort((a, b) => a[0] - b[0]);
fs.writeFileSync(path.join(__dirname, 'sample-endurance.log'), out.map(([ms, l]) => `${new Date(START + ms).toISOString()}\t${l}`).join('\n') + '\n');
console.log(`wrote ${out.length} lines`);
