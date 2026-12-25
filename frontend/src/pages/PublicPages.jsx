import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, BadgeCheck, BriefcaseBusiness, CalendarDays, Check, ChevronDown, Clock3, Compass, FileText, Globe2, Landmark, Mail, LayoutDashboard, LogIn, MapPin, Phone, Route, Search, ShieldCheck, Target, UserPlus } from 'lucide-react';
import heroArt from '../assets/job-search-pdf-theme.webp';
import authTexture from '../assets/espresso-texture.png';
import { api, errorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { Button, Field, FORM_SUGGESTIONS, Notice, SelectField } from '../components/UI';
import AssistantLauncher from '../components/AssistantLauncher';
import Brand from '../components/Brand';
import SignInSwitch from '../components/SignInSwitch';
import SearchGlobe from '../components/SearchGlobe';
import CareerBackdrop from '../components/CareerBackdrop';

export function HomePage() {
  const [query, setQuery] = useState('');
  const [location, setLocation] = useState('');
  const [category, setCategory] = useState('private');
  const [featured, setFeatured] = useState([]);
  const { user } = useAuth();
  const navigate = useNavigate();
  const loadFeatured = () => Promise.all(['private', 'foreign', 'government'].map(kind => api.get('/jobs/', { params: { category: kind, ordering: '-created_at', page_size: 2 } }))).then(results => setFeatured(results.map(({ data }) => data.results?.[0]).filter(Boolean))).catch(() => setFeatured([]));
  useEffect(() => {
    let active = true;
    loadFeatured();
    api.get('/jobs/live-status/').then(({ data }) => {
      if (active && data?.live_jobs_count === 0) {
        api.post('/jobs/sync/').then(() => { if (active) loadFeatured(); }).catch(() => {});
      }
    }).catch(() => {});
    return () => { active = false; };
  }, []);
  useEffect(() => {
    const targets = document.querySelectorAll('.landing-page .reference-hero-copy > :is(.hero-badge, h1, p, form, .popular-searches), .landing-page .reference-hero-cards, .landing-page main > section:not(.reference-hero)');
    if (!('IntersectionObserver' in window)) return undefined;

    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting && entry.boundingClientRect.top > window.innerHeight) return;
        entry.target.classList.add('is-revealed');
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -28px 0px' });

    targets.forEach((target, index) => {
      target.classList.add('landing-reveal-item');
      target.style.setProperty('--reveal-delay', `${Math.min(index % 6, 4) * 70}ms`);
      observer.observe(target);
    });

    return () => {
      observer.disconnect();
      targets.forEach(target => {
        target.classList.remove('landing-reveal-item', 'is-revealed');
        target.style.removeProperty('--reveal-delay');
      });
    };
  }, []);
  const search = (event) => { event.preventDefault(); const params = new URLSearchParams(); if (query.trim()) params.set('search', query.trim()); if (location.trim()) params.set('location', location.trim()); navigate(`/explore/${category}?${params.toString()}`); };
  const popular = (value, kind = 'private') => { setQuery(value); setCategory(kind); setLocation(kind === 'foreign' ? value : ''); };
  const heroJob = featured[0];
  return <div className="landing-page">
    <header className="reference-landing-nav">
      <Brand dark />
      <div className="landing-actions">
        {user ? <Link className="button button-gold" to="/dashboard"><LayoutDashboard size={15} aria-hidden="true" /> Dashboard</Link> : <>
          <Link className="signin-link" to="/login"><LogIn size={15} aria-hidden="true" /> Sign in</Link>
          <Link className="button button-gold" to="/register"><UserPlus size={15} aria-hidden="true" /> Sign up</Link>
        </>}
      </div>
    </header>
    <main>
      <section className="reference-hero"><SearchGlobe layout="hero" /><div className="reference-hero-copy"><div className="hero-badge">AI-powered career platform</div><h1>Your Career Journey <em>Starts Here.</em></h1><p>Discover private, foreign and government opportunities in one place, with an assistant that highlights skill matches and helps you keep interview reminders in view.</p>
        <form className="reference-home-search" onSubmit={search}><label><Search size={17} /><input aria-label="Search jobs" placeholder="Job title, skill or company" list="landing-role-suggestions" value={query} onChange={e => setQuery(e.target.value)} /></label><i /><label><MapPin size={17} /><input aria-label="City or country" placeholder="City or remote" list="landing-location-suggestions" value={location} onChange={e => setLocation(e.target.value)} /></label><Button type="submit">Search jobs</Button></form>
        <datalist id="landing-role-suggestions">{FORM_SUGGESTIONS.searchTerms.map(value => <option key={value} value={value} />)}</datalist><datalist id="landing-location-suggestions">{FORM_SUGGESTIONS.locations.map(value => <option key={value} value={value} />)}</datalist>
        <div className="popular-searches"><span>Popular:</span><button type="button" onClick={() => popular('Data Analyst')}>Data Analyst</button><button type="button" onClick={() => popular('SSC CGL', 'government')}>SSC CGL</button><button type="button" onClick={() => popular('Germany', 'foreign')}>Germany</button><button type="button" onClick={() => popular('Bank PO', 'government')}>Bank PO</button></div></div>
        <div className="reference-hero-cards"><Link to={heroJob ? `/explore/${heroJob.category}?search=${encodeURIComponent(heroJob.title)}` : '/explore/private'} className="reference-preview-card"><div className="preview-title"><span className="preview-logo">{heroJob?.company_name?.[0] || 'T'}</span><div><strong>{heroJob?.title || 'Explore new opportunities'}</strong><small>{heroJob ? `${heroJob.company_name} · ${[heroJob.city, heroJob.country].filter(Boolean).join(', ')}` : 'Browse roles across three career paths'}</small></div></div><span className="preview-tag">{heroJob?.category_display || 'Latest roles'}</span><b>{heroJob ? `${heroJob.job_type_display || 'Full time'} · ${heroJob.experience_level_display || 'All experience levels'}` : 'Search by role, skill, or location'}</b><span className="preview-card-rule" /></Link>
          <Link to={user ? '/interviews' : '/login'} className="reference-interview-card"><span><CalendarDays size={16} /> INTERVIEW SCHEDULING</span><strong>Be ready for your next conversation.</strong><small>Keep upcoming interviews and reminders together in one calendar.</small><b>Open interview calendar <ArrowRight size={14} /></b></Link>
          <Link to={user ? '/assistant' : '/register'} className="reference-assistant-card"><span>AI CAREER ASSISTANT</span><strong>Find a role that fits your next step.</strong><small>Explore matches and see which skills could strengthen your profile.</small><b>Ask the assistant <ArrowRight size={14} /></b></Link></div>
      </section>
      <section className="reference-opportunities" id="opportunities"><span className="reference-tag">Explore opportunities</span><h2>Three ways to your next role</h2>{[
        { num: '01', title: 'Private Jobs', Icon: BriefcaseBusiness, copy: 'Roles from product companies, startups and established teams across India.', checks: ['Salary and experience filters', 'Verified company profiles', 'Application tracking'], to: 'private' },
        { num: '02', title: 'Foreign Jobs', Icon: Globe2, copy: 'International openings with location and eligibility information alongside each listing.', checks: ['Country-wise search', 'Visa and eligibility notes', 'Relocation information'], to: 'foreign' },
        { num: '03', title: 'Government Jobs', Icon: Landmark, copy: 'Central, state, railway, banking and defence opportunities in one searchable place.', checks: ['Qualification details', 'Deadline reminders', 'Official application links'], to: 'government' },
      ].map(({ num, title, Icon, copy, checks, to }) => <article className="reference-opportunity-row" key={num}><div><span>{num}</span><Icon size={24} /><h3>{title}</h3></div><p>{copy}</p><ul>{checks.map(check => <li key={check}><Check size={14} /> {check}</li>)}<li><Link to={user ? `/jobs/${to}` : `/explore/${to}`}>Explore {title} <ArrowRight size={14} /></Link></li></ul></article>)}</section>
      <section className="reference-assistant-band"><div className="assistant-chat-preview"><div className="assistant-user-message">How can I find roles that fit my skills?</div><div className="assistant-reply"><p>Start with a profile that describes your experience. Theadal can compare it with current roles and show where your skills line up.</p></div><div className="assistant-chips"><span>See matching jobs</span><span>Build a learning plan</span></div></div><div><span className="hero-badge">AI Career Assistant</span><h2>A guide that knows your career, not just your keywords.</h2><p>Review your matches, understand the skills roles ask for, and choose a practical next step.</p><Link to={user ? '/assistant' : '/register'} className="button button-gold">Try the assistant <ArrowRight size={15} /></Link></div></section>
      <section className="reference-assistant-band reference-resume-band"><div className="resume-home-preview" aria-hidden="true"><div className="resume-home-paper"><div className="resume-home-header"><div className="resume-home-avatar">PS</div><div><strong>Priya Sharma</strong><span>Product Designer</span></div></div><div className="resume-home-contact"><span><Phone size={13} /> +91 98765 43210</span><span><Mail size={13} /> priya@example.com</span><span><MapPin size={13} /> Bengaluru, India</span></div><section className="resume-home-section"><b>ABOUT ME</b><div className="resume-home-lines"><i /><i /><i /></div></section><section className="resume-home-section"><b>EXPERIENCE</b><div className="resume-home-entry"><span>Studio North · 2022–Present</span><strong>Product Designer</strong><i /><i /></div></section><div className="resume-home-bottom"><span>PROFILE PHOTO</span><span>LIVE PREVIEW</span><span>PDF READY</span></div></div></div><div><span className="hero-badge"><FileText size={14} /> Resume Builder</span><h2>Make your experience easy to see and remember.</h2><p>Add your photo, skills, and work history. Shape the details in a live preview, then save a clean PDF for your next application.</p><Link to={user ? '/resume' : '/register'} className="button button-gold">Build your resume <ArrowRight size={15} /></Link></div></section>
      <section className="reference-features"><div className="reference-section-title"><div><span className="reference-tag">Platform features</span><h2>Everything a serious job search needs</h2></div><p>Designed for new graduates, experienced professionals and government exam candidates.</p></div><div className="reference-feature-grid"><article><Target /><div><strong>Match percentage</strong><p>See how your skills connect with each role and where there may be gaps.</p></div></article><article><FileText /><div><strong>Resume builder</strong><p>Build a resume, preview it and save it as a PDF.</p></div></article><article><CalendarDays /><div><strong>Interview reminders</strong><p>Keep interviews and follow-up times on your calendar.</p></div></article><article><Route /><div><strong>Career roadmaps</strong><p>Plan manageable milestones toward your next role.</p></div></article><article><Globe2 /><div><strong>Global opportunities</strong><p>Search roles across countries and locations.</p></div></article><article><BriefcaseBusiness /><div><strong>Application tracking</strong><p>Track applications and update the next step in your search.</p></div></article></div></section>
      <section className="reference-featured"><div className="reference-section-title"><div><span className="reference-tag">Featured opportunities</span><h2>Hand-picked roles this week</h2></div><Link to={user ? '/jobs/private' : '/explore/private'} className="button button-outline">View all jobs <ArrowRight size={14} /></Link></div>{featured.length ? <div className="reference-featured-list">{featured.map(job => <Link key={job.id} to={`${user ? `/jobs/${job.category}` : `/explore/${job.category}`}?search=${encodeURIComponent(job.title)}`}><span className="preview-logo">{job.company_name?.[0] || 'T'}</span><span><strong>{job.title}</strong><small>{job.company_name} · {[job.city, job.country].filter(Boolean).join(', ')} · {job.job_type_display || 'Role'}</small></span><span className="preview-tags">{(job.skills || []).slice(0, 3).map(skill => <i key={skill.name || skill}>{skill.name || skill}</i>)}</span><ArrowUpRight size={16} /></Link>)}</div> : <div className="reference-empty-jobs">Syncing real-time opportunities from the live job server…</div>}</section>
      <section className="reference-final-cta"><div><h2>Discover Opportunities.<br />Build Your Future.</h2><p>Create your free account and let Theadal help you find the right opportunity.</p></div><div><Link className="button button-primary" to={user ? '/dashboard' : '/register'}>{user ? 'Go to dashboard' : 'Create free account'}</Link><Link className="button button-outline" to="/login">I already have an account</Link></div></section>
    </main><footer className="landing-footer"><Brand /><span>Room to grow. Space to find your way.</span><span>© 2026 Theadal</span></footer>
    <AssistantLauncher to={user ? '/assistant' : '/login'} />
  </div>;
}

