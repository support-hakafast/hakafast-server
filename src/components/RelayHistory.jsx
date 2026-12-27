import React, { useEffect, useState } from 'react';
import { fmt } from './RelayLive.jsx';

const dateLabel = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('he-IL', { weekday: 'short', day: 'numeric', month: 'numeric', year: 'numeric' });
const timeLabel = (at) => new Date(at).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });

/** One row per lap, so Excel can filter by heat, kart or driver. */
function download(date, sessions) {
  // a name starting with = + - @ would run as a formula in Excel
  const cell = (v) => `"${String(v ?? '').replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
  const lines = [['תאריך', 'שעה', 'מקצה', 'מקום', 'קארט', 'נהג', 'הקפה', 'זמן', 'פיטס']];
  sessions.forEach((s) => s.rows.forEach((r) => r.allLaps.forEach((l, i) => lines.push([date, timeLabel(s.startedAt), s.name, r.position, r.kart, r.name, i + 1, fmt(l.ms), l.pit ? 'כן' : '']))));
  const url = URL.createObjectURL(new Blob([`\uFEFF${lines.map((l) => l.map(cell).join(',')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `hakafast-${date}.csv` });
  a.click();
  URL.revokeObjectURL(url);
}

export default function RelayHistory({ eventId }) {
  const [days, setDays] = useState(null);
  const [date, setDate] = useState('');
  const [sessions, setSessions] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState('');
  const load = (path) => fetch(`/api/relay/events/${eventId}/${path}`).then((r) => r.json()).then((d) => { if (!d.success) throw new Error(); return d; });

  useEffect(() => {
    load('days').then((d) => { setDays(d.days); setDate(d.days[0] || ''); }).catch(() => setError('לא ניתן לטעון את ההיסטוריה'));
  }, [eventId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!date) return;
    setSessions(null);
    setError('');
    load(`days/${date}`).then((d) => setSessions(d.sessions)).catch(() => setError('לא ניתן לטעון את היום הזה'));
  }, [eventId, date]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <p className="relay-empty" role="alert">{error}</p>;
  if (!days) return <p className="relay-empty">טוען…</p>;
  if (!days.length) return <p className="relay-empty">עדיין אין מקצים שמורים</p>;
  return (
    <section>
      <div className="relay-tabs">
        <select value={date} onChange={(e) => setDate(e.target.value)} aria-label="תאריך">
          {days.map((d) => <option key={d} value={d}>{dateLabel(d)}</option>)}
        </select>
        <button type="button" disabled={!sessions?.length} onClick={() => download(date, sessions)}>הורדה ל-Excel</button>
      </div>
      {!sessions && <p className="relay-empty">טוען…</p>}
      <p className="relay-note">דחיפה: הקפה עד 1% מהזמן הטוב של הנהג. במרוץ: שינויי מקום בין מעברים בקו הסיום, וטווח תקיפה הוא עד חצי שנייה מהקארט שלפניו בקו.</p>
      {sessions?.map((s) => (
        <React.Fragment key={s.id}>
          <h2 className="relay-heat"><bdi>{s.name.replace(/ · \d{1,2}:\d{2}$/, '')}</bdi> <small>{timeLabel(s.startedAt)}</small></h2>
          <table className="relay-table">
            <thead><tr><th>מק׳</th><th>קארט</th><th className="relay-name">נהג</th><th>הקפות</th><th>פער</th><th>הטובה</th><th>ממוצע</th></tr></thead>
            <tbody>
              {s.rows.map((r) => {
                const key = `${s.id}:${r.reg}`;
                const toggle = () => setOpen(open === key ? '' : key);
                return (
                  <React.Fragment key={r.reg}>
                    <tr onClick={toggle} onKeyDown={(e) => { if (e.key === 'Enter') toggle(); }} tabIndex={0} aria-expanded={open === key}>
                      <td className="relay-pos">{r.position}</td>
                      <td><span className="relay-kart">{r.kart}</span></td>
                      <td className="relay-name">{r.name}</td>
                      <td>{r.laps}</td>
                      <td dir="ltr">{r.gap}</td>
                      <td dir="ltr">{fmt(r.bestMs)}</td>
                      <td dir="ltr">{fmt(r.avgMs)}</td>
                    </tr>
                    {open === key && (
                      <tr className="relay-detail"><td colSpan={7}>
                        <p>הקפות דחיפה <b>{r.pushLaps}</b>{r.spreadMs != null && <> · פיזור זמנים <b dir="ltr">±{(r.spreadMs / 1000).toFixed(3)}</b></>}
                          {r.gained != null && <> · עלה <b>{r.gained}</b> מקומות, ירד <b>{r.lost}</b> · בטווח תקיפה <b>{r.inRange}</b> הקפות</>}</p>
                        כל ההקפות
                        <ol dir="ltr">{r.allLaps.map((l, i) => <li key={i} className={l.ms === r.bestMs ? 'relay-fastest' : ''}>{fmt(l.ms)}{l.pit ? ' PIT' : ''}</li>)}</ol>
                      </td></tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </React.Fragment>
      ))}
    </section>
  );
}
