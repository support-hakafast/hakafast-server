import React, { useCallback, useEffect, useState } from 'react';
import '../assets/Relay.css';

const TYPES = [['practice', 'אימון'], ['qualifying', 'מקצה דירוג'], ['sprint', 'ספרינט'], ['endurance', 'סיבולת']];
const ERRORS = {
  unauthorized: 'מפתח ניהול שגוי',
  HF_RELAY_ADMIN_KEY_not_set: 'לא הוגדר HF_RELAY_ADMIN_KEY בשרת',
  no_rows_or_missing_header: 'לא זוהו שורות. חייבת להיות שורת כותרת עם "קארט" או "טרנספונדר"',
  no_live_session: 'קודם הפעילו סשן',
  empty_log: 'בקובץ אין שורות RMonitor',
  bad_logo: 'הלוגו גדול מדי (עד 280KB) או לא תמונה',
};

/** Excel in Hebrew often saves CSV as windows-1255 rather than UTF-8. */
async function readText(file) {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1255').decode(bytes);
  }
}

export default function RelayAdmin() {
  const [key, setKey] = useState(() => sessionStorage.getItem('hf_relay_key') || '');
  const [draft, setDraft] = useState('');
  const [list, setList] = useState(null);
  const [champId, setChampId] = useState('');
  const [eventId, setEventId] = useState('');
  const [message, setMessage] = useState('');
  const [csv, setCsv] = useState('');
  const [session, setSession] = useState({ name: '', type: 'qualifying', pitLapSec: '' });
  const [speed, setSpeed] = useState(10);

  const api = useCallback(async (path, method = 'GET', body) => {
    const res = await fetch(`/api/relay/admin${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({ success: false, error: `HTTP ${res.status}` }));
    if (!data.success) setMessage(ERRORS[data.error] || data.error);
    return data;
  }, [key]);

  const load = useCallback(async () => {
    if (!key) return;
    const data = await api('/championships');
    if (data.success) setList(data.championships);
    else if (data.error === 'unauthorized') { sessionStorage.removeItem('hf_relay_key'); setKey(''); }
  }, [api, key]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 4000);
    return () => clearInterval(timer);
  }, [load]);

  const act = async (path, method, body) => {
    setMessage('');
    const data = await api(path, method, body);
    await load();
    return data;
  };

  if (!key) {
    return (
      <div className="relay relay-admin" dir="rtl">
        <form className="relay-card" onSubmit={(e) => { e.preventDefault(); setMessage(''); sessionStorage.setItem('hf_relay_key', draft); setKey(draft); }}>
          <h2>ניהול Live Timing</h2>
          <input type="password" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="מפתח ניהול" />
          <button type="submit">כניסה</button>
          {message && <p className="relay-msg">{message}</p>}
        </form>
      </div>
    );
  }
  if (!list) return <div className="relay relay-admin" dir="rtl"><p className="relay-empty">{message || 'טוען…'}</p></div>;

  const champ = list.find((c) => c.id === champId) || list[0];
  const event = champ?.events.find((e) => e.id === eventId) || champ?.events[0];
  const eventPath = event && `/events/${event.id}`;

  const create = async (label, path) => {
    const name = window.prompt(label);
    if (!name) return null;
    return (await act(path, 'POST', { name })).id;
  };

  const uploadLogo = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => act(`/championships/${champ.id}`, 'PATCH', { logo: reader.result });
    reader.readAsDataURL(file);
  };

  const saveTeams = async (text) => {
    const data = await act(`${eventPath}/teams`, 'PUT', { csv: text });
    if (data.success) { setCsv(''); setMessage(`נטענו ${data.count} שורות`); }
  };

  const addTeam = (seen) => {
    const team = window.prompt(`שם קבוצה / נהג לקארט ${seen.kart}`, seen.orbitsName);
    if (team) act(`${eventPath}/teams`, 'PUT', { teams: [...event.teams, { kart: seen.kart, transponder: seen.transponder, team }] });
  };

  return (
    <div className="relay relay-admin" dir="rtl">
      {message && <p className="relay-msg">{message}</p>}

      <section className="relay-card">
        <h2>אליפות ואירוע</h2>
        <div className="relay-row">
          <select value={champ?.id || ''} onChange={(e) => { setChampId(e.target.value); setEventId(''); }}>
            {list.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button type="button" onClick={async () => { const id = await create('שם האליפות', '/championships'); if (id) setChampId(id); }}>+ אליפות</button>
        </div>
        {champ && (
          <>
            <div className="relay-row">
              <label>לוגו <input type="file" accept="image/*" onChange={(e) => uploadLogo(e.target.files[0])} /></label>
              <label>צבע <input type="color" value={champ.color} onChange={(e) => act(`/championships/${champ.id}`, 'PATCH', { color: e.target.value })} /></label>
              {champ.logo && <img className="relay-logo" src={champ.logo} alt="" />}
            </div>
            <div className="relay-row">
              <select value={event?.id || ''} onChange={(e) => setEventId(e.target.value)}>
                {champ.events.map((ev) => <option key={ev.id} value={ev.id}>{ev.name}</option>)}
              </select>
              <button type="button" onClick={async () => { const id = await create('שם האירוע', `/championships/${champ.id}/events`); if (id) setEventId(id); }}>+ אירוע</button>
            </div>
          </>
        )}
      </section>

      {event && (
        <>
          <section className="relay-card">
            <h2>סשנים</h2>
            <p>קישור לקהל: <a href={`/relay/live/${event.id}`} target="_blank" rel="noreferrer">{`${window.location.origin}/relay/live/${event.id}`}</a></p>
            <p>ל-Agent: <code dir="ltr">--event-id {event.id}</code></p>
            {event.sessions.map((s) => (
              <div className={`relay-session ${s.status === 'live' ? 'on' : ''}`} key={s.id}>
                <span>
                  <strong>{s.name}</strong> · {TYPES.find((t) => t[0] === s.type)[1]} · {s.cars} קארטים
                  {s.status === 'live' && ` · ${s.lastDataAt ? `נתון אחרון ${new Date(s.lastDataAt).toLocaleTimeString('he-IL')}` : 'ממתין לנתונים'}`}
                  {s.status === 'finished' && ' · הסתיים'}
                </span>
                <span className="relay-row">
                  {s.status !== 'live' && <button type="button" onClick={() => act(`${eventPath}/sessions/${s.id}/live`, 'POST')}>הפעל</button>}
                  {s.status === 'live' && <button type="button" onClick={() => window.confirm('לסגור את הסשן ולשמור את התוצאות?') && act(`${eventPath}/sessions/${s.id}/finish`, 'POST')}>סיים</button>}
                  {s.cars > 0 && <button type="button" className="ghost" onClick={() => window.confirm('לאפס את הנתונים של הסשן?') && act(`${eventPath}/sessions/${s.id}/reset`, 'POST')}>אפס</button>}
                  {s.hasPreviousRun && <button type="button" className="ghost" onClick={() => window.confirm('להחזיר את הנתונים שלפני האיפוס?') && act(`${eventPath}/sessions/${s.id}/restore`, 'POST')}>שחזר</button>}
                </span>
              </div>
            ))}
            <form
              className="relay-row"
              onSubmit={async (e) => {
                e.preventDefault();
                const data = await act(`${eventPath}/sessions`, 'POST', session);
                if (data.success) setSession({ ...session, name: '' });
              }}
            >
              <input value={session.name} onChange={(e) => setSession({ ...session, name: e.target.value })} placeholder="שם הסשן" required />
              <select value={session.type} onChange={(e) => setSession({ ...session, type: e.target.value })}>
                {TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
              {session.type === 'endurance' && (
                <input type="number" value={session.pitLapSec} onChange={(e) => setSession({ ...session, pitLapSec: e.target.value })} placeholder="סף פיטס בשניות (אוטומטי)" />
              )}
              <button type="submit">+ סשן</button>
            </form>
          </section>

          <section className="relay-card">
            <h2>קבוצות ומיפוי ({event.teams.length})</h2>
            <p>הדביקו מ-Excel או העלו CSV. כותרות: קארט, טרנספונדר, קבוצה, נהג, קטגוריה. הטעינה מחליפה את הטבלה.</p>
            <textarea rows={5} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder={'קארט,קבוצה,נהג\n7,הברקים,דנה'} />
            <div className="relay-row">
              <button type="button" disabled={!csv.trim()} onClick={() => saveTeams(csv)}>טען טבלה</button>
              <input type="file" accept=".csv,.tsv,.txt" onChange={async (e) => { const f = e.target.files[0]; if (f) await saveTeams(await readText(f)); e.target.value = ''; }} />
            </div>
            {event.seen.some((s) => !s.mapped) && (
              <div className="relay-row">
                <span>זוהו ב-Orbits ולא משויכים:</span>
                {event.seen.filter((s) => !s.mapped).map((s) => (
                  <button type="button" className="ghost" key={`${s.kart}-${s.transponder}`} onClick={() => addTeam(s)}>{s.kart} {s.orbitsName}</button>
                ))}
              </div>
            )}
            {event.teams.length > 0 && (
              <table className="relay-table">
                <thead><tr><th>קארט</th><th>טרנספונדר</th><th>קבוצה</th><th>נהג</th><th>קטגוריה</th></tr></thead>
                <tbody>
                  {event.teams.map((t, i) => <tr key={i}><td>{t.kart}</td><td>{t.transponder}</td><td>{t.team}</td><td>{t.driver}</td><td>{t.class}</td></tr>)}
                </tbody>
              </table>
            )}
          </section>

          <section className="relay-card">
            <h2>סימולציה מקובץ לוג</h2>
            <p>מזרים קובץ .log שמור אל הסשן הפעיל.</p>
            <div className="relay-row">
              <label>מהירות ×<input type="number" min="1" max="1000" value={speed} onChange={(e) => setSpeed(e.target.value)} /></label>
              <input type="file" accept=".log,.txt" onChange={async (e) => { const f = e.target.files[0]; if (f) await act(`${eventPath}/replay`, 'POST', { log: await readText(f), speed }); e.target.value = ''; }} />
              {event.replaying && <button type="button" onClick={() => act(`${eventPath}/replay`, 'POST', { stop: true })}>עצור סימולציה</button>}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
