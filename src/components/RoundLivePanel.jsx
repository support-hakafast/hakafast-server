import React, { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext.jsx';
import { fmt } from './RelayLive.jsx';
import { useAccount } from './AccountGate.jsx';
import '../assets/Relay.css';

const TEXT = {
  he: {
    title: 'תזמון חי', sessions: 'סשנים',
    start: 'הפעל', finish: 'סיים', reset: 'איפוס', restore: 'שחזור', toResults: 'העברה לתוצאות', add: 'הוספה', name: 'שם הסשן',
    practice: 'אימון', qualifying: 'דירוג', sprint: 'ספרינט', endurance: 'סיבולת', ready: 'ממתין', live: 'פעיל', finished: 'הסתיים',
    nothing: 'אין סשן פעיל. לחצו "הפעל" על אחד הסשנים', waiting: 'ממתין לנתונים מהמסלול', lastData: 'נתון אחרון',
    setup: 'חיבור למסלול וקהל', link: 'קישור לקהל', copy: 'העתקה', copied: 'הועתק', agent: 'הפקודה למחשב במסלול (בתוך התיקייה relay-agent). החליפו את ORBITS_IP',
    logo: 'לוגו', color: 'צבע', teams: 'קבוצות וקארטים', teamsHint: 'הדביקו מ-Excel. כותרות: קארט, טרנספונדר, קבוצה, נהג, קטגוריה. הטעינה מחליפה את הטבלה',
    load: 'טעינת טבלה', unmapped: 'זוהו במסלול בלי שיוך', namePrompt: 'שם קבוצה או נהג לקארט', loaded: 'שורות נטענו',
    sim: 'סימולציה מקובץ לוג', speed: 'מהירות', stop: 'עצירה',
    confirmFinish: 'לסגור את הסשן ולשמור את התוצאות?', confirmReset: 'לאפס את נתוני הסשן?', confirmRestore: 'להחזיר את הנתונים שלפני האיפוס?',
    confirmResults: 'להחליף את תוצאות הסיבוב בתוצאות הסשן?', sent: 'התוצאות הועברו לסיבוב',
    login_required: '', no_rows_or_missing_header: 'חסרה שורת כותרת עם "קארט" או "טרנספונדר"',
    no_live_session: 'קודם הפעילו סשן', empty_log: 'בקובץ אין שורות תזמון', bad_logo: 'הלוגו גדול מ-280KB או שאינו תמונה', offline: 'אין חיבור לשרת',
  },
  en: {
    title: 'Live timing', sessions: 'Sessions',
    start: 'Start', finish: 'Finish', reset: 'Reset', restore: 'Restore', toResults: 'Send to results', add: 'Add', name: 'Session name',
    practice: 'Practice', qualifying: 'Qualifying', sprint: 'Sprint', endurance: 'Endurance', ready: 'Ready', live: 'Live', finished: 'Finished',
    nothing: 'No live session. Press Start on one', waiting: 'Waiting for data from the track', lastData: 'Last data',
    setup: 'Track and audience', link: 'Audience link', copy: 'Copy', copied: 'Copied', agent: 'Command for the track laptop (inside relay-agent). Replace ORBITS_IP',
    logo: 'Logo', color: 'Color', teams: 'Teams and karts', teamsHint: 'Paste from Excel. Headers: kart, transponder, team, driver, class. Loading replaces the table',
    load: 'Load table', unmapped: 'Seen on track, not mapped', namePrompt: 'Team or driver for kart', loaded: 'rows loaded',
    sim: 'Replay a log file', speed: 'Speed', stop: 'Stop',
    confirmFinish: 'Close the session and keep the results?', confirmReset: 'Clear this session’s data?', confirmRestore: 'Bring back the data from before the reset?',
    confirmResults: 'Replace the round results with this session?', sent: 'Results copied to the round',
    login_required: '', no_rows_or_missing_header: 'A header row with kart or transponder is required',
    no_live_session: 'Start a session first', empty_log: 'The file has no timing lines', bad_logo: 'Logo is over 280KB or not an image', offline: 'Server unreachable',
  },
  ar: {
    title: 'التوقيت المباشر', sessions: 'الجلسات',
    start: 'تشغيل', finish: 'إنهاء', reset: 'تصفير', restore: 'استعادة', toResults: 'نقل إلى النتائج', add: 'إضافة', name: 'اسم الجلسة',
    practice: 'تدريب', qualifying: 'تأهيل', sprint: 'سبرينت', endurance: 'تحمل', ready: 'جاهزة', live: 'مباشرة', finished: 'انتهت',
    nothing: 'لا توجد جلسة مباشرة. اضغطوا تشغيل', waiting: 'بانتظار بيانات الحلبة', lastData: 'آخر بيانات',
    setup: 'الحلبة والجمهور', link: 'رابط الجمهور', copy: 'نسخ', copied: 'تم النسخ', agent: 'الأمر لحاسوب الحلبة (داخل relay-agent). استبدلوا ORBITS_IP',
    logo: 'الشعار', color: 'اللون', teams: 'الفرق والسيارات', teamsHint: 'الصقوا من Excel. العناوين: kart, transponder, team, driver, class. التحميل يستبدل الجدول',
    load: 'تحميل الجدول', unmapped: 'ظهرت في الحلبة دون ربط', namePrompt: 'اسم الفريق أو السائق للسيارة', loaded: 'صفوف حُمّلت',
    sim: 'محاكاة من ملف سجل', speed: 'السرعة', stop: 'إيقاف',
    confirmFinish: 'إغلاق الجلسة وحفظ النتائج؟', confirmReset: 'مسح بيانات الجلسة؟', confirmRestore: 'استعادة البيانات السابقة؟',
    confirmResults: 'استبدال نتائج الجولة بنتائج الجلسة؟', sent: 'نُقلت النتائج إلى الجولة',
    login_required: '', no_rows_or_missing_header: 'يلزم صف عناوين يحوي kart أو transponder',
    no_live_session: 'شغّلوا جلسة أولاً', empty_log: 'لا توجد أسطر توقيت في الملف', bad_logo: 'الشعار أكبر من 280KB أو ليس صورة', offline: 'الخادم غير متاح',
  },
};

const TYPES = ['practice', 'qualifying', 'sprint', 'endurance'];

/** The planned session types of a championship round, expressed as timing session types. */
function timingType(planned, raceType) {
  if (planned === 'practice' || planned === 'qualifying') return planned;
  return String(raceType || '').startsWith('endurance') ? 'endurance' : 'sprint';
}

async function readText(file) {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1255').decode(bytes);
  }
}

