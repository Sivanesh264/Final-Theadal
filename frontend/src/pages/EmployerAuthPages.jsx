import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, BriefcaseBusiness } from 'lucide-react';
import { api, errorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { Button, Field, Notice, TextAreaField } from '../components/UI';
import Brand from '../components/Brand';
import SignInSwitch from '../components/SignInSwitch';
import CareerBackdrop from '../components/CareerBackdrop';
import heroArt from '../assets/job-search-pdf-theme.webp';

function EmployerAuthShell({ title, copy, children }) {
  return <div className="auth-page reference-auth-page employer-auth-page">
    <header className="auth-topbar"><Brand dark /><div>Recruiter workspace　•　Publish vacancies　•　Review applicants</div></header>
    <main className="auth-reference-main"><section className="auth-panel reference-auth-panel"><CareerBackdrop tone="clear" /><div className="auth-intro"><div className="eyebrow">FOR EMPLOYERS</div><h1>{title}</h1><p>{copy}</p></div><div className="auth-form-frame"><div className="auth-form-wrap">{children}</div></div><div className="auth-footer"><span>© 2026 THEADAL.IN</span><Link to="/">Back to Theadal</Link></div></section><div className="auth-visual"><img src={heroArt} alt="Recruiters and companies finding their next hire" /></div></main>
  </div>;
}

export function EmployerLoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [values, setValues] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async event => {
    event.preventDefault(); setError(''); setBusy(true);
    try { await login(values.email, values.password, 'employer'); navigate(location.state?.from || '/employer/dashboard', { replace: true }); }
    catch (problem) { setError(errorMessage(problem)); }
    finally { setBusy(false); }
  };
  return <EmployerAuthShell title={<>Build your<br />next team.</>} copy="Sign in to publish vacancies, manage company details, and review applicants.">
    <SignInSwitch active="recruiter" /><h2>Sign in to Theadal</h2><Notice>{error}</Notice>
    <form onSubmit={submit} className="stack-form"><Field label="Work email" type="email" autoComplete="email" placeholder="you@company.com" required value={values.email} onChange={event => setValues({ ...values, email: event.target.value })} /><div className="password-label"><span>Password</span><Link to="/reset-password?account_type=employer">Forgot password?</Link></div><Field label="" aria-label="Password" type="password" autoComplete="current-password" required value={values.password} onChange={event => setValues({ ...values, password: event.target.value })} /><Button type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in to recruiter workspace'} <ArrowRight size={17} /></Button></form>
    <div className="auth-swap">New to Theadal? <Link to="/employer/register">Create a company account</Link></div>
  </EmployerAuthShell>;
}

export function EmployerRegisterPage() {
  const navigate = useNavigate();
  const [values, setValues] = useState({ first_name: '', last_name: '', email: '', password: '', company_name: '', website: '', industry: '', description: '', contact_phone: '', city: '', country: 'India' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key, value) => setValues(current => ({ ...current, [key]: value }));
  const submit = async event => {
    event.preventDefault(); setError(''); setBusy(true);
    try {
      const { data } = await api.post('/auth/employer/register/', values);
      sessionStorage.setItem('theadal.otp-email', values.email);
      navigate('/verify-otp?account_type=employer', { state: { email: values.email, message: data.message } });
    } catch (problem) { setError(errorMessage(problem)); }
    finally { setBusy(false); }
  };
  return <EmployerAuthShell title={<>Meet your<br />next great hire.</>} copy="Create your company workspace to publish roles and manage applicants in one place.">
    <div className="form-eyebrow">CREATE A COMPANY ACCOUNT</div><h2>Join Theadal as an employer</h2><p className="form-intro">Set up your recruiter and company profile.</p><Notice>{error}</Notice>
    <form onSubmit={submit} className="stack-form">
      <div className="field-row"><Field label="Recruiter first name" autoComplete="given-name" required value={values.first_name} onChange={event => set('first_name', event.target.value)} /><Field label="Last name" autoComplete="family-name" value={values.last_name} onChange={event => set('last_name', event.target.value)} /></div>
      <Field label="Work email" type="email" autoComplete="email" placeholder="you@company.com" required value={values.email} onChange={event => set('email', event.target.value)} />
      <Field label="Company name" required value={values.company_name} onChange={event => set('company_name', event.target.value)} />
      <div className="field-row"><Field label="Company website" type="url" placeholder="https://company.com" value={values.website} onChange={event => set('website', event.target.value)} /><Field label="Industry" value={values.industry} onChange={event => set('industry', event.target.value)} /></div>
      <div className="field-row"><Field label="Company phone" type="tel" value={values.contact_phone} onChange={event => set('contact_phone', event.target.value)} /><Field label="City" value={values.city} onChange={event => set('city', event.target.value)} /></div>
      <Field label="Country" value={values.country} onChange={event => set('country', event.target.value)} />
      <TextAreaField label="Company description" rows={3} value={values.description} onChange={event => set('description', event.target.value)} />
      <Field label="Create a password" type="password" minLength={8} autoComplete="new-password" required value={values.password} onChange={event => set('password', event.target.value)} />
      <Button type="submit" disabled={busy}>{busy ? 'Creating account…' : 'Create company account'} <BriefcaseBusiness size={16} /></Button>
    </form>
    <div className="auth-swap">Already registered? <Link to="/employer/login">Recruiter sign in</Link></div>
  </EmployerAuthShell>;
}
