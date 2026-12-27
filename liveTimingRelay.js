'use strict';
// Live timing relay: Championship -> Event -> Session, fed by the track's RMonitor stream.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const installConfig = require('./installConfig');
const security = require('./security');
const { parseLine } = require('./relay-agent/rmonitor');

const SESSION_TYPES = ['practice', 'qualifying', 'sprint', 'endurance'];
const newId = () => crypto.randomBytes(9).toString('hex'); // event ids are the public share links
const emptyTiming = () => ({ cars: {}, flag: '', timeToGo: '', raceTime: '', lapsToGo: null, runName: '', afterInit: false, lastDataAt: null });

function newCar() {
  return { position: null, laps: 0, totalMs: null, lastMs: null, bestMs: null, history: [], pits: [], swaps: [], inferredTransponder: '' };
}

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : null;
}

const dayOf = (at) => new Date(at).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }); // YYYY-MM-DD

/** Keep a finished heat's own competitors: Orbits reuses registration numbers in later heats. */
const snapshot = (event, session) => Object.fromEntries(Object.keys(session.timing.cars).map((reg) => [reg, event.roster[reg]]).filter(([, c]) => c));

function closeSession(event, session) {
  session.status = 'finished';
  session.roster ||= snapshot(event, session);
}

const average = (values) => (values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null);

/** A lap far above the car's usual pace is a pit stop. Slow laps under yellow/red are ignored. */
function detectPit(session, car, lapMs) {
  if (session.type !== 'endurance' || /yellow|red/i.test(session.timing.flag)) return null;
  const clean = car.history.filter((l) => !l.pit).map((l) => l.ms);
  const usual = median(clean.slice(-10));
  if (session.pitLapSec) {
    if (lapMs < session.pitLapSec * 1000) return null;
  } else if (clean.length < 3 || lapMs < Math.max(usual * 1.35, usual + 10000)) return null;
  return { lapMs, lostMs: usual ? Math.max(0, lapMs - usual) : null };
}

/** Apply one parsed record to the event roster and (when there is one) the target session. */
function applyRecord(event, session, rec, at) {
  if (!rec || typeof rec.type !== 'string') return;
  const roster = event.roster;

  if (rec.type === 'competitor') {
    if (!rec.reg) return;
    const prev = roster[rec.reg] || {};
    const next = { ...prev };
    for (const key of ['number', 'transponder', 'firstName', 'lastName', 'classId', 'extra']) {
      if (rec[key]) next[key] = String(rec[key]).slice(0, 80);
    }
    if (session && prev.transponder && next.transponder !== prev.transponder) {
      const car = (session.timing.cars[rec.reg] ||= newCar());
      car.swaps.push({ at, lap: car.laps, from: prev.transponder, to: next.transponder });
    }
    roster[rec.reg] = next;
    return;
  }
  if (rec.type === 'class') { event.classes[rec.classId] = rec.name; return; }
  if (!session) return;

  const timing = session.timing;
  timing.lastDataAt = at;
  if (rec.type === 'init') {
    timing.afterInit = true;
    session.roster ||= snapshot(event, session);
    return;
  }
  if (rec.type === 'run') {
    const hasData = Object.values(timing.cars).some((c) => c.laps > 0);
    if (hasData && timing.runId && rec.runId !== timing.runId) {
      timing.nextRun = { id: rec.runId, name: rec.name };
      session.roster ||= snapshot(event, session);
    } else {
      delete session.roster; // same run after all
      if (session.autoName && !hasData && rec.name) {
        session.name = rec.name;
        session.type = RACE_NAME.test(rec.name) ? 'sprint' : 'practice';
      }
      delete timing.nextRun;
      Object.assign(timing, { runId: rec.runId, runName: rec.name });
    }
    return;
  }
  if (rec.type === 'heartbeat') {
    Object.assign(timing, { flag: rec.flag, timeToGo: rec.timeToGo, raceTime: rec.raceTime, lapsToGo: rec.lapsToGo });
    return;
  }
  if (!rec.reg || !['race', 'best', 'passing'].includes(rec.type)) return;

  // After $I, Orbits either re-sends the same run (reconnect) or starts a new one:
  // the run id changes, lap counts drop, or an unknown car appears from lap zero.
  if ((timing.afterInit || timing.nextRun) && rec.type !== 'best') {
    const known = timing.cars[rec.reg];
    const mostLaps = Math.max(0, ...Object.values(timing.cars).map((c) => c.laps));
    const lower = timing.afterInit && rec.type === 'race' && (known ? (rec.laps || 0) < known.laps : (rec.laps || 0) <= 1 && mostLaps >= 3);
    if (mostLaps > 0 && (timing.nextRun || lower)) return 'new-run';
  }

  session.startedAt ||= at;
  const car = (timing.cars[rec.reg] ||= newCar());
  if (rec.type === 'race') {
    car.position = rec.position;
    if (rec.laps != null) car.laps = rec.laps;
    if (rec.totalMs != null) car.totalMs = rec.totalMs;
  } else if (rec.type === 'best') {
    if (rec.bestMs != null) car.bestMs = rec.bestMs;
  } else if (rec.lapMs != null) {
    // totalMs identifies the passing, so re-sent batches and reconnect dumps are not counted twice
    if (rec.totalMs != null && car.history.some((l) => l.totalMs === rec.totalMs)) return;
    const pit = detectPit(session, car, rec.lapMs);
    if (pit) car.pits.push({ at, lap: car.history.length + 1, ...pit });
    car.history.push({ ms: rec.lapMs, totalMs: rec.totalMs, pit: Boolean(pit) });
    if (car.history.length > 3000) car.history.shift();
    car.lastMs = rec.lapMs;
    if (!car.bestMs || rec.lapMs < car.bestMs) car.bestMs = rec.lapMs;
  }
}

