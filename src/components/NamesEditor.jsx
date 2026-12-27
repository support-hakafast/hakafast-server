import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import HeatSchedule from './HeatSchedule.jsx';
import HakafastLogo from './HakafastLogo.jsx';
import '../assets/Relay.css';
import '../assets/ChampionshipPage.css';

const WORDS = { אחת: 1, אחד: 1, שתיים: 2, שניים: 2, שלוש: 3, ארבע: 4, חמש: 5, שש: 6, שבע: 7, שמונה: 8, תשע: 9, עשר: 10 };

/** "7 יוסי כהן" or "קארט שבע יוסי" → { kart: '7', name: 'יוסי כהן' } */
export function parseSpoken(text) {
  const parts = String(text).trim().replace(/^(קארט|מספר)\s+/, '').split(/\s+/);
  const first = (parts.shift() || '').replace(/[.,:]$/, '');
  const kart = /^\d{1,3}$/.test(first) ? first : String(WORDS[first] || '');
  return kart && parts.length ? { kart, name: parts.join(' ') } : null;
}

/** A pasted list: "7 יוסי", "7, יוסי", "7 - יוסי", two Excel columns, or name first. */
export function parseList(text) {
  const names = {};
  String(text).split(/\r?\n/).forEach((line) => {
    const clean = line.replace(/[\t,;:–]+|\s-\s|^\s*-|(\d)[.)-]/g, '$1 ').trim();
    const parsed = parseSpoken(clean) || parseSpoken(clean.replace(/^(.*\S)\s+(\d{1,3})$/, '$2 $1'));
    if (parsed) names[parsed.kart] = parsed.name;
  });
  return names;
}

