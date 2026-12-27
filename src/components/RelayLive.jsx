import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import HakafastLogo from './HakafastLogo.jsx';
import RelayHistory from './RelayHistory.jsx';
import '../assets/Relay.css';

const TYPE_LABEL = { practice: 'אימון', qualifying: 'דירוג', sprint: 'ספרינט', endurance: 'סיבולת' };

export function fmt(ms) {
  if (!ms) return '—';
  const h = Math.floor(ms / 3600000);
  const m = Math.floor(ms / 60000) % 60;
  const s = ((ms % 60000) / 1000).toFixed(3).padStart(6, '0');
  if (h) return `${h}:${String(m).padStart(2, '0')}:${s}`;
  return m ? `${m}:${s}` : (ms / 1000).toFixed(3);
}

export default function RelayLive() {
  const { eventId } = useParams();
  const [picked, setPicked] = useState('');
  const [data, setData] = useState(null);
  const [online, setOnline] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState('');

  const [history, setHistory] = useState(false);

  // the stream always carries the live (or last live) session
  useEffect(() => {
    const source = new EventSource(`/api/relay/events/${eventId}/stream`);
    source.onmessage = (e) => { setData(JSON.parse(e.data)); setOnline(true); setError(''); };
    source.onerror = () => {
      setOnline(false);
      if (source.readyState === EventSource.CLOSED) setError('האירוע לא נמצא');
    };
    return () => source.close();
  }, [eventId]);

  // archived results of another session
  const [archive, setArchive] = useState(null);
  useEffect(() => {
    setArchive(null);
    if (!picked) return;
    fetch(`/api/relay/events/${eventId}?session=${picked}`).then((r) => r.json()).then((d) => setArchive(d.session || null));
  }, [eventId, picked]);

  if (!data) return <div className="relay" dir="rtl"><p className="relay-empty">{error || 'טוען…'}</p></div>;

  const session = picked ? archive : data.session;
  const fastest = Math.min(...(session?.rows || []).map((r) => r.bestMs || Infinity));
  const endurance = session?.type === 'endurance';
  const flag = String(session?.flag || '').toLowerCase();

  return (
    <div className="relay" dir="rtl" style={data.championship.color && data.championship.color !== '#e10600' ? { '--relay-brand': data.championship.color } : undefined}>
      <header className="relay-head">
        <HakafastLogo to="/" className="relay-hf" />
        {data.championship.logo && <img src={data.championship.logo} alt="" />}
        <div>
          <h1>{data.championship.name}</h1>
          <p>{data.event.name}{session ? ` · ${session.name} (${TYPE_LABEL[session.type]})` : ''}</p>
        </div>
        <div className="relay-clock">
          {session?.status === 'live' && session.timeToGo && <strong dir="ltr">{session.timeToGo.split('.')[0]}</strong>}
          <span className={`relay-flag relay-flag--${flag}`}>
            {session?.status === 'finished' ? 'תוצאות סופיות' : !online ? 'מתחבר…' : session?.status === 'live' ? 'שידור חי' : 'ממתין'}
          </span>
        </div>
      </header>

      <nav className="relay-tabs">
        <button type="button" className={picked || history ? '' : 'on'} onClick={() => { setPicked(''); setHistory(false); }}>חי</button>
        <button type="button" className={history ? 'on' : ''} onClick={() => setHistory(true)}>היסטוריה</button>
        {data.sessions.map((s) => (
          <button type="button" key={s.id} className={picked === s.id && !history ? 'on' : ''} onClick={() => { setPicked(s.id); setHistory(false); }}>{s.name}</button>
        ))}
      </nav>

      {history ? <RelayHistory eventId={eventId} /> : !session?.rows?.length ? <p className="relay-empty">אין עדיין נתונים</p> : (
        <table className="relay-table">
          <thead>
            <tr>
              <th>מק׳</th><th>קארט</th><th className="relay-name">קבוצה / נהג</th><th>הקפות</th><th>פער</th>
              <th>אחרונה</th><th>הטובה</th>{endurance && <th>פיטס</th>}
            </tr>
          </thead>
          <tbody>
            {session.rows.map((r) => (
              <React.Fragment key={r.reg}>
              <tr onClick={() => setOpen(open === r.reg ? '' : r.reg)} onKeyDown={(e) => { if (e.key === 'Enter') setOpen(open === r.reg ? '' : r.reg); }} tabIndex={0} aria-expanded={open === r.reg}>
                <td className="relay-pos">{r.position}</td>
                <td><span className="relay-kart">{r.kart}</span></td>
                <td className="relay-name">
                  {r.name}
                  {(r.driver || r.className) && <small>{[r.driver, r.className].filter(Boolean).join(' · ')}</small>}
                </td>
                <td>{r.laps}</td>
                <td dir="ltr">{r.gap}</td>
                <td dir="ltr" className={r.inPitLap ? 'relay-pit' : ''}>{r.inPitLap ? 'PIT' : fmt(r.lastMs)}</td>
                <td dir="ltr" className={r.bestMs === fastest ? 'relay-fastest' : ''}>{fmt(r.bestMs)}</td>
                {endurance && (
                  <td>
                    {r.pitCount}
                    {r.pitCount > 0 && <small dir="ltr">{fmt(r.pitLapTotalMs)}</small>}
                    {r.swaps > 0 && <small>הוחלף קארט</small>}
                  </td>
                )}
              </tr>
              {open === r.reg && (
                <tr className="relay-detail">
                  <td colSpan={endurance ? 8 : 7}>
                    ממוצע <b dir="ltr">{fmt(r.avgMs)}</b> · הקפות אחרונות
                    <ol dir="ltr">{(r.recent || []).map((ms, i) => <li key={i} className={ms === r.bestMs ? 'relay-fastest' : ''}>{fmt(ms)}</li>)}</ol>
                  </td>
                </tr>
              )}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      )}
      {endurance && <p className="relay-note">פיטס מזוהה לפי הקפה ארוכה במיוחד. הזמן המוצג הוא סך זמן הקפות הפיטס.</p>}
    </div>
  );
}
