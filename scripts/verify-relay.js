'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { parseLine } = require('../relay-agent/rmonitor');
const { applyRecord, ingestRecord, buildRows, parseTeamsCsv, emptyTiming } = require('../liveTimingRelay');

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

// a new run (lap counts drop after $I) closes the session and opens the next, keeping both
const night = { roster: {}, classes: {}, teams: [], sessions: [], liveSessionId: 'a' };
let current = { id: 'a', name: 'אימון', type: 'practice', status: 'live', timing: emptyTiming() };
night.sessions.push(current);
const run = (line) => { current = ingestRecord(night, current, parseLine(line), new Date().toISOString()); };
['$B,1,"Heat 1"', '$G,1,"7",4,"00:04:00.000"', '$J,"7","00:00:50.000","00:04:00.000"'].forEach(run);
['$I,"1","x"', '$B,1,"Heat 1"', '$G,1,"7",4,"00:04:00.000"'].forEach(run);
assert.strictEqual(night.sessions.length, 1, 'a reconnect is not a new session');
night.queue = [{ title: 'Final 2', names: { 9: 'Dana' } }, { title: 'Final 3', names: { 7: 'Ron' } }];
['$I,"2","x"', '$B,2,"Heat 2"', '$G,1,"9",0,"00:00:00.000"', '$J,"9","00:00:49.000","00:00:49.000"'].forEach(run);
assert.strictEqual(night.sessions.length, 2);
assert.strictEqual(night.sessions[0].status, 'finished');
assert.strictEqual(night.sessions[0].timing.cars['7'].laps, 4);
assert.strictEqual(night.liveSessionId, current.id);
assert.strictEqual(current.name, 'Final 2');
assert.deepStrictEqual(Object.keys(current.timing.cars), ['9']);
assert.strictEqual(buildRows(night, current)[0].avgMs, 49000);
assert.strictEqual(buildRows(night, current)[0].name, 'Dana', 'prepared names reach the new heat');
assert.deepStrictEqual(night.queue.map((h) => h.title), ['Final 3']);
// Finish pressed while Orbits keeps running, then a new run without $I: nothing dropped, nothing overwritten
const s0 = { id: 'a', name: 'Heat 1', type: 'practice', status: 'live', timing: emptyTiming() };
const day = { roster: {}, classes: {}, teams: [], sessions: [s0], liveSessionId: 'a', lastSessionId: 'a' };
let at = s0;
const go = (line) => { at = ingestRecord(day, at, parseLine(line), '2026-01-01T10:00:00Z'); };
['$B,1,"Heat 1"', '$G,1,"7",5,"00:05:00.000"'].forEach(go);
s0.status = 'finished';
day.liveSessionId = null;
['$I,"1","x"', '$B,1,"Heat 1"', '$G,1,"7",5,"00:05:00.000"'].forEach(go); // reconnect re-sends the finished run
assert.strictEqual(day.sessions.length, 1);
['$B,2,"Heat 2"', '$G,1,"7",1,"00:01:00.000"'].forEach(go);
assert.strictEqual(day.sessions.length, 2);
['$B,3,"Heat 3"', '$G,1,"7",1,"00:01:00.000"'].forEach(go); // no $I
assert.deepStrictEqual(day.sessions.map((x) => x.timing.cars['7'].laps), [5, 1, 1]);
// the next heat's $A arrives before its first lap: the finished heat keeps its own names
const h1 = { id: 'h', name: 'Heat 1', type: 'practice', status: 'live', timing: emptyTiming() };
const two = { roster: {}, classes: {}, teams: [], sessions: [h1], liveSessionId: 'h', lastSessionId: 'h' };
let cur = h1;
['$B,1,"Heat 1"', '$A,"7","7",1,"Dana","","ISR",1', '$G,1,"7",3,"00:03:00.000"', '$I,"1","x"', '$B,2,"Heat 2"', '$A,"7","7",1,"Ron","","ISR",1', '$G,1,"7",1,"00:01:00.000"']
  .forEach((l) => { cur = ingestRecord(two, cur, parseLine(l), '2026-01-01T10:00:00Z'); });
assert.deepStrictEqual(two.sessions.map((x) => buildRows(two, x)[0].name), ['Dana', 'Ron']);
// finish-line stats: kart 2 starts behind, passes kart 1 on lap 2 and stays close
const duel = { type: 'sprint', timing: emptyTiming() };
const grid = { roster: {}, classes: {}, teams: [] };
['$J,"1","00:00:50.000","00:00:50.000"', '$J,"2","00:00:50.300","00:00:50.300"',
  '$J,"2","00:00:49.000","00:01:39.300"', '$J,"1","00:00:49.500","00:01:39.500"']
  .forEach((l) => applyRecord(grid, duel, parseLine(l), '2026-01-01T10:00:00Z'));
assert.deepStrictEqual(buildRows(grid, duel, true).map((r) => [r.kart, r.gained, r.lost, r.inRange]).sort(), [['1', 0, 1, 1], ['2', 1, 0, 1]]);
assert.strictEqual(buildRows(grid, { ...duel, type: 'practice' }, true)[0].gained, undefined, 'no places in practice');
console.log('relay: all checks passed');
