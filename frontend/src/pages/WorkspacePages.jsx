import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowDownWideNarrow, ArrowRight, ArrowUpRight, Bell, Bookmark, BriefcaseBusiness, CalendarDays, Check, CheckCircle2, ChevronLeft, ChevronRight, Clock3, Download, ExternalLink, FileText, Filter, Globe2, ImagePlus, Landmark, Mail, MapPin, Mic, MoreHorizontal, Pencil, Phone, Plus, Search, Send, ShieldCheck, Target, Trash2, Volume2, X, LogOut } from 'lucide-react';
import { api, API_URL, errorMessage, unwrap } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { Button, EmptyState, Field, FORM_SUGGESTIONS, Loading, Notice, PageHeading, SelectField, StatusPill, TextAreaField } from '../components/UI';
import Brand from '../components/Brand';
import SearchGlobe from '../components/SearchGlobe';
import { normalizeExternalUrl } from '../utils/urls';

import PhoneUpload from '../components/PhoneUpload';
import LanguageSelect from '../components/LanguageSelect';
import { findLanguage, saveLanguage, savedLanguage, searchHint } from '../utils/languages';
const formatDate = (value, options = { month: 'short', day: 'numeric', year: 'numeric' }) => value ? new Intl.DateTimeFormat(undefined, options).format(new Date(value)) : '—';
const toLocalDateTimeInput = (value) => { const date = new Date(value); date.setMinutes(date.getMinutes() - date.getTimezoneOffset()); return date.toISOString().slice(0, 16); };
const formatMoney = (min, max, currency = 'INR') => {
  if (!min && !max) return 'Salary not listed';
  const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 0, notation: Number(max || min) >= 100000 ? 'compact' : 'standard' });
  return min && max ? `${money.format(min)} – ${money.format(max)}` : money.format(min || max);
};
const usePageData = (url, deps = []) => {
  const [data, setData] = useState(null); const [loading, setLoading] = useState(true); const [error, setError] = useState('');
  const refresh = useCallback(async () => { setLoading(true); setError(''); try { const response = await api.get(url); setData(unwrap(response)); } catch (err) { setError(errorMessage(err)); } finally { setLoading(false); } }, deps);
  useEffect(() => { refresh(); }, [refresh]);
  return { data, setData, loading, error, refresh };
};

function StatCard({ label, value, icon: Icon, footnote, tone = 'navy' }) {
  return <div className={`stat-card stat-${tone}`}><div className="stat-top"><span>{label}</span><span className="stat-icon"><Icon size={18} /></span></div><strong>{value ?? '—'}</strong><small>{footnote}</small></div>;
}

function JobCard({ job, onSave, onApply, onOpen, applied = false, matchScore, compact = false }) {
  const categoryIcon = job.category === 'government' ? Landmark : job.category === 'foreign' ? Globe2 : BriefcaseBusiness;
  const Icon = categoryIcon;
  const skills = (job.skills || []).map((skill) => typeof skill === 'string' ? skill : skill.name).slice(0, 4);
  return <article className={`job-card ${compact ? 'job-card-compact' : ''}`}>
    <div className="job-logo"><Icon size={21} /></div><div className="job-main"><div className="job-card-title"><div><Link to="#job" onClick={(e) => { e.preventDefault(); if (onOpen) onOpen(job); else document.dispatchEvent(new CustomEvent('theadal:job-open', { detail: job.id })); }}>{job.title}</Link><div className="job-company">{job.company_name || job.company || 'Employer'} <span>·</span> {job.source_name === 'JSearch' ? 'JSearch' : (job.industry || 'Open opportunity')}</div></div>{matchScore != null && <span className="match-score">{matchScore}% match</span>}</div>
      <div className="job-meta"><span><MapPin size={14} /> {[job.city, job.country].filter(Boolean).join(', ') || 'Location flexible'}</span><span><Clock3 size={14} /> {job.job_type_display || job.job_type || 'Full time'}</span>{!compact && <span>{formatMoney(job.salary_min, job.salary_max, job.salary_currency)}</span>}</div>
      {job.category === 'government' && (job.qualifications || job.application_deadline || job.application_url) && <div className="job-government-meta">{job.qualifications && <span>{job.qualifications}</span>}{job.application_deadline && <b>Apply by {formatDate(job.application_deadline)}</b>}{job.application_url && <a href={job.application_url} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()}>Open application page <ExternalLink size={13} /></a>}</div>}
      {skills.length > 0 && <div className="skill-tags">{skills.map((skill) => <span key={skill}>{skill}</span>)}</div>}
      <div className="job-card-bottom"><span className="job-posted">{job.source_name?.endsWith('Live') || job.source_name === 'JSearch' ? `Live · ${job.source_name.replace(/\s+Live$/, '')} · ${formatDate(job.created_at, { month: 'short', day: 'numeric' })}` : job.source_name === 'Theadal employer listing' ? `Recruiter posted · ${formatDate(job.created_at, { month: 'short', day: 'numeric' })}` : `Posted ${formatDate(job.created_at, { month: 'short', day: 'numeric' })}`}</span><div className="job-actions"><button className={`save-job ${job.is_saved ? 'saved' : ''}`} onClick={() => onSave(job)} aria-label={job.is_saved ? 'Remove saved job' : 'Save job'}><Bookmark size={16} fill={job.is_saved ? 'currentColor' : 'none'} /></button><Button variant={applied ? 'success' : 'primary'} className="button-small" onClick={() => onApply(job)} disabled={applied}>{applied ? <><Check size={15} /> Applied</> : <>Apply <ArrowUpRight size={15} /></>}</Button></div></div>
    </div>
  </article>;
}

function ApplicationFormDialog({ job, applicant, resumes, form, setForm, loading, saving, error, onClose, onSubmit }) {
  if (!job) return null;
  return <div className="detail-backdrop" onClick={onClose}><section className="dialog-card" role="dialog" aria-modal="true" aria-labelledby="application-form-title" onClick={event => event.stopPropagation()}>
    <div className="dialog-heading"><div><div className="eyebrow">APPLICATION</div><h2 id="application-form-title">{job.title}</h2><p>{job.company_name}</p></div><button className="icon-button" type="button" aria-label="Close application form" onClick={onClose}><X /></button></div>
    <Notice>{error}</Notice>
    {loading ? <Loading label="Preparing application form" /> : <form className="stack-form" onSubmit={onSubmit}>
      <Field label="Applicant name" autoComplete="name" required maxLength={150} value={form.applicant_name} onChange={event => setForm(current => ({ ...current, applicant_name: event.target.value }))} />
      <Field label="Email address" type="email" value={applicant?.email || ''} disabled />
      <Field label="Phone number" type="tel" autoComplete="tel" required value={form.phone} onChange={event => setForm(current => ({ ...current, phone: event.target.value }))} />
      <SelectField label="Choose an existing resume" value={form.resume} onChange={event => setForm(current => ({ ...current, resume: event.target.value, file: null }))}>
        <option value="">Select a saved resume</option>
        {resumes.map(resume => <option key={resume.id} value={resume.id}>{resume.title}</option>)}
      </SelectField>
      <Field key={form.file?.name || 'resume-upload'} label="Or upload a resume (PDF, DOC, or DOCX; max 10 MB)" type="file" accept=".pdf,.doc,.docx,application/pdf" onChange={event => setForm(current => ({ ...current, resume: '', file: event.target.files?.[0] || null }))} />
      {form.file && <small>{form.file.name}</small>}
      {job.application_questions?.map((question, index) => <TextAreaField key={`${index}-${question}`} label={question} rows={3} required value={form.answers[index] || ''} onChange={event => setForm(current => ({ ...current, answers: current.answers.map((answer, answerIndex) => answerIndex === index ? event.target.value : answer) }))} />)}
      <TextAreaField label="Cover letter (optional)" rows={4} value={form.cover_letter} onChange={event => setForm(current => ({ ...current, cover_letter: event.target.value }))} />
      <div className="dialog-actions"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving}>{saving ? 'Submitting…' : 'Submit application'} <ArrowUpRight size={15} /></Button></div>
    </form>}
  </section></div>;
}

function ExternalApplyConfirmDialog({ job, saving, onConfirm, onCancel }) {
  if (!job) return null;
  return <div className="detail-backdrop" onClick={onCancel}><section className="dialog-card" role="dialog" aria-modal="true" aria-labelledby="external-apply-title" onClick={event => event.stopPropagation()}>
    <div className="dialog-heading"><div><div className="eyebrow">EXTERNAL APPLICATION</div><h2 id="external-apply-title">{job.title}</h2><p>{job.company_name || job.company}</p></div><button className="icon-button" type="button" aria-label="Close confirmation" onClick={onCancel}><X /></button></div>
    <p style={{ margin: '0 0 14px', fontSize: '13px', lineHeight: 1.6 }}>The employer&apos;s application page has been opened in a new tab. Only mark this role as <strong>Applied</strong> after you actually submit your application there.</p>
    {job.application_url && <p style={{ margin: '0 0 16px' }}><a className="text-link" href={job.application_url} target="_blank" rel="noreferrer">Open employer page again <ExternalLink size={13} /></a></p>}
    <div className="dialog-actions"><Button type="button" variant="outline" onClick={onCancel} disabled={saving}>No, not yet</Button><Button type="button" onClick={onConfirm} disabled={saving}>{saving ? 'Saving…' : 'Yes, mark as Applied'} <Check size={15} /></Button></div>
  </section></div>;
}

