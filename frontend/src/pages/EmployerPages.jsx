import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, BriefcaseBusiness, Building2, CalendarDays, Check, CircleDollarSign, ClipboardCheck, ClipboardList, Edit3, ExternalLink, FileText, MapPin, Mic, MicOff, Plus, Sparkles, Users, X } from 'lucide-react';
import { api, errorMessage, unwrap } from '../services/api';
import { Button, EmptyState, Field, Loading, Notice, PageHeading, SelectField, StatusPill, TextAreaField } from '../components/UI';
import { useRecruiterAgent } from '../context/RecruiterAgentContext';
import { normalizeExternalUrl } from '../utils/urls';

const emptyCompany = { name: '', website: '', industry: '', description: '', logo_url: '', contact_phone: '', city: '', country: 'India' };
const emptyJob = { title: '', category: 'private', job_type: 'full_time', experience_level: 'entry', industry: '', city: '', country: 'India', salary_min: '', salary_max: '', salary_currency: 'INR', description: '', qualifications: '', application_questions: '', skills: '', application_deadline: '', application_url: '', is_active: true };
const roles = { private: 'Private sector', foreign: 'International' };
const jobTypes = { full_time: 'Full time', part_time: 'Part time', contract: 'Contract', internship: 'Internship' };
const experienceLevels = { entry: 'Entry level', mid: 'Mid level', senior: 'Senior', lead: 'Lead' };
const dateLabel = value => value ? new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(value)) : '—';

function EmployerFormSection({ icon: Icon, title, description, children }) {
  return <section className="employer-vacancy-card">
    <header className="employer-vacancy-card-heading">
      <span><Icon size={19} /></span>
      <div><h2>{title}</h2><p>{description}</p></div>
    </header>
    {children}
  </section>;
}

function EmployerChoiceGroup({ label, value, options, onChange }) {
  return <fieldset className="employer-choice-group">
    <legend>{label}</legend>
    <div>{options.map(([optionValue, optionLabel]) => <button
      type="button"
      key={optionValue}
      className={value === optionValue ? 'employer-choice employer-choice-active' : 'employer-choice'}
      aria-pressed={value === optionValue}
      onClick={() => onChange(optionValue)}
    >{optionLabel}</button>)}</div>
  </fieldset>;
}

function salaryLabel(job) {
  const minimum = String(job.salary_min ?? '').trim();
  const maximum = String(job.salary_max ?? '').trim();
  const currency = job.salary_currency || 'INR';
  if (minimum && maximum) return `${minimum}–${maximum} ${currency}`;
  if (minimum) return `From ${minimum} ${currency}`;
  if (maximum) return `Up to ${maximum} ${currency}`;
  return 'Not specified';
}

function ApplicantSubmissionDetails({ application }) {
  const answers = application.answers || [];
  const content = application.resume_details?.content || {};
  const hasResumeContent = Object.keys(content).length > 0;
  if (!application.candidate?.phone && !application.cover_letter && !application.resume_details?.title && !answers.length) return null;
  return <details className="employer-submission-details">
    <summary>Application details</summary>
    {application.candidate?.phone && <p><strong>Phone:</strong> {application.candidate.phone}</p>}
    {application.resume_details?.title && <p><strong>Resume:</strong> {application.resume_details.title}{application.resume_details.file_url && <> · <a href={application.resume_details.file_url} target="_blank" rel="noreferrer">Open resume</a></>}</p>}
    {hasResumeContent && <details><summary>View resume content</summary><pre>{JSON.stringify(content, null, 2)}</pre></details>}
    {application.cover_letter && <p><strong>Cover letter:</strong> {application.cover_letter}</p>}
    {answers.map((answer, index) => <p key={`${index}-${answer.question}`}><strong>{answer.question}</strong><br />{answer.answer}</p>)}
  </details>;
}

function RecruiterAIFilterBar({ placeholder, presets = [], onPresetClick, isPresetActive, activeCount, onClearAll, countLabel }) {
  const agent = useRecruiterAgent();
  const [query, setQuery] = useState('');
  const [lastAiNote, setLastAiNote] = useState('');
  const [voiceActiveHere, setVoiceActiveHere] = useState(false);

  const runAiFilter = async (event) => {
    event?.preventDefault();
    const text = query.trim();
    if (!text || !agent || agent.busy) return;
    setLastAiNote('');
    const result = await agent.askAgent(text, { autoApplyFilters: true, openDrawer: false });
    if (result?.reply) {
      setLastAiNote(result.reply);
      setQuery('');
    }
  };

  const toggleVoice = () => {
    if (!agent) return;
    if (agent.listening) {
      agent.stopListening();
      setVoiceActiveHere(false);
      return;
    }
    setVoiceActiveHere(true);
    agent.startVoice({
      openDrawer: false,
      onResult: text => setQuery(text),
      onFinal: async text => {
        if (!agent.voicePrefs?.autoSend) return;
        const result = await agent.askAgent(text, { autoApplyFilters: true, openDrawer: false });
        if (result?.reply) {
          setLastAiNote(result.reply);
          setQuery('');
        }
      },
    });
  };

  useEffect(() => {
    if (!agent?.listening) setVoiceActiveHere(false);
  }, [agent?.listening]);

  return (
    <section className="ra-inline-bar" aria-label="AI voice filter bar">
      <form className="ra-inline-bar-row" onSubmit={runAiFilter}>
        <span className="ra-inline-badge">AI FILTER</span>
        <div className="ra-inline-input-wrap">
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={placeholder}
            aria-label="Filter using natural language or voice"
          />
          <button
            type="button"
            className={`ra-inline-mic ${agent?.listening && voiceActiveHere ? 'is-live' : ''}`}
            onClick={toggleVoice}
            aria-label={agent?.listening ? 'Stop voice filter' : 'Speak to filter'}
            title="Speak in English, Tanglish, or Tamil"
          >
            {agent?.listening && voiceActiveHere ? <MicOff size={15} /> : <Mic size={15} />}
          </button>
          <button type="submit" className="ra-inline-submit" disabled={!query.trim() || agent?.busy}>
            {agent?.busy ? 'Filtering…' : 'Filter'}
          </button>
        </div>
      </form>
      <div className="ra-inline-presets">
        {presets.map(preset => (
          <button
            key={preset.id}
            type="button"
            className={`ra-preset-chip ${isPresetActive?.(preset) ? 'is-active' : ''}`}
            onClick={() => onPresetClick?.(preset)}
          >
            {preset.label}
          </button>
        ))}
        {activeCount > 0 && onClearAll && (
          <button type="button" className="ra-preset-chip" onClick={onClearAll}>
            Clear filters ({activeCount})
          </button>
        )}
        {countLabel && <span className="ra-inline-status">{countLabel}</span>}
      </div>
      {lastAiNote && <span className="ra-inline-status" style={{ marginLeft: 0 }}>{lastAiNote}</span>}
      {agent?.voiceError && voiceActiveHere && <span className="ra-inline-status" style={{ marginLeft: 0, color: '#F6C2B9' }}>{agent.voiceError}</span>}
    </section>
  );
}

