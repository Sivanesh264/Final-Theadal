import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Bell, BriefcaseBusiness, CalendarDays, FileText, Globe2, Landmark, LayoutDashboard, LogOut, Menu, Route, Search, Settings2, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Button } from './UI';
import AssistantLauncher from './AssistantLauncher';
import InterviewReminder from './InterviewReminder';
import Brand from './Brand';

const nav = [
  { to: '/dashboard', label: 'User Dashboard', Icon: LayoutDashboard },
  { to: '/jobs/private', label: 'Private Jobs', Icon: BriefcaseBusiness },
  { to: '/jobs/foreign', label: 'Foreign Jobs', Icon: Globe2 },
  { to: '/jobs/government', label: 'Government Jobs', Icon: Landmark },
  { to: '/roadmap', label: 'Career Roadmaps', Icon: Route },
  { to: '/resume', label: 'Resume Builder', Icon: FileText },
  { to: '/recommendations', label: 'Job Recommendations', Icon: Search },
  { to: '/interviews', label: 'Interview Schedule', Icon: CalendarDays },
];

export default function PortalLayout() {
  const [open, setOpen] = useState(false);
  const [indicator, setIndicator] = useState({ x: 0, y: 0, width: 0, height: 0, visible: false, animate: false });
  const navRef = useRef(null);
  const hasPlacedIndicator = useRef(false);
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const close = () => setOpen(false);
  const initials = `${user?.first_name?.[0] || ''}${user?.last_name?.[0] || ''}`.trim() || user?.email?.[0] || 'T';

  const measureIndicator = useCallback((shouldScroll = false) => {
    const navEl = navRef.current;
    if (!navEl) return;
    const activeEl = navEl.querySelector('.reference-nav-link.active');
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
    if (shouldScroll && navEl.parentElement && navEl.parentElement.scrollWidth > navEl.parentElement.clientWidth) {
      activeEl.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
    }
  }, []);

  useLayoutEffect(() => {
    measureIndicator(true);
  }, [location.pathname, open, measureIndicator]);

  useEffect(() => {
    const navEl = navRef.current;
    const onResize = () => measureIndicator(false);
    window.addEventListener('resize', onResize);
    let observer;
    if (navEl && 'ResizeObserver' in window) {
      observer = new ResizeObserver(onResize);
      observer.observe(navEl);
    }
    document.fonts?.ready?.then(onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      observer?.disconnect();
    };
  }, [measureIndicator]);

  return <div className="portal-shell reference-shell">
    <header className="reference-header">
      <div className="reference-topbar">
        <div className="reference-topbar-left">
          <Brand to="/dashboard" dark className="reference-brand" onClick={close} />
          <span className="reference-topbar-divider" aria-hidden="true" />
          <span className="reference-topbar-badge">Career Workspace</span>
        </div>
        <button className="reference-menu" aria-label={open ? 'Close navigation' : 'Open navigation'} aria-expanded={open} onClick={() => setOpen(value => !value)}>{open ? <X size={19} /> : <Menu size={19} />}</button>
        <div className="reference-actions">
          <button className="reference-icon" aria-label="Notifications" title="Notifications" onClick={() => navigate('/notifications')}><Bell size={17} /><i /></button>
          <button className="reference-icon" aria-label="Settings" title="Settings" onClick={() => navigate('/settings')}><Settings2 size={17} /></button>
          <button className="reference-profile" onClick={() => navigate('/profile')}><span>{initials.toUpperCase()}</span><b>{user?.first_name || 'Profile'}</b></button>
        </div>
      </div>
      <div className={`reference-subnav ${open ? 'reference-subnav-open' : ''}`}>
        <nav ref={navRef} className={`reference-nav has-sliding-indicator ${open ? 'reference-nav-open' : ''}`} aria-label="Main navigation">
          <span
            aria-hidden="true"
            className={`reference-nav-indicator ${indicator.animate ? 'is-animated' : ''} ${indicator.visible ? 'is-visible' : ''}`}
            style={{
              width: `${indicator.width}px`,
              height: `${indicator.height}px`,
              transform: `translate3d(${indicator.x}px, ${indicator.y}px, 0)`,
            }}
          />
          {nav.map(({ to, label, Icon }) => <NavLink key={to} to={to} onClick={close} className={({ isActive }) => `reference-nav-link ${isActive ? 'active' : ''}`}><Icon size={14} strokeWidth={1.9} aria-hidden="true" /><span>{label}</span></NavLink>)}
          <NavLink to="/applications" onClick={close} className={({ isActive }) => `reference-nav-link reference-nav-extra ${isActive ? 'active' : ''}`}><BriefcaseBusiness size={14} strokeWidth={1.9} aria-hidden="true" /><span>Applications</span></NavLink>
        </nav>
      </div>
    </header>
    {open && <button className="reference-scrim" aria-label="Close navigation" onClick={close} />}
    <main className="page-content reference-content">
      <div className="page-mix-stage" key={location.pathname}>
        <Outlet />
      </div>
    </main>
    <InterviewReminder />
    <AssistantLauncher />
  </div>;
}

export function LogoutPage() {
  const { logout, user } = useAuth();
  const navigate = useNavigate();
  const [working, setWorking] = useState(false);
  const handle = async () => { setWorking(true); await logout(); navigate('/', { replace: true }); };
  return <section className="logout-card"><div className="logout-message"><span className="logout-mark"><LogOut size={21} /></span><small>Welcome back, {user?.first_name || 'there'}</small><h1>Are you sure you want to log out?</h1><Brand dark className="logout-brand" to="/" /></div><div className="logout-actions"><p>You will need to log in again to access your saved jobs, applications, and interview reminders.</p><Button onClick={handle} disabled={working}>{working ? 'Logging out…' : 'Confirm logout'}</Button><Button variant="outline" onClick={() => navigate('/dashboard')}>Cancel</Button><Link to="/" onClick={handle}>Return to welcome page</Link></div></section>;
}
