import React, { useCallback, useEffect, useState } from 'react';

const TEXT = {
  he: {
    title: 'שידור מהמסלול', s1: 'הפעלת סשן', s1go: 'הפעל אימון עכשיו', s1on: 'פעיל:',
    s2: 'חיבור לשעון (Orbits)', find: 'חפש את Orbits ברשת', finding: 'מחפש, כ-10 שניות', demo: 'בדיקה בלי מסלול', connect: 'התחבר', sendingNow: 'משדר עכשיו', quiet: 'פתוח, שקט כרגע', none: 'Orbits לא נמצא. בדקו:', check1: 'הלפטופ ומחשב ה-Orbits באותו Wi-Fi או כבל רשת', check2: 'ב-Orbits מופעל Distribution ← Scoreboard Settings ← Enable Scoreboard Feed', check3: 'אין רשת ביניהם? חברו כבל רשת, או נתבו את שניהם לנקודה חמה של הטלפון', manual: 'הזנת כתובת ידנית', ip: 'כתובת IP', port: 'פורט',
    connecting: 'מתחבר', connected: 'מחובר, מחכה לנתונים', flowing: 'נתונים מגיעים', error: 'אין חיבור. מנסה שוב', isDemo: 'מצב בדיקה: נתונים מומצאים', stop: 'נתק', diag: 'העתקת פרטי תקלה', diagDone: 'הועתק. הדביקו בצ׳אט', first: 'קודם הפעילו סשן',
    remote: 'במחשב Windows שברשת המסלול ויש לו אינטרנט, מורידים את הקובץ ולוחצים עליו פעמיים. לא מתקינים כלום', download: 'הורדת קובץ החיבור', warn: 'אם Windows מזהיר: "מידע נוסף" ואז "הפעל בכל זאת". הקובץ אישי, לא לשתף',
    s3: 'קישור לנהגים', wifi: 'לטלפונים שמחוברים לאותו Wi-Fi', here: 'בכתובת הזאת', copy: 'העתקה', copied: 'הועתק', open: 'פתיחה',
  },
  en: {
    title: 'Broadcast from the track', s1: 'Start a session', s1go: 'Start practice now', s1on: 'Live:',
    s2: 'Connect to the timing (Orbits)', find: 'Find Orbits on the network', finding: 'Searching, about 10 seconds', demo: 'Test without a track', connect: 'Connect', sendingNow: 'sending now', quiet: 'open, quiet right now', none: 'Orbits was not found. Check:', check1: 'This laptop and the Orbits computer share a Wi-Fi or a network cable', check2: 'In Orbits: Distribution → Scoreboard Settings → Enable Scoreboard Feed', check3: 'No shared network? Join them with a cable or a phone hotspot', manual: 'Type the address', ip: 'IP address', port: 'Port',
    connecting: 'Connecting', connected: 'Connected, waiting for data', flowing: 'Data is arriving', error: 'No connection. Retrying', isDemo: 'Test mode: made-up data', stop: 'Disconnect', diag: 'Copy problem details', diagDone: 'Copied. Paste it in the chat', first: 'Start a session first',
    remote: 'On a Windows computer on the track network with internet, download this file and double-click it. Nothing to install', download: 'Download the connector', warn: 'If Windows warns: More info, then Run anyway. The file is personal, do not share it',
    s3: 'Link for drivers', wifi: 'For phones on the same Wi-Fi', here: 'At this address', copy: 'Copy', copied: 'Copied', open: 'Open',
  },
  ar: {
    title: 'البث من الحلبة', s1: 'تشغيل جلسة', s1go: 'ابدأ تدريباً الآن', s1on: 'مباشرة:',
    s2: 'الاتصال بالتوقيت (Orbits)', find: 'ابحث عن Orbits في الشبكة', finding: 'جارٍ البحث، نحو 10 ثوانٍ', demo: 'تجربة بلا حلبة', connect: 'اتصال', sendingNow: 'يبث الآن', quiet: 'مفتوح وصامت حالياً', none: 'لم يُعثر على Orbits. تحققوا:', check1: 'هذا الحاسوب وحاسوب Orbits على نفس الشبكة', check2: 'في Orbits: Distribution ← Scoreboard Settings ← Enable Scoreboard Feed', check3: 'لا توجد شبكة مشتركة؟ صلوهما بكابل أو بنقطة اتصال الهاتف', manual: 'إدخال العنوان يدوياً', ip: 'عنوان IP', port: 'المنفذ',
    connecting: 'جارٍ الاتصال', connected: 'متصل، بانتظار البيانات', flowing: 'البيانات تصل', error: 'لا يوجد اتصال. إعادة المحاولة', isDemo: 'وضع التجربة: بيانات وهمية', stop: 'قطع', diag: 'نسخ تفاصيل المشكلة', diagDone: 'نُسخت. الصقوها في المحادثة', first: 'شغّلوا جلسة أولاً',
    remote: 'على حاسوب Windows في شبكة الحلبة ومتصل بالإنترنت، نزّلوا الملف وانقروا مرتين. بلا تثبيت', download: 'تنزيل ملف الاتصال', warn: 'إذا حذّر Windows: معلومات إضافية ثم تشغيل على أي حال. الملف شخصي',
    s3: 'رابط للسائقين', wifi: 'للهواتف على نفس الشبكة', here: 'على هذا العنوان', copy: 'نسخ', copied: 'تم النسخ', open: 'فتح',
  },
};

