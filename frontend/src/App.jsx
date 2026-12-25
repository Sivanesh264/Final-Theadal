import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import PortalLayout, { LogoutPage } from './components/PortalLayout';
import EmployerPortalLayout from './components/EmployerPortalLayout';
import { HomePage, LoginPage, RegisterPage, VerifyOtpPage, ResetPasswordPage } from './pages/PublicPages';
import { EmployerLoginPage, EmployerRegisterPage } from './pages/EmployerAuthPages';
import { EmployerApplicationsPage, EmployerDashboardPage, EmployerJobFormPage, EmployerJobsPage, EmployerProfilePage } from './pages/EmployerPages';
import EmployerAssistantPage from './pages/EmployerAssistantPage';
import { DashboardPage, ProfilePage, JobsPage, ApplicationsPage, RecommendationsPage, RoadmapPage, ResumePage, InterviewsPage, NotificationsPage, SettingsPage, AssistantPage } from './pages/WorkspacePages';
import { Loading } from './components/UI';
import CareerBackdrop from './components/CareerBackdrop';
import SearchGlobe from './components/SearchGlobe';
import { PublicBrowsePage as BrowsePage } from './pages/WorkspacePages';

function Protected({ employer = false }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Loading />;
  if (!user) return <Navigate to={employer ? '/employer/login' : '/login'} replace state={{ from: location.pathname }} />;
  if ((user.account_type === 'employer') !== employer) return <Navigate to={user.account_type === 'employer' ? '/employer/dashboard' : '/dashboard'} replace />;
  return employer ? <EmployerPortalLayout /> : <PortalLayout />;
}

function HomeRoute() {
  const { user, loading } = useAuth();
  if (loading) return <Loading />;
  return user?.account_type === 'employer' ? <Navigate to="/employer/dashboard" replace /> : <HomePage />;
}

function PublicBrowseRoute({ category }) {
  const { user, loading } = useAuth();
  if (loading) return <Loading />;
  return user?.account_type === 'employer' ? <Navigate to="/employer/dashboard" replace /> : <BrowsePage category={category} />;
}

function PageMix({ children }) {
  const { pathname } = useLocation();
  return <div className="page-mix-stage" key={pathname}>{children}</div>;
}

// These screens draw their own backdrop inside the panel.
const OWN_BACKDROP = ['/login', '/register', '/employer/login', '/employer/register', '/verify-otp', '/reset-password'];

// The job seeker workspace is an espresso surface, so it gets the dark tone.
const WORKSPACE = /^\/(dashboard|profile|jobs|applications|roadmap|resume|recommendations|interviews|notifications|settings|assistant|logout)(\/|$)/;

export default function App() {
  const { pathname } = useLocation();
  return <>
  {pathname === '/' && <SearchGlobe fixed layout="homePage" />}
  {pathname === '/dashboard' && <SearchGlobe fixed layout="dashboardPage" />}
  {!['/', '/dashboard', ...OWN_BACKDROP].includes(pathname) && <CareerBackdrop fixed tone={WORKSPACE.test(pathname) ? 'dark' : 'light'} />}
  <Routes>
    <Route path="/" element={<PageMix><HomeRoute /></PageMix>} />
    <Route path="/login" element={<PageMix><LoginPage /></PageMix>} />
    <Route path="/register" element={<PageMix><RegisterPage /></PageMix>} />
    <Route path="/employer/login" element={<PageMix><EmployerLoginPage /></PageMix>} />
    <Route path="/employer/register" element={<PageMix><EmployerRegisterPage /></PageMix>} />
    <Route path="/verify-otp" element={<PageMix><VerifyOtpPage /></PageMix>} />
    <Route path="/reset-password" element={<PageMix><ResetPasswordPage /></PageMix>} />
    <Route path="/explore/private" element={<PageMix><PublicBrowseRoute category="private" /></PageMix>} />
    <Route path="/explore/foreign" element={<PageMix><PublicBrowseRoute category="foreign" /></PageMix>} />
    <Route path="/explore/government" element={<PageMix><PublicBrowseRoute category="government" /></PageMix>} />
    <Route element={<Protected />}>
      <Route path="/dashboard" element={<DashboardPage />} />
      <Route path="/profile" element={<ProfilePage />} />
      <Route path="/jobs/private" element={<JobsPage category="private" />} />
      <Route path="/jobs/foreign" element={<JobsPage category="foreign" />} />
      <Route path="/jobs/government" element={<JobsPage category="government" />} />
      <Route path="/applications" element={<ApplicationsPage />} />
      <Route path="/roadmap" element={<RoadmapPage />} />
      <Route path="/resume" element={<ResumePage />} />
      <Route path="/recommendations" element={<RecommendationsPage />} />
      <Route path="/interviews" element={<InterviewsPage />} />
      <Route path="/notifications" element={<NotificationsPage />} />
      <Route path="/settings" element={<SettingsPage />} />
      <Route path="/assistant" element={<AssistantPage />} />
      <Route path="/logout" element={<LogoutPage />} />
    </Route>
    <Route element={<Protected employer />}>
      <Route path="/employer/dashboard" element={<EmployerDashboardPage />} />
      <Route path="/employer/jobs" element={<EmployerJobsPage />} />
      <Route path="/employer/jobs/new" element={<EmployerJobFormPage />} />
      <Route path="/employer/jobs/:jobId/edit" element={<EmployerJobFormPage />} />
      <Route path="/employer/applications" element={<EmployerApplicationsPage />} />
      <Route path="/employer/assistant" element={<EmployerAssistantPage />} />
      <Route path="/employer/profile" element={<EmployerProfilePage />} />
    </Route>
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>
  </>;
}
