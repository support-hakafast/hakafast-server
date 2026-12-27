# HAKAFAST Relay — ‏Live Timing מעל MYLAPS Orbits

ה-Agent מאזין לפלט RMonitor של Orbits ושולח ל-HAKAFAST. הוא **לא כותב דבר** לחיבור.

## חשבון
כל מארגן נרשם במסך `/championship` עם אימייל וסיסמה, ורואה רק את האליפויות שלו. לכל חשבון טוקן משלו ל-Agent.
עם `DATABASE_URL` הנתונים נשמרים ב-Postgres, אחרת בקבצים בתיקיית הנתונים.

## בדיקה במסלול (מהלפטופ)
1. לפני שיוצאים, בתיקיית הפרויקט (לא בתוך relay-agent):

```powershell
npm run build
```

```powershell
node server.js
```

2. בדפדפן `http://localhost:5000/championship`: פתיחת חשבון, אליפות, סיבוב, סשן אימון, **הפעל**. תחת "חיבור למסלול וקהל" מעתיקים את הפקודה.
3. במסלול מחברים את הלפטופ לאותה רשת של מחשב ה-Orbits, ומוצאים את כתובת ה-IP שלו (במחשב ה-Orbits: `ipconfig`).
4. בחלון נוסף, בתיקיית `relay-agent`, בודקים איזה פורט משדר:

```powershell
node relay-agent.js --scan ORBITS_IP
```

5. מריצים את הפקודה שהעתקתם, עם ה-IP והפורט.
6. לצפייה מטלפון באותה רשת: `http://LAPTOP_IP:5000/relay/live/EVENT_ID` (אם Windows שואל על חומת האש, מאשרים לרשת פרטית).

אם לא נמצא פורט: ב-Orbits 5 מפעילים את הפלט תחת Distribution ← Scoreboard Settings ← Enable Scoreboard Feed, ורואים שם את הפורט.

### אם אין גישה לרשת של מחשב ה-Orbits
מעתיקים את תיקיית `relay-agent` למחשב ה-Orbits (באישור המסלול, צריך Node) ומקליטים בלבד, בלי שרת:

```powershell
node relay-agent.js --host 127.0.0.1 --port 50000 --record-only
```

את קובץ הלוג מ-`logs/` טוענים אחר כך בסיבוב תחת "סימולציה מקובץ לוג".

ה-Agent רק קורא מהזרם. Orbits ממשיך לעבוד כרגיל.

## סימולציה בבית
בסיבוב: הפעלת סשן ← "סימולציה מקובץ לוג" (אפשר להתחיל עם `sample-endurance.log`, נתונים מומצאים).
או מהמחשב:

```powershell
node relay-agent.js --replay sample-endurance.log --speed 20 --api http://localhost:5000 --event-id EVENT_ID --token TOKEN
```

## כדאי לדעת
- כש-Orbits מתחיל מקצה חדש, הקודם נסגר ונשמר ונפתח סשן חדש אוטומטית.
- כדי שאנשים יצפו מרחוק (לא באותה רשת) צריך להעלות את הגרסה לשרת ציבורי.
- פיטס (בסיבולת בלבד): הקפה של פי 1.35 מהקצב הרגיל ולפחות 10 שניות מעליו, אחרי 3 הקפות. אפשר לקבוע סף קבוע בסשן.
- נפילת אינטרנט: הנתונים נשמרים בזיכרון ה-Agent ונשלחים כשהחיבור חוזר. אם סוגרים את ה-Agent — משתמשים בקובץ הלוג.
- `--session-id` מקבע את הזרם לסשן מסוים ועוקף את הבחירה במסך; בדרך כלל לא צריך.