export default function RoundLivePanel({ championship, roundKey, round, onResults }) {
  const { lang } = useLanguage();
  const x = TEXT[lang] || TEXT.he;
  const { user } = useAccount();
  const [ids, setIds] = useState(null);
  const [relay, setRelay] = useState(null); // { champ, event }
  const [view, setView] = useState(null);
  const [message, setMessage] = useState('');
  const [csv, setCsv] = useState('');
  const [custom, setCustom] = useState({ name: '', type: 'qualifying' });
  const [speed, setSpeed] = useState(10);
  const [copied, setCopied] = useState(false);

  const api = useCallback(async (path, method = 'GET', body) => {
    try {
      const res = await fetch(`/api/relay/admin${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json();
      if (!data.success) {
        setMessage(x[data.error] || data.error);
      }
      return data;
    } catch {
      setMessage(x.offline);
      return { success: false };
    }
  }, [x]);

  const roundName = round.label || roundKey;

  useEffect(() => {
    setIds(null); setRelay(null); setView(null);
    api('/link', 'POST', { championshipId: championship.id, championshipName: championship.name, roundKey, roundName })
      .then((d) => { if (d.success) setIds({ champ: d.championshipId, event: d.eventId }); });
  }, [championship.id, roundKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(async () => {
    if (!ids) return;
    const [admin, pub] = await Promise.all([
      api('/championships'),
      fetch(`/api/relay/events/${ids.event}`).then((r) => r.json()).catch(() => null),
    ]);
    const champ = admin.championships?.find((c) => c.id === ids.champ);
    const event = champ?.events.find((e) => e.id === ids.event);
    if (event) setRelay({ champ, event });
    if (pub?.success) setView(pub);
  }, [ids, api]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 2000);
    return () => clearInterval(timer);
  }, [load]);

  if (!relay) return <div className="live-card"><p>{message || '…'}</p></div>;

  const { champ, event } = relay;
  const path = `/events/${event.id}`;
  const act = async (url, method = 'POST', body) => {
    setMessage('');
    const data = await api(url, method, body);
    await load();
    return data;
  };

  const sessionLabel = (p) => p.label || x[timingType(p.type, round.raceType)];
  const planned = (round.sessions || []).filter((p) => !event.sessions.some((s) => s.name === sessionLabel(p)));

  const createAndStart = async (name, type) => {
    const made = await api(`${path}/sessions`, 'POST', { name, type });
    if (made.success) await act(`${path}/sessions/${made.id}/live`);
  };

  const sendResults = async (s) => {
    if (!window.confirm(x.confirmResults)) return;
    const data = await fetch(`/api/relay/events/${event.id}?session=${s.id}`).then((r) => r.json()).catch(() => null);
    const rows = data?.session?.rows || [];
    if (!rows.length) return;
    onResults(rows.map((r, i) => ({ name: r.name, position: i + 1, kartNumber: r.kart, ...(r.driver ? { drivers: [r.driver] } : {}) })));
    setMessage(x.sent);
  };

  const session = view?.session;
  const isLive = session?.status === 'live';
  const link = `${window.location.origin}/relay/live/${event.id}`;
  const command = `node relay-agent.js --host ORBITS_IP --port 50000 --api ${window.location.origin} --token ${user.ingestToken} --event-id ${event.id}`;
  const flag = String(session?.flag || '').trim().toLowerCase();

  return (
    <div className="live-grid">
      {message && <p className="live-msg" role="status">{message}</p>}

      <section className={`live-card live-now${isLive ? ` is-live live-flag-${flag || 'none'}` : ''}`}>
        {!isLive ? <p>{x.nothing}</p> : (
          <>
            <div className="live-now-head">
              <div><strong>{session.name}</strong><span>{x[session.type]}</span></div>
              {session.timeToGo && <b dir="ltr">{session.timeToGo.split('.')[0]}</b>}
            </div>
            {session.rows.length === 0 ? <p>{x.waiting}</p> : (
              <ol>
                {session.rows.slice(0, 5).map((r) => (
                  <li key={r.reg}>
                    <span>{r.position}</span><em>{r.kart}</em><bdi>{r.name}</bdi><i>{r.laps}</i><i dir="ltr">{fmt(r.bestMs)}</i>
                  </li>
                ))}
              </ol>
            )}
            {session.lastDataAt && <small>{x.lastData} {new Date(session.lastDataAt).toLocaleTimeString()}</small>}
          </>
        )}
      </section>

      <section className="live-card">
        <h4>{x.sessions}</h4>
        <ul className="live-sessions">
          {event.sessions.map((s) => (
            <li key={s.id} className={s.status === 'live' ? 'is-live' : ''}>
              <span><bdi>{s.name}</bdi><small>{x[s.type]} · {x[s.status]}</small></span>
              <span className="live-row">
                {s.status !== 'live' && <button type="button" className="live-btn" onClick={() => act(`${path}/sessions/${s.id}/live`)}>{x.start}</button>}
                {s.status === 'live' && <button type="button" className="live-btn live-btn-stop" onClick={() => window.confirm(x.confirmFinish) && act(`${path}/sessions/${s.id}/finish`)}>{x.finish}</button>}
                {s.status === 'finished' && s.cars > 0 && onResults && <button type="button" className="live-btn quiet" onClick={() => sendResults(s)}>{x.toResults}</button>}
                {s.cars > 0 && <button type="button" className="live-btn quiet" onClick={() => window.confirm(x.confirmReset) && act(`${path}/sessions/${s.id}/reset`)}>{x.reset}</button>}
                {s.hasPreviousRun && <button type="button" className="live-btn quiet" onClick={() => window.confirm(x.confirmRestore) && act(`${path}/sessions/${s.id}/restore`)}>{x.restore}</button>}
              </span>
            </li>
          ))}
          {planned.map((p) => (
            <li key={p.id}>
              <span><bdi>{sessionLabel(p)}</bdi><small>{x[timingType(p.type, round.raceType)]}</small></span>
              <button type="button" className="live-btn" onClick={() => createAndStart(sessionLabel(p), timingType(p.type, round.raceType))}>{x.start}</button>
            </li>
          ))}
        </ul>
        <form className="live-row" onSubmit={async (e) => { e.preventDefault(); const d = await act(`${path}/sessions`, 'POST', custom); if (d.success) setCustom({ ...custom, name: '' }); }}>
          <input value={custom.name} onChange={(e) => setCustom({ ...custom, name: e.target.value })} placeholder={x.name} required />
          <select value={custom.type} onChange={(e) => setCustom({ ...custom, type: e.target.value })}>
            {TYPES.map((v) => <option key={v} value={v}>{x[v]}</option>)}
          </select>
          <button type="submit" className="live-btn quiet">{x.add}</button>
        </form>
      </section>

      <details className="live-card">
        <summary>{x.teams} ({event.teams.length})</summary>
        <p>{x.teamsHint}</p>
        <textarea rows={4} dir="auto" value={csv} onChange={(e) => setCsv(e.target.value)} />
        <div className="live-row">
          <button type="button" className="live-btn" disabled={!csv.trim()} onClick={async () => { const d = await act(`${path}/teams`, 'PUT', { csv }); if (d.success) { setCsv(''); setMessage(`${d.count} ${x.loaded}`); } }}>{x.load}</button>
          <input type="file" accept=".csv,.tsv,.txt" onChange={async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) setCsv(await readText(f)); }} />
        </div>
        {event.seen.some((s) => !s.mapped) && (
          <div className="live-row">
            <span>{x.unmapped}</span>
            {event.seen.filter((s) => !s.mapped).map((s) => (
              <button type="button" className="live-btn quiet" key={`${s.kart}-${s.transponder}`}
                onClick={() => { const team = window.prompt(`${x.namePrompt} ${s.kart}`, s.orbitsName); if (team) act(`${path}/teams`, 'PUT', { teams: [...event.teams, { kart: s.kart, transponder: s.transponder, team }] }); }}>
                {s.kart} {s.orbitsName}
              </button>
            ))}
          </div>
        )}
        {event.teams.length > 0 && (
          <ul className="live-teams">
            {event.teams.map((t, i) => <li key={i}><em>{t.kart || t.transponder}</em><bdi>{t.team || t.driver}</bdi></li>)}
          </ul>
        )}
      </details>

      <details className="live-card">
        <summary>{x.setup}</summary>
        <p>{x.link}: <a href={link} target="_blank" rel="noreferrer" dir="ltr">{link}</a></p>
        <div className="live-row">
          <button type="button" className="live-btn quiet" onClick={() => navigator.clipboard?.writeText(link).then(() => setCopied(true))}>{copied ? x.copied : x.copy}</button>
        </div>
        <p>{x.agent}</p>
        <code className="live-command" dir="ltr">{command}</code>
        <div className="live-row">
          <button type="button" className="live-btn quiet" onClick={() => navigator.clipboard?.writeText(command).then(() => setCopied(true))}>{x.copy}</button>
        </div>
        <div className="live-row">
          <label>{x.logo} <input type="file" accept="image/*" onChange={(e) => { const f = e.target.files[0]; if (!f) return; const reader = new FileReader(); reader.onload = () => act(`/championships/${champ.id}`, 'PATCH', { logo: reader.result }); reader.readAsDataURL(f); }} /></label>
          <label>{x.color} <input type="color" value={champ.color} onChange={(e) => act(`/championships/${champ.id}`, 'PATCH', { color: e.target.value })} /></label>
          {champ.logo && <img src={champ.logo} alt="" />}
        </div>
      </details>

      <details className="live-card">
        <summary>{x.sim}</summary>
        <div className="live-row">
          <label>{x.speed} <input type="number" min="1" max="1000" value={speed} onChange={(e) => setSpeed(e.target.value)} /></label>
          <input type="file" accept=".log,.txt" onChange={async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) await act(`${path}/replay`, 'POST', { log: await readText(f), speed }); }} />
          {event.replaying && <button type="button" className="live-btn quiet" onClick={() => act(`${path}/replay`, 'POST', { stop: true })}>{x.stop}</button>}
        </div>
      </details>
    </div>
  );
}
