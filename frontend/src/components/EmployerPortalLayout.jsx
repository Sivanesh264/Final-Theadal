import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { BriefcaseBusiness, Building2, ClipboardList, LogOut, Menu, Plus, Sparkles, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { RecruiterAgentProvider } from '../context/RecruiterAgentContext';
import RecruiterAgentDock from './RecruiterAgentDock';
import Brand from './Brand';
import { Button } from './UI';

const employerNav = [
  { to: '/employer/dashboard', label: 'Overview', Icon: Building2 },
  { to: '/employer/jobs', label: 'Vacancies', Icon: BriefcaseBusiness },
  { to: '/employer/applications', label: 'Applicants', Icon: ClipboardList },
  { to: '/employer/assistant', label: 'AI Agent', Icon: Sparkles },
  { to: '/employer/profile', label: 'Company profile', Icon: Building2 },
];

export default function EmployerPortalLayout() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [indicator, setIndicator] = useState({ x: 0, y: 0, width: 0, height: 0, visible: false, animate: false });
  const navRef = useRef(null);
  const hasPlacedIndicator = useRef(false);
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [confirmOut, setConfirmOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const signOut = async () => { setSigningOut(true); await logout(); navigate('/employer/login', { replace: true }); };
  useEffect(() => {
    if (!confirmOut) return undefined;
    const onKey = event => { if (event.key === 'Escape') setConfirmOut(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirmOut]);

  const measureIndicator = useCallback(() => {
    const navEl = navRef.current;
    if (!navEl) return;
    const activeEl = navEl.querySelector('.employer-nav-link.active');
    if (!activeEl || activeEl.offsetWidth === 0 || activeEl.offsetHeight === 0) {
      setIndicator(current => (current.visible ? { ...current, visible: false } : current));
      return;
    }
    const animate = hasPlacedIndicator.current;
    hasPlacedIndicator.current = true;
    setIndicator({
      x: activeEl.offsetLeft,
      y: activeEl.offsetTop,
      width: activeEl.offsetWidth,
      height: activeEl.offsetHeight,
      visible: true,
      animate,
    });
  }, []);

  useLayoutEffect(() => {
    measureIndicator();
  }, [location.pathname, menuOpen, measureIndicator]);

  useEffect(() => {
    const navEl = navRef.current;
    window.addEventListener('resize', measureIndicator);
    let observer;
    if (navEl && 'ResizeObserver' in window) {
      observer = new ResizeObserver(measureIndicator);
      observer.observe(navEl);
    }
    document.fonts?.ready?.then(measureIndicator);
    return () => {
      window.removeEventListener('resize', measureIndicator);
      observer?.disconnect();
    };
  }, [measureIndicator]);

  return <RecruiterAgentProvider><div className="portal-shell employer-shell">
    <header className="employer-topbar"><Brand to="/employer/dashboard" dark className="reference-brand" /><span className="employer-topbar-label">EMPLOYER WORKSPACE</span><button className="reference-menu" aria-label={menuOpen ? 'Close navigation' : 'Open navigation'} onClick={() => setMenuOpen(value => !value)}>{menuOpen ? <X size={19} /> : <Menu size={19} />}</button><nav ref={navRef} className={`employer-nav has-sliding-indicator ${menuOpen ? 'employer-nav-open' : ''}`}><span aria-hidden="true" className={`employer-nav-indicator ${indicator.animate ? 'is-animated' : ''} ${indicator.visible ? 'is-visible' : ''}`} style={{ width: `${indicator.width}px`, height: `${indicator.height}px`, transform: `translate3d(${indicator.x}px, ${indicator.y}px, 0)` }} />{employerNav.map(({ to, label }) => <NavLink key={to} to={to} onClick={() => setMenuOpen(false)} className={({ isActive }) => `employer-nav-link ${isActive ? 'active' : ''}`}>{label}</NavLink>)}</nav><div className="employer-actions"><Link className="button button-primary button-small employer-post-link" to="/employer/jobs/new"><Plus size={14} /> Post a vacancy</Link><span className="employer-user"><span>{(user?.first_name?.[0] || 'R').toUpperCase()}</span>{user?.first_name || 'Recruiter'}</span><Button variant="outline" className="employer-logout" onClick={() => setConfirmOut(true)}><LogOut size={14} /> Sign out</Button></div></header>
    {menuOpen && <button className="reference-scrim" aria-label="Close navigation" onClick={() => setMenuOpen(false)} />}
    <main className="page-content employer-content"><div className="page-mix-stage" key={location.pathname}><Outlet /></div></main>
    <RecruiterAgentDock />
    {confirmOut && <div className="detail-backdrop confirm-backdrop" onClick={() => setConfirmOut(false)}>
      <section className="dialog-card confirm-card" role="alertdialog" aria-modal="true" aria-labelledby="confirm-signout-title" onClick={event => event.stopPropagation()}>
        <h2 id="confirm-signout-title">Sign out?</h2>
        <p>Are you sure you want to sign out of the employer workspace?</p>
        <div className="dialog-actions"><Button variant="outline" autoFocus onClick={() => setConfirmOut(false)}>Cancel</Button><Button onClick={signOut} disabled={signingOut}>{signingOut ? 'Signing out…' : 'Yes, sign out'}</Button></div>
      </section>
    </div>}
  </div></RecruiterAgentProvider>;
}
