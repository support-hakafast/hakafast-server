import React, { createContext, useContext, useEffect, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext.jsx';
import LanguageSwitcher from './LanguageSwitcher.jsx';
import HakafastLogo from './HakafastLogo.jsx';
import '../assets/Relay.css';

export const ACCOUNT_TEXT = {
  he: {
    title: 'כניסת מארגן', sub: 'כל מארגן רואה רק את האליפויות שלו', email: 'אימייל', password: 'סיסמה (8 תווים לפחות)',
    login: 'כניסה', register: 'פתיחת חשבון', toRegister: 'אין לי חשבון', toLogin: 'יש לי חשבון', logout: 'יציאה',
    bad_login: 'אימייל או סיסמה שגויים', bad_email: 'כתובת אימייל לא תקינה', short_password: 'הסיסמה קצרה מדי', email_taken: 'כבר קיים חשבון עם האימייל הזה',
    rate_limited: 'יותר מדי ניסיונות. נסו שוב בעוד דקה', offline: 'אין חיבור לשרת',
    claim: 'שיוך אליפות קיימת לחשבון', claimName: 'שם האליפות', claimPassword: 'סיסמת האליפות', claimBtn: 'שיוך', claimFail: 'לא נמצאה אליפות עם השם והסיסמה האלה',
  },
  en: {
    title: 'Organizer sign in', sub: 'Every organizer sees only their own championships', email: 'Email', password: 'Password (8 characters or more)',
    login: 'Sign in', register: 'Create account', toRegister: 'I have no account', toLogin: 'I have an account', logout: 'Sign out',
    bad_login: 'Wrong email or password', bad_email: 'Invalid email address', short_password: 'Password is too short', email_taken: 'An account with this email already exists',
    rate_limited: 'Too many attempts. Try again in a minute', offline: 'Server unreachable',
    claim: 'Add an existing championship to this account', claimName: 'Championship name', claimPassword: 'Championship password', claimBtn: 'Add', claimFail: 'No championship with this name and password',
  },
  ar: {
    title: 'دخول المنظّم', sub: 'كل منظّم يرى بطولاته فقط', email: 'البريد الإلكتروني', password: 'كلمة المرور (8 أحرف على الأقل)',
    login: 'دخول', register: 'إنشاء حساب', toRegister: 'ليس لدي حساب', toLogin: 'لدي حساب', logout: 'خروج',
    bad_login: 'بريد أو كلمة مرور خاطئة', bad_email: 'بريد غير صالح', short_password: 'كلمة المرور قصيرة', email_taken: 'يوجد حساب بهذا البريد',
    rate_limited: 'محاولات كثيرة. حاولوا بعد دقيقة', offline: 'الخادم غير متاح',
    claim: 'ضم بطولة قائمة إلى الحساب', claimName: 'اسم البطولة', claimPassword: 'كلمة مرور البطولة', claimBtn: 'ضم', claimFail: 'لا توجد بطولة بهذا الاسم وكلمة المرور',
  },
};

const AccountContext = createContext(null);
export const useAccount = () => useContext(AccountContext);

async function call(url, body) {
  try {
    const res = await fetch(url, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return await res.json();
  } catch {
    return { success: false, error: 'offline' };
  }
}

/** Renders its children only for a signed-in organizer. */
export default function AccountGate({ children }) {
  const { lang } = useLanguage();
  const x = ACCOUNT_TEXT[lang] || ACCOUNT_TEXT.he;
  const [user, setUser] = useState(undefined);
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  useEffect(() => { call('/api/account/me').then((d) => setUser(d.user || null)); }, []);

  if (user === undefined) return null;
  if (user) {
    const logout = () => call('/api/account/logout', {}).then(() => setUser(null));
    return <AccountContext.Provider value={{ user, logout }}>{children}</AccountContext.Provider>;
  }

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    const data = await call(`/api/account/${mode}`, { email, password });
    if (data.success) { setPassword(''); setUser(data.user); } else setError(x[data.error] || data.error);
  };

  return (
    <div className="account-page">
      <form className="account-card" onSubmit={submit}>
        <HakafastLogo to="/" />
        <h1>{x.title}</h1>
        <p>{x.sub}</p>
        <label>{x.email}<input type="email" dir="ltr" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        <label>{x.password}<input type="password" dir="ltr" minLength={8} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
        {error && <p className="account-error" role="alert">{error}</p>}
        <button type="submit">{mode === 'login' ? x.login : x.register}</button>
        <button type="button" className="account-switch" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); }}>{mode === 'login' ? x.toRegister : x.toLogin}</button>
        <a className="account-quick" href="/quick">{lang === 'en' ? 'Quick test without sign-up' : lang === 'ar' ? 'تجربة سريعة بلا تسجيل' : 'בדיקה מהירה בלי הרשמה'}</a>
        <LanguageSwitcher />
      </form>
    </div>
  );
}