function useEmployerRequest(path) {
  const [data, setData] = useState(null); const [loading, setLoading] = useState(true); const [error, setError] = useState('');
  const refresh = useCallback(async (background = false) => { if (!background) setLoading(true); setError(''); try { const response = await api.get(path); setData(unwrap(response)); } catch (problem) { setError(errorMessage(problem)); } finally { setLoading(false); } }, [path]);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    const onUpdated = () => refresh(true);
    window.addEventListener('theadal:employer-data-updated', onUpdated);
    return () => window.removeEventListener('theadal:employer-data-updated', onUpdated);
  }, [refresh]);
  return { data, setData, loading, error, refresh };
}

export function EmployerDashboardPage() {
  const { data, loading, error, refresh } = useEmployerRequest('/employer/dashboard/');
  const agent = useRecruiterAgent();
  const [aiQuery, setAiQuery] = useState('');
  useEffect(() => {
    const refreshVisibleDashboard = () => {
      if (document.visibilityState === 'visible') refresh(true);
    };
    const interval = window.setInterval(refreshVisibleDashboard, 30000);
    document.addEventListener('visibilitychange', refreshVisibleDashboard);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refreshVisibleDashboard);
    };
  }, [refresh]);
  const stats = [
    { label: 'Active vacancies', value: data?.vacancies_active || 0, Icon: BriefcaseBusiness },
    { label: 'Total vacancies', value: data?.vacancies_total || 0, Icon: Building2 },
    { label: 'Applicants', value: data?.applications_total || 0, Icon: Users },
    { label: 'New applicants', value: data?.applications_new || 0, Icon: ClipboardList },
  ];
  const runDashAi = async (event) => {
    event.preventDefault();
    const text = aiQuery.trim();
    if (!text || !agent) return;
    setAiQuery('');
    await agent.askAgent(text, { openDrawer: true, autoApplyFilters: true });
  };
  return <>{data?.company_name && <div className="overview-company"><Building2 size={22} aria-hidden="true" /><h2>{data.company_name}</h2></div>}<PageHeading eyebrow="EMPLOYER WORKSPACE" title="Hiring overview" description="Post roles and keep your applicants moving." action={<Link className="button button-primary" to="/employer/jobs/new"><Plus size={15} /> Post a vacancy</Link>} />
    <section className="ra-dash-banner">
      <div className="ra-dash-banner-head">
        <div>
          <span className="eyebrow">RECRUITER AI VOICE AGENT</span>
          <h2>Ask or speak to filter vacancies & rank talent</h2>
          <p>Supports English, Tanglish, and Tamil — with live company database tools.</p>
        </div>
        <Link className="button button-gold button-small" to="/employer/assistant">Open AI Studio</Link>
      </div>
      <form className="ra-inline-bar-row" onSubmit={runDashAi}>
        <div className="ra-inline-input-wrap">
          <input
            value={aiQuery}
            onChange={e => setAiQuery(e.target.value)}
            placeholder="e.g. 'Chennai la irukura active vacancies kaattu' or 'Rank top applicants'"
          />
          <button type="button" className={`ra-inline-mic ${agent?.listening ? 'is-live' : ''}`} onClick={() => agent?.startVoice({ openDrawer: true })} aria-label="Speak to AI agent">
            {agent?.listening ? <MicOff size={15} /> : <Mic size={15} />}
          </button>
          <button type="submit" className="ra-inline-submit" disabled={!aiQuery.trim() || agent?.busy}>
            {agent?.busy ? 'Working…' : 'Ask AI'}
          </button>
        </div>
      </form>
      <div className="ra-dash-alerts">
        {(agent?.insights?.alerts?.length
          ? agent.insights.alerts.map(a => ({ label: a.title, prompt: a.prompt }))
          : [
            { label: 'Active vacancies with no applicants', prompt: 'Show active vacancies with no applicants yet' },
            { label: 'Top matching candidates', prompt: 'Rank top applicants by match score' },
            { label: 'Pipeline summary', prompt: 'Give me a hiring pipeline overview' },
          ]
        ).map(item => (
          <button key={item.label} type="button" className="ra-preset-chip" onClick={() => agent?.openWithPrompt(item.prompt, true)}>
            {item.label}
          </button>
        ))}
      </div>
    </section>
    <Notice>{error}</Notice>{loading ? <Loading label="Loading your hiring overview" /> : <>
    <div className="employer-stat-grid">{stats.map(({ label, value, Icon }) => <article className="employer-stat-card" key={label}><span className="employer-stat-icon"><Icon size={17} /></span><small>{label}</small><strong>{value}</strong></article>)}</div>
    <section className="employer-panel"><div className="employer-panel-heading"><div><span className="eyebrow">YOUR OPENINGS</span><h2>Recently posted vacancies</h2></div><Link className="text-link" to="/employer/jobs">Manage vacancies <ArrowRight size={14} /></Link></div>
      {data?.recent_jobs?.length ? <div className="employer-job-list">{data.recent_jobs.map(job => <article className="employer-job-row" key={job.id}><div className="employer-job-mark"><BriefcaseBusiness size={18} /></div><div className="employer-job-copy"><strong>{job.title}</strong><span>{roles[job.category]} · {job.city || job.country || 'Location not set'}</span><small>{job.applications_count} applicant{job.applications_count === 1 ? '' : 's'} · Posted {dateLabel(job.created_at)}</small></div><StatusPill tone={job.is_active ? 'success' : 'neutral'}>{job.is_active ? 'Active' : 'Closed'}</StatusPill><Link className="icon-button" to={`/employer/jobs/${job.id}/edit`} aria-label={`Edit ${job.title}`}><Edit3 size={15} /></Link></article>)}</div> : <EmptyState title="Your first vacancy starts here" body="Add the role details and publish it for job seekers to discover." action={<Link className="button button-primary" to="/employer/jobs/new"><Plus size={15} /> Create a vacancy</Link>} />}
    </section>
    <section className="employer-panel"><div className="employer-panel-heading"><div><span className="eyebrow">CANDIDATE PIPELINE</span><h2>Recent applicants</h2></div><Link className="text-link" to="/employer/applications">View all applicants <ArrowRight size={14} /></Link></div>
      {data?.recent_applications?.length ? <div className="employer-applicant-list">{data.recent_applications.map(application => <article className="employer-applicant-card" key={application.id}><div className="employer-applicant-avatar">{application.candidate?.name?.[0]?.toUpperCase() || 'C'}</div><div className="employer-applicant-main"><div className="employer-applicant-heading"><div><strong>{application.candidate?.name || 'Candidate'}</strong><span>{application.job_title}</span></div><div className="ra-applicant-badges">{application.match?.score != null && <span className={`ra-match-badge ${application.match.score >= 75 ? 'high' : application.match.score >= 50 ? 'mid' : ''}`}>{application.match.score}%</span>}<StatusPill>{application.status_display || application.status}</StatusPill></div></div><p>Applied {dateLabel(application.applied_at)}{application.candidate?.email ? ` · ${application.candidate.email}` : ''}</p><ApplicantSubmissionDetails application={application} /></div><div className="employer-applicant-actions"><button type="button" className="ra-ai-btn" onClick={() => agent?.screenApplication(application.id)}>AI Screen</button><Link className="link-button" to={`/employer/applications?job=${application.job}`}>Review applicant</Link></div></article>)}</div> : <EmptyState title="No applicants yet" body="New applications to your vacancies will appear here." action={<Link className="button button-outline" to="/employer/jobs">View vacancies</Link>} />}
    </section>
  </>}</>;
}