async function call(url, body) {
  try {
    const res = await fetch(url, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return await res.json();
  } catch {
    return { success: false, error: 'offline' };
  }
}

export default function TrackConnect({ lang, eventId, liveName, lastDataAt, onStartPractice }) {
  const x = TEXT[lang] || TEXT.he;
  const [status, setStatus] = useState(null);
  const [found, setFound] = useState(null);
  const [busy, setBusy] = useState(false);
  const [manual, setManual] = useState({ host: '', port: '50000' });
  const [copied, setCopied] = useState('');

  const refresh = useCallback(() => call('/api/track/status').then((d) => { if (d.success) setStatus(d); }), []);
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 2000);
    return () => clearInterval(timer);
  }, [refresh]);

  if (!status) return null;

  const connection = status.connection?.eventId === eventId ? status.connection : null;
  const flowing = connection && lastDataAt && Date.now() - Date.parse(lastDataAt) < 15000;
  const state = connection && (flowing ? 'flowing' : connection.state);
  const connect = async (target) => { await call('/api/track/connect', { eventId, ...target }); setFound(null); refresh(); };
  const search = async () => {
    setBusy(true);
    const d = await call('/api/track/scan', {});
    setFound(d.found || []);
    setBusy(false);
  };
  // navigator.clipboard exists only on localhost and https
  const copy = (key, text) => (navigator.clipboard ? navigator.clipboard.writeText(text).then(() => setCopied(key)) : window.prompt(x.copy, text));
  const path = `/relay/live/${eventId}`;
  const links = status.lanUrls.length ? status.lanUrls.map((base) => [x.wifi, base + path]) : [[x.here, window.location.origin + path]];

  return (
    <section className="live-card track">
      <h4>{x.title}</h4>
      <ol className="track-steps">
        <li className={liveName ? 'done' : 'current'}>
          <h5>{x.s1}</h5>
          {liveName ? <p>{x.s1on} <bdi>{liveName}</bdi></p> : <button type="button" className="track-btn" onClick={onStartPractice}>{x.s1go}</button>}
        </li>

        <li className={flowing ? 'done' : liveName ? 'current' : ''}>
          <h5>{x.s2}</h5>
          {!status.local ? (
            <>
              <p>{x.remote}</p>
              <a className="track-btn" href={`/api/quick/connect/${eventId}`} download>{x.download}</a>
              <p>{x.warn}</p>
              {lang === 'he' && (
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
              )}
            </>
          ) : connection ? (
            <>
              <p className={`track-state ${state}`} role="status">{x[state]} <bdi dir="ltr">{connection.demo ? '' : connection.source}</bdi></p>
              {connection.demo && <p>{x.isDemo}</p>}
              <div className="live-row">
                <button type="button" className="track-btn quiet" onClick={() => call('/api/track/stop', {}).then(refresh)}>{x.stop}</button>
                <button type="button" className="track-btn quiet" onClick={() => copy('diag', JSON.stringify({ state, source: connection.source, lastDataAt, log: connection.log }, null, 1))}>{copied === 'diag' ? x.diagDone : x.diag}</button>
              </div>
            </>
          ) : (
            <>
              {!liveName && <p>{x.first}</p>}
              <div className="live-row">
                <button type="button" className="track-btn" disabled={!liveName || busy} onClick={search}>{busy ? x.finding : x.find}</button>
                <button type="button" className="track-btn quiet" disabled={!liveName} onClick={() => connect({ demo: true })}>{x.demo}</button>
              </div>
              {found?.map((f) => (
                <div className="track-found" key={`${f.host}:${f.port}`}>
                  <span><bdi dir="ltr">{f.host}:{f.port}</bdi><small>{f.sending ? x.sendingNow : x.quiet}</small></span>
                  <button type="button" className="track-btn" onClick={() => connect(f)}>{x.connect}</button>
                </div>
              ))}
              {found?.length === 0 && (
                <div role="status">
                  <p>{x.none}</p>
                  <ul><li>{x.check1}</li><li>{x.check2}</li><li>{x.check3}</li></ul>
                </div>
              )}
              <details>
                <summary>{x.manual}</summary>
                <form className="live-row" onSubmit={(e) => { e.preventDefault(); connect(manual); }}>
                  <input dir="ltr" inputMode="decimal" placeholder="192.168.1.50" aria-label={x.ip} value={manual.host} onChange={(e) => setManual({ ...manual, host: e.target.value.trim() })} required />
                  <input dir="ltr" inputMode="numeric" size={6} aria-label={x.port} value={manual.port} onChange={(e) => setManual({ ...manual, port: e.target.value })} required />
                  <button type="submit" className="track-btn quiet" disabled={!liveName}>{x.connect}</button>
                </form>
              </details>
            </>
          )}
        </li>

        <li className={flowing ? 'current' : ''}>
          <h5>{x.s3}</h5>
          <a className="track-btn quiet" href={`/names/${eventId}`}>{lang === 'en' ? 'Driver names' : lang === 'ar' ? 'أسماء السائقين' : 'שמות נהגים'}</a>
          {links.map(([label, url]) => (
            <div className="track-link" key={url}>
              <span><small>{label}</small><bdi dir="ltr">{url}</bdi></span>
              <span className="live-row">
                <button type="button" className="track-btn quiet" onClick={() => copy(url, url)}>{copied === url ? x.copied : x.copy}</button>
                <a className="track-btn quiet" href={url} target="_blank" rel="noreferrer">{x.open}</a>
              </span>
            </div>
          ))}
        </li>
      </ol>
    </section>
  );
}