function AuthShell({ children, title, copy, eyebrow = 'A good next step starts here', variant = 'light', showFooter = true }) {
  if (variant === 'otp') return <div className="auth-otp-screen" style={{ '--otp-image': `url(${authTexture})` }}><CareerBackdrop tone="dark" /><div className="auth-otp-card"><section className="auth-otp-info"><Brand dark /><div className="otp-mark"><BadgeCheck size={22} /></div><h1>{title}</h1><p>{copy}</p><small>© 2026 THEADAL.IN</small></section><section className="auth-otp-form"><div className="auth-form-wrap">{children}</div></section></div></div>;
  return <div className="auth-page reference-auth-page"><header className="auth-topbar"><Brand dark /><div>AI-based job matching with skill-gap insights　　◉ Private, foreign and government jobs together　　♧ Interview reminders by email</div></header><main className="auth-reference-main"><section className="auth-panel reference-auth-panel"><CareerBackdrop tone="clear" /><div className="auth-intro"><div className="eyebrow">{eyebrow}</div><h1>{title}</h1>{copy && <p>{copy}</p>}</div><div className="auth-form-frame"><div className="auth-form-wrap">{children}</div></div>{showFooter && <div className="auth-footer"><span>© 2026 THEADAL.IN</span><a href="mailto:support@theadal.example">Need help?</a></div>}</section><div className="auth-visual"><img src={heroArt} alt="Professional exploring career opportunities" /></div></main></div>;
}

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [values, setValues] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => { e.preventDefault(); setError(''); setBusy(true); try { await login(values.email, values.password); navigate(location.state?.from || '/dashboard', { replace: true }); } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); } };
  return <AuthShell title={<>Make room<br />for what’s next.</>} copy="" showFooter={false}><SignInSwitch active="seeker" /><h2>Sign in to Theadal</h2><Notice>{error}</Notice><form onSubmit={submit} className="stack-form"><Field label="Email address" type="email" placeholder="you@example.com" autoComplete="email" required value={values.email} onChange={e => setValues({ ...values, email: e.target.value })} /><div className="password-label"><span>Password</span><Link to="/reset-password">Forgot password?</Link></div><Field label="" aria-label="Password" type="password" placeholder="Enter your password" autoComplete="current-password" required value={values.password} onChange={e => setValues({ ...values, password: e.target.value })} /><Button type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'} <ArrowRight size={17} /></Button></form><div className="auth-swap">New to Theadal? <Link to="/register">Create an account</Link></div></AuthShell>;
}