export function EmployerJobsPage() {
  const [params, setParams] = useSearchParams();
  const agent = useRecruiterAgent();
  const queryStr = params.toString();
  const { data, loading, error, refresh } = useEmployerRequest(`/employer/jobs/${queryStr ? `?${queryStr}` : ''}`);
  const jobs = Array.isArray(data) ? data : data?.results || [];
  const [notice, setNotice] = useState('');

  const setFilter = (key, value) => {
    const next = new URLSearchParams(params);
    if (value === '' || value === null || value === undefined) next.delete(key);
    else next.set(key, String(value));
    setParams(next);
  };
  const applyPreset = preset => {
    const next = new URLSearchParams();
    Object.entries(preset.params || {}).forEach(([k, v]) => next.set(k, String(v)));
    setParams(next);
  };
  const isPresetActive = preset => {
    const entries = Object.entries(preset.params || {});
    return entries.length > 0 && entries.every(([k, v]) => params.get(k) === String(v));
  };
  const activeFilterKeys = [...params.keys()].filter(k => k !== 'ordering');

  const toggle = async job => { setNotice(''); try { await api.patch(`/employer/jobs/${job.id}/`, { is_active: !job.is_active }); setNotice(job.is_active ? 'Vacancy closed.' : 'Vacancy published.'); window.dispatchEvent(new CustomEvent('theadal:employer-data-updated')); refresh(); } catch (problem) { setNotice(errorMessage(problem)); } };
  return <><PageHeading eyebrow="YOUR LISTINGS" title="Vacancies" description="Create, filter with AI voice, update, and close roles from your company." action={<Link className="button button-primary" to="/employer/jobs/new"><Plus size={15} /> Post a vacancy</Link>} />
    <RecruiterAIFilterBar
      placeholder="Speak or type: 'active senior React roles in Bengaluru' or 'Chennai la open vacancies kaattu'"
      presets={agent?.insights?.vacancy_presets || [
        { id: 'active', label: 'Active', params: { is_active: 'true' } },
        { id: 'closed', label: 'Closed', params: { is_active: 'false' } },
        { id: 'zero_apps', label: 'No applicants', params: { is_active: 'true', has_applicants: 'false' } },
      ]}
      onPresetClick={applyPreset}
      isPresetActive={isPresetActive}
      activeCount={activeFilterKeys.length}
      onClearAll={() => setParams({})}
      countLabel={loading ? 'Filtering…' : `${jobs.length} vacanc${jobs.length === 1 ? 'y' : 'ies'}`}
    />
    <section className="ra-facet-bar" aria-label="Vacancy filters">
      <Field label="Keyword" placeholder="Title, skill, industry…" value={params.get('search') || ''} onChange={e => setFilter('search', e.target.value)} />
      <SelectField label="Status" value={params.get('is_active') || ''} onChange={e => setFilter('is_active', e.target.value)}>
        <option value="">All statuses</option><option value="true">Active</option><option value="false">Closed</option>
      </SelectField>
      <SelectField label="Category" value={params.get('category') || ''} onChange={e => setFilter('category', e.target.value)}>
        <option value="">All categories</option><option value="private">Private sector</option><option value="foreign">International</option>
      </SelectField>
      <SelectField label="Experience" value={params.get('experience_level') || ''} onChange={e => setFilter('experience_level', e.target.value)}>
        <option value="">Any level</option><option value="entry">Entry level</option><option value="mid">Mid level</option><option value="senior">Senior</option><option value="lead">Lead</option>
      </SelectField>
      <SelectField label="Type" value={params.get('job_type') || ''} onChange={e => setFilter('job_type', e.target.value)}>
        <option value="">Any type</option><option value="full_time">Full time</option><option value="part_time">Part time</option><option value="contract">Contract</option><option value="internship">Internship</option>
      </SelectField>
      <Field label="Location" placeholder="City or country" value={params.get('location') || ''} onChange={e => setFilter('location', e.target.value)} />
      <SelectField label="Sort by" value={params.get('ordering') || '-created_at'} onChange={e => setFilter('ordering', e.target.value)}>
        <option value="-created_at">Newest first</option><option value="created_at">Oldest first</option><option value="-applications_count">Most applicants</option><option value="applications_count">Fewest applicants</option><option value="-salary_max">Highest salary</option><option value="deadline">Earliest deadline</option>
      </SelectField>
    </section>
    {notice && <Notice tone={notice.includes('closed') || notice.includes('published') ? 'success' : 'error'}>{notice}</Notice>}<Notice>{error}</Notice>{loading ? <Loading label="Loading vacancies" /> : jobs.length ? <section className="employer-panel employer-listings">{jobs.map(job => <article className="employer-job-row" key={job.id}><div className="employer-job-mark"><BriefcaseBusiness size={18} /></div><div className="employer-job-copy"><strong>{job.title}</strong><span>{roles[job.category]} · {jobTypes[job.job_type]} · {experienceLevels[job.experience_level] || job.experience_level} · {job.city || job.country}</span><small>{job.applications_count} applicant{job.applications_count === 1 ? '' : 's'} · {salaryLabel(job)} · Posted {dateLabel(job.created_at)}</small></div><StatusPill tone={job.is_active ? 'success' : 'neutral'}>{job.is_active ? 'Active' : 'Closed'}</StatusPill><div className="employer-job-actions"><button type="button" className="ra-ai-btn" onClick={() => agent?.openWithPrompt(`Rank top applicants for ${job.title}`, true)}>AI Rank</button><Link className="link-button" to={`/employer/applications?job=${job.id}`}>Applicants</Link><Link className="icon-button" to={`/employer/jobs/${job.id}/edit`} aria-label={`Edit ${job.title}`}><Edit3 size={15} /></Link><Button variant="outline" className="button-small" onClick={() => toggle(job)}>{job.is_active ? 'Close' : 'Republish'}</Button></div></article>)}</section> : <EmptyState title={activeFilterKeys.length ? 'No vacancies match those filters' : 'No vacancies posted yet'} body={activeFilterKeys.length ? 'Try clearing one filter or ask the AI voice assistant to broaden your search.' : 'Publish your first role to start receiving applicants.'} action={activeFilterKeys.length ? <Button variant="outline" onClick={() => setParams({})}>Show all vacancies</Button> : <Link className="button button-primary" to="/employer/jobs/new"><Plus size={15} /> Post a vacancy</Link>} />}</>;
}

