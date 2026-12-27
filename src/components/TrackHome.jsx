import React, { useCallback, useEffect, useState } from 'react';
import AccountGate, { useAccount } from './AccountGate.jsx';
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

function Tracks() {
  const { user, logout } = useAccount();
  const [tracks, setTracks] = useState(null);
  const [name, setName] = useState('');
  const [copied, setCopied] = useState('');
  const [message, setMessage] = useState('');
  const refresh = useCallback(() => call('/api/tracks').then((d) => (d.success ? setTracks(d.tracks) : setMessage('אין חיבור לשרת'))), []);
  useEffect(() => { refresh(); }, [refresh]);

  const create = async (e) => {
    e.preventDefault();
    const d = await call('/api/tracks', { name });
    if (d.success) { setName(''); setMessage(''); refresh(); } else setMessage(d.error === 'account_required' ? 'למסלול קבוע צריך חשבון עם אימייל. צאו ופתחו חשבון' : 'לא הצלחנו לפתוח את המסלול');
  };

  return (
    <main className="quick-page cp-page" dir="rtl" lang="he">
      <header><HakafastLogo to="/" /><h1>המסלולים שלי</h1><p>קישור קבוע. כל מקצה נשמר לפי תאריך</p></header>
      {message && <p className="account-error" role="alert">{message}</p>}
      {tracks?.map((t) => {
        const link = `${window.location.origin}/live/${t.eventId}`;
        return (
          <section className="live-card" key={t.eventId}>
            <h4><bdi>{t.name}</bdi></h4>
            <p>במחשב Windows שברשת המסלול ויש לו אינטרנט, מורידים את קובץ החיבור ולוחצים עליו פעמיים. משאירים את החלון פתוח בזמן הפעילות</p>
            <a className="track-btn" href={`/api/quick/connect/${t.eventId}`} download>הורדת קובץ החיבור</a>
            <p dir="ltr" className="quick-link">{link}</p>
            <div className="live-row">
              <button type="button" className="track-btn" onClick={() => (navigator.clipboard ? navigator.clipboard.writeText(link).then(() => setCopied(t.eventId)) : window.prompt('העתקה', link))}>{copied === t.eventId ? 'הועתק' : 'העתקת הקישור'}</button>
              <a className="track-btn quiet" href={link} target="_blank" rel="noreferrer">צפייה והיסטוריה</a>
              <a className="track-btn quiet" href={`/names/${t.eventId}`}>שמות נהגים</a>
            </div>
          </section>
        );
      })}
      {tracks && (
        <form className="live-card quick-form" onSubmit={create}>
          <h4>מסלול חדש</h4>
          <label>שם המסלול<input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required /></label>
          <button type="submit" className="track-btn">פתיחת מסלול</button>
        </form>
      )}
      <button type="button" className="track-btn quiet" onClick={logout}>{user.guest ? 'יציאה ופתיחת חשבון' : 'יציאה'}</button>
    </main>
  );
}

export default function TrackHome() {
  return <AccountGate><Tracks /></AccountGate>;
}