/** A phone screen for putting real names on kart numbers while the heat runs. */
export default function NamesEditor() {
  const { eventId } = useParams();
  const key = window.location.hash.slice(1);
  const [data, setData] = useState(null);
  const [picked, setPicked] = useState('');
  const [drafts, setDrafts] = useState({});
  const [quick, setQuick] = useState('');
  const [note, setNote] = useState('');
  const [list, setList] = useState('');
  const [listening, setListening] = useState(false);
  const recognition = useRef(null);
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/names/${eventId}?session=${picked}&key=${encodeURIComponent(key)}`);
      const d = await res.json();
      if (d.success) setData(d); else setNote('אין הרשאה לערוך. פתחו את קישור העריכה ששלח המארגן');
    } catch { setNote('אין חיבור לשרת'); }
  }, [eventId, picked, key]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, [load]);
  useEffect(() => () => recognition.current?.abort(), []);

  const sessionId = data?.sessionId;
  const save = useCallback(async (kart, name) => {
    const res = await fetch(`/api/names/${eventId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, sessionId, kart, name }) }).catch(() => null);
    if (!res?.ok) { setNote('השם לא נשמר. בדקו חיבור'); return; }
    setNote(name ? `קארט ${kart}: ${name}` : `קארט ${kart}: השם נמחק`);
    await load();
    setDrafts((all) => { const next = { ...all }; delete next[kart]; return next; });
  }, [eventId, key, sessionId, load]);

  const listen = () => {
    if (listening) { recognition.current?.abort(); setListening(false); return; }
    const r = new Speech();
    r.lang = 'he-IL';
    r.continuous = true;
    r.onresult = (e) => {
      const heard = e.results[e.results.length - 1][0].transcript;
      const parsed = parseSpoken(heard);
      if (parsed) save(parsed.kart, parsed.name); else setNote(`שמעתי "${heard.trim()}". אמרו מספר קארט ואז שם`);
    };
    r.onend = () => setListening(false);
    r.onerror = () => setNote('ההכתבה לא זמינה. אפשר להקליד');
    recognition.current = r;
    r.start();
    setListening(true);
  };

  const submitQuick = (e) => {
    e.preventDefault();
    const parsed = parseSpoken(quick);
    if (!parsed) { setNote('כתבו מספר קארט, רווח ושם'); return; }
    save(parsed.kart, parsed.name);
    setQuick('');
  };

  const saveList = async (next) => {
    const names = parseList(list);
    if (!Object.keys(names).length) { setNote('לא זוהו שמות. כתבו בכל שורה מספר קארט ושם'); return; }
    const res = await fetch(`/api/names/${eventId}/list`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, sessionId, next, names }) }).catch(() => null);
    if (!res?.ok) { setNote('הרשימה לא נשמרה. בדקו חיבור'); return; }
    setNote(`${Object.keys(names).length} שמות ${next ? 'נוספו לתור' : 'עודכנו במקצה הזה'}`);
    setList('');
    load();
  };

  const put = async (path, body, message) => {
    const res = await fetch(`/api/names/${eventId}/${path}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, ...body }) }).catch(() => null);
    setNote(res?.ok ? message : 'לא נשמר. בדקו חיבור');
    if (res?.ok) load();
    return Boolean(res?.ok);
  };
  const saveQueue = (heats) => put('queue', { heats }, `${heats.length} מקצים ממתינים`);
  const useNow = async (index) => {
    if (await put('list', { sessionId, next: false, names: data.queue[index].names }, 'השמות נכנסו למקצה הזה')) saveQueue(data.queue.filter((_, i) => i !== index));
  };

  const editLink = data?.key ? `${window.location.origin}/names/${eventId}#${data.key}` : '';

  return (
    <main className="quick-page cp-page" dir="rtl" lang="he">
      <header><HakafastLogo to="/" /><h1>שמות נהגים</h1><p>השם מופיע מיד בשידור. כל מקצה נשמר בנפרד</p></header>

      {data && (
        <>
          <nav className="live-row">
            {data.sessions.map((s) => (
              <button type="button" key={s.id} className={`track-btn${s.id === data.sessionId ? '' : ' quiet'}`} onClick={() => { setPicked(s.id); setDrafts({}); }}>{s.name}</button>
            ))}
          </nav>
          <form className="live-card" onSubmit={submitQuick}>
            <label className="names-quick">מספר ושם<input value={quick} onChange={(e) => setQuick(e.target.value)} placeholder="7 יוסי כהן" enterKeyHint="send" /></label>
            <div className="live-row">
              <button type="submit" className="track-btn">שמירה</button>
              {Speech && <button type="button" className={`track-btn${listening ? ' names-rec' : ' quiet'}`} onClick={listen}>{listening ? 'מקשיב. לחצו לעצירה' : 'הכתבה בקול'}</button>}
            </div>
          </form>
        </>
      )}
      <p className="names-note" role="status">{note}</p>

      {data && <HeatSchedule queue={data.queue || []} onSave={saveQueue} onUseNow={useNow} />}

      {data && (
        <section className="live-card">
          <h4>רשימה למקצה אחד</h4>
          <label className="names-quick">שורה לכל נהג, אפשר להדביק מוואטסאפ או מאקסל
            <textarea rows={5} dir="auto" value={list} onChange={(e) => setList(e.target.value)} placeholder={'7 יוסי כהן\n12 דנה לוי'} />
          </label>
          <div className="live-row">
            <button type="button" className="track-btn" disabled={!list.trim()} onClick={() => saveList(true)}>הוספה לתור</button>
            <button type="button" className="track-btn quiet" disabled={!list.trim()} onClick={() => saveList(false)}>למקצה הזה</button>
          </div>
        </section>
      )}

      {data && (
        <section className="live-card">
          {!data.rows.length && <p>הקארטים יופיעו כאן כשיגיעו נתונים מהמסלול</p>}
          {data.rows.map((row) => (
            <form key={row.kart} className="names-row" onSubmit={(e) => { e.preventDefault(); const next = e.currentTarget.nextElementSibling?.querySelector('input'); if (next) next.focus(); else e.currentTarget.querySelector('input').blur(); }}>
              <b dir="ltr">{row.kart}</b>
              <input
                aria-label={`שם לקארט ${row.kart}`}
                placeholder={row.auto}
                value={drafts[row.kart] ?? row.typed}
                enterKeyHint="next"
                onChange={(e) => setDrafts({ ...drafts, [row.kart]: e.target.value })}
                onBlur={() => { const v = drafts[row.kart]; if (v !== undefined && v !== row.typed) save(row.kart, v); }}
              />
            </form>
          ))}
        </section>
      )}

      {editLink && (
        <section className="live-card">
          <p>לעריכה מטלפון אחר. מי שיש לו את הקישור יכול לשנות שמות</p>
          <button type="button" className="track-btn quiet" onClick={() => (navigator.clipboard ? navigator.clipboard.writeText(editLink).then(() => setNote('קישור העריכה הועתק')) : window.prompt('העתקה', editLink))}>העתקת קישור עריכה</button>
        </section>
      )}
    </main>
  );
}