export function RegisterPage() {
  const navigate = useNavigate();
  const [values, setValues] = useState({ first_name: '', last_name: '', email: '', password: '', country: 'India' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => { e.preventDefault(); setError(''); setBusy(true); try { const { data } = await api.post('/auth/register/', values); sessionStorage.setItem('theadal.otp-email', values.email); navigate('/verify-otp', { state: { email: values.email, message: data.message } }); } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); } };
  return <AuthShell title={<>Start with a<br />possibility.</>} copy="Create your career space and explore a more considered path to your next role." eyebrow="Make your next move yours"><div className="form-eyebrow">CREATE YOUR SPACE</div><h2>Join Theadal</h2><p className="form-intro">A few details to get your search started.</p><Notice>{error}</Notice><form onSubmit={submit} className="stack-form"><div className="field-row"><Field label="First name" placeholder="Your first name" autoComplete="given-name" required value={values.first_name} onChange={e => setValues({ ...values, first_name: e.target.value })} /><Field label="Last name" placeholder="Your last name" autoComplete="family-name" value={values.last_name} onChange={e => setValues({ ...values, last_name: e.target.value })} /></div><Field label="Email address" type="email" placeholder="you@example.com" autoComplete="email" required value={values.email} onChange={e => setValues({ ...values, email: e.target.value })} /><SelectField label="Where are you based?" value={values.country} onChange={e => setValues({ ...values, country: e.target.value })}><option>India</option><option>United States</option><option>United Kingdom</option><option>Canada</option><option>Australia</option><option>Other</option></SelectField><Field label="Create a password" type="password" minLength={8} placeholder="At least 8 characters" autoComplete="new-password" required value={values.password} onChange={e => setValues({ ...values, password: e.target.value })} /><Button type="submit" disabled={busy}>{busy ? 'Creating account…' : 'Create account'} <ArrowRight size={17} /></Button><small className="terms-note">By continuing, you agree to our Terms of Service and Privacy Policy.</small></form><div className="auth-swap">Already have an account? <Link to="/login">Sign in</Link></div></AuthShell>;
}

