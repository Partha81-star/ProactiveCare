import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { RiHospitalLine, RiArrowRightLine, RiShieldCheckLine } from 'react-icons/ri';
import { useAuth } from '../context/useAuth';
import { registerPatientAccount } from '../services/portalService';
import { ROUTES, homeFor } from '../utils/constants';

const LANGUAGES = ['English', 'Hindi', 'Marathi', 'Tamil', 'Telugu', 'Bengali', 'Gujarati', 'Kannada', 'Malayalam'];
const EMPTY = { name: '', email: '', phone: '', password: '', confirm: '', preferred_language: 'English' };

const inputCls = `w-full bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 text-sm text-slate-800
  placeholder-slate-400 focus:outline-none focus:border-blue-500 focus:bg-white transition-all`;

const Field = ({ label, hint, children }) => (
  <label className="flex flex-col gap-1">
    <span className="text-xs font-semibold text-slate-600 uppercase tracking-wider">{label}</span>
    {children}
    {hint && <span className="text-[11px] text-slate-400">{hint}</span>}
  </label>
);

const Register = () => {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  if (user) return <Navigate to={homeFor(user.role)} replace />;

  const set = (key) => (event) => { setForm((f) => ({ ...f, [key]: event.target.value })); setError(''); };

  const submit = async (event) => {
    event.preventDefault();
    const phone = form.phone.replace(/[\s()-]/g, '');
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) {
      setError('Enter your mobile number with country code, for example +919876543210.');
      return;
    }
    if (form.password.length < 8) { setError('Use a password of at least 8 characters.'); return; }
    if (form.password !== form.confirm) { setError('The two passwords do not match.'); return; }
    setSaving(true);
    try {
      const data = await registerPatientAccount({
        name: form.name.trim(), email: form.email.trim(), phone,
        password: form.password, preferred_language: form.preferred_language,
      });
      login(data.user, data.token);
      navigate(ROUTES.PATIENT_PORTAL, { replace: true });
    } catch (err) {
      setError(err.message || 'Could not create your account. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-8 shadow-sm space-y-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-blue-600 rounded-lg flex items-center justify-center">
            <RiHospitalLine className="text-white text-xl" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-800">Create your patient account</h1>
            <p className="text-slate-500 text-xs">Book, reschedule and track your appointments online.</p>
          </div>
        </div>

        <form onSubmit={submit} className="space-y-4">
          <Field label="Full name">
            <input required minLength={2} className={inputCls} value={form.name} onChange={set('name')} placeholder="Your full name" autoComplete="name" />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Email">
              <input required type="email" className={inputCls} value={form.email} onChange={set('email')} placeholder="you@example.com" autoComplete="email" />
            </Field>
            <Field label="Mobile number" hint="Include country code">
              <input required type="tel" className={inputCls} value={form.phone} onChange={set('phone')} placeholder="+919876543210" autoComplete="tel" />
            </Field>
            <Field label="Password" hint="At least 8 characters">
              <input required type="password" className={inputCls} value={form.password} onChange={set('password')} autoComplete="new-password" />
            </Field>
            <Field label="Confirm password">
              <input required type="password" className={inputCls} value={form.confirm} onChange={set('confirm')} autoComplete="new-password" />
            </Field>
          </div>
          <Field label="Preferred language">
            <select className={inputCls} value={form.preferred_language} onChange={set('preferred_language')}>
              {LANGUAGES.map((language) => <option key={language}>{language}</option>)}
            </select>
          </Field>

          {error && <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-xs text-red-700">{error}</div>}

          <button type="submit" disabled={saving}
            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm transition-all disabled:opacity-50">
            {saving ? 'Creating account…' : <>Create account <RiArrowRightLine /></>}
          </button>
        </form>

        <div className="flex items-start gap-2 text-[11px] text-slate-500">
          <RiShieldCheckLine className="text-slate-400 text-sm flex-shrink-0 mt-0.5" />
          If the hospital already registered you, use the same email, name and mobile number to connect your existing record.
        </div>
        <p className="text-center text-xs text-slate-500">
          Already have an account? <Link to={ROUTES.LOGIN} className="font-semibold text-blue-600 hover:text-blue-700">Sign in</Link>
        </p>
      </div>
    </div>
  );
};

export default Register;