/** Names prepared ahead go to the heat that starts. */
function takeNextNames(event, session) {
  const heat = event.queue?.shift();
  if (!heat) return;
  session.names = { ...session.names, ...heat.names };
  if (heat.title) session.name = heat.title;
}

function cleanNames(input) {
  const names = {};
  Object.entries(input || {}).slice(0, 300).forEach(([kart, name]) => {
    const value = String(name || '').trim().slice(0, 80);
    if (/^[\w-]{1,12}$/.test(kart) && kart !== '__proto__' && value) names[kart] = value;
  });
  return names;
}

/** A finished session never changes; only a new run of Orbits gets through, into a new session. */
function watchFinished(event, session, rec) {
  const timing = session.timing;
  if (rec?.type === 'competitor' || rec?.type === 'class') applyRecord(event, null, rec);
  else if (rec?.type === 'init') timing.afterInit = true;
  else if (rec?.type === 'run') {
    if (timing.runId && rec.runId !== timing.runId) timing.nextRun = { id: rec.runId, name: rec.name };
    else delete timing.nextRun;
  } else if (rec?.type === 'race' || rec?.type === 'passing') {
    const known = timing.cars[rec.reg];
    // $I alone is not enough: a reconnect re-sends the run that was just finished
    const restarted = timing.afterInit && rec.type === 'race' && (known ? (rec.laps || 0) < known.laps : (rec.laps || 0) <= 1);
    return Boolean(timing.nextRun || restarted);
  }
  return false;
}

/** Store a record, closing the session and opening the next one when Orbits starts a new run. */
function ingestRecord(event, session, rec, at) {
  if (session?.status === 'finished') {
    if (!watchFinished(event, session, rec)) return session;
  } else if (applyRecord(event, session, rec, at) !== 'new-run') return session;
  const run = session.timing.nextRun || { id: session.timing.runId, name: '' };
  const time = new Date(at).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' });
  const base = run.name || session.name.replace(/ · \d{1,2}:\d{2}$/, '');
  const next = { id: newId(), name: `${base} · ${time}`, type: session.type, status: 'live', pitLapSec: session.pitLapSec, timing: { ...emptyTiming(), runId: run.id, runName: run.name } };
  if (event.track) next.type = RACE_NAME.test(run.name) ? 'sprint' : 'practice';
  takeNextNames(event, next);
  closeSession(event, session);
  delete session.timing.nextRun;
  session.timing.afterInit = false;
  event.sessions.push(next);
  event.liveSessionId = next.id;
  event.lastSessionId = next.id;
  applyRecord(event, next, rec, at);
  return next;
}

function findMapping(event, competitor) {
  const tx = String(competitor.transponder || '');
  const num = String(competitor.number || '');
  return (tx && event.teams.find((t) => t.transponder === tx))
    || (num && event.teams.find((t) => t.kart === num))
    || null;
}

const RACE_NAME = /race|final|sprint|מרוץ|גמר|ספרינט/i; // Orbits does not say what kind of run it is
const PUSH_MARGIN = 1.01; // within 1% of the driver's own best
const RANGE_MS = 500;

/** How hard the laps were: push laps and consistency, without pits and very slow laps. */
function paceStats(car) {
  const clean = car.history.filter((l) => !l.pit).map((l) => l.ms);
  const best = Math.min(...clean);
  const normal = clean.filter((ms) => ms <= best * 1.1);
  const mean = normal.reduce((a, b) => a + b, 0) / normal.length;
  return {
    pushLaps: clean.filter((ms) => ms <= best * PUSH_MARGIN).length,
    spreadMs: normal.length > 2 ? Math.round(Math.sqrt(normal.reduce((a, ms) => a + (ms - mean) ** 2, 0) / normal.length)) : null,
  };
}