export function EmployerJobFormPage() {
  const { jobId } = useParams(); const editing = Boolean(jobId); const navigate = useNavigate();
  const [form, setForm] = useState(emptyJob); const [loading, setLoading] = useState(editing); const [saving, setSaving] = useState(false); const [error, setError] = useState('');
  useEffect(() => { if (!editing) return; api.get(`/employer/jobs/${jobId}/`).then(({ data }) => setForm({ ...emptyJob, ...data, salary_min: data.salary_min ?? '', salary_max: data.salary_max ?? '', application_questions: (data.application_questions || []).join('\n'), skills: (data.skills || []).join(', '), application_deadline: data.application_deadline || '' })).catch(problem => setError(errorMessage(problem))).finally(() => setLoading(false)); }, [editing, jobId]);
  const set = (key, value) => setForm(current => ({ ...current, [key]: value }));
  const skills = useMemo(() => String(form.skills || '').split(',').map(value => value.trim()).filter(Boolean), [form.skills]);
  const checklist = useMemo(() => [
    { label: 'Add a clear job title', done: Boolean(form.title.trim()) },
    { label: 'Specify a location', done: Boolean(form.city.trim() || form.country.trim()) },
    { label: 'Describe the role', done: form.description.trim().length >= 40 },
    { label: 'Add at least one skill', done: skills.length > 0 },
    { label: 'Include a salary range', done: [form.salary_min, form.salary_max].some(value => value !== '' && value !== null && value !== undefined) },
  ], [form.title, form.city, form.country, form.description, form.salary_min, form.salary_max, skills.length]);
  const checklistPercent = Math.round(checklist.filter(item => item.done).length / checklist.length * 100);
  const previewLocation = [form.city, form.country].filter(Boolean).join(', ') || 'Location not set';
  const previewType = jobTypes[form.job_type] || 'Employment type';
  const previewExperience = experienceLevels[form.experience_level] || 'Experience level';
  const previewDeadline = form.application_deadline ? dateLabel(`${form.application_deadline}T00:00:00`) : 'Open until filled';
  const fillSampleDescription = () => set('description', `We are looking for a ${form.title.trim() || 'motivated professional'} to join our team${form.city.trim() ? ` in ${form.city.trim()}` : ''}.

Key responsibilities:
• Contribute to meaningful projects and deliver reliable work.
• Collaborate with teammates to solve customer and business needs.
• Share progress, learn from feedback, and improve our processes.`);
  const submit = async event => {
    event.preventDefault();
    setError('');
    setSaving(true);
    const payload = {
      ...form,
      salary_min: form.salary_min === '' ? null : form.salary_min,
      salary_max: form.salary_max === '' ? null : form.salary_max,
      application_questions: String(form.application_questions).split('\n').map(value => value.trim()).filter(Boolean),
      skills,
      application_deadline: form.application_deadline || null,
    };
    try {
      if (editing) await api.patch(`/employer/jobs/${jobId}/`, payload);
      else await api.post('/employer/jobs/', payload);
      navigate('/employer/jobs', { replace: true });
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setSaving(false);
    }
  };
  if (loading) return <Loading label="Loading vacancy" />;
  return <div className="employer-vacancy-page">
    <PageHeading
      eyebrow={`EMPLOYER WORKSPACE · ${editing ? 'EDIT VACANCY' : 'VACANCIES'}`}
      title={editing ? 'Edit vacancy' : 'Post a vacancy'}
      description="Create a clear listing to attract and shortlist the right candidates."
      action={<div className="employer-vacancy-top-actions">
        <Link className="button button-outline" to="/employer/jobs"><ArrowLeft size={14} /> Back to vacancies</Link>
        <Button type="submit" form="employer-vacancy-form" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Publish vacancy'} <ArrowRight size={15} /></Button>
      </div>}
    />
    <Notice>{error}</Notice>
    <div className="employer-vacancy-layout">
      <form id="employer-vacancy-form" className="employer-vacancy-form" onSubmit={submit}>
        <EmployerFormSection icon={BriefcaseBusiness} title="Role basics" description="Set the role title, sector, location, and work arrangement.">
          <div className="employer-vacancy-fields">
            <Field label="Job title" required placeholder="e.g. Senior Product Designer" className="employer-vacancy-span" value={form.title} onChange={event => set('title', event.target.value)} />
            <SelectField label="Opportunity type" value={form.category} onChange={event => set('category', event.target.value)}>
              <option value="private">Private sector</option><option value="foreign">International</option>
            </SelectField>
            <Field label="Industry" placeholder="e.g. Technology" value={form.industry} onChange={event => set('industry', event.target.value)} />
            <Field label="City" placeholder="e.g. Chennai" value={form.city} onChange={event => set('city', event.target.value)} />
            <Field label="Country" placeholder="e.g. India" value={form.country} onChange={event => set('country', event.target.value)} />
            <EmployerChoiceGroup label="Employment type" value={form.job_type} options={Object.entries(jobTypes)} onChange={value => set('job_type', value)} />
          </div>
        </EmployerFormSection>

        <EmployerFormSection icon={CircleDollarSign} title="Compensation & experience" description="Share a range and experience level to help candidates assess fit.">
          <div className="employer-vacancy-fields">
            <EmployerChoiceGroup label="Experience level" value={form.experience_level} options={Object.entries(experienceLevels)} onChange={value => set('experience_level', value)} />
            <div className="employer-vacancy-salary">
              <SelectField label="Currency" value={form.salary_currency} onChange={event => set('salary_currency', event.target.value)}>
                {['INR', 'USD', 'EUR', 'GBP', 'CAD', 'AUD', 'SGD'].map(currency => <option key={currency} value={currency}>{currency}</option>)}
              </SelectField>
              <Field label="Minimum salary" type="number" min="0" placeholder="Optional" value={form.salary_min} onChange={event => set('salary_min', event.target.value)} />
              <Field label="Maximum salary" type="number" min="0" placeholder="Optional" value={form.salary_max} onChange={event => set('salary_max', event.target.value)} />
            </div>
            <Field label="Application deadline" type="date" className="employer-vacancy-span" value={form.application_deadline} onChange={event => set('application_deadline', event.target.value)} />
          </div>
        </EmployerFormSection>

        <EmployerFormSection icon={FileText} title="Description & qualifications" description="Explain the responsibilities, expectations, and skills needed.">
          <div className="employer-vacancy-fields">
            <div className="employer-vacancy-span employer-vacancy-field-tools">
              <Button type="button" variant="outline" className="button-small" onClick={fillSampleDescription}>Fill sample</Button>
            </div>
            <TextAreaField label="Role description" suggestions={[]} rows={7} className="employer-vacancy-span" placeholder="Describe the role, responsibilities, team, and what success looks like…" required value={form.description} onChange={event => set('description', event.target.value)} />
            <TextAreaField label="Qualifications" rows={4} className="employer-vacancy-span" placeholder="Education, experience, or certifications…" value={form.qualifications} onChange={event => set('qualifications', event.target.value)} />
            <Field label="Required skills (comma separated)" className="employer-vacancy-span" placeholder="React, Product design, Research" value={form.skills} onChange={event => set('skills', event.target.value)} />
          </div>
        </EmployerFormSection>

        <EmployerFormSection icon={ClipboardCheck} title="Application details" description="Choose how candidates apply and add any screening questions.">
          <div className="employer-vacancy-fields">
            <Field label="External application URL (optional)" type="url" className="employer-vacancy-span" placeholder="https://company.com/careers/role" value={form.application_url} onChange={event => set('application_url', event.target.value)} />
            <TextAreaField label="Screening questions (one per line, up to 10)" suggestions={[]} rows={4} className="employer-vacancy-span" placeholder="Why are you interested in this role?" value={form.application_questions} onChange={event => set('application_questions', event.target.value)} />
          </div>
        </EmployerFormSection>

        <div className="employer-vacancy-submit">
          <label className="employer-active-toggle"><input type="checkbox" checked={Boolean(form.is_active)} onChange={event => set('is_active', event.target.checked)} /> Publish this vacancy immediately</label>
          <Button type="submit" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Publish vacancy'} <ArrowRight size={15} /></Button>
        </div>
      </form>

      <aside className="employer-vacancy-aside">
        <section className="employer-vacancy-side-card">
          <div className="employer-vacancy-side-title"><div><span className="eyebrow">LIVE LISTING PREVIEW</span><h2>Candidate view</h2></div><span className="employer-live-indicator"><i /> Live</span></div>
          <article className="employer-preview-listing">
            <div className="employer-preview-icon"><BriefcaseBusiness size={18} /></div>
            <div className="employer-preview-main">
              <h3>{form.title.trim() || 'Your job title'}</h3>
              <p>{roles[form.category]} · {previewLocation}</p>
              <div className="employer-preview-pills"><span>{previewType}</span><span>{previewExperience}</span></div>
              <dl>
                <div><dt>Salary range</dt><dd>{salaryLabel(form)}</dd></div>
                <div><dt>Industry</dt><dd>{form.industry.trim() || 'Not specified'}</dd></div>
                <div><dt>Apply before</dt><dd>{previewDeadline}</dd></div>
              </dl>
              <div className="employer-preview-skills"><strong>Skills</strong>{skills.length ? <div>{skills.slice(0, 6).map((skill, index) => <span key={`${skill}-${index}`}>{skill}</span>)}{skills.length > 6 && <span>+{skills.length - 6}</span>}</div> : <p>Add skills to preview them here.</p>}</div>
            </div>
          </article>
        </section>

        <section className="employer-vacancy-side-card employer-vacancy-checklist">
          <div className="employer-vacancy-side-title"><div><span className="eyebrow">A STRONGER LISTING</span><h2>Posting checklist</h2></div><strong>{checklistPercent}%</strong></div>
          <div className="employer-checklist-track"><span style={{ width: `${checklistPercent}%` }} /></div>
          <ul>{checklist.map(item => <li className={item.done ? 'is-complete' : ''} key={item.label}><span>{item.done && <Check size={12} />}</span>{item.label}</li>)}</ul>
        </section>
      </aside>
    </div>
  </div>;
}

