import React, { useState } from 'react';

/** "1-10, 12" → ['1', …, '10', '12'] */
export function parseKarts(text) {
  const karts = [];
  String(text).split(/[,\s]+/).filter(Boolean).forEach((part) => {
    const range = part.match(/^(\d{1,3})-(\d{1,3})$/);
    if (range) for (let i = Number(range[1]); i <= Number(range[2]) && karts.length < 300; i += 1) karts.push(String(i));
    else if (/^\d{1,3}$/.test(part)) karts.push(part);
  });
  return [...new Set(karts)];
}

const shuffle = (list) => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

/**
 * A table pasted from Excel: the first row names the heats.
 * With a first column "קארט" the numbers are given; without it the karts are drawn per heat.
 */
export function parseSchedule(text, kartsText) {
  const lines = String(text).split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return { error: 'צריך שורת כותרת עם שמות המקצים ולפחות שורה אחת מתחתיה' };
  const delim = lines[0].includes('\t') ? '\t' : ',';
  const rows = lines.map((l) => l.split(delim).map((c) => c.trim().replace(/^"|"$/g, '')));
  const given = /^(קארט|מספר|מס['׳]? ?קארט|kart|no\.?|#)$/i.test(rows[0][0]);
  const karts = parseKarts(kartsText);
  const heats = [];
  for (let col = given ? 1 : 0; col < rows[0].length; col += 1) {
    const cells = rows.slice(1).map((r) => ({ kart: given ? r[0] : '', name: r[col] || '' })).filter((c) => c.name);
    if (!cells.length) continue;
    if (!given) {
      if (karts.length < cells.length) return { error: `במקצה "${rows[0][col]}" יש ${cells.length} נהגים, ורשומים ${karts.length} קארטים` };
      const drawn = shuffle(karts);
      cells.forEach((c, i) => { c.kart = drawn[i]; });
    }
    heats.push({ title: rows[0][col] || `מקצה ${heats.length + 1}`, names: Object.fromEntries(cells.filter((c) => c.kart).map((c) => [c.kart, c.name])) });
  }
  return heats.length ? { heats } : { error: 'לא נמצאו שמות בטבלה' };
}

const EXAMPLE = 'גמר 1\tגמר 2\nיוסי כהן\tדוד רז\nדנה לוי\tנועה בר';
const TEMPLATE = 'קארט,גמר 1,גמר 2,גמר 3,גמר 4\n7,יוסי כהן,דוד רז,,\n12,דנה לוי,נועה בר,,\n';

const list = (names) => Object.entries(names).sort((a, b) => Number(a[0]) - Number(b[0]));

export default function HeatSchedule({ queue, onSave, onUseNow }) {
  const [table, setTable] = useState('');
  const [karts, setKarts] = useState('1-12');
  const [preview, setPreview] = useState(null);

  const read = (text) => { setTable(text); setPreview(null); };
  const file = async (e) => {
    const picked = e.target.files[0];
    e.target.value = '';
    if (!picked) return;
    const bytes = await picked.arrayBuffer();
    try { read(new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '')); } catch { read(new TextDecoder('windows-1255').decode(bytes)); }
  };

  return (
    <section className="live-card">
      <h4>טבלת מקצים מאקסל</h4>
      <p>בשורה הראשונה שמות המקצים, ומתחת לכל אחד הנהגים שלו. מסמנים באקסל, מעתיקים ומדביקים כאן. הקארטים מחולקים בהגרלה. יש לכם כבר מספרים? הוסיפו מימין עמודה בשם "קארט"</p>
      <label className="names-quick">הטבלה
        <textarea rows={6} dir="rtl" value={table} onChange={(e) => read(e.target.value)} placeholder={EXAMPLE} />
      </label>
      <label className="names-quick">הקארטים שזמינים להגרלה
        <input dir="ltr" value={karts} onChange={(e) => { setKarts(e.target.value); setPreview(null); }} placeholder="1-12, 15" />
      </label>
      <div className="live-row">
        <button type="button" className="track-btn" disabled={!table.trim()} onClick={() => setPreview(parseSchedule(table, karts))}>{preview?.heats ? 'הגרלה מחדש' : 'תצוגה לפני שמירה'}</button>
        <label className="track-btn quiet">קובץ CSV<input type="file" accept=".csv,.tsv,.txt" onChange={file} hidden /></label>
        <a className="track-btn quiet" download="hakafast-heats.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent(`\uFEFF${TEMPLATE}`)}`}>קובץ לדוגמה</a>
      </div>
      {preview?.error && <p className="account-error" role="alert">{preview.error}</p>}
      {preview?.heats && (
        <>
          {preview.heats.map((h, i) => <p key={i}><b><bdi>{h.title}</bdi></b>: {list(h.names).map(([k, n]) => `${k} ${n}`).join(' · ')}</p>)}
          <button type="button" className="track-btn" onClick={async () => { if (await onSave(preview.heats)) { setPreview(null); setTable(''); } }}>שמירת {preview.heats.length} מקצים לפי הסדר</button>
        </>
      )}

      {queue.length > 0 && (
        <>
          <h4>ממתינים, לפי הסדר</h4>
          <p>כל מקצה חדש ב-Orbits לוקח את הבא בתור</p>
          {queue.map((h, i) => (
            <div className="track-found" key={i}>
              <span><bdi>{h.title || 'המקצה הבא'}</bdi><small>{list(h.names).map(([k, n]) => `${k} ${n}`).join(' · ')}</small></span>
              <span className="live-row">
                <button type="button" className="track-btn quiet" onClick={() => onUseNow(i)}>הכנסה למקצה הזה</button>
                <button type="button" className="track-btn quiet" onClick={() => onSave(queue.filter((_, j) => j !== i))}>הסרה</button>
              </span>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