/** Race only, from finish-line crossings: places won and lost, and laps spent close behind another kart. */
function raceStats(cars) {
  const entries = Object.entries(cars);
  const stats = Object.fromEntries(entries.map(([reg]) => [reg, { gained: 0, lost: 0, inRange: 0 }]));
  const laps = Math.max(0, ...entries.map(([, c]) => c.history.length));
  const order = (list, i) => [...list].sort((a, b) => a[1].history[i].totalMs - b[1].history[i].totalMs).map(([reg]) => reg);
  for (let i = 0; i < laps; i += 1) {
    const done = entries.filter(([, c]) => c.history[i]?.totalMs != null);
    order(done, i).forEach((reg, place, all) => {
      if (place && cars[reg].history[i].totalMs - cars[all[place - 1]].history[i].totalMs <= RANGE_MS) stats[reg].inRange += 1;
    });
    if (!i) continue;
    // a pit stop moves places without anyone overtaking
    const racing = done.filter(([, c]) => c.history[i - 1].totalMs != null && !c.history[i].pit && !c.history[i - 1].pit);
    const before = order(racing, i - 1);
    order(racing, i).forEach((reg, place) => {
      const moved = before.indexOf(reg) - place;
      if (moved > 0) stats[reg].gained += moved; else stats[reg].lost -= moved;
    });
  }
  return stats;
}

function buildRows(event, session, full = false) {
  const byBest = session.type === 'practice' || session.type === 'qualifying';
  const race = full && !byBest ? raceStats(session.timing.cars) : null;
  const rows = Object.entries(session.timing.cars).map(([reg, car]) => {
    const comp = session.roster?.[reg] || event.roster[reg] || { number: reg };
    const map = findMapping(event, comp);
    const orbitsName = [comp.firstName, comp.lastName].filter(Boolean).join(' ');
    const typed = session.names?.[comp.number || reg] || ''; // typed during this session
    return {
      reg,
      kart: comp.number || reg,
      name: typed || map?.team || map?.driver || orbitsName || `קארט ${comp.number || reg}`,
      driver: !typed && map?.team ? map.driver : '',
      // a permanent track shows names and times only (classes often reveal age)
      className: event.track ? '' : map?.class || event.classes[comp.classId] || '',
      position: car.position,
      laps: car.laps || car.history.length,
      totalMs: car.totalMs,
      lastMs: car.lastMs,
      bestMs: car.bestMs,
      avgMs: average(car.history.filter((l) => !l.pit).map((l) => l.ms)),
      recent: car.history.slice(-12).map((l) => l.ms),
      pitCount: car.pits.length,
      pitLapTotalMs: car.pits.reduce((sum, p) => sum + p.lapMs, 0),
      pitLostMs: car.pits.reduce((sum, p) => sum + (p.lostMs || 0), 0),
      inPitLap: Boolean(car.history.at(-1)?.pit),
      swaps: car.swaps.length,
      ...(full ? { allLaps: car.history.map((l) => ({ ms: l.ms, pit: l.pit })), ...paceStats(car), ...race?.[reg] } : {}),
    };
  });
  const last = Number.MAX_SAFE_INTEGER;
  rows.sort(byBest
    ? (a, b) => (a.bestMs || last) - (b.bestMs || last)
    : (a, b) => (a.position || last) - (b.position || last) || b.laps - a.laps);
  const leader = rows[0];
  rows.forEach((row, i) => {
    row.position = i + 1;
    row.gap = '';
    if (!i || !leader) return;
    if (byBest) {
      if (row.bestMs && leader.bestMs) row.gap = `+${((row.bestMs - leader.bestMs) / 1000).toFixed(3)}`;
    } else if (leader.laps > row.laps) row.gap = `+${leader.laps - row.laps} הק׳`;
    else if (row.totalMs && leader.totalMs) row.gap = `+${((row.totalMs - leader.totalMs) / 1000).toFixed(3)}`;
  });
  return rows;
}

/** CSV / TSV (pasted from Excel) with a Hebrew or English header row. */
function parseTeamsCsv(text) {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const delim = ['\t', ';', ','].find((d) => lines[0].includes(d)) || ',';
  const cells = (line) => {
    const out = [];
    let cur = '';
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') { cur += '"'; i += 1; } else if (quoted || !cur) quoted = !quoted; else cur += ch;
      } else if (ch === delim && !quoted) { out.push(cur.trim()); cur = ''; } else cur += ch;
    }
    out.push(cur.trim());
    return out;
  };
  const aliases = {
    kart: /^(kart|number|no\.?|#|קארט|מספר|מס['׳]? ?קארט|מספר קארט)$/i,
    transponder: /^(transponder|tx|טרנספונדר|משדר)$/i,
    team: /^(team|קבוצה|שם קבוצה)$/i,
    driver: /^(driver|name|נהג|נהגים|שם|שם נהג)$/i,
    class: /^(class|category|קטגוריה|מקצה)$/i,
  };
  const header = cells(lines[0]);
  const columns = Object.fromEntries(Object.entries(aliases).map(([key, re]) => [key, header.findIndex((h) => re.test(h))]));
  if (columns.kart < 0 && columns.transponder < 0) return [];
  return cleanTeams(lines.slice(1).map((line) => {
    const c = cells(line);
    return Object.fromEntries(Object.entries(columns).map(([key, i]) => [key, i >= 0 ? c[i] : '']));
  }));
}