export function EmployerProfilePage() {
  const { data, loading, error, refresh } = useEmployerRequest('/employer/profile/');
  const [form, setForm] = useState(emptyCompany); const [busy, setBusy] = useState(false); const [notice, setNotice] = useState('');
  useEffect(() => { if (data) setForm({ ...emptyCompany, ...data }); }, [data]);
  const set = (key, value) => setForm(current => ({ ...current, [key]: value }));
  const websiteUrl = normalizeExternalUrl(form.website);
  const save = async event => {
    event.preventDefault();
    setNotice('');
    const websiteInput = String(form.website || '').trim();
    const website = normalizeExternalUrl(websiteInput);
    if (websiteInput && !website) {
      setNotice('Enter a valid company website, such as company.com.');
      return;
    }
    setBusy(true);
    try {
      const { data: updated } = await api.patch('/employer/profile/', { ...form, website });
      setForm(updated);
      setNotice('Company profile saved.');
      refresh();
    } catch (problem) {
      setNotice(errorMessage(problem));
    } finally {
      setBusy(false);
    }
  };
  return <>
    <PageHeading eyebrow="COMPANY DETAILS" title="Company profile" description="Candidates see these details alongside your vacancies." action={<Button type="submit" form="employer-profile-form" disabled={busy}><Check size={15} /> {busy ? 'Saving…' : 'Save profile'}</Button>} />
    <Notice>{error}</Notice>
    {notice && <Notice tone={notice.includes('saved') ? 'success' : 'error'}>{notice}</Notice>}
    {loading ? <Loading label="Loading company profile" /> : <form id="employer-profile-form" className="employer-form-card" onSubmit={save}>
      <div className="field-grid">
        <Field label="Company name" required value={form.name} onChange={event => set('name', event.target.value)} />
        <Field label="Industry" value={form.industry} onChange={event => set('industry', event.target.value)} />
        <Field label="Website" type="text" inputMode="url" value={form.website} onChange={event => set('website', event.target.value)} />
        {websiteUrl && <a className="employer-company-website" href={websiteUrl} target="_blank" rel="noopener noreferrer">Visit company website</a>}
        <Field label="Company phone" type="tel" value={form.contact_phone} onChange={event => set('contact_phone', event.target.value)} />
        <Field label="City" value={form.city} onChange={event => set('city', event.target.value)} />
        <Field label="Country" value={form.country} onChange={event => set('country', event.target.value)} />
        <Field label="Logo URL" type="url" className="field-span" value={form.logo_url} onChange={event => set('logo_url', event.target.value)} />
        <TextAreaField label="About the company" rows={6} className="field-span" value={form.description} onChange={event => set('description', event.target.value)} />
      </div>
      <div className="employer-form-actions"><Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save company profile'} <Check size={15} /></Button></div>
    </form>}
  </>;
}