export function DashboardPage() {
  const { data, loading, error, refresh } = usePageData('/dashboard/', []);
  const { user } = useAuth();
  const navigate = useNavigate();
  const [actionError, setActionError] = useState('');
  const [externalApplyJob, setExternalApplyJob] = useState(null);
  const [externalApplySaving, setExternalApplySaving] = useState(false);
  if (loading) return <Loading />;
  const handleJobAction = async (job, action) => {
    setActionError('');
    if (action === 'apply') {
      if (job.source_name === 'Theadal employer listing') {
        navigate(`/jobs/${job.category || 'private'}?search=${encodeURIComponent(job.title)}`, { state: { applyJobId: job.id } });
        return;
      }
      if (!job.application_url) {
        setActionError('This listing has no employer application link.');
        return;
      }
      window.open(job.application_url, '_blank', 'noopener,noreferrer');
      setExternalApplyJob(job);
      return;
    }
    try { await api.post(`/jobs/${job.id}/${action}/`); refresh(); } catch (err) { setActionError(errorMessage(err)); }
  };
  const confirmExternalApply = async () => {
    if (!externalApplyJob) return;
    setExternalApplySaving(true);
    try {
      await api.post(`/jobs/${externalApplyJob.id}/apply/`);
      setExternalApplyJob(null);
      refresh();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setExternalApplySaving(false);
    }
  };
  const counts = data?.application_counts || {};
  const jobs = data?.recommended_jobs || [];
  const interviews = data?.upcoming_interviews || [];
  const activities = data?.recent_activity || [];
  return <>
    <PageHeading eyebrow="YOUR CAREER SPACE" title={`Good ${new Date().getHours() < 12 ? 'morning' : 'day'}, ${user?.first_name || 'there'}.`} description="A little progress today makes room for something bigger tomorrow." action={<Link className="button button-outline" to="/jobs/private">Explore jobs <ArrowRight size={16} /></Link>} />
    <Notice>{error || actionError}</Notice>
    <section className="dashboard-welcome"><SearchGlobe layout="banner" /><div className="welcome-content"><div className="welcome-kicker">YOUR NEXT STEP, IN VIEW</div><h2>Good things grow<br />from <em>small steps.</em></h2><p>Explore a fresh match, keep your application journey on track, and make your next move with confidence.</p><Link to="/recommendations" className="welcome-link">See your recommendations <ArrowRight size={16} /></Link></div><div className="welcome-progress"><div className="progress-ring" style={{ '--progress': `${data?.profile_completion || 0}%` }}><div><strong>{data?.profile_completion || 0}%</strong><span>complete</span></div></div><div><strong>Build your profile</strong><p>A thoughtful profile helps us surface roles that fit your skills.</p><Link to="/profile">Continue profile <ArrowRight size={14} /></Link></div></div></section>
    <section className="stat-grid"><StatCard label="Applications" value={counts.total ?? 0} icon={BriefcaseBusiness} footnote={`${counts.interview_scheduled || 0} interviews scheduled`} /><StatCard label="In review" value={counts.under_review || 0} icon={Target} footnote="Your profile is under consideration" tone="gold" /><StatCard label="Shortlisted" value={counts.shortlisted || 0} icon={CheckCircle2} footnote="Opportunities moving forward" tone="sage" /><StatCard label="Saved jobs" value={data?.saved_jobs_count ?? 0} icon={Bookmark} footnote="Roles to come back to" tone="rose" /></section>
    <div className="dashboard-columns"><section className="panel-section"><div className="panel-heading"><div><div className="eyebrow">A good place to begin</div><h2>Picked for you</h2></div><Link to="/recommendations" className="text-link">View all <ArrowRight size={15} /></Link></div><div className="job-list dashboard-job-list">{jobs.length ? jobs.slice(0, 3).map((item) => <JobCard key={item.job.id} job={item.job} matchScore={item.score} compact onOpen={(job) => navigate(`/jobs/${job.category}?search=${encodeURIComponent(job.title)}`)} onSave={(job) => handleJobAction(job, 'save')} onApply={(job) => handleJobAction(job, 'apply')} />) : <EmptyState title="Your next match starts with your profile" body="Add your skills and experience so we can recommend roles that fit." action={<Link className="text-link" to="/profile">Complete profile <ArrowRight size={14} /></Link>} />}</div></section>
      <aside className="dashboard-right"><section className="side-card interviews-card"><div className="panel-heading"><div><div className="eyebrow">Coming up</div><h2>Interviews</h2></div><Link className="icon-link" to="/interviews" aria-label="View calendar"><ArrowUpRight size={17} /></Link></div>{interviews.length ? interviews.slice(0, 3).map((item) => <div className="mini-interview" key={item.id}><div className="date-tile"><span>{new Date(item.starts_at).toLocaleDateString(undefined, { month: 'short' }).toUpperCase()}</span><strong>{new Date(item.starts_at).getDate()}</strong></div><div><strong>{item.title || item.job_title || 'Interview'}</strong><span>{item.company_name || item.company || 'Company'} · {new Date(item.starts_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span></div></div>) : <div className="small-empty"><CalendarDays size={18} /><span>No interviews on your calendar yet.</span></div>}<Link to="/interviews" className="card-footer-link">Open interview calendar <ArrowRight size={14} /></Link></section>
        <section className="side-card activity-card"><div className="panel-heading"><div><div className="eyebrow">Your journey</div><h2>Recent activity</h2></div><Link to="/applications" className="icon-link" aria-label="View applications"><ArrowUpRight size={17} /></Link></div>{activities.length ? activities.slice(0, 4).map((item, index) => <div className="activity-item" key={item.id || index}><span className={`activity-dot activity-dot-${index % 3}`} /><div><strong>{item.title}</strong><span>{item.description || item.job_title || ''}</span></div><small>{formatDate(item.created_at, { month: 'short', day: 'numeric' })}</small></div>) : <div className="small-empty"><Target size={18} /><span>Your applications and milestones will show here.</span></div>}</section></aside></div>
    <ExternalApplyConfirmDialog job={externalApplyJob} saving={externalApplySaving} onCancel={() => setExternalApplyJob(null)} onConfirm={confirmExternalApply} />
  </>;
}

export function ProfilePage() {
  const { data, loading, error, refresh } = usePageData('/profile/me/', []);
  const [form, setForm] = useState(null); const [saving, setSaving] = useState(false); const [notice, setNotice] = useState(''); const [saveError, setSaveError] = useState('');
  useEffect(() => { if (data) setForm({ ...data.profile, skills_text: (data.profile?.skills || []).map(s => s.name || s).join(', '), education: data.profile?.education || [], experience: data.profile?.experience || [] }); }, [data]);
  if (loading || !form) return <Loading />;
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const editRecord = (collection, index, key, value) => setForm(current => ({ ...current, [collection]: current[collection].map((item, position) => position === index ? { ...item, [key]: value } : item) }));
  const addRecord = (collection, item) => setForm(current => ({ ...current, [collection]: [...current[collection], item] }));
  const removeRecord = (collection, index) => setForm(current => ({ ...current, [collection]: current[collection].filter((_, position) => position !== index) }));
  const submit = async (e) => { e.preventDefault(); setSaving(true); setNotice(''); setSaveError(''); try { const { skills_text, ...values } = form; const { data: next } = await api.patch('/profile/me/', { ...values, skills: skills_text.split(',').map(s => s.trim()).filter(Boolean) }); setForm({ ...next.profile, skills_text: (next.profile?.skills || []).map(s => s.name || s).join(', '), education: next.profile?.education || [], experience: next.profile?.experience || [] }); setNotice('Your profile has been saved.'); refresh(); } catch (err) { setSaveError(errorMessage(err)); } finally { setSaving(false); } };
  const completion = data?.profile_completion ?? 0;
  return <><PageHeading eyebrow="YOUR STORY" title="My profile" description="Help the right opportunities get to know you." action={<span className="completion-chip"><span>{completion}%</span> complete</span>} /><section className="reference-profile-hero"><div className="reference-profile-avatar">{`${form.first_name?.[0] || 'T'}${form.last_name?.[0] || ''}`.toUpperCase()}</div><div className="reference-profile-copy"><h2>My Profile — {[form.first_name, form.last_name].filter(Boolean).join(' ')}</h2><p>{form.headline || 'Add a professional headline'} · {[form.city, form.country].filter(Boolean).join(', ') || 'Add your location'}</p><small>Keep your profile current to improve match accuracy</small></div><span className="profile-open-status">Profile {completion}% complete</span><div className="reference-profile-skills"><b>Skills:</b>{(data.profile?.skills || []).slice(0, 10).map(skill => <span key={skill.id || skill.name}>{skill.name || skill}</span>)}{!data.profile?.skills?.length && <span>Add skills to improve recommendations</span>}</div></section><Notice>{error || saveError}</Notice>{notice && <Notice tone="success">{notice}</Notice>}<form onSubmit={submit} className="profile-layout"><div className="profile-main-col"><section className="form-card"><div className="form-card-heading"><div><div className="eyebrow">The basics</div><h2>Personal details</h2></div><div className="profile-avatar">{(data?.user?.first_name || 'T')[0]}</div></div><div className="field-grid"><Field label="First name" required value={form.first_name || ''} onChange={e => set('first_name', e.target.value)} /><Field label="Last name" value={form.last_name || ''} onChange={e => set('last_name', e.target.value)} /><Field label="Email address" type="email" value={data?.user?.email || ''} disabled /><Field label="Phone number" type="tel" value={form.phone || ''} onChange={e => set('phone', e.target.value)} /><Field label="City" value={form.city || ''} onChange={e => set('city', e.target.value)} /><Field label="Country" value={form.country || ''} onChange={e => set('country', e.target.value)} /><Field label="Professional headline" className="field-span" placeholder="e.g. Product designer focused on accessible tools" value={form.headline || ''} onChange={e => set('headline', e.target.value)} /><TextAreaField label="About you" className="field-span" rows={4} placeholder="Share the experience and direction you want employers to know about." value={form.summary || ''} onChange={e => set('summary', e.target.value)} /></div></section>
      <section className="form-card"><div className="form-card-heading"><div><div className="eyebrow">What you bring</div><h2>Skills & experience</h2></div></div><div className="field-grid"><Field label="Skills (comma separated)" className="field-span" placeholder="Research, Python, project management" value={form.skills_text || ''} onChange={e => set('skills_text', e.target.value)} /><Field label="Years of experience" type="number" min="0" step="0.5" value={form.years_experience ?? 0} onChange={e => set('years_experience', e.target.value || 0)} /><SelectField label="Highest qualification" value={form.education_level || ''} onChange={e => set('education_level', e.target.value)}><option value="">Select level</option><option>High school</option><option>Diploma</option><option>Bachelor’s degree</option><option>Master’s degree</option><option>Doctorate</option><option>Other</option></SelectField><Field label="LinkedIn profile" type="url" value={form.linkedin_url || ''} onChange={e => set('linkedin_url', e.target.value)} /><Field label="Portfolio or website" type="url" value={form.portfolio_url || ''} onChange={e => set('portfolio_url', e.target.value)} /></div></section><EducationEditor items={form.education || []} onChange={(i, k, v) => editRecord('education', i, k, v)} onAdd={() => addRecord('education', { institution: '', qualification: '', field_of_study: '', start_year: '', end_year: '', description: '' })} onRemove={i => removeRecord('education', i)} /><ExperienceEditor items={form.experience || []} onChange={(i, k, v) => editRecord('experience', i, k, v)} onAdd={() => addRecord('experience', { company: '', title: '', location: '', start_date: '', end_date: '', is_current: false, description: '' })} onRemove={i => removeRecord('experience', i)} /><div className="form-actions"><Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save profile'} <Check size={16} /></Button><span>Your profile is private until you apply.</span></div></div>
      <aside className="profile-aside"><div className="profile-score-card"><div className="eyebrow eyebrow-light">YOUR PROFILE</div><div className="score-big">{completion}<span>%</span></div><div className="score-track"><i style={{ width: `${completion}%` }} /></div><strong>Keep building your story</strong><p>A complete profile helps our matching system understand the roles you’re ready for.</p><div className="profile-checklist"><span><CheckCircle2 size={15} /> Personal details</span><span className={form.skills_text ? 'complete' : ''}><CheckCircle2 size={15} /> Skills & experience</span><span className={form.headline ? 'complete' : ''}><CheckCircle2 size={15} /> Career direction</span><span><CheckCircle2 size={15} /> Add a resume</span></div><Link to="/resume" className="text-link text-link-light">Build your resume <ArrowRight size={14} /></Link></div><div className="aside-note"><ShieldCheck size={19} /><div><strong>Your information, in your hands.</strong><p>Choose what to share as you apply to each opportunity.</p></div></div></aside>
    </form></>;
}

function EducationEditor({ items, onChange, onAdd, onRemove }) {
  return <section className="form-card"><div className="form-card-heading"><div><div className="eyebrow">YOUR LEARNING</div><h2>Education</h2></div><Button type="button" variant="outline" className="button-small" onClick={onAdd}><Plus size={14} /> Add education</Button></div>{items.length ? items.map((item, index) => <div className="profile-record" key={item.id || index}><div className="profile-record-heading"><strong>Education {index + 1}</strong><button type="button" className="icon-button" aria-label="Remove education" onClick={() => onRemove(index)}><Trash2 size={15} /></button></div><div className="field-grid"><Field label="Institution" value={item.institution || ''} onChange={e => onChange(index, 'institution', e.target.value)} /><Field label="Qualification" value={item.qualification || ''} onChange={e => onChange(index, 'qualification', e.target.value)} /><Field label="Field of study" value={item.field_of_study || ''} onChange={e => onChange(index, 'field_of_study', e.target.value)} /><div className="field-row"><Field label="Start year" type="number" min="1950" max="2100" value={item.start_year || ''} onChange={e => onChange(index, 'start_year', e.target.value)} /><Field label="End year" type="number" min="1950" max="2100" value={item.end_year || ''} onChange={e => onChange(index, 'end_year', e.target.value)} /></div><TextAreaField label="Notes" className="field-span" rows={2} value={item.description || ''} onChange={e => onChange(index, 'description', e.target.value)} /></div></div>) : <p className="record-empty">Add a qualification or course that supports your next move.</p>}</section>;
}

function ExperienceEditor({ items, onChange, onAdd, onRemove }) {
  return <section className="form-card"><div className="form-card-heading"><div><div className="eyebrow">WHERE YOU HAVE GROWN</div><h2>Work experience</h2></div><Button type="button" variant="outline" className="button-small" onClick={onAdd}><Plus size={14} /> Add role</Button></div>{items.length ? items.map((item, index) => <div className="profile-record" key={item.id || index}><div className="profile-record-heading"><strong>Role {index + 1}</strong><button type="button" className="icon-button" aria-label="Remove work experience" onClick={() => onRemove(index)}><Trash2 size={15} /></button></div><div className="field-grid"><Field label="Job title" value={item.title || ''} onChange={e => onChange(index, 'title', e.target.value)} /><Field label="Company" value={item.company || ''} onChange={e => onChange(index, 'company', e.target.value)} /><Field label="Location" value={item.location || ''} onChange={e => onChange(index, 'location', e.target.value)} /><div className="field-row"><Field label="Start date" type="date" value={item.start_date || ''} onChange={e => onChange(index, 'start_date', e.target.value)} /><Field label="End date" type="date" disabled={item.is_current} value={item.end_date || ''} onChange={e => onChange(index, 'end_date', e.target.value)} /></div><label className="current-role-toggle"><input type="checkbox" checked={Boolean(item.is_current)} onChange={e => onChange(index, 'is_current', e.target.checked)} /><span>I currently work here</span></label><TextAreaField label="What you worked on" className="field-span" rows={3} value={item.description || ''} onChange={e => onChange(index, 'description', e.target.value)} /></div></div>) : <p className="record-empty">Add a role to show the experience you bring.</p>}</section>;
}

export function JobsPage({ category }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const routeLocation = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [search, setSearch] = useState(searchParams.get('search') || '');
  const [location, setLocation] = useState(searchParams.get('location') || searchParams.get('country') || '');
  const [jobType, setJobType] = useState('');
  const [experience, setExperience] = useState(''); const [industry, setIndustry] = useState(''); const [qualification, setQualification] = useState(''); const [minimumSalary, setMinimumSalary] = useState(''); const [maximumSalary, setMaximumSalary] = useState('');
  const [sort, setSort] = useState('latest');
  const [jobs, setJobs] = useState([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [applied, setApplied] = useState(new Set()); const [selected, setSelected] = useState(null); const [detail, setDetail] = useState(null); const [searching, setSearching] = useState(false); const [currentPage, setCurrentPage] = useState(1); const [totalCount, setTotalCount] = useState(0); const [hasNext, setHasNext] = useState(false); const [hasPrevious, setHasPrevious] = useState(false);
  const [applicationJob, setApplicationJob] = useState(null); const [applicationResumes, setApplicationResumes] = useState([]); const [applicationLoading, setApplicationLoading] = useState(false); const [applicationSaving, setApplicationSaving] = useState(false); const [applicationError, setApplicationError] = useState(''); const [applicationNotice, setApplicationNotice] = useState('');
  const [externalApplyJob, setExternalApplyJob] = useState(null);
  const [externalApplySaving, setExternalApplySaving] = useState(false);
  const [applicationForm, setApplicationForm] = useState({ applicant_name: '', phone: '', resume: '', file: null, cover_letter: '', answers: [] });
  const categoryInfo = { private: ['PRIVATE SECTOR', 'Private Jobs', 'Roles from companies and teams across India.', BriefcaseBusiness], foreign: ['GLOBAL OPPORTUNITIES', 'Foreign Jobs', 'Explore international openings and new possibilities.', Globe2], government: ['PUBLIC SERVICE', 'Government Jobs', 'Central, state, railway, banking and defence opportunities.', Landmark] }[category];
  const requestSequence = useRef(0);
  useEffect(() => {
    if (user?.account_type !== 'job_seeker') {
      setApplied(new Set());
      return undefined;
    }
    let active = true;
    api.get('/applications/').then(({ data }) => {
      if (!active) return;
      const applications = Array.isArray(data) ? data : data?.results || [];
      setApplied(new Set(applications.filter(item => !['withdrawn', 'rejected'].includes(item.status)).map(item => item.job)));
    }).catch(err => {
      if (active) setError(errorMessage(err));
    });
    return () => { active = false; };
  }, [user]);
  const load = useCallback(async (params = {}, page = currentPage) => {
    const requestId = ++requestSequence.current;
    setLoading(true); setError('');
    try {
      const { data } = await api.get('/jobs/', { params: { category, ...params, page, ordering: sort === 'relevance' ? 'relevance' : '-created_at' } });
      if (requestId !== requestSequence.current) return;
      setJobs(data.results || []); setTotalCount(data.count || 0); setHasNext(Boolean(data.next)); setHasPrevious(Boolean(data.previous));
    } catch (err) {
      if (requestId !== requestSequence.current) return;
      setError(errorMessage(err)); setJobs([]); setTotalCount(0); setHasNext(false); setHasPrevious(false);
    } finally {
      if (requestId === requestSequence.current) { setLoading(false); setSearching(false); }
    }
  }, [category, sort, currentPage]);
  useEffect(() => { load({ search: searchParams.get('search') || '', location: searchParams.get('location') || searchParams.get('country') || '', job_type: jobType, experience_level: experience, industry, qualification, min_salary: minimumSalary, max_salary: maximumSalary }); }, [load, searchParams]);
  useEffect(() => {
    let closed = false;
    const source = new EventSource(`${API_URL}/jobs/stream/`);
    source.addEventListener('jobs_updated', () => {
      if (closed) return;
      load({ search: searchParams.get('search') || '', location: searchParams.get('location') || searchParams.get('country') || '', job_type: jobType, experience_level: experience, industry, qualification, min_salary: minimumSalary, max_salary: maximumSalary });
    });
    return () => { closed = true; source.close(); };
  }, [load, searchParams, jobType, experience, industry, qualification, minimumSalary, maximumSalary]);
  useEffect(() => { const open = async (event) => { setSelected(event.detail); setDetail(null); try { const { data } = await api.get(`/jobs/${event.detail}/`); setDetail({ ...data, company_website: normalizeExternalUrl(data.company_website) }); } catch (err) { setError(errorMessage(err)); } }; document.addEventListener('theadal:job-open', open); return () => document.removeEventListener('theadal:job-open', open); }, []);
  const submitSearch = async (e) => { e.preventDefault(); setSearching(true); setCurrentPage(1); setSearchParams({ ...(search ? { search } : {}), ...(location ? { location } : {}) }); await load({ search, location, job_type: jobType, experience_level: experience, industry, qualification, min_salary: minimumSalary, max_salary: maximumSalary }, 1); };
  const onSave = async (job) => { if (!user) { navigate('/login', { state: { from: `/jobs/${category}` } }); return; } try { const { data } = await api.post(`/jobs/${job.id}/save/`); setJobs(current => current.map(item => item.id === job.id ? { ...item, is_saved: data.saved } : item)); } catch (err) { setError(errorMessage(err)); } };
  const onApply = async (job) => {
    if (!user) { navigate('/login', { state: { from: `/jobs/${category}` } }); return; }
    if (user.account_type !== 'job_seeker') { setError('Only job seeker accounts can apply to vacancies.'); return; }
    if (job.source_name === 'Theadal employer listing') {
      setSelected(null); setDetail(null); setApplicationJob(job); setApplicationError(''); setApplicationNotice(''); setApplicationLoading(true);
      setApplicationForm({ applicant_name: [user.first_name, user.last_name].filter(Boolean).join(' '), phone: '', resume: '', file: null, cover_letter: '', answers: (job.application_questions || []).map(() => '') });
      try {
        const [profileResponse, resumesResponse] = await Promise.all([api.get('/profile/me/'), api.get('/resumes/')]);
        const savedResumes = Array.isArray(resumesResponse.data) ? resumesResponse.data : resumesResponse.data?.results || [];
        setApplicationResumes(savedResumes);
        setApplicationForm(current => ({ ...current, phone: profileResponse.data?.profile?.phone || '', resume: savedResumes.length === 1 ? String(savedResumes[0].id) : '' }));
      } catch (err) {
        setApplicationError(errorMessage(err));
      } finally {
        setApplicationLoading(false);
      }
      return;
    }
    if (!job.application_url) {
      setError('This listing has no employer application link.');
      return;
    }
    const employerTab = window.open(job.application_url, '_blank', 'noopener,noreferrer');
    if (!employerTab) {
      setError('Your browser blocked the employer tab. Allow pop-ups or use the link in the confirmation dialog.');
    }
    setExternalApplyJob(job);
  };
  const confirmExternalApply = async () => {
    if (!externalApplyJob) return;
    setExternalApplySaving(true);
    setError('');
    try {
      await api.post(`/jobs/${externalApplyJob.id}/apply/`);
      setApplied(current => new Set([...current, externalApplyJob.id]));
      setApplicationNotice(`Marked "${externalApplyJob.title}" as Applied in your application tracker.`);
      setExternalApplyJob(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setExternalApplySaving(false);
    }
  };
  const submitApplication = async event => {
    event.preventDefault();
    if (!applicationJob) return;
    if (!applicationForm.resume && !applicationForm.file) { setApplicationError('Choose an existing resume or upload one.'); return; }
    setApplicationSaving(true); setApplicationError('');
    const employerTab = applicationJob.application_url ? window.open('about:blank', '_blank') : null;
    if (employerTab) employerTab.opener = null;
    const payload = new FormData();
    payload.append('applicant_name', applicationForm.applicant_name);
    payload.append('phone', applicationForm.phone);
    payload.append('cover_letter', applicationForm.cover_letter);
    payload.append('answers', JSON.stringify(applicationForm.answers));
    if (applicationForm.resume) payload.append('resume', applicationForm.resume);
    if (applicationForm.file) payload.append('resume_file', applicationForm.file);
    try {
      await api.post(`/jobs/${applicationJob.id}/apply/`, payload);
      setApplied(current => new Set([...current, applicationJob.id]));
      setApplicationJob(null);
      setApplicationNotice('Application submitted and added to your application tracker and calendar.');
      if (applicationJob.application_url && employerTab) employerTab.location.href = applicationJob.application_url;
      else if (applicationJob.application_url) setError('Application saved, but your browser blocked the employer tab. Allow pop-ups and try again.');
    } catch (err) {
      employerTab?.close();
      setApplicationError(errorMessage(err));
    } finally {
      setApplicationSaving(false);
    }
  };
  useEffect(() => {
    const pendingJobId = routeLocation.state?.applyJobId;
    if (!pendingJobId || loading) return;
    const job = jobs.find(item => String(item.id) === String(pendingJobId));
    if (!job) return;
    navigate(`${routeLocation.pathname}${routeLocation.search}`, { replace: true, state: null });
    onApply(job);
  }, [jobs, loading, routeLocation.pathname, routeLocation.search, routeLocation.state, navigate]);
  const ActiveIcon = categoryInfo[3];
  const hasActiveRefinements = Boolean(jobType || experience || industry || qualification || minimumSalary || maximumSalary);
  const clearFilters = () => {
    setJobType(''); setExperience(''); setIndustry(''); setQualification(''); setMinimumSalary(''); setMaximumSalary(''); setCurrentPage(1);
    setSearchParams({ ...(search ? { search } : {}), ...(location ? { location } : {}) });
    load({ search, location, job_type: '', experience_level: '', industry: '', qualification: '', min_salary: '', max_salary: '' }, 1);
  };
  const clearSearch = () => { setSearch(''); setLocation(''); setJobType(''); setExperience(''); setIndustry(''); setQualification(''); setMinimumSalary(''); setMaximumSalary(''); setCurrentPage(1); setSearchParams({}); load({}, 1); };
  return <><PageHeading eyebrow={categoryInfo[0]} title={categoryInfo[1]} description={categoryInfo[2]} action={<span className="list-count"><ActiveIcon size={16} /> {totalCount} opportunities</span>} /><Notice>{error}</Notice><Notice tone="success">{applicationNotice}</Notice>{category === 'foreign' && <div className="jobs-reference-note"><Globe2 size={17} /><span>Visa rules change often. Confirm requirements with the official embassy or immigration website before applying.</span></div>}{category === 'government' && <div className="government-reference-banner"><div><span className="eyebrow eyebrow-light">PUBLIC SERVICE</span><strong>Check each notification before you apply</strong><small>Review qualifications, age limits, closing dates, and the official application page.</small></div><Link className="button button-gold button-small" to="/roadmap">Plan your preparation <ArrowRight size={14} /></Link></div>}<section className="jobs-search-card"><form className="jobs-search-form" onSubmit={submitSearch}><label className="jobs-search-input"><Search size={18} /><input placeholder="Role, company, or skill" list="jobs-role-suggestions" value={search} onChange={e => setSearch(e.target.value)} /></label><label className="jobs-search-input"><MapPin size={18} /><input placeholder="Country or location" list="jobs-location-suggestions" value={location} onChange={e => setLocation(e.target.value)} /></label><SelectField label="" aria-label="Job type" value={jobType} onChange={e => setJobType(e.target.value)}><option value="">Any job type</option><option value="full_time">Full time</option><option value="part_time">Part time</option><option value="contract">Contract</option><option value="internship">Internship</option></SelectField><Button type="submit" disabled={searching}>{searching ? 'Searching…' : 'Search jobs'} <Search size={15} /></Button></form><datalist id="jobs-role-suggestions">{FORM_SUGGESTIONS.searchTerms.map(value => <option key={value} value={value} />)}</datalist><datalist id="jobs-location-suggestions">{FORM_SUGGESTIONS.locations.map(value => <option key={value} value={value} />)}</datalist><div className="job-filter-row"><SelectField label="Experience" aria-label="Experience level" value={experience} onChange={e => setExperience(e.target.value)}><option value="">Any experience</option><option value="entry">Entry level</option><option value="mid">Mid level</option><option value="senior">Senior</option><option value="lead">Lead</option></SelectField><Field label="Industry" placeholder="Any industry" value={industry} onChange={e => setIndustry(e.target.value)} /><Field label="Qualification" placeholder="Any qualification" value={qualification} onChange={e => setQualification(e.target.value)} /><Field label="Minimum salary" type="number" min="0" placeholder="Any" value={minimumSalary} onChange={e => setMinimumSalary(e.target.value)} /><Field label="Maximum salary" type="number" min="0" placeholder="Any" value={maximumSalary} onChange={e => setMaximumSalary(e.target.value)} /></div><div className="jobs-search-bottom"><span><Filter size={15} /> Refine your search</span><div><SelectField label="" aria-label="Sort jobs" value={sort} onChange={e => setSort(e.target.value)}><option value="latest">Most recent</option><option value="relevance">Most relevant</option></SelectField><ArrowDownWideNarrow size={16} /></div></div></section>
    <div className="category-tabs"><Link className={category === 'private' ? 'selected' : ''} to={user ? '/jobs/private' : '/explore/private'}>Private <span>01</span></Link><Link className={category === 'foreign' ? 'selected' : ''} to={user ? '/jobs/foreign' : '/explore/foreign'}>Global <span>02</span></Link><Link className={category === 'government' ? 'selected' : ''} to={user ? '/jobs/government' : '/explore/government'}>Government <span>03</span></Link></div>
    {loading ? <Loading label="Finding opportunities for you" /> : <div className="jobs-results-layout"><section className="job-results"><div className="results-heading"><span>{totalCount} {totalCount === 1 ? 'role' : 'roles'} to explore</span><span>Updated regularly</span></div>{jobs.length ? <><div className="job-list">{jobs.map(job => <JobCard key={job.id} job={job} applied={applied.has(job.id)} onSave={onSave} onApply={onApply} />)}</div>{(hasPrevious || hasNext) && <div className="job-pagination"><Button type="button" variant="outline" className="button-small" disabled={!hasPrevious} onClick={() => setCurrentPage(page => Math.max(1, page - 1))}><ChevronLeft size={14} /> Previous</Button><span>Page {currentPage}</span><Button type="button" variant="outline" className="button-small" disabled={!hasNext} onClick={() => setCurrentPage(page => page + 1)}>Next <ChevronRight size={14} /></Button></div>}</> : <EmptyState title={hasActiveRefinements ? 'No roles match these filters' : 'No roles found just yet'} body={hasActiveRefinements ? 'Your job search returned no matches with these refinements. Clear them to keep your job title and location and see more roles.' : 'Try a broader job title or location. You can also clear the search to see all current opportunities.'} action={<Button variant="outline" onClick={hasActiveRefinements ? clearFilters : clearSearch}>{hasActiveRefinements ? 'Clear filters, keep search' : 'Clear search'}</Button>} />}</section>
      <aside className="jobs-aside"><div className="jobs-aside-card"><div className="jobs-aside-icon"><Search size={18} /></div><div className="eyebrow">A better fit, sooner</div><h3>Let your profile guide the search.</h3><p>Get a shortlist that weighs skills, experience, and what you want next.</p><Link to={user ? '/recommendations' : '/register'} className="text-link">{user ? 'See your matches' : 'Create your career space'} <ArrowRight size={14} /></Link></div><div className="deadline-note"><CalendarDays size={17} /><span>Applying to a government role? Check eligibility and deadlines before you begin.</span></div></aside>
      {selected && <div className="detail-backdrop" onClick={() => { setSelected(null); setDetail(null); }}><section className="job-detail-drawer" onClick={e => e.stopPropagation()}><button className="icon-button drawer-close" aria-label="Close job details" onClick={() => { setSelected(null); setDetail(null); }}><X /></button>{detail ? <><div className="job-logo job-logo-large"><BriefcaseBusiness size={25} /></div><div className="eyebrow">{detail.category_display || detail.category}</div><h2>{detail.title}</h2><p className="detail-company">{detail.company_name || detail.company} · {[detail.city, detail.country].filter(Boolean).join(', ')}</p><div className="detail-meta"><span>{detail.job_type_display || detail.job_type}</span><span>{formatMoney(detail.salary_min, detail.salary_max, detail.salary_currency)}</span></div>{detail.company_description && <><h3>About {detail.company_name}</h3><p className="detail-body">{detail.company_description}</p></>}{detail.company_website && <a className="text-link official-link" href={detail.company_website} target="_blank" rel="noreferrer">Company website <ExternalLink size={14} /></a>}<h3>About the role</h3><p className="detail-body">{detail.description}</p>{detail.qualifications && <><h3>Qualifications</h3><p className="detail-body">{detail.qualifications}</p></>}<h3>Skills</h3><div className="skill-tags">{(detail.skills || []).map(s => <span key={s.name || s}>{s.name || s}</span>)}</div>{detail.application_deadline && <p className="deadline-callout">Application deadline: {formatDate(detail.application_deadline)}</p>}{detail.application_url && <a className="text-link official-link" href={detail.application_url} target="_blank" rel="noreferrer">Open application page <ExternalLink size={14} /></a>}<div className="detail-apply">      <Button onClick={() => onApply(detail)}>{detail.source_name === 'Theadal employer listing' ? 'Apply now' : 'Track application'} <ArrowUpRight size={15} /></Button><button className="save-job" onClick={() => onSave(detail)}><Bookmark size={16} /></button></div></> : <Loading label="Opening role details" />}</section></div>}
    </div>}
    <ApplicationFormDialog job={applicationJob} applicant={user} resumes={applicationResumes} form={applicationForm} setForm={setApplicationForm} loading={applicationLoading} saving={applicationSaving} error={applicationError} onClose={() => { setApplicationJob(null); setApplicationError(''); }} onSubmit={submitApplication} />
    <ExternalApplyConfirmDialog job={externalApplyJob} saving={externalApplySaving} onCancel={() => setExternalApplyJob(null)} onConfirm={confirmExternalApply} />
  </>;
}

export function PublicBrowsePage({ category }) {
  return <div className="public-browse-page"><header className="public-browse-header"><Brand /><span className="public-browse-note">Find work that moves you forward.</span><div><Link to="/login">Sign in</Link><Link className="button button-primary button-small" to="/register">Create account <ArrowRight size={14} /></Link></div></header><main className="public-browse-content"><JobsPage category={category} /></main><footer className="public-browse-footer"><Link to="/">← Back to Theadal home</Link><span>Room to grow. Space to find your way.</span></footer></div>;
}

const APPLICATION_STEPS = [['applied', 'Applied'], ['under_review', 'Under review'], ['shortlisted', 'Shortlisted'], ['interview_scheduled', 'Interview'], ['selected', 'Selected']];
const CLOSED_STATUSES = ['rejected', 'withdrawn'];
const APPLICATION_FILTERS = [
  ['all', 'All', () => true],
  ['active', 'In progress', item => ![...CLOSED_STATUSES, 'selected'].includes(item.status)],
  ['interview', 'Interviews', item => item.status === 'interview_scheduled'],
  ['selected', 'Selected', item => item.status === 'selected'],
  ['closed', 'Closed', item => CLOSED_STATUSES.includes(item.status)],
];

// How far an application got, so a closed one still shows its progress.
function applicationStep(item) {
  const seen = [item.status, ...(item.history || []).map(entry => entry.status)];
  return Math.max(0, ...seen.map(status => APPLICATION_STEPS.findIndex(([id]) => id === status)));
}

export function ApplicationsPage() {
  const { data, loading, error, refresh } = usePageData('/applications/', []);
  const [updating, setUpdating] = useState(null); const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState('all'); const [openId, setOpenId] = useState(null);
  const rows = Array.isArray(data) ? data : data?.results || [];
  const matches = APPLICATION_FILTERS.find(([id]) => id === filter)[2];
  const visible = rows.filter(matches);
  const withdraw = async item => {
    if (!window.confirm(`Withdraw your application for ${item.job_title}? This cannot be undone.`)) return;
    setUpdating(item.id); setNotice('');
    try { await api.patch(`/applications/${item.id}/`, { status: 'withdrawn' }); refresh(); setNotice('Application status updated.'); }
    catch (err) { setNotice(errorMessage(err)); }
    finally { setUpdating(null); }
  };
  return <><PageHeading eyebrow="KEEP YOUR SEARCH MOVING" title="My applications" description="Every application, together in one clear view." action={<Link to="/jobs/private" className="button button-primary">Find a role <ArrowRight size={16} /></Link>} />
    {notice && <Notice tone={notice.includes('updated') ? 'success' : 'error'}>{notice}</Notice>}<Notice>{error}</Notice>
    {loading ? <Loading /> : rows.length ? <>
      <div className="apps-filters" role="group" aria-label="Filter applications">{APPLICATION_FILTERS.map(([id, label, test]) => <button key={id} type="button" className={filter === id ? 'selected' : ''} aria-pressed={filter === id} onClick={() => setFilter(id)}><strong>{rows.filter(test).length}</strong><span>{label}</span></button>)}</div>
      {visible.length ? <div className="apps-list">{visible.map(item => {
        const step = applicationStep(item);
        const closed = CLOSED_STATUSES.includes(item.status);
        const open = openId === item.id;
        return <article key={item.id} className={`app-card app-${item.status}`}>
          <header><div className="app-mark" aria-hidden="true">{(item.company_name || '?')[0].toUpperCase()}</div><div className="app-title"><h2>{item.job_title}</h2><p>{item.company_name} · Applied {formatDate(item.applied_at)}</p></div><StatusPill>{item.status_display || item.status}</StatusPill></header>
          <ol className="app-steps" aria-label="Progress">{APPLICATION_STEPS.map(([id, label], index) => <li key={id} className={index < step ? 'done' : index === step ? 'current' : ''} aria-current={index === step ? 'step' : undefined}><i aria-hidden="true" /><span>{label}</span></li>)}</ol>
          {closed && <p className="app-closed">{item.status === 'withdrawn' ? 'You withdrew this application.' : 'The employer closed this application.'}</p>}
          <footer>
            {!closed && item.status !== 'selected' && <Link className="button button-primary button-small" to={`/interviews?application=${item.id}`}>Schedule interview</Link>}
            {item.application_url && <a className="button button-gold button-small application-employer-btn" href={item.application_url} target="_blank" rel="noreferrer">Employer page <ExternalLink size={13} /></a>}
            <button type="button" className="button button-outline button-small" aria-expanded={open} onClick={() => setOpenId(open ? null : item.id)}>{open ? 'Hide history' : 'View history'}</button>
            {!closed && item.status !== 'selected' && <button type="button" className="button button-small application-withdraw-btn" onClick={() => withdraw(item)} disabled={updating === item.id}><X size={13} /> {updating === item.id ? 'Updating…' : 'Withdraw'}</button>}
          </footer>
          {open && <ul className="app-history">{(item.history || []).length ? item.history.map(entry => <li key={entry.id}><strong>{entry.status_display || entry.status}</strong><span>{formatDate(entry.created_at)}{entry.note ? ` · ${entry.note}` : ''}</span></li>) : <li><span>No updates yet.</span></li>}</ul>}
        </article>;
      })}</div> : <EmptyState title="Nothing in this view" body="Choose another filter to see your other applications." />}
    </> : <EmptyState title="Your application journey starts here" body="When you apply to a role, its progress and status will show up here." action={<Link className="button button-primary" to="/jobs/private">Explore jobs <ArrowRight size={16} /></Link>} />}
  </>;
}

export function RecommendationsPage() {
  const { data, loading, error, refresh } = usePageData('/recommendations/', []);
  const navigate = useNavigate();
  const [notice, setNotice] = useState('');
  const [externalApplyJob, setExternalApplyJob] = useState(null);
  const [externalApplySaving, setExternalApplySaving] = useState(false);
  const recommendations = Array.isArray(data) ? data : data?.results || [];
  const save = async (job) => { try { await api.post(`/jobs/${job.id}/save/`); setNotice('Job saved to your shortlist.'); refresh(); } catch (err) { setNotice(errorMessage(err)); } };
  const apply = async (job) => {
    if (job.source_name === 'Theadal employer listing') { navigate(`/jobs/${job.category || 'private'}?search=${encodeURIComponent(job.title)}`, { state: { applyJobId: job.id } }); return; }
    if (!job.application_url) { setNotice('This listing has no employer application link.'); return; }
    window.open(job.application_url, '_blank', 'noopener,noreferrer');
    setExternalApplyJob(job);
  };
  const confirmExternalApply = async () => {
    if (!externalApplyJob) return;
    setExternalApplySaving(true);
    try {
      await api.post(`/jobs/${externalApplyJob.id}/apply/`);
      setNotice(`Marked "${externalApplyJob.title}" as Applied in your application tracker.`);
      setExternalApplyJob(null);
      refresh();
    } catch (err) {
      setNotice(errorMessage(err));
    } finally {
      setExternalApplySaving(false);
    }
  };
  return <><PageHeading eyebrow="A THOUGHTFUL SHORTLIST" title="Recommended for you" description="Roles ranked against your skills, experience, and career direction." action={<Link className="button button-outline" to="/profile">Tune my profile <Pencil size={15} /></Link>} />{notice && <Notice tone={notice.includes('added') || notice.includes('saved') || notice.includes('Marked') ? 'success' : 'error'}>{notice}</Notice>}<Notice>{error}</Notice><div className="match-explainer"><div className="match-explainer-mark"><Search size={19} /></div><div><strong>Why these roles are here</strong><p>Your match score compares skills, experience, qualifications, and role preferences. Each recommendation includes the strongest reasons for the fit.</p></div><div className="match-legend"><span><i /> Strong fit</span><span><i /> Growing fit</span></div></div>{loading ? <Loading label="Comparing roles with your profile" /> : recommendations.length ? <div className="recommendation-list">{recommendations.map((item) => { const job = item.job || item; const score = item.score ?? item.match_score ?? 0; return <article className="recommendation-card" key={job.id}><div className={`recommendation-score ${score >= 75 ? 'score-high' : 'score-mid'}`}><strong>{score}%</strong><span>match</span></div><div className="recommendation-details"><div className="eyebrow">{job.category_display || job.category}</div><h2><Link to={`/jobs/${job.category || 'private'}?search=${encodeURIComponent(job.title)}`}>{job.title}</Link></h2><div className="job-company">{job.company_name || job.company} <span>·</span> {[job.city, job.country].filter(Boolean).join(', ')}</div><div className="reason-list">{(item.reasons || []).map((reason, index) => <span key={index}><CheckCircle2 size={14} /> {reason}</span>)}</div><div className="recommendation-actions"><Button className="button-small" onClick={() => apply(job)}>Apply <ArrowUpRight size={15} /></Button><button className="text-link" onClick={() => save(job)}><Bookmark size={15} /> Save</button></div></div><div className="recommendation-side"><span>ROLE FIT</span><div className="match-bar"><i style={{ width: `${score}%` }} /></div><p>Based on your current profile</p></div></article>; })}</div> : <EmptyState title="Your shortlist is taking shape" body="Add a few skills and your experience to get recommendations that reflect your next move." action={<Link className="button button-primary" to="/profile">Complete your profile <ArrowRight size={15} /></Link>} />}<ExternalApplyConfirmDialog job={externalApplyJob} saving={externalApplySaving} onCancel={() => setExternalApplyJob(null)} onConfirm={confirmExternalApply} /></>;
}

export function RoadmapPage() {
  const { data, loading, error, refresh } = usePageData('/career/roadmaps/', []);
  const [roadmapId, setRoadmapId] = useState(null); const [busyId, setBusyId] = useState(null); const [notice, setNotice] = useState('');
  const roadmaps = Array.isArray(data) ? data : data?.results || [];
  const active = roadmaps.find(item => item.id === roadmapId) || roadmaps[0];
  useEffect(() => { if (active && roadmapId == null) setRoadmapId(active.id); }, [active, roadmapId]);
  const toggle = async (milestone) => { setBusyId(milestone.id); setNotice(''); try { await api.patch(`/career/progress/${milestone.id}/`, { completed: !milestone.completed }); setNotice(!milestone.completed ? 'Milestone marked complete.' : 'Milestone reopened.'); refresh(); } catch (err) { setNotice(errorMessage(err)); } finally { setBusyId(null); } };
  const milestones = active?.milestones || [];
  const completeCount = milestones.filter(m => m.completed).length;
  return <><PageHeading eyebrow="PLAN YOUR NEXT CHAPTER" title="Career roadmap" description="A flexible path to the role and skills you want to grow into." action={<Link className="button button-outline" to="/recommendations">Find roles along this path <ArrowRight size={15} /></Link>} /><Notice>{error}</Notice>{notice && <Notice tone="success">{notice}</Notice>}{loading ? <Loading /> : roadmaps.length ? <div className="roadmap-layout"><aside className="roadmap-sidebar"><div className="roadmap-sidebar-title"><div className="eyebrow">YOUR PATHS</div><h2>Career direction</h2></div>{roadmaps.map((roadmap, index) => <button className={`roadmap-choice ${active?.id === roadmap.id ? 'active' : ''}`} key={roadmap.id} onClick={() => setRoadmapId(roadmap.id)}><span className="roadmap-choice-number">0{index + 1}</span><span><strong>{roadmap.title}</strong><small>{roadmap.milestones?.length || 0} milestones · {roadmap.duration || 'Flexible pace'}</small></span><ChevronRight size={16} /></button>)}<div className="roadmap-tip"><strong>Go at your own pace</strong><p>Progress is saved as you complete milestones.</p></div></aside><section className="roadmap-main"><div className="roadmap-overview"><div><span className="eyebrow">YOUR ROADMAP</span><h2>{active.title}</h2><p>{active.description}</p></div><div className="roadmap-progress"><strong>{milestones.length ? Math.round(completeCount / milestones.length * 100) : 0}%</strong><span>{completeCount} of {milestones.length} complete</span></div></div><div className="roadmap-track">{milestones.map((milestone, index) => <article className={`milestone ${milestone.completed ? 'milestone-complete' : ''}`} key={milestone.id}><div className="milestone-marker">{milestone.completed ? <Check size={15} /> : <span>{String(index + 1).padStart(2, '0')}</span>}</div><div className="milestone-content"><div className="milestone-meta"><span>PHASE {String(index + 1).padStart(2, '0')}</span><span>{milestone.duration || 'Self-paced'}</span></div><h3>{milestone.title}</h3><p>{milestone.description}</p>{milestone.skills?.length > 0 && <div className="skill-tags">{milestone.skills.map(skill => <span key={skill}>{skill}</span>)}</div>}<button className={`milestone-toggle ${milestone.completed ? 'is-done' : ''}`} onClick={() => toggle(milestone)} disabled={busyId === milestone.id}>{busyId === milestone.id ? 'Saving…' : milestone.completed ? 'Completed · Undo' : 'Mark complete'} <Check size={14} /></button></div></article>)}</div></section></div> : <EmptyState title="Your roadmap is ready to begin" body="Roadmaps will appear here when your career paths are added." action={<Link to="/profile" className="button button-primary">Set career direction</Link>} />}</>;
}

const RESUME_TEMPLATES = [
  ['classic', 'Classic'], ['modern', 'Modern'], ['minimal', 'Minimal'],
  ['executive', 'Executive'], ['elegant', 'Elegant'], ['bold', 'Bold'],
  ['compact', 'Compact'], ['creative', 'Creative'], ['timeline', 'Timeline'],
];
const blankResume = { title: 'My resume', template: 'classic', content: { name: '', headline: '', email: '', phone: '', location: '', summary: '', skills: '', experience: '', education: '', projects: '', certifications: '' } };
const modernResumeColors = [
  { id: 'rose', label: 'Rose', hex: '#FFE7EA' },
  { id: 'blue', label: 'Blue', hex: '#B9DEFF' },
  { id: 'lavender', label: 'Lavender', hex: '#BCA6FF' },
  { id: 'sand', label: 'Sand', hex: '#D9A870' },
];
export function ResumePage() {
  const { data, loading, error, refresh } = usePageData('/resumes/', []);
  const [resume, setResume] = useState(null); const [saving, setSaving] = useState(false); const [notice, setNotice] = useState(''); const [saveError, setSaveError] = useState('');
  const [uploadFile, setUploadFile] = useState(null); const [uploading, setUploading] = useState(false); const [uploadError, setUploadError] = useState('');
  const [photoFile, setPhotoFile] = useState(null); const [photoPreview, setPhotoPreview] = useState('');
  const resumes = Array.isArray(data) ? data : data?.results || [];
  useEffect(() => { if (data && !resume) setResume(resumes[0] || blankResume); }, [data, resume, resumes]);
  useEffect(() => {
    if (!photoFile) { setPhotoPreview(''); return undefined; }
    const objectUrl = URL.createObjectURL(photoFile);
    setPhotoPreview(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [photoFile]);
  if (loading || !resume) return <Loading />;
  const content = { ...blankResume.content, ...(resume.content || {}) };
  const selectedModernColor = modernResumeColors.find(color => color.id === content.modern_color) || modernResumeColors[0];
  const photoSrc = photoPreview || resume.photo || '';
  const setContent = (key, value) => setResume(current => ({ ...current, content: { ...(current.content || blankResume.content), [key]: value } }));
  const save = async (e) => {
    e.preventDefault(); setSaving(true); setNotice(''); setSaveError('');
    try {
      const payload = { title: resume.title || 'My resume', template: resume.template || 'classic', content };
      let saved;
      if (resume.id) ({ data: saved } = await api.patch(`/resumes/${resume.id}/`, payload));
      else ({ data: saved } = await api.post('/resumes/', payload));
      setResume(saved);
      if (photoFile) {
        const photoPayload = new FormData();
        photoPayload.append('photo', photoFile);
        const { data: withPhoto } = await api.patch(`/resumes/${saved.id}/`, photoPayload);
        saved = withPhoto;
        setPhotoFile(null);
        setResume(saved);
      }
      setNotice('Resume saved securely.'); refresh();
    } catch (err) { setSaveError(errorMessage(err)); }
    finally { setSaving(false); }
  };
  const upload = async () => { if (!uploadFile) { setUploadError('Choose a resume file first.'); return; } setUploading(true); setUploadError(''); setNotice(''); try { const payload = new FormData(); payload.append('file', uploadFile); payload.append('title', uploadFile.name.replace(/\.[^.]+$/, '')); const { data: saved } = await api.post('/resumes/upload/', payload); setResume(saved); setUploadFile(null); setNotice('Your resume file has been uploaded.'); refresh(); } catch (err) { setUploadError(errorMessage(err)); } finally { setUploading(false); } };
  const choosePhoto = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const acceptedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!acceptedTypes.includes(file.type)) { setSaveError('Choose a JPG, PNG, or WebP profile photo.'); e.target.value = ''; return; }
    if (file.size > 5 * 1024 * 1024) { setSaveError('Profile photos must be 5 MB or smaller.'); e.target.value = ''; return; }
    setSaveError(''); setPhotoFile(file);
  };
  const contacts = [
    { value: content.phone, Icon: Phone },
    { value: content.email, Icon: Mail },
    { value: content.location, Icon: MapPin },
  ].filter(item => item.value);
  return <><PageHeading eyebrow="TELL YOUR STORY WELL" title="Resume builder" description="Shape your experience into a clear, considered snapshot." action={<Button variant="outline" onClick={() => window.print()}><Download size={16} /> Export PDF</Button>} /><Notice>{error || saveError || uploadError}</Notice>{notice && <Notice tone="success">{notice}</Notice>}<div className="resume-workspace"><form className="resume-editor" onSubmit={save}><div className="resume-editor-heading"><div><div className="eyebrow">EDIT CONTENT</div><h2>Build your resume</h2></div><SelectField label="Template" value={resume.template || 'classic'} onChange={e => setResume({ ...resume, template: e.target.value })}>{RESUME_TEMPLATES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</SelectField></div>{resume.template === 'modern' && <div className="resume-color-picker" role="group" aria-label="Modern resume color variant"><span>Modern color</span><div>{modernResumeColors.map(color => <button key={color.id} type="button" className={'resume-color-choice' + (selectedModernColor.id === color.id ? ' selected' : '')} style={{ '--swatch-color': color.hex }} aria-label={color.label + ' ' + color.hex} aria-pressed={selectedModernColor.id === color.id} onClick={() => setContent('modern_color', color.id)}><i /></button>)}</div><small>{selectedModernColor.label}</small></div>}<div className="resume-template-grid" role="group" aria-label="Resume templates">{RESUME_TEMPLATES.map(([id, label]) => <button key={id} type="button" className={`resume-template-card thumb-${id} ${(resume.template || 'classic') === id ? 'selected' : ''}`} aria-pressed={(resume.template || 'classic') === id} onClick={() => setResume(current => ({ ...current, template: id }))}><i aria-hidden="true" /><span>{label}</span></button>)}</div><div className="resume-upload-row"><div><strong>Have an existing resume?</strong><span>Upload a PDF, DOC, or DOCX file up to 10 MB.</span>{resume.file && <a href={resume.file} target="_blank" rel="noreferrer">Open uploaded file <ExternalLink size={13} /></a>}</div><label className="resume-file-picker"><span>{uploadFile?.name || 'Choose file'}</span><input type="file" accept=".pdf,.doc,.docx,application/pdf" onChange={e => setUploadFile(e.target.files?.[0] || null)} /></label><Button type="button" variant="outline" className="button-small" onClick={upload} disabled={uploading}>{uploading ? 'Uploading…' : 'Upload'}</Button></div><PhoneUpload onUploaded={saved => { setResume(saved); setNotice('File received from your phone.'); refresh(); }} /><Field label="Resume title" value={resume.title || ''} onChange={e => setResume({ ...resume, title: e.target.value })} /><div className="field-grid">
      <div className="resume-photo-field field-span"><div><strong>Profile photo</strong><span>Add a JPG, PNG, or WebP portrait up to 5 MB.</span></div><label className="resume-photo-picker">{photoSrc ? <img src={photoSrc} alt="Resume portrait preview" /> : <span><ImagePlus size={20} /> Add photo</span>}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={choosePhoto} aria-label="Choose profile photo" /></label>{photoFile && <small>{photoFile.name}</small>}</div>
      <Field label="Full name" value={content.name} onChange={e => setContent('name', e.target.value)} /><Field label="Professional headline" value={content.headline} onChange={e => setContent('headline', e.target.value)} /><Field label="Email" type="email" value={content.email} onChange={e => setContent('email', e.target.value)} /><Field label="Phone" value={content.phone} onChange={e => setContent('phone', e.target.value)} /><Field label="Location" value={content.location} onChange={e => setContent('location', e.target.value)} /><TextAreaField label="About me" className="field-span" rows={4} value={content.summary} onChange={e => setContent('summary', e.target.value)} /><TextAreaField label="Education" className="field-span" rows={3} value={content.education} onChange={e => setContent('education', e.target.value)} /><TextAreaField label="Work experience" className="field-span" rows={5} value={content.experience} onChange={e => setContent('experience', e.target.value)} /><TextAreaField label="Skills (one per line)" className="field-span" rows={3} value={content.skills} onChange={e => setContent('skills', e.target.value)} /><TextAreaField label="Projects & certifications" className="field-span" rows={3} value={`${content.projects || ''}${content.certifications ? `\n\n${content.certifications}` : ''}`} onChange={e => { const [projects = '', ...rest] = e.target.value.split('\n\n'); setContent('projects', projects); setContent('certifications', rest.join('\n\n')); }} /></div><Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save resume'} <Check size={15} /></Button></form>
      <aside className="resume-preview-wrap"><div className="preview-toolbar"><span><span className="live-dot" /> LIVE PREVIEW</span><button className="icon-button" title="Print or save as PDF" onClick={() => window.print()}><Download size={17} /></button></div><article className={`resume-paper resume-${resume.template || 'classic'}`} style={{ '--resume-accent': selectedModernColor.hex }}><header className={`resume-paper-header ${photoSrc ? '' : 'resume-paper-header-no-photo'}`}>{photoSrc ? <img className="resume-photo" src={photoSrc} alt="" /> : <div className="resume-photo-placeholder"><ImagePlus size={20} /><span>Add your photo</span></div>}<div className="resume-paper-identity"><h1 className={content.name ? '' : 'resume-placeholder'}>{content.name || 'Your name'}</h1><p className={content.headline ? '' : 'resume-placeholder'}>{content.headline || 'Professional headline'}</p></div><div className="resume-paper-contact">{contacts.length ? contacts.map(({ value, Icon }) => <span key={value}><Icon size={13} />{value}</span>) : <span className="resume-contact-empty">Phone · Email · Location</span>}</div></header><ResumeSection title="About Me" value={content.summary} fallback="Add a short introduction that reflects your experience and goals." /><ResumeSection title="Education" value={content.education} fallback="Add your education and qualifications." /><ResumeSection title="Work Experience" value={content.experience} fallback="Add roles, accomplishments, and impact." /><ResumeSection title="Skills" value={content.skills} fallback="Add skills that support your next move." list /><ResumeSection title="Projects & Certifications" value={[content.projects, content.certifications].filter(Boolean).join('\n\n')} fallback="Highlight relevant projects or credentials." /></article><p className="preview-footnote"><ShieldCheck size={14} /> Your resume stays private until you choose to share it.</p></aside></div></>;
}
function ResumeSection({ title, value, fallback, list = false }) {
  const items = list ? String(value || '').split(/[\n,]/).map(item => item.trim()).filter(Boolean) : [];
  const hasValue = list ? items.length > 0 : Boolean(value?.trim());
  return <section className={`resume-section ${hasValue ? '' : 'resume-section-empty'}`}><h2>{title}</h2>{list && hasValue ? <ul>{items.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul> : <p>{value || fallback}</p>}</section>;
}

const weekDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
function monthGrid(year, month) { const first = new Date(year, month, 1); const offset = (first.getDay() + 6) % 7; const days = new Date(year, month + 1, 0).getDate(); const previous = new Date(year, month, 0).getDate(); return Array.from({ length: 42 }, (_, i) => i < offset ? { day: previous - offset + i + 1, outside: true } : i >= offset + days ? { day: i - offset - days + 1, outside: true } : { day: i - offset + 1, outside: false }); }
export function InterviewsPage() {
  const { data, loading, error, refresh } = usePageData('/interviews/', []);
  const { data: applicationData } = usePageData('/applications/', []);
  const applicationRows = useMemo(() => Array.isArray(applicationData) ? applicationData : applicationData?.results || [], [applicationData]);
  const navigate = useNavigate();
  const [calendarParams, setCalendarParams] = useSearchParams();
  const linkedApplicationId = calendarParams.get('application');
  const interviews = Array.isArray(data) ? data : data?.results || [];
  const today = new Date(); const [viewMonth, setViewMonth] = useState(new Date(today.getFullYear(), today.getMonth(), 1)); const [focusDate, setFocusDate] = useState(today); const [calendarView, setCalendarView] = useState('month'); const [showForm, setShowForm] = useState(false); const [editing, setEditing] = useState(null); const [busy, setBusy] = useState(false); const [notice, setNotice] = useState('');
  const [form, setForm] = useState({ application: '', title: '', company_name: '', starts_at: '', ends_at: '', mode: 'video', location: '', notes: '' });
  const calendarEntries = useMemo(() => [
    ...interviews.map(event => ({ ...event, calendarKind: 'interview' })),
    ...applicationRows.filter(application => application.applied_at).map(application => ({
      id: `application-${application.id}`,
      title: `Application: ${application.job_title || application.job?.title || 'Job'} · ${application.status_display || application.status || 'Applied'}`,
      company_name: application.company_name || application.job?.company_name || '',
      starts_at: application.applied_at,
      calendarKind: 'application',
    })),
  ], [interviews, applicationRows]);
  const eventsByDay = useMemo(() => calendarEntries.reduce((map, event) => { const key = new Date(event.starts_at).toDateString(); map.set(key, [...(map.get(key) || []), event]); return map; }, new Map()), [calendarEntries]);
  useEffect(() => {
    if (!linkedApplicationId || !applicationRows.length) return;
    const application = applicationRows.find(item => String(item.id) === linkedApplicationId);
    if (!application) return;
    setEditing(null);
    setForm({ application: String(application.id), title: `${application.job_title} interview`, company_name: application.company_name || '', starts_at: '', ends_at: '', mode: 'video', location: '', notes: '' });
    setShowForm(true);
    setCalendarParams({}, { replace: true });
  }, [linkedApplicationId, applicationRows, setCalendarParams]);
  const firstOffset = (new Date(viewMonth.getFullYear(), viewMonth.getMonth(), 1).getDay() + 6) % 7;
  const monthCells = monthGrid(viewMonth.getFullYear(), viewMonth.getMonth()).map((cell, index) => { const date = !cell.outside ? new Date(viewMonth.getFullYear(), viewMonth.getMonth(), cell.day) : index < firstOffset ? new Date(viewMonth.getFullYear(), viewMonth.getMonth() - 1, cell.day) : new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, cell.day); return { ...cell, date }; });
  const monday = new Date(focusDate); monday.setDate(focusDate.getDate() - ((focusDate.getDay() + 6) % 7));
  const weekCells = Array.from({ length: 7 }, (_, index) => { const date = new Date(monday); date.setDate(monday.getDate() + index); return { day: date.getDate(), date, outside: date.getMonth() !== focusDate.getMonth() }; });
  const grid = calendarView === 'month' ? monthCells : calendarView === 'week' ? weekCells : [{ day: focusDate.getDate(), date: focusDate, outside: false }];
  const calendarTitle = calendarView === 'month' ? viewMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : calendarView === 'week' ? `${formatDate(weekCells[0].date, { month: 'short', day: 'numeric' })} – ${formatDate(weekCells[6].date, { month: 'short', day: 'numeric', year: 'numeric' })}` : focusDate.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const upcoming = [...interviews].filter(item => new Date(item.starts_at) >= new Date() && item.status !== 'cancelled').sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
  const edit = (item) => { setEditing(item.id); setForm({ application: item.application ? String(item.application) : '', title: item.title || '', company_name: item.company_name || '', starts_at: toLocalDateTimeInput(item.starts_at), ends_at: toLocalDateTimeInput(item.ends_at), mode: item.mode || 'video', location: item.location || '', notes: item.notes || '' }); setShowForm(true); };
  const submit = async (e) => { e.preventDefault(); setBusy(true); setNotice(''); try { const payload = { ...form, application: form.application ? Number(form.application) : null, starts_at: new Date(form.starts_at).toISOString(), ends_at: new Date(form.ends_at).toISOString() }; if (editing) await api.patch(`/interviews/${editing}/`, payload); else await api.post('/interviews/', payload); setNotice(editing ? 'Interview updated.' : 'Interview scheduled.'); setShowForm(false); setEditing(null); setForm({ application: '', title: '', company_name: '', starts_at: '', ends_at: '', mode: 'video', location: '', notes: '' }); refresh(); window.dispatchEvent(new CustomEvent('theadal:interviews-updated')); } catch (err) { setNotice(errorMessage(err)); } finally { setBusy(false); } };
  const cancel = async (item) => { if (!window.confirm('Cancel this interview?')) return; try { await api.delete(`/interviews/${item.id}/`); setNotice('Interview cancelled.'); refresh(); window.dispatchEvent(new CustomEvent('theadal:interviews-updated')); } catch (err) { setNotice(errorMessage(err)); } };
  const testVoiceReminder = () => window.dispatchEvent(new CustomEvent('theadal:test-interview-reminder', { detail: upcoming[0] || null }));
  return <><PageHeading eyebrow="BE READY FOR THE MOMENT" title="Interview calendar" description="Keep conversations, prep, and follow-ups in view." action={<div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}><Button type="button" variant="outline" onClick={testVoiceReminder}><Volume2 size={15} /> Test 24h voice reminder</Button><Button onClick={() => { setEditing(null); setShowForm(!showForm); }}><Plus size={16} /> Schedule interview</Button></div>} />{notice && <Notice tone={notice.includes('updated') || notice.includes('scheduled') || notice.includes('cancelled') ? 'success' : 'error'}>{notice}</Notice>}<Notice>{error}</Notice>{loading ? <Loading /> : <div className="calendar-layout"><section className="calendar-card"><div className="calendar-toolbar"><div><div className="eyebrow">YOUR SCHEDULE</div><h2>{calendarTitle}</h2></div><div className="calendar-toolbar-actions"><div className="calendar-view-switch">{['month', 'week', 'day'].map(mode => <button key={mode} className={calendarView === mode ? 'active' : ''} onClick={() => setCalendarView(mode)}>{mode}</button>)}</div><div className="calendar-controls"><button className="icon-button" aria-label="Previous" onClick={() => { if (calendarView === 'month') { const next = new Date(viewMonth.getFullYear(), viewMonth.getMonth() - 1, 1); setViewMonth(next); setFocusDate(next); } else { const next = new Date(focusDate); next.setDate(next.getDate() - (calendarView === 'week' ? 7 : 1)); setFocusDate(next); setViewMonth(new Date(next.getFullYear(), next.getMonth(), 1)); } }}><ChevronLeft /></button><button className="button button-outline button-small" onClick={() => { setViewMonth(new Date(today.getFullYear(), today.getMonth(), 1)); setFocusDate(today); }}>Today</button><button className="icon-button" aria-label="Next" onClick={() => { if (calendarView === 'month') { const next = new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 1); setViewMonth(next); setFocusDate(next); } else { const next = new Date(focusDate); next.setDate(next.getDate() + (calendarView === 'week' ? 7 : 1)); setFocusDate(next); setViewMonth(new Date(next.getFullYear(), next.getMonth(), 1)); } }}><ChevronRight /></button></div></div></div><div className={`calendar-grid calendar-${calendarView}`} style={{ gridTemplateColumns: `repeat(${calendarView === 'month' ? 7 : calendarView === 'week' ? 7 : 1}, minmax(0,1fr))` }}>{(calendarView === 'month' ? weekDays : calendarView === 'week' ? weekCells.map(cell => cell.date.toLocaleDateString(undefined, { weekday: 'short' })) : [focusDate.toLocaleDateString(undefined, { weekday: 'long' })]).map(day => <div className="calendar-weekday" key={day}>{day}</div>)}{grid.map((cell, index) => { const date = cell.date; const events = eventsByDay.get(date.toDateString()) || []; const isToday = date.toDateString() === today.toDateString(); return <div key={`${index}-${date.toDateString()}`} className={`calendar-cell ${cell.outside ? 'calendar-outside' : ''} ${isToday ? 'calendar-today' : ''}`}><span>{cell.day}</span>{events.map(ev => <button key={ev.id} title={`${ev.title} · ${new Date(ev.starts_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`} className="calendar-event" onClick={() => ev.calendarKind === 'application' ? navigate('/applications') : edit(ev)}>{new Date(ev.starts_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} {ev.title}</button>)}</div>; })}</div></section><aside className="calendar-side"><section className="side-card upcoming-card"><div className="panel-heading"><div><div className="eyebrow">NEXT CONVERSATIONS</div><h2>Upcoming</h2></div><span className="count-bubble">{upcoming.length}</span></div>{upcoming.length ? upcoming.map(item => <article className="upcoming-interview" key={item.id}><div className="upcoming-date"><span>{new Date(item.starts_at).toLocaleDateString(undefined, { weekday: 'short' }).toUpperCase()}</span><strong>{new Date(item.starts_at).getDate()}</strong></div><div className="upcoming-copy"><strong>{item.title}</strong><span>{item.company_name || 'Company'}</span><small><Clock3 size={13} /> {new Date(item.starts_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · {item.mode_display || item.mode}</small></div><div className="upcoming-actions"><button className="icon-button" aria-label="Edit interview" onClick={() => edit(item)}><Pencil size={15} /></button><button className="icon-button" aria-label="Cancel interview" onClick={() => cancel(item)}><X size={15} /></button></div></article>) : <EmptyState title="A clear calendar" body="Schedule an interview to see it here." />}</section><div className="prep-card"><strong>Take a moment to prepare</strong><p>Review the role, gather questions, and give yourself space before the conversation.</p><Link to="/applications">Open applications <ArrowRight size={14} /></Link></div></aside></div>}
    {showForm && <div className="detail-backdrop" onClick={() => setShowForm(false)}><section className="dialog-card" onClick={e => e.stopPropagation()}><div className="dialog-heading"><div><div className="eyebrow">YOUR CALENDAR</div><h2>{editing ? 'Edit interview' : 'Schedule interview'}</h2></div><button className="icon-button" onClick={() => setShowForm(false)} aria-label="Close"><X /></button></div><form onSubmit={submit} className="stack-form"><SelectField label="Link to application (optional)" value={form.application} onChange={e => { const applicationId = e.target.value; const linked = applicationRows.find(item => String(item.id) === applicationId); setForm(current => ({ ...current, application: applicationId, ...(linked ? { title: `${linked.job_title} interview`, company_name: linked.company_name || '' } : {}) })); }}><option value="">Standalone interview</option>{applicationRows.map(item => <option key={item.id} value={item.id}>{item.job_title || item.job?.title} · {item.company_name || item.job?.company_name}</option>)}</SelectField><Field label="Interview title" placeholder="e.g. Product designer interview" required value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} /><Field label="Company" placeholder="Company name" required value={form.company_name} onChange={e => setForm({ ...form, company_name: e.target.value })} /><div className="field-row"><Field label="Starts" type="datetime-local" required value={form.starts_at} onChange={e => setForm({ ...form, starts_at: e.target.value })} /><Field label="Ends" type="datetime-local" required value={form.ends_at} onChange={e => setForm({ ...form, ends_at: e.target.value })} /></div><SelectField label="Interview mode" value={form.mode} onChange={e => setForm({ ...form, mode: e.target.value })}><option value="video">Video</option><option value="phone">Phone</option><option value="onsite">On site</option></SelectField><Field label="Location or meeting link" value={form.location} onChange={e => setForm({ ...form, location: e.target.value })} /><TextAreaField label="Notes" suggestions={FORM_SUGGESTIONS.interviewNotes} rows={3} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} /><Button type="submit" disabled={busy}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Add to calendar'} <CalendarDays size={15} /></Button></form></section></div>}
  </>;
}

export function NotificationsPage() {
  const { data, loading, error, refresh } = usePageData('/notifications/', []);
  const [notice, setNotice] = useState('');
  const notifications = Array.isArray(data) ? data : data?.results || [];
  const markRead = async (item) => { try { await api.patch(`/notifications/${item.id}/`, { is_read: true }); refresh(); } catch (err) { setNotice(errorMessage(err)); } };
  const remove = async (item) => { try { await api.delete(`/notifications/${item.id}/`); refresh(); } catch (err) { setNotice(errorMessage(err)); } };
  const markAll = async () => { try { await api.post('/notifications/mark-all-read/'); setNotice('All notifications marked as read.'); refresh(); } catch (err) { setNotice(errorMessage(err)); } };
  return <><PageHeading eyebrow="STAY IN THE LOOP" title="Notifications" description="The updates and reminders that keep your search moving." action={<Button variant="outline" onClick={markAll}><Check size={15} /> Mark all read</Button>} />{notice && <Notice tone={notice.includes('marked') ? 'success' : 'error'}>{notice}</Notice>}<Notice>{error}</Notice>{loading ? <Loading /> : notifications.length ? <section className="notification-list">{notifications.map((item) => <article className={`notification-row ${item.is_read ? '' : 'notification-unread'}`} key={item.id}><div className={`notification-icon notification-${item.type || 'general'}`}>{item.type === 'application' ? <BriefcaseBusiness size={18} /> : item.type === 'interview' ? <CalendarDays size={18} /> : <Bell size={18} />}</div><div className="notification-copy"><div><strong>{item.title}</strong>{!item.is_read && <span className="unread-indicator">NEW</span>}</div><p>{item.message}</p><small>{formatDate(item.created_at, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</small></div><div className="notification-actions">{!item.is_read && <button className="icon-button" aria-label="Mark as read" onClick={() => markRead(item)}><Check size={16} /></button>}<button className="icon-button" aria-label="Delete notification" onClick={() => remove(item)}><Trash2 size={15} /></button></div></article>)}</section> : <EmptyState title="All caught up" body="When there’s an update on your applications or interviews, you’ll find it here." />}</>;
}

export function AssistantPage() {
  const { user } = useAuth();
  const location = useLocation();
  const [input, setInput] = useState(location.state?.assistantPrompt || '');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const [readAloud, setReadAloud] = useState(false);
  const [language, setLanguage] = useState(savedLanguage);
  const activeLanguage = findLanguage(language);
  const welcome = id => ({ id: 'welcome', from: 'assistant', text: findLanguage(id).greet(user?.first_name || '') });
  const chooseLanguage = id => {
    try { recognitionRef.current?.stop(); } catch { /* Already stopped. */ }
    setLanguage(id); saveLanguage(id);
    setMessages(items => items.map(item => (item.id === 'welcome' ? welcome(id) : item)));
  };
  const [aiStatus, setAiStatus] = useState(null);
  const recognitionRef = useRef(null);
  const audioStreamRef = useRef(null);
  const audioContextRef = useRef(null);
  const rafRef = useRef(null);
  const freqBarsRef = useRef([]);
  const [messages, setMessages] = useState(() => [welcome(savedLanguage())]);
  const quickPrompts = activeLanguage.prompts;
  const FREQ_BAR_COUNT = 18;
  const idleHeights = [0.22, 0.34, 0.48, 0.28, 0.62, 0.44, 0.78, 0.56, 0.9, 0.72, 0.84, 0.52, 0.68, 0.4, 0.58, 0.32, 0.42, 0.24];
  const stopAudioMeter = useCallback(() => {
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioContextRef.current) {
      try { audioContextRef.current.close(); } catch { /* Already closed. */ }
      audioContextRef.current = null;
    }
    if (audioStreamRef.current) {
      audioStreamRef.current.getTracks().forEach(track => track.stop());
      audioStreamRef.current = null;
    }
    freqBarsRef.current.forEach((bar, index) => {
      if (!bar) return;
      bar.style.transform = `scaleY(${idleHeights[index % idleHeights.length]})`;
      bar.style.opacity = '';
    });
  }, []);
  const startAudioMeter = useCallback((stream) => {
    stopAudioMeter();
    audioStreamRef.current = stream;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      const ctx = new AudioCtx();
      audioContextRef.current = ctx;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.74;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const barOrder = Array.from({ length: FREQ_BAR_COUNT }, (_, idx) => {
        const distFromCenter = Math.abs(idx - (FREQ_BAR_COUNT - 1) / 2);
        return Math.min(data.length - 1, Math.round(1 + distFromCenter * 1.9));
      });
      const render = () => {
        analyser.getByteFrequencyData(data);
        const now = performance.now() / 180;
        freqBarsRef.current.forEach((bar, idx) => {
          if (!bar) return;
          const bin = barOrder[idx];
          const energy = data[bin] / 255;
          const neighbor = (data[Math.min(data.length - 1, bin + 1)] || 0) / 255;
          const combined = Math.min(1, energy * 0.75 + neighbor * 0.35);
          const breath = 0.14 + 0.08 * Math.sin(now + idx * 0.55);
          const scale = Math.max(0.14, Math.min(1, breath + Math.pow(combined, 0.85) * 0.92));
          bar.style.transform = `scaleY(${scale.toFixed(3)})`;
          bar.style.opacity = (0.55 + scale * 0.45).toFixed(2);
        });
        rafRef.current = requestAnimationFrame(render);
      };
      rafRef.current = requestAnimationFrame(render);
    } catch {
      /* Falls back to CSS pulse bars while listening. */
    }
  }, [stopAudioMeter]);
  useEffect(() => {
    let active = true;
    api.get('/assistant/status/').then(({ data }) => { if (active) setAiStatus(data); }).catch(() => { if (active) setAiStatus(null); });
    return () => {
      active = false;
      try { recognitionRef.current?.stop(); } catch { /* Already stopped. */ }
      stopAudioMeter();
    };
  }, [stopAudioMeter]);
  const ask = async (raw = input) => {
    const question = raw.trim();
    if (!question || busy) return;
    if (listening) {
      try { recognitionRef.current?.stop(); } catch { /* Already stopped. */ }
      stopAudioMeter();
    }
    const history = messages.filter(item => item.id !== 'welcome').slice(-8).map(({ from, text }) => ({ from, text }));
    setInput(''); setVoiceError(''); setBusy(true);
    setMessages(items => [...items, { id: `user-${Date.now()}`, from: 'user', text: question }]);
    try {
      const { data } = await api.post('/assistant/chat/', { message: question, history, language, search_hint: searchHint(question) });
      const reply = data.reply || 'Here is what I found for your query.';
      setMessages(items => [...items, { id: `assistant-${Date.now()}`, from: 'assistant', text: reply, jobs: data.jobs || [] }]);
      if (readAloud && window.speechSynthesis) { const utterance = new SpeechSynthesisUtterance(reply); utterance.lang = activeLanguage.speech; window.speechSynthesis.speak(utterance); }
    } catch (err) {
      const fallbackJobs = err?.response?.data?.jobs || [];
      setMessages(items => [...items, { id: `assistant-${Date.now()}`, from: 'assistant', text: errorMessage(err), jobs: fallbackJobs }]);
    } finally { setBusy(false); }
  };
  const voiceErrorText = (code) => {
    if (code === 'not-allowed' || code === 'permission-denied') return 'Microphone permission was blocked. Click the lock/tune icon in your browser address bar, set Microphone to Allow, and try again.';
    if (code === 'service-not-allowed') return 'Speech recognition is blocked by this browser or device settings. Allow microphone access or try Google Chrome / Microsoft Edge.';
    if (code === 'audio-capture') return 'No working microphone was detected. Plug in or enable a microphone in Windows Sound settings and try again.';
    if (code === 'no-speech') return 'No speech was detected. Tap the mic and speak clearly into your microphone.';
    if (code === 'network') return 'Voice recognition could not reach the browser speech service. Check your connection or try Chrome / Edge (some privacy browsers block Web Speech).';
    if (code === 'language-not-supported') return 'Voice input for this language is not supported in this browser. Switching to English.';
    if (code === 'aborted') return '';
    return `Voice input failed (${code || 'unknown error'}). Check microphone access in your browser and Windows Privacy settings.`;
  };
  const startRecognitionSession = (lang = activeLanguage.speech, retriedLang = false) => {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const recognition = new Recognition();
    recognitionRef.current = recognition;
    recognition.lang = lang;
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;
    let shouldRetryLang = false;
    recognition.onresult = event => {
      let transcript = '';
      for (let i = 0; i < event.results.length; i += 1) {
        transcript += event.results[i][0].transcript;
      }
      setInput(transcript.trim());
    };
    recognition.onerror = event => {
      if (event.error === 'language-not-supported' && !retriedLang) {
        shouldRetryLang = true;
        return;
      }
      const message = voiceErrorText(event.error);
      if (message) setVoiceError(message);
    };
    recognition.onend = () => {
      if (shouldRetryLang) {
        startRecognitionSession('en-US', true);
        return;
      }
      recognitionRef.current = null;
      setListening(false);
      stopAudioMeter();
    };
    try {
      setListening(true);
      recognition.start();
    } catch (err) {
      recognitionRef.current = null;
      setListening(false);
      stopAudioMeter();
      setVoiceError(`Voice input could not start (${err?.name || 'error'}). Refresh the page and try again.`);
    }
  };
  const startVoice = async () => {
    if (listening && recognitionRef.current) {
      try { recognitionRef.current.stop(); } catch { /* Already stopped. */ }
      stopAudioMeter();
      return;
    }
    if (!window.isSecureContext) {
      setVoiceError('Voice input requires http://localhost:5174 or HTTPS. Open the app using http://localhost:5174 instead of a network IP.');
      return;
    }
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) {
      setVoiceError('Voice input is not supported in this browser. Try Google Chrome or Microsoft Edge, or type your question.');
      return;
    }
    setVoiceError('');
    if (navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        startAudioMeter(stream);
      } catch (err) {
        const code = err?.name;
        if (code === 'NotAllowedError' || code === 'PermissionDeniedError') {
          setVoiceError('Microphone permission was denied. Allow Microphone in your browser address bar and in Windows Settings → Privacy & security → Microphone.');
        } else if (code === 'NotFoundError' || code === 'DevicesNotFoundError') {
          setVoiceError('No microphone found on this device. Connect a microphone and try again.');
        } else if (code === 'NotReadableError' || code === 'TrackStartError') {
          setVoiceError('Your microphone is currently busy in another app. Close other apps using the mic and try again.');
        } else {
          setVoiceError(`Could not access microphone (${code || 'error'}). Check Windows Privacy settings and try again.`);
        }
        return;
      }
    }
    startRecognitionSession(activeLanguage.speech, false);
  };
  const statusLabel = aiStatus?.configured ? 'Online' : 'Online · Basic replies only';
  return <><PageHeading eyebrow="A LITTLE HELP WITH YOUR NEXT MOVE" title="AI Career Assistant" description="Chat by message or speak to search jobs, explore skill matches, and prepare for interviews." action={<Link to="/dashboard" className="button button-outline">Back to dashboard <ArrowRight size={14} /></Link>} />
    <Notice>{voiceError}</Notice>
    <div className="assistant-layout"><aside className="assistant-aside"><section className="assistant-voice-card"><div className="assistant-voice-heading"><h2><Mic size={18} /> Voice Recognition</h2><span>{activeLanguage.speech.replace('-', ' · ').toUpperCase()}</span></div><button className={`assistant-mic ${listening ? 'assistant-mic-live' : ''}`} onClick={startVoice} aria-label={listening ? 'Stop voice recognition' : 'Start voice recognition'}><Mic size={27} /></button><div className={`assistant-freq-meter ${listening ? 'is-live' : ''}`} aria-hidden="true">{idleHeights.map((height, index) => <span key={index} className="assistant-freq-bar" ref={el => { freqBarsRef.current[index] = el; }} style={{ transform: `scaleY(${height})`, animationDelay: `${(index % 6) * 90}ms` }} />)}</div><strong>{listening ? 'Listening · tap mic to stop' : 'Tap the mic to speak'}</strong><p>{input || 'Your voice transcript will appear in the chat box.'}</p><button className="button button-gold" onClick={() => ask(input)} disabled={!input.trim() || busy}>Send voice query to chat</button><label className="assistant-read-aloud"><input type="checkbox" checked={readAloud} onChange={e => setReadAloud(e.target.checked)} /> <Volume2 size={15} /> Read replies aloud</label></section><section className="assistant-prompts"><h2>Quick prompts</h2>{quickPrompts.map(prompt => <button key={prompt} onClick={() => ask(prompt)} disabled={busy}>{prompt}</button>)}</section></aside>
      <section className="assistant-chat"><header><div><h2>AI Career Assistant</h2><span><i /> {statusLabel}</span></div><LanguageSelect value={language} onChange={chooseLanguage} /><button className="button button-outline button-small" onClick={() => setMessages([welcome(language)])}>New chat</button></header><div className="assistant-conversation">{messages.map(message => <article key={message.id} className={`assistant-message assistant-message-${message.from}`}>{message.from === 'user' && <span className="assistant-message-mark">{user?.first_name?.[0] || 'Y'}</span>}<div><p>{message.text}</p>{message.jobs?.length > 0 && <div className="assistant-job-results">{message.jobs.map(job => <Link key={job.id} to={`/jobs/${job.category || 'private'}?search=${encodeURIComponent(job.title)}`}><strong>{job.title}</strong><span>{job.company_name} · {[job.city, job.country].filter(Boolean).join(', ')}</span><small>{job.salary_min ? formatMoney(job.salary_min, job.salary_max, job.salary_currency) : job.job_type_display || 'View role'}{job.match_score != null ? ` · ${job.match_score}% match` : ''}</small></Link>)}</div>}</div></article>)}{busy && <div className="assistant-working"><span /><span /><span /> Thinking…</div>}</div><form className="assistant-composer" onSubmit={e => { e.preventDefault(); ask(); }}><button type="button" onClick={startVoice} aria-label="Use voice input"><Mic size={17} /></button><input aria-label="Message the career assistant" placeholder="Type your message or tap the mic to speak..." list="assistant-page-suggestions" value={input} onChange={e => setInput(e.target.value)} /><Button type="submit" disabled={busy || !input.trim()}>Send <Send size={15} /></Button><datalist id="assistant-page-suggestions">{quickPrompts.map(value => <option key={value} value={value} />)}</datalist></form></section></div>
  </>;
}

export function SettingsPage() {
  const { data, loading, error, refresh } = usePageData('/settings/', []);
  const [settings, setSettings] = useState(null); const [busy, setBusy] = useState(false); const [notice, setNotice] = useState(''); const [saveError, setSaveError] = useState('');
  const [passwords, setPasswords] = useState({ current_password: '', new_password: '', confirm_password: '' }); const [passwordBusy, setPasswordBusy] = useState(false); const [passwordNotice, setPasswordNotice] = useState(''); const [passwordError, setPasswordError] = useState('');
  const [securityOpen, setSecurityOpen] = useState(false);
  useEffect(() => { if (data) setSettings(data); }, [data]);
  if (loading || !settings) return <Loading />;
  const toggle = (key) => setSettings(current => ({ ...current, [key]: !current[key] }));
  const save = async () => { setBusy(true); setNotice(''); setSaveError(''); try { await api.patch('/settings/', settings); setNotice('Your preferences have been saved.'); refresh(); } catch (err) { setSaveError(errorMessage(err)); } finally { setBusy(false); } };
  const changePassword = async (event) => { event.preventDefault(); setPasswordNotice(''); setPasswordError(''); if (passwords.new_password !== passwords.confirm_password) { setPasswordError('The new passwords do not match.'); return; } setPasswordBusy(true); try { await api.post('/settings/change-password/', { current_password: passwords.current_password, new_password: passwords.new_password }); setPasswordNotice('Password updated.'); setPasswords({ current_password: '', new_password: '', confirm_password: '' }); } catch (err) { setPasswordError(errorMessage(err)); } finally { setPasswordBusy(false); } };
  return <><PageHeading eyebrow="MAKE IT YOURS" title="Settings" description="Choose how Theadal supports your career search." action={<Button onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save changes'} <Check size={15} /></Button>} /><Notice>{error || saveError}</Notice>{notice && <Notice tone="success">{notice}</Notice>}<div className="settings-layout"><section className="settings-card"><div className="eyebrow">YOUR PREFERENCES</div><h2>Notifications</h2><p className="settings-intro">Choose which updates you’d like to receive about your job search.</p><SettingToggle title="Application updates" text="Know when the status of an application changes." checked={settings.application_updates} onChange={() => toggle('application_updates')} /><SettingToggle title="Interview reminders" text="Get a reminder before a scheduled interview." checked={settings.interview_reminders} onChange={() => toggle('interview_reminders')} /><SettingToggle title="Job alerts" text="Receive roles that match your skills and preferences." checked={settings.job_alerts} onChange={() => toggle('job_alerts')} /><SettingToggle title="Career tips" text="Occasional notes about preparing for your next move." checked={settings.career_tips} onChange={() => toggle('career_tips')} /></section><section className="settings-card"><div className="eyebrow">YOUR ACCOUNT</div><h2>Privacy & access</h2><p className="settings-intro">Stay in control of your personal information.</p><SettingToggle title="Profile discoverability" text="Allow your profile to be considered for relevant recommendations." checked={settings.profile_discoverable} onChange={() => toggle('profile_discoverable')} /><div className="settings-action-row"><div><strong>Account details</strong><span>Review the information associated with your profile.</span></div><Link className="button button-outline button-small" to="/profile">Open profile <ArrowRight size={14} /></Link></div></section><section className="settings-card"><div className="eyebrow">SIGN-IN SECURITY</div><h2>Security</h2><div className="settings-action-row"><div><strong>Change password</strong><span>Use your current password to choose a new one.</span></div><Button type="button" variant="outline" className="button-small" aria-expanded={securityOpen} onClick={() => setSecurityOpen(value => !value)}><ShieldCheck size={14} /> {securityOpen ? 'Close' : 'Open'}</Button></div>{securityOpen && <><Notice>{passwordError}</Notice>{passwordNotice && <Notice tone="success">{passwordNotice}</Notice>}<form className="password-change-form" onSubmit={changePassword}><Field label="Current password" type="password" autoComplete="current-password" required value={passwords.current_password} onChange={e => setPasswords({ ...passwords, current_password: e.target.value })} /><div className="field-row"><Field label="New password" type="password" minLength={8} autoComplete="new-password" required value={passwords.new_password} onChange={e => setPasswords({ ...passwords, new_password: e.target.value })} /><Field label="Confirm new password" type="password" minLength={8} autoComplete="new-password" required value={passwords.confirm_password} onChange={e => setPasswords({ ...passwords, confirm_password: e.target.value })} /></div><Button type="submit" disabled={passwordBusy}>{passwordBusy ? 'Updating…' : 'Update password'} <Check size={15} /></Button></form></>}</section><section className="settings-card"><div className="eyebrow">SESSION</div><h2>Log out</h2><div className="settings-action-row"><div><strong>Sign out of Theadal</strong><span>We’ll ask you to confirm first.</span></div><Link className="button button-outline button-small" to="/logout"><LogOut size={14} /> Log out</Link></div></section><div className="settings-footnote"><ShieldCheck size={17} /><span>Your application information is shared only when you apply to a role.</span></div></div></>;
}

function SettingToggle({ title, text, checked, onChange }) {
  return <div className="setting-row"><div><strong>{title}</strong><span>{text}</span></div><button type="button" role="switch" aria-checked={Boolean(checked)} className={`switch ${checked ? 'switch-on' : ''}`} onClick={onChange}><i /></button></div>;
}