function cleanTeams(teams) {
  return (Array.isArray(teams) ? teams : []).slice(0, 1000).map((t) => ({
    kart: String(t?.kart || '').trim().slice(0, 12),
    transponder: String(t?.transponder || '').trim().slice(0, 24),
    team: String(t?.team || '').trim().slice(0, 80),
    driver: String(t?.driver || '').trim().slice(0, 160),
    class: String(t?.class || '').trim().slice(0, 40),
  })).filter((t) => t.kart || t.transponder);
}

/** One JSON document per championship: Postgres when DATABASE_URL is set, otherwise a file. */
function createStorage(pool) {
  if (process.env.DATABASE_URL && pool) {
    const ready = pool.query('CREATE TABLE IF NOT EXISTS live_relay (id VARCHAR(32) PRIMARY KEY, data JSONB NOT NULL, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)');
    ready.catch((err) => console.error('[relay] table error:', err.message));
    return {
      async load() { await ready; return (await pool.query("SELECT data FROM live_relay WHERE id NOT LIKE 'day-%'")).rows.map((r) => r.data); },
      async get(id) { await ready; return (await pool.query('SELECT data FROM live_relay WHERE id = $1', [id])).rows[0]?.data || null; },
      async save(doc) {
        await ready;
        await pool.query('INSERT INTO live_relay (id, data) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = CURRENT_TIMESTAMP', [doc.id, JSON.stringify(doc)]);
      },
      async remove(id) { await ready; await pool.query('DELETE FROM live_relay WHERE id = $1', [id]); },
    };
  }
  const dir = path.join(installConfig.getDataDir(), 'live-relay');
  fs.mkdirSync(dir, { recursive: true });
  return {
    async load() {
      return fs.readdirSync(dir).filter((f) => f.endsWith('.json') && !f.startsWith('day-')).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
    },
    async get(id) {
      const file = path.join(dir, `${id}.json`);
      return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
    },
    async save(doc) {
      const file = path.join(dir, `${doc.id}.json`);
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(doc));
      fs.renameSync(`${file}.tmp`, file);
    },
    async remove(id) { fs.rmSync(path.join(dir, `${id}.json`), { force: true }); },
  };
}