export function VerifyOtpPage() {
  const [search] = useSearchParams();
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const email = location.state?.email || sessionStorage.getItem('theadal.otp-email') || search.get('email') || '';
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState(location.state?.message || '');
  const [busy, setBusy] = useState(false);
  const [resendSeconds, setResendSeconds] = useState(60);
  useEffect(() => {
    if (resendSeconds <= 0) return undefined;
    const timer = window.setTimeout(() => setResendSeconds(value => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendSeconds]);
  const submit = async (e) => { e.preventDefault(); setError(''); setBusy(true); try { const { data } = await api.post('/auth/verify-otp/', { email, code }); localStorage.setItem('theadal.access', data.access); localStorage.setItem('theadal.refresh', data.refresh); sessionStorage.removeItem('theadal.otp-email'); setUser(data.user); navigate(data.user?.account_type === 'employer' ? '/employer/dashboard' : '/dashboard', { replace: true }); } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); } };
  const resend = async () => {
    if (resendSeconds > 0) return;
    setError('');
    try {
      await api.post('/auth/resend-otp/', { email });
      setMessage('OTP sent');
      setResendSeconds(60);
    } catch (err) { setError(errorMessage(err)); }
  };
  const employerVerification = search.get('account_type') === 'employer';
  return <AuthShell variant="otp" title="Verify your email" copy={`We sent a 6-digit code to ${email || 'your email address'}. Enter it below to continue.`}><div className="form-eyebrow">ENTER VERIFICATION CODE</div><h2 className="visually-hidden">Check your inbox</h2><Notice>{error}</Notice>{message && <Notice tone="success">{message}</Notice>}<form onSubmit={submit} className="stack-form"><Field label="Verification code" inputMode="numeric" maxLength={6} pattern="[0-9]{6}" placeholder="000000" required value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} /><Button type="submit" disabled={busy || !email}>{busy ? 'Verifying…' : 'Verify'} <ArrowRight size={17} /></Button></form><button className="link-button resend-button" onClick={resend} disabled={!email || resendSeconds > 0}>{resendSeconds > 0 ? `Resend OTP in ${resendSeconds}s` : 'Resend OTP'}</button><div className="auth-swap"><Link to={employerVerification ? '/employer/register' : '/register'}>Use a different email</Link></div></AuthShell>;
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const uid = params.get('uid');
  const token = params.get('token');
  const accountType = params.get('account_type');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => { e.preventDefault(); setError(''); setMessage(''); setBusy(true); try { if (uid && token) { if (password !== confirm) throw new Error('Passwords do not match.'); await api.post('/auth/password-reset/confirm/', { uid, token, password }); setMessage('Your password has been updated. You can sign in now.'); } else { await api.post('/auth/password-reset/', { email }); setMessage('If there’s an account for this email, we’ve sent reset instructions.'); } } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); } };
  return <AuthShell title={<>A fresh start<br />is close.</>} copy="Reset your password securely and get back to your career workspace." eyebrow="Account access"><div className="form-eyebrow">PASSWORD RESET</div><h2>{uid && token ? 'Choose a new password' : 'Reset your password'}</h2><p className="form-intro">{uid && token ? 'Create a new password for your account.' : 'Enter your email and we’ll send you a secure reset link.'}</p><Notice>{error}</Notice>{message && <Notice tone="success">{message}</Notice>}<form onSubmit={submit} className="stack-form">{uid && token ? <><Field label="New password" type="password" minLength={8} autoComplete="new-password" required value={password} onChange={e => setPassword(e.target.value)} /><Field label="Confirm new password" type="password" minLength={8} autoComplete="new-password" required value={confirm} onChange={e => setConfirm(e.target.value)} /></> : <Field label="Email address" type="email" placeholder="you@example.com" required value={email} onChange={e => setEmail(e.target.value)} />}<Button type="submit" disabled={busy}>{busy ? 'Please wait…' : uid && token ? 'Update password' : 'Send reset link'} <ArrowRight size={17} /></Button></form><div className="auth-swap"><Link to={accountType === 'employer' ? '/employer/login' : '/login'}>Back to sign in</Link></div></AuthShell>;
}
