import React, { useCallback, useEffect, useState } from 'react';
import HakafastLogo from './HakafastLogo.jsx';
import '../assets/Relay.css';
import '../assets/ChampionshipPage.css';

async function call(url, body) {
  try {
    const res = await fetch(url, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return await res.json();
  } catch {
    return { success: false, error: 'offline' };
  }
}

// Hebrew in a URL turns into %D7… when shared, so only a Latin track name goes into the link
const slug = (track) => (track || '').trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/^-+|-+$/g, '');
const audienceLink = (e) => [window.location.origin, 'live', slug(e.track), e.eventId].filter(Boolean).join('/');

/** A race for today with no sign-up: open, double-click a file at the track, share the link. */
export default function QuickTest() {
  const [events, setEvents] = useState([]);
  const [form, setForm] = useState({ track: '', name: '' });
  const [live, setLive] = useState(null);
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState('');
  const current = events[0];

  const refresh = useCallback(() => call('/api/quick/mine').then((d) => { if (d.success) setEvents(d.events); }), []);
  useEffect(() => { refresh(); }, [refresh]);

  useEffect(() => {
    if (!current) return undefined;
    const load = () => call(`/api/relay/events/${current.eventId}`).then((d) => { if (d.success) setLive(d); });
    load();
    const timer = setInterval(load, 2000);
    return () => clearInterval(timer);
  }, [current?.eventId]); // eslint-disable-line react-hooks/exhaustive-deps

  const create = async (e) => {
    e.preventDefault();
    setMessage('');
    const d = await call('/api/quick/start', form);
    if (d.success) { setLive(null); refresh(); } else setMessage(d.error === 'rate_limited' ? 'יותר מדי ניסיונות. נסו שוב בעוד דקה' : 'אין חיבור לשרת');
  };

  const demo = async () => {
    const log = await fetch('/api/quick/sample').then((r) => r.text());
    await call(`/api/relay/admin/events/${current.eventId}/replay`, { log, speed: 10 });
  };

  const lastData = live?.session?.lastDataAt;
  const flowing = lastData && Date.now() - Date.parse(lastData) < 20000;
  const link = current && audienceLink(current);

  return (
    <main className="quick-page cp-page" dir="rtl" lang="he">
      <header><HakafastLogo to="/" /><h1>בדיקה מהירה</h1><p>בלי הרשמה. נשמר ליום אחד</p></header>
      {message && <p className="account-error" role="alert">{message}</p>}

      {current && (
        <section className="live-card">
          <h4><bdi>{current.name}</bdi> {current.track && <small>· <bdi>{current.track}</bdi></small>}</h4>
          <ol className="track-steps">
            <li className={flowing ? 'done' : 'current'}>
              <h5>חיבור מהמסלול</h5>
              <p>במחשב Windows שנמצא ברשת של המסלול (גם מחשב ה-Orbits עצמו) מורידים ולוחצים פעמיים. לא מתקינים כלום. צריך אינטרנט, אפשר נקודה חמה מהטלפון</p>
              <a className="track-btn" href={`/api/quick/connect/${current.eventId}`} download>הורדת קובץ החיבור</a>
              <p>אם Windows מזהיר: "מידע נוסף" ואז "הפעל בכל זאת". הקובץ אישי, לא לשתף</p>
              <details className="orbits-help">
                <summary>החלון השחור לא מוצא את Orbits?</summary>
                <ol>
                  <li>ב-Orbits פותחים את הלשונית Distribution</li>
                  <li>לוחצים Scoreboard Settings ומסמנים Enable Scoreboard Feed</li>
                  <li>רושמים את מספר הפורט שמופיע שם (לרוב 50000)</li>
                  <li>במחשב ה-Orbits: מקש Windows, כותבים cmd, ואז ipconfig. רושמים את IPv4 Address</li>
                  <li>בחלון השחור מקלידים את הכתובת ואת הפורט, ולוחצים Enter</li>
                  <li>עדיין לא? בדקו ששני המחשבים באותו Wi-Fi או כבל רשת</li>
                </ol>
              </details>
            </li>
            <li className={flowing ? 'done' : ''}>
              <h5>נתונים מהמסלול</h5>
              <p className={`track-state ${flowing ? 'flowing' : ''}`} role="status">{flowing ? `נתונים מגיעים, ${live.session.rows.length} קארטים` : 'עוד לא הגיעו נתונים'}</p>
              {!lastData && <button type="button" className="track-btn quiet" onClick={demo}>אין לי מסלול, הראו לי דוגמה</button>}
            </li>
            <li className={flowing ? 'current' : ''}>
              <h5>קישור לצופים</h5>
              <p dir="ltr" className="quick-link">{link}</p>
              <div className="live-row">
                <button type="button" className="track-btn" onClick={() => (navigator.clipboard ? navigator.clipboard.writeText(link).then(() => setCopied(true)) : window.prompt('העתקה', link))}>{copied ? 'הועתק' : 'העתקה'}</button>
                <a className="track-btn quiet" href={`https://wa.me/?text=${encodeURIComponent(link)}`} target="_blank" rel="noreferrer">שליחה בוואטסאפ</a>
                <a className="track-btn quiet" href={link} target="_blank" rel="noreferrer">צפייה</a>
                <a className="track-btn quiet" href={`/names/${current.eventId}`}>שמות נהגים</a>
              </div>
            </li>
          </ol>
        </section>
      )}

      <form className="live-card quick-form" onSubmit={create}>
        <h4>{current ? 'בדיקה נוספת' : 'בדיקה חדשה'}</h4>
        <label>שם המסלול<input value={form.track} onChange={(e) => setForm({ ...form, track: e.target.value })} placeholder="ראשון לציון" maxLength={60} /></label>
        <label>שם המרוץ (לא חובה)<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="אימון ערב" maxLength={60} /></label>
        <button type="submit" className={`track-btn${current ? ' quiet' : ''}`}>פתיחת בדיקה</button>
      </form>

      <a className="track-btn quiet" href="/track">מסלול קבוע עם היסטוריה (בחשבון)</a>

      {events.length > 1 && (
        <section className="live-card">
          <h4>בדיקות קודמות</h4>
          {events.slice(1).map((e) => <a key={e.eventId} href={audienceLink(e)}><bdi>{e.name}</bdi> · <bdi>{e.track}</bdi></a>)}
        </section>
      )}
    </main>
  );
}
