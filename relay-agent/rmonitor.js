'use strict';
// RMonitor (MYLAPS Orbits) line parser. Shared by the track laptop agent and the server.

function splitCsv(line) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

/** "HH:MM:SS.mmm" | "MM:SS.mmm" | "SS.mmm" -> milliseconds, or null. Zero and 59:59.999 placeholders are null. */
function timeToMs(str) {
  if (!str || !/^[\d:.]+$/.test(str)) return null;
  const seconds = str.split(':').reduce((acc, part) => acc * 60 + Number(part), 0);
  const ms = Math.round(seconds * 1000);
  if (!Number.isFinite(ms) || ms <= 0 || str.startsWith('00:59:59.999')) return null;
  return ms;
}

const int = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));

function parseLine(line) {
  const text = String(line).replace(/[\x00-\x08\x0b-\x1f]/g, '').trim();
  if (!text.startsWith('$')) return null;
  const f = splitCsv(text);
  switch (f[0]) {
    case '$F':
      return { type: 'heartbeat', lapsToGo: int(f[1]), timeToGo: f[2] || '', timeOfDay: f[3] || '', raceTime: f[4] || '', flag: (f[5] || '').trim() };
    case '$A':
      return { type: 'competitor', reg: f[1], number: f[2], transponder: f[3] || '', firstName: f[4] || '', lastName: f[5] || '', classId: f[7] || '' };
    case '$COMP':
      return { type: 'competitor', reg: f[1], number: f[2], classId: f[3] || '', firstName: f[4] || '', lastName: f[5] || '', extra: f[7] || '' };
    case '$B':
      return { type: 'run', runId: f[1], name: f[2] || '' };
    case '$C':
      return { type: 'class', classId: f[1], name: f[2] || '' };
    case '$E':
      return { type: 'setting', key: f[1], value: f[2] || '' };
    case '$G':
      return { type: 'race', position: int(f[1]), reg: f[2], laps: int(f[3]), totalMs: timeToMs(f[4]) };
    case '$H':
      return { type: 'best', position: int(f[1]), reg: f[2], bestLap: int(f[3]), bestMs: timeToMs(f[4]) };
    case '$J':
      return { type: 'passing', reg: f[1], lapMs: timeToMs(f[2]), totalMs: timeToMs(f[3]) };
    case '$I':
      return { type: 'init' };
    default:
      return null;
  }
}

module.exports = { parseLine, splitCsv, timeToMs };