function registerLiveTimingRelay(app, { pool, accounts, ownsChampionship }) {
  const storage = createStorage(pool);
  const championships = new Map();
  const dirty = new Set();
  const viewers = new Map(); // eventId -> Set<res>
  const pending = new Set(); // eventIds waiting to be pushed
  const replays = new Map(); // eventId -> timer
  const loaded = storage.load()
    .then((docs) => docs.filter((d) => d.events).forEach((d) => championships.set(d.id, d)))
    .catch((err) => console.error('[relay] load failed:', err.message));

  const flush = () => Promise.all([...dirty].map((id) => {
    dirty.delete(id);
    const doc = championships.get(id);
    return doc && storage.save(doc).catch((err) => { dirty.add(id); console.error('[relay] save failed:', err.message); });
  }));
  setInterval(flush, 3000).unref();
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => flush().finally(() => process.exit(0)));

  // A track runs for years: heats of past days move to one document per day.
  const dayId = (event, date) => `day-${event.id}-${date}`;
  let archiving = false;
  async function archive() {
    if (archiving) return;
    archiving = true;
    const today = dayOf(Date.now());
    try {
      for (const championship of championships.values()) {
        for (const event of championship.events.filter((e) => e.track)) {
          const old = event.sessions.filter((s) => s.startedAt && dayOf(s.startedAt) < today
            && (s.status === 'finished' || dayOf(s.timing.lastDataAt || s.startedAt) < today));
          for (const date of new Set(old.map((s) => dayOf(s.startedAt)))) {
            const moved = old.filter((s) => dayOf(s.startedAt) === date);
            moved.forEach((s) => { if (s.status !== 'finished') closeSession(event, s); });
            const doc = (await storage.get(dayId(event, date))) || { id: dayId(event, date), sessions: [] };
            doc.sessions = [...doc.sessions.filter((s) => !moved.some((m) => m.id === s.id)), ...moved];
            await storage.save(doc); // only then drop them from the live document
            event.sessions = event.sessions.filter((s) => !moved.includes(s));
            event.days = [...new Set([...(event.days || []), date])];
            if (moved.some((s) => s.id === event.liveSessionId)) event.liveSessionId = null;
            if (moved.some((s) => s.id === event.lastSessionId)) event.lastSessionId = null;
            if (!event.sessions.length) {
              const next = trackSession();
              event.sessions.push(next);
              event.liveSessionId = next.id;
              event.lastSessionId = next.id;
            }
            touch(championship, event);
          }
        }
      }
    } catch (err) {
      console.error('[relay] archive failed:', err.message);
    } finally {
      archiving = false;
    }
  }
  const trackSession = () => ({ id: newId(), name: 'מקצה', autoName: true, type: 'practice', status: 'live', pitLapSec: 0, timing: emptyTiming() });
  loaded.then(archive);
  setInterval(archive, 60000).unref();

  function findEvent(eventId) {
    for (const championship of championships.values()) {
      const event = championship.events.find((e) => e.id === eventId);
      if (championship.expires && championship.expires < Date.now()) continue;
      if (event) return { championship, event };
    }
    return null;
  }

  function publicView(championship, event, sessionId) {
    const session = event.sessions.find((s) => s.id === (sessionId || event.liveSessionId))
      || (sessionId ? null : event.sessions.find((s) => s.id === event.lastSessionId));
    return {
      championship: { id: championship.id, name: championship.name, logo: championship.logo, color: championship.color },
      event: { id: event.id, name: event.name },
      sessions: event.sessions.map((s) => ({ id: s.id, name: s.name, type: s.type, status: s.status })),
      liveSessionId: event.liveSessionId,
      session: session && {
        id: session.id, name: session.name, type: session.type, status: session.status,
        flag: session.timing.flag, timeToGo: session.timing.timeToGo, raceTime: session.timing.raceTime,
        lastDataAt: session.timing.lastDataAt, rows: buildRows(event, session),
      },
    };
  }

  function touch(championship, event) {
    dirty.add(championship.id);
    if (event) pending.add(event.id);
  }

  function send(res, championship, event) {
    res.write(`data: ${JSON.stringify(publicView(championship, event))}\n\n`);
  }

  setInterval(() => {
    for (const eventId of pending) {
      pending.delete(eventId);
      const found = findEvent(eventId);
      const set = viewers.get(eventId);
      if (found && set?.size) {
        const frame = `data: ${JSON.stringify(publicView(found.championship, found.event))}\n\n`;
        set.forEach((res) => res.write(frame));
      }
    }
  }, 400).unref();
  setInterval(() => viewers.forEach((set) => set.forEach((res) => res.write(': ping\n\n'))), 25000).unref();

  function ingest(championship, event, records, sessionId) {
    // with nothing live, the last finished session waits for Orbits to start the next run
    const session = sessionId
      ? event.sessions.find((s) => s.id === sessionId && s.status !== 'finished') || null
      : event.sessions.find((s) => s.id === event.liveSessionId && s.status !== 'finished')
        || (!event.liveSessionId && event.sessions.find((s) => s.id === event.lastSessionId && s.status === 'finished')) || null;
    let current = session;
    for (const item of records) current = ingestRecord(event, current, item.data, item.at);
    touch(championship, event);
    return current?.status === 'finished' ? null : current;
  }

  const bearer = (req) => String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');

  // The track laptop authenticates with its organizer's own token.
  async function ingestAuth(req, res, next) {
    await accounts.ready;
    req.user = accounts.byIngestToken(bearer(req));
    if (!req.user) return res.status(401).json({ success: false, error: 'unauthorized' });
    await loaded;
    return next();
  }
  const admin = [accounts.requireUser, async (req, res, next) => { await loaded; next(); }];
  const own = (req, championship) => Boolean(championship) && championship.ownerId === req.user.id;

  app.post('/api/ingest/rmonitor', ingestAuth, (req, res) => {
    const { eventId, sessionId, records, lines } = req.body || {};
    const found = findEvent(eventId);
    if (!found || !own(req, found.championship)) return res.status(404).json({ success: false, error: 'unknown_event' });
    const list = Array.isArray(records) ? records
      : (Array.isArray(lines) ? lines.map((l) => ({ at: new Date().toISOString(), data: parseLine(l) })) : null);
    if (!list) return res.status(400).json({ success: false, error: 'invalid_body' });
    if (replays.has(eventId)) return res.status(409).json({ success: false, error: 'replay_running' });
    const session = ingest(found.championship, found.event, list.filter((item) => item?.data), sessionId);
    return res.json({ success: true, received: list.length, sessionId: session?.id || null });
  });

  // ── Public ────────────────────────────────────────────────────────────────
  app.get('/api/relay/events/:eventId', async (req, res) => {
    await loaded;
    const found = findEvent(req.params.eventId);
    if (!found) return res.status(404).json({ success: false, error: 'unknown_event' });
    return res.json({ success: true, ...publicView(found.championship, found.event, req.query.session) });
  });

  app.get('/api/relay/events/:eventId/stream', async (req, res) => {
    await loaded;
    const found = findEvent(req.params.eventId);
    if (!found) return res.status(404).end();
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' });
    const set = viewers.get(found.event.id) || new Set();
    viewers.set(found.event.id, set.add(res));
    send(res, found.championship, found.event);
    req.on('close', () => set.delete(res));
    return undefined;
  });

  // ── History ── every heat by date, with every lap
  const heatsOf = (event) => event.sessions.filter((s) => s.startedAt && Object.keys(s.timing.cars).length);

  app.get('/api/relay/events/:eventId/days', async (req, res) => {
    await loaded;
    const found = findEvent(req.params.eventId);
    if (!found) return res.status(404).json({ success: false, error: 'unknown_event' });
    const days = new Set([...(found.event.days || []), ...heatsOf(found.event).map((s) => dayOf(s.startedAt))]);
    return res.json({ success: true, days: [...days].sort().reverse() });
  });

  app.get('/api/relay/events/:eventId/days/:date', async (req, res) => {
    await loaded;
    const found = findEvent(req.params.eventId);
    const { date } = req.params;
    if (!found || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(404).json({ success: false, error: 'unknown_event' });
    const { event } = found;
    try {
      const stored = (await storage.get(dayId(event, date)))?.sessions || [];
      const current = heatsOf(event).filter((s) => dayOf(s.startedAt) === date);
      const sessions = [...stored.filter((s) => !current.some((c) => c.id === s.id)), ...current]
        .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
        .map((s) => ({ id: s.id, name: s.name, type: s.type, status: s.status, startedAt: s.startedAt, rows: buildRows(event, s, true) }));
      return res.json({ success: true, sessions });
    } catch (err) {
      console.error('[relay] history failed:', err.message);
      return res.status(503).json({ success: false, error: 'unavailable' });
    }
  });

  // ── Permanent track ── one link that never expires
  app.get('/api/tracks', admin, (req, res) => {
    res.json({ success: true, tracks: [...championships.values()].filter((c) => c.isTrack && own(req, c)).map((c) => ({ eventId: c.events[0].id, name: c.name })) });
  });

  app.post('/api/tracks', admin, (req, res) => {
    const name = text(req.body?.name);
    if (req.user.guest) return res.status(403).json({ success: false, error: 'account_required' });
    if (!name) return res.status(400).json({ success: false, error: 'invalid' });
    if ([...championships.values()].filter((c) => c.isTrack && own(req, c)).length >= 10) return res.status(400).json({ success: false, error: 'too_many' });
    const c = { id: newId(), ref: '', ownerId: req.user.id, isTrack: true, name, logo: '', color: '#e10600', events: [] };
    const session = trackSession();
    const event = { id: newId(), ref: '', track: true, name: '', sessions: [session], teams: [], roster: {}, classes: {}, liveSessionId: session.id, lastSessionId: session.id };
    c.events.push(event);
    championships.set(c.id, c);
    touch(c, event);
    return res.json({ success: true, eventId: event.id });
  });

  // ── Names ── owner, or anyone holding the event's edit key
  function namesAccess(req, res, key) {
    const found = findEvent(req.params.eventId);
    const owner = found && accounts.userOf(req)?.id === found.championship.ownerId;
    if (found && (owner || (found.event.editKey && security.timingSafeEqualStr(String(key || ''), found.event.editKey)))) return { ...found, owner };
    res.status(403).json({ success: false, error: 'forbidden' });
    return null;
  }

  app.get('/api/names/:eventId', async (req, res) => {
    await Promise.all([loaded, accounts.ready]);
    const found = namesAccess(req, res, req.query.key);
    if (!found) return undefined;
    const { championship, event } = found;
    if (!event.editKey) { event.editKey = crypto.randomBytes(12).toString('hex'); touch(championship); }
    const session = event.sessions.find((s) => s.id === (req.query.session || event.liveSessionId)) || event.sessions.at(-1);
    const rows = session ? buildRows(event, session).map((r) => ({ kart: r.kart, typed: session.names?.[r.kart] || '', auto: r.name })) : [];
    // karts named before they crossed the line
    Object.entries(session?.names || {}).forEach(([kart, name]) => { if (!rows.some((r) => r.kart === kart)) rows.push({ kart, typed: name, auto: '' }); });
    rows.sort((a, b) => a.kart.localeCompare(b.kart, undefined, { numeric: true }));
    return res.json({ success: true, key: found.owner ? event.editKey : '', sessionId: session?.id || '', sessions: event.sessions.map((s) => ({ id: s.id, name: s.name })), rows, queue: event.queue || [] });
  });

  // a whole list at once: for the heat that is running, or waiting for the next one
  app.put('/api/names/:eventId/list', async (req, res) => {
    await Promise.all([loaded, accounts.ready]);
    const found = namesAccess(req, res, req.body?.key);
    if (!found) return undefined;
    const names = cleanNames(req.body.names);
    if (req.body.next) {
      if (Object.keys(names).length) found.event.queue = [...(found.event.queue || []), { title: '', names }].slice(0, 40);
    } else {
      const session = found.event.sessions.find((s) => s.id === req.body.sessionId);
      if (!session) return res.status(400).json({ success: false, error: 'invalid' });
      session.names = { ...session.names, ...names };
    }
    touch(found.championship, found.event);
    return res.json({ success: true, count: Object.keys(names).length });
  });

  // the whole day ahead: each new heat takes the next entry
  app.put('/api/names/:eventId/queue', async (req, res) => {
    await Promise.all([loaded, accounts.ready]);
    const found = namesAccess(req, res, req.body?.key);
    if (!found) return undefined;
    found.event.queue = (Array.isArray(req.body.heats) ? req.body.heats : []).slice(0, 40)
      .map((h) => ({ title: text(h?.title).slice(0, 60), names: cleanNames(h?.names) }))
      .filter((h) => Object.keys(h.names).length);
    touch(found.championship, found.event);
    return res.json({ success: true, count: found.event.queue.length });
  });

  app.put('/api/names/:eventId', async (req, res) => {
    await Promise.all([loaded, accounts.ready]);
    const found = namesAccess(req, res, req.body?.key);
    if (!found) return undefined;
    const session = found.event.sessions.find((s) => s.id === req.body.sessionId);
    const kart = text(req.body.kart).slice(0, 12);
    if (!session || !/^[\w-]+$/.test(kart) || kart === '__proto__') return res.status(400).json({ success: false, error: 'invalid' });
    const names = { ...session.names };
    const name = text(req.body.name).slice(0, 80);
    if (name) names[kart] = name; else delete names[kart];
    if (Object.keys(names).length > 300) return res.status(400).json({ success: false, error: 'too_many' });
    session.names = names;
    touch(found.championship, found.event);
    return res.json({ success: true });
  });

  // ── Organizer ─────────────────────────────────────────────────────────────
  app.get('/api/relay/admin/championships', admin, (req, res) => {
    res.json({
      success: true,
      championships: [...championships.values()].filter((c) => own(req, c)).map((c) => ({
        id: c.id, name: c.name, logo: c.logo, color: c.color,
        events: c.events.map((e) => ({
          id: e.id, name: e.name, liveSessionId: e.liveSessionId, teams: e.teams,
          replaying: replays.has(e.id),
          seen: Object.values(e.roster).map((r) => ({ kart: r.number || '', transponder: r.transponder || '', orbitsName: [r.firstName, r.lastName].filter(Boolean).join(' '), mapped: Boolean(findMapping(e, r)) })),
          sessions: e.sessions.map((s) => ({ id: s.id, name: s.name, type: s.type, status: s.status, pitLapSec: s.pitLapSec, cars: Object.keys(s.timing.cars).length, hasPreviousRun: Boolean(s.previousRun), lastDataAt: s.timing.lastDataAt })),
        })),
      })),
    });
  });

  const text = (v) => String(v || '').trim().slice(0, 80);

  function applyBranding(c, body) {
    if (body.logo !== undefined) {
      const logo = String(body.logo || '');
      if (logo && (!/^data:image\/(png|jpe?g|webp|gif|svg\+xml);base64,/.test(logo) || logo.length > 400_000)) return false;
      c.logo = logo;
    }
    if (/^#[0-9a-f]{6}$/i.test(body.color || '')) c.color = body.color;
    return true;
  }

  app.patch('/api/relay/admin/championships/:id', admin, (req, res) => {
    const c = championships.get(req.params.id);
    if (!own(req, c)) return res.status(404).json({ success: false, error: 'not_found' });
    if (!applyBranding(c, req.body || {})) return res.status(400).json({ success: false, error: 'bad_logo' });
    touch(c);
    c.events.forEach((e) => pending.add(e.id));
    return res.json({ success: true });
  });

  // A championship round owns one timing event; create the pair on first use.
  app.post('/api/relay/admin/link', admin, (req, res) => {
    const ref = text(req.body?.championshipId);
    const roundKey = text(req.body?.roundKey);
    if (!ref || !roundKey) return res.status(400).json({ success: false, error: 'invalid' });
    if (!ownsChampionship(req.user.id, ref)) return res.status(404).json({ success: false, error: 'not_found' });
    let c = [...championships.values()].find((x) => x.ref === ref && own(req, x));
    if (!c) {
      c = { id: newId(), ref, ownerId: req.user.id, name: '', logo: '', color: '#e10600', events: [] };
      championships.set(c.id, c);
    }
    c.name = text(req.body.championshipName) || c.name;
    let event = c.events.find((e) => e.ref === roundKey);
    if (!event) {
      // the team/kart table usually carries over from the previous round
      event = { id: newId(), ref: roundKey, name: '', sessions: [], teams: [...(c.events.at(-1)?.teams || [])], roster: {}, classes: {}, liveSessionId: null, lastSessionId: null };
      c.events.push(event);
    }
    event.name = text(req.body.roundName) || event.name;
    touch(c, event);
    return res.json({ success: true, championshipId: c.id, eventId: event.id });
  });

  function withEvent(handler) {
    return [...admin, (req, res) => {
      const found = findEvent(req.params.eventId);
      if (!found || !own(req, found.championship)) return res.status(404).json({ success: false, error: 'unknown_event' });
      const session = req.params.sessionId ? found.event.sessions.find((s) => s.id === req.params.sessionId) : null;
      if (req.params.sessionId && !session) return res.status(404).json({ success: false, error: 'unknown_session' });
      const result = handler(req, found, session);
      if (result?.error) return res.status(400).json({ success: false, ...result });
      touch(found.championship, found.event);
      return res.json({ success: true, ...result });
    }];
  }
  const base = '/api/relay/admin/events/:eventId';

  app.put(`${base}/teams`, ...withEvent((req, { event }) => {
    const teams = req.body?.csv !== undefined ? parseTeamsCsv(req.body.csv) : cleanTeams(req.body?.teams);
    if (req.body?.csv !== undefined && !teams.length) return { error: 'no_rows_or_missing_header' };
    event.teams = teams;
    return { count: teams.length };
  }));

  app.post(`${base}/sessions`, ...withEvent((req, { event }) => {
    const name = text(req.body?.name);
    if (!name || !SESSION_TYPES.includes(req.body?.type)) return { error: 'invalid' };
    const session = { id: newId(), name, type: req.body.type, status: 'ready', pitLapSec: Number(req.body.pitLapSec) || null, timing: emptyTiming() };
    event.sessions.push(session);
    return { id: session.id };
  }));

  app.post(`${base}/sessions/:sessionId/:action`, ...withEvent((req, { event }, session) => {
    const { action } = req.params;
    if (action === 'live') {
      event.sessions.forEach((s) => { if (s.status === 'live') s.status = 'ready'; });
      session.status = 'live';
      if (!Object.keys(session.timing.cars).length) takeNextNames(event, session);
      event.liveSessionId = session.id;
      event.lastSessionId = session.id;
    } else if (action === 'finish') {
      closeSession(event, session);
      if (event.liveSessionId === session.id) event.liveSessionId = null;
    } else if (action === 'reset') {
      delete session.startedAt;
      session.previousRun = { at: new Date().toISOString(), cars: session.timing.cars };
      session.timing = emptyTiming();
    } else if (action === 'restore' && session.previousRun) {
      session.timing.cars = session.previousRun.cars;
      session.previousRun = null;
    } else return { error: 'unknown_action' };
    return {};
  }));

  // Replay a saved .log into the live session, keeping the original pacing divided by `speed`.
  app.post(`${base}/replay`, ...withEvent((req, { championship, event }) => {
    clearTimeout(replays.get(event.id));
    replays.delete(event.id);
    if (req.body?.stop) return {};
    if (!event.liveSessionId) return { error: 'no_live_session' };
    const speed = Math.min(Math.max(Number(req.body?.speed) || 10, 1), 1000);
    const items = String(req.body?.log || '').split(/\r?\n/).map((row) => {
      const tab = row.indexOf('\t');
      return { t: tab > 0 ? Date.parse(row.slice(0, tab)) : NaN, data: parseLine(tab > 0 ? row.slice(tab + 1) : row) };
    }).filter((i) => i.data);
    if (!items.length) return { error: 'empty_log' };
    let index = 0;
    let virtual = items.find((i) => !Number.isNaN(i.t))?.t || 0;
    const step = () => {
      virtual += 250 * speed;
      const batch = [];
      // lines without timestamps are fed 20 per tick
      while (index < items.length && (Number.isNaN(items[index].t) ? batch.length < 20 : items[index].t <= virtual)) {
        batch.push({ at: new Date().toISOString(), data: items[index].data });
        index += 1;
      }
      if (batch.length) ingest(championship, event, batch);
      if (index < items.length) replays.set(event.id, setTimeout(step, 250));
      else replays.delete(event.id);
      pending.add(event.id);
    };
    replays.set(event.id, setTimeout(step, 0));
    return { lines: items.length };
  }));

  async function createQuick(user, { name, track }) {
    await loaded;
    const c2 = {
      id: newId(), ref: '', ownerId: user.id, quick: true, createdAt: Date.now(), expires: user.expires || 0,
      name: text(name) || 'בדיקה מהירה', track: text(track), logo: '', color: '#e10600', events: [],
    };
    const session = { id: newId(), name: 'אימון', type: 'practice', status: 'live', pitLapSec: 0, timing: emptyTiming() };
    const event = { id: newId(), ref: '', name: c2.track, sessions: [session], teams: [], roster: {}, classes: {}, liveSessionId: session.id, lastSessionId: session.id };
    c2.events.push(event);
    championships.set(c2.id, c2);
    touch(c2, event);
    return { eventId: event.id, name: c2.name, track: c2.track };
  }

  async function listQuick(ownerId) {
    await loaded;
    return [...championships.values()]
      .filter((c2) => c2.quick && c2.ownerId === ownerId && !(c2.expires && c2.expires < Date.now()))
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((c2) => ({ eventId: c2.events[0].id, name: c2.name, track: c2.track }));
  }

  return {
    createQuick,
    listQuick,
    ownsEvent: (userId, eventId) => findEvent(eventId)?.championship.ownerId === userId,
  };
}

module.exports = { registerLiveTimingRelay, createStorage, applyRecord, ingestRecord, buildRows, parseTeamsCsv, emptyTiming };
