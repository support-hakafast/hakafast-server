'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { parseLine } = require('../relay-agent/rmonitor');
const { applyRecord, buildRows, parseTeamsCsv, emptyTiming } = require('../liveTimingRelay');

assert.deepStrictEqual(parseLine('$J,"1234","00:01:02.500","00:10:00.000"'), { type: 'passing', reg: '1234', lapMs: 62500, totalMs: 600000 });
assert.strictEqual(parseLine('$A,"7","7",1234567,"Dan","Levi, Jr","ISR",1').lastName, 'Levi, Jr');
assert.strictEqual(parseLine('$H,1,"7",0,"00:59:59.999"').bestMs, null);
assert.strictEqual(parseLine('junk'), null);
assert.strictEqual(parseTeamsCsv('קארט\tקבוצה\tנהג\n7\tהברקים\tדנה')[0].team, 'הברקים');
assert.strictEqual(parseTeamsCsv('kart,team\n12,"A, B"')[0].team, 'A, B');

const event = { roster: {}, classes: {}, teams: parseTeamsCsv('kart,team\n7,הברקים') };
const session = { type: 'endurance', timing: emptyTiming() };
const feed = (line) => applyRecord(event, session, parseLine(line), 'now');
const log = fs.readFileSync(path.join(__dirname, '..', 'relay-agent', 'sample-endurance.log'), 'utf8');
const lines = log.trim().split('\n').map((l) => l.split('\t')[1]);
lines.forEach(feed);
const rows = buildRows(event, session);
assert.strictEqual(rows.length, 6);
assert(rows.every((r) => r.pitCount === 1), `pits: ${rows.map((r) => r.pitCount)}`);
assert.strictEqual(rows.find((r) => r.kart === '7').name, 'הברקים');
const snapshot = JSON.stringify(rows);

// reconnect: Orbits re-sends the current state, nothing may be double counted
feed('$I,"10:20:00.000","01 jan 26"');
const car = session.timing.cars['7'];
const lastPassing = lines.filter((l) => l.startsWith('$J,"7"')).pop();
feed(lastPassing);
feed(`$G,${car.position},"7",${car.laps},"00:19:00.000"`);
assert.strictEqual(buildRows(event, session).find((r) => r.kart === '7').laps, JSON.parse(snapshot).find((r) => r.kart === '7').laps);
assert.strictEqual(car.history.length, car.laps);

// a new run (lap counts drop after $I) starts clean and keeps the old one
feed('$G,1,"7",0,"00:00:00.000"');
assert.strictEqual(Object.keys(session.timing.cars).length, 1);
assert.strictEqual(Object.keys(session.previousRun.cars).length, 6);
console.log('relay: all checks passed');