export function EmployerApplicationsPage() {
  const [params, setParams] = useSearchParams();
  const agent = useRecruiterAgent();
  const queryStr = params.toString();
  const { data, loading, error, refresh } = useEmployerRequest(`/employer/applications/${queryStr ? `?${queryStr}` : ''}`);
  const { data: jobsData } = useEmployerRequest('/employer/jobs/');
  const jobsList = Array.isArray(jobsData) ? jobsData : jobsData?.results || [];
  const applications = Array.isArray(data) ? data : data?.results || [];
  const [notice, setNotice] = useState(''); const [updating, setUpdating] = useState(null);
  const [scheduling, setScheduling] = useState(null);
  const [savingInterview, setSavingInterview] = useState(false);
  const [interviewForm, setInterviewForm] = useState({
    title: '',
    starts_at: '',
    ends_at: '',
    mode: 'video',
    location: '',
    notes: '',
  });
  const setFilter = (key, value) => {
    const next = new URLSearchParams(params);
    if (value === '' || value === null || value === undefined) next.delete(key);
    else next.set(key, String(value));
    setParams(next);
  };
  const applyPreset = preset => {
    const next = new URLSearchParams();
    Object.entries(preset.params || {}).forEach(([k, v]) => next.set(k, String(v)));
    setParams(next);
  };
  const isPresetActive = preset => {
    const entries = Object.entries(preset.params || {});
    return entries.length > 0 && entries.every(([k, v]) => params.get(k) === String(v));
  };
  const activeFilterKeys = [...params.keys()].filter(k => k !== 'ordering');
  const updateStatus = async (application, status) => { setUpdating(application.id); setNotice(''); try { await api.patch(`/employer/applications/${application.id}/`, { status }); setNotice('Applicant status updated.'); window.dispatchEvent(new CustomEvent('theadal:employer-data-updated')); refresh(); } catch (problem) { setNotice(errorMessage(problem)); } finally { setUpdating(null); } };
  const openInterview = application => {
    setNotice('');
    setScheduling(application);
    setInterviewForm({
      title: `${application.job_title || 'Role'} interview`,
      starts_at: '',
      ends_at: '',
      mode: 'video',
      location: '',
      notes: '',
    });
  };
  const scheduleInterview = async event => {
    event.preventDefault();
    if (!scheduling) return;
    setSavingInterview(true);
    setNotice('');
    try {
      const payload = {
        ...interviewForm,
        starts_at: new Date(interviewForm.starts_at).toISOString(),
        ends_at: new Date(interviewForm.ends_at).toISOString(),
      };
      await api.post(`/employer/applications/${scheduling.id}/schedule-interview/`, payload);
      setNotice('Interview scheduled.');
      setScheduling(null);
      window.dispatchEvent(new CustomEvent('theadal:employer-data-updated'));
      refresh();
    } catch (problem) {
      setNotice(errorMessage(problem));
    } finally {
      setSavingInterview(false);
    }
  };
  return <><PageHeading eyebrow="CANDIDATE PIPELINE" title="Applicants" description="Filter, rank, and screen applications with your AI recruiter agent." action={<Link className="button button-outline" to="/employer/jobs">Manage vacancies <ArrowRight size={14} /></Link>} />
    <RecruiterAIFilterBar
      placeholder="Speak or type: 'shortlisted React candidates 2+ yrs' or 'match score 70+ applicants kaattu'"
      presets={agent?.insights?.applicant_presets || [
        { id: 'new', label: 'New', params: { status: 'applied' } },
        { id: 'high_match', label: '70%+ match', params: { min_match: '70', ordering: '-match_score' } },
        { id: 'shortlisted', label: 'Shortlisted', params: { status: 'shortlisted' } },
      ]}
      onPresetClick={applyPreset}
      isPresetActive={isPresetActive}
      activeCount={activeFilterKeys.length}
      onClearAll={() => setParams({})}
      countLabel={loading ? 'Filtering…' : `${applications.length} applicant${applications.length === 1 ? '' : 's'}`}
    />
    <section className="ra-facet-bar" aria-label="Applicant filters">
      <Field label="Search candidate" placeholder="Name, skill, headline…" value={params.get('search') || ''} onChange={e => setFilter('search', e.target.value)} />
      <SelectField label="Vacancy" value={params.get('job') || ''} onChange={e => setFilter('job', e.target.value)}>
        <option value="">All vacancies</option>
        {jobsList.map(job => <option key={job.id} value={job.id}>{job.title}</option>)}
      </SelectField>
      <SelectField label="Status" value={params.get('status') || ''} onChange={e => setFilter('status', e.target.value)}>
        <option value="">All statuses</option><option value="applied">Applied</option><option value="under_review">Under review</option><option value="shortlisted">Shortlisted</option><option value="interview_scheduled">Interview scheduled</option><option value="selected">Selected</option><option value="rejected">Rejected</option>
      </SelectField>
      <Field label="Skills" placeholder="e.g. React, SQL" value={params.get('skills') || ''} onChange={e => setFilter('skills', e.target.value)} />
      <Field label="Min exp (yrs)" type="number" min="0" step="0.5" placeholder="0" value={params.get('min_experience') || ''} onChange={e => setFilter('min_experience', e.target.value)} />
      <SelectField label="Min AI match" value={params.get('min_match') || ''} onChange={e => setFilter('min_match', e.target.value)}>
        <option value="">Any score</option><option value="50">50%+</option><option value="65">65%+</option><option value="75">75%+</option><option value="85">85%+</option>
      </SelectField>
      <SelectField label="Sort by" value={params.get('ordering') || '-match_score'} onChange={e => setFilter('ordering', e.target.value)}>
        <option value="-match_score">Best AI match</option><option value="-applied_at">Newest applied</option><option value="-years_experience">Most experience</option><option value="name">Candidate name</option>
      </SelectField>
    </section>
    {notice && <Notice tone={notice.includes('scheduled') || notice.includes('updated') ? 'success' : 'error'}>{notice}</Notice>}<Notice>{error}</Notice>{loading ? <Loading label="Loading applicants" /> : applications.length ? <section className="employer-applicant-list">{applications.map(application => <article className="employer-applicant-card" key={application.id}><div className="employer-applicant-avatar">{application.candidate?.name?.[0]?.toUpperCase() || 'C'}</div><div className="employer-applicant-main"><div className="employer-applicant-heading"><div><strong>{application.candidate?.name || 'Candidate'}</strong><span>{application.candidate?.headline || application.candidate?.email}</span></div><div className="ra-applicant-badges">{application.match?.score != null && <span className={`ra-match-badge ${application.match.score >= 75 ? 'high' : application.match.score >= 50 ? 'mid' : ''}`}>{application.match.score}% match</span>}<StatusPill>{application.status_display || application.status}</StatusPill></div></div><p><Link to={`/employer/jobs/${application.job}/edit`}>{application.job_title}</Link> · Applied {dateLabel(application.applied_at)}{application.candidate?.years_experience ? ` · ${application.candidate.years_experience} yrs exp` : ''}{application.candidate?.education_level ? ` · ${application.candidate.education_level}` : ''}</p><div className="employer-applicant-meta">{application.candidate?.email && <a href={`mailto:${application.candidate.email}`}>{application.candidate.email}</a>}{(application.candidate?.city || application.candidate?.country) && <span><MapPin size={13} /> {[application.candidate.city, application.candidate.country].filter(Boolean).join(', ')}</span>}</div>{(application.match?.matched_skills?.length > 0 || application.match?.missing_skills?.length > 0 || application.candidate?.skills?.length > 0) && <div className="ra-applicant-skills ra-skill-row">{(application.match?.matched_skills || []).slice(0, 5).map(s => <span key={`hit-${s}`} className="ra-skill-hit"><Check size={9} /> {s}</span>)}{(application.match?.missing_skills || []).slice(0, 2).map(s => <span key={`gap-${s}`} className="ra-skill-miss">{s}</span>)}{!(application.match?.matched_skills?.length) && (application.candidate?.skills || []).slice(0, 5).map(s => <span key={`sk-${s}`}>{s}</span>)}</div>}<ApplicantSubmissionDetails application={application} /></div><div className="employer-applicant-actions"><button type="button" className="ra-ai-btn" onClick={() => agent?.screenApplication(application.id)}>AI Screen Brief</button><SelectField label="Update status" value={application.status} disabled={updating === application.id || application.status === 'withdrawn'} onChange={event => updateStatus(application, event.target.value)}><option value="applied" disabled>Applied</option><option value="under_review">Under review</option><option value="shortlisted">Shortlisted</option><option value="interview_scheduled">Interview scheduled</option><option value="selected">Selected</option><option value="rejected">Rejected</option><option value="withdrawn" disabled>Withdrawn</option></SelectField><Button type="button" variant="outline" className="button-small" onClick={() => openInterview(application)}><CalendarDays size={14} /> Schedule interview</Button></div></article>)}</section> : <EmptyState title={activeFilterKeys.length ? 'No applicants match those filters' : 'No applicants yet'} body={activeFilterKeys.length ? 'Try widening your filters or ask the AI agent to inspect all candidates.' : 'Applications to your active vacancies will appear here.'} action={activeFilterKeys.length ? <Button variant="outline" onClick={() => setParams({})}>Show all applicants</Button> : <Link className="button button-primary" to="/employer/jobs"><BriefcaseBusiness size={15} /> View vacancies</Link>} />}{scheduling && <div className="detail-backdrop" onClick={() => setScheduling(null)}><section className="dialog-card" role="dialog" aria-modal="true" onClick={event => event.stopPropagation()}><div className="dialog-heading"><div><div className="eyebrow">SCHEDULE APPLICANT</div><h2>{scheduling.candidate?.name || 'Candidate'} interview</h2><p>{scheduling.job_title}</p></div><button className="icon-button" type="button" aria-label="Close" onClick={() => setScheduling(null)}><X /></button></div><form onSubmit={scheduleInterview} className="stack-form"><Field label="Interview title" required value={interviewForm.title} onChange={event => setInterviewForm({ ...interviewForm, title: event.target.value })} /><div className="field-row"><Field label="Starts" type="datetime-local" required value={interviewForm.starts_at} onChange={event => setInterviewForm({ ...interviewForm, starts_at: event.target.value })} /><Field label="Ends" type="datetime-local" required value={interviewForm.ends_at} onChange={event => setInterviewForm({ ...interviewForm, ends_at: event.target.value })} /></div><SelectField label="Interview mode" value={interviewForm.mode} onChange={event => setInterviewForm({ ...interviewForm, mode: event.target.value })}><option value="video">Video</option><option value="phone">Phone</option><option value="onsite">On site</option></SelectField><Field label="Location or meeting link" value={interviewForm.location} onChange={event => setInterviewForm({ ...interviewForm, location: event.target.value })} /><TextAreaField label="Notes" rows={3} value={interviewForm.notes} onChange={event => setInterviewForm({ ...interviewForm, notes: event.target.value })} /><div className="dialog-actions"><Button type="button" variant="outline" onClick={() => setScheduling(null)}>Cancel</Button><Button type="submit" disabled={savingInterview}>{savingInterview ? 'Scheduling…' : 'Add to calendar'} <CalendarDays size={15} /></Button></div></form></section></div>}</>;
}
