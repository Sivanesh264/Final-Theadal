import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BriefcaseBusiness,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  Mail,
  MapPin,
  ShieldCheck,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { api, errorMessage } from '../services/api';
import { Button, Loading, Notice, StatusPill } from './UI';
import { useRecruiterAgent } from '../context/RecruiterAgentContext';

const TOOL_LABELS = {
  filter_vacancies: 'Filtered vacancies',
  filter_applicants: 'Filtered applicants',
  get_pipeline_analytics: 'Pipeline analytics',
  rank_candidates_for_vacancy: 'AI candidate ranking',
  compare_applicants: 'Side-by-side comparison',
  prepare_candidate_status_action: 'Prepared status action',
  prepare_vacancy_status_action: 'Prepared vacancy action',
  draft_recruiter_outreach: 'Drafted outreach message',
};

function salaryText(job) {
  if (!job.salary_min && !job.salary_max) return '';
  const cur = job.salary_currency || 'INR';
  if (job.salary_min && job.salary_max) return `${job.salary_min}–${job.salary_max} ${cur}`;
  if (job.salary_min) return `From ${job.salary_min} ${cur}`;
  return `Up to ${job.salary_max} ${cur}`;
}

export function AgentToolTrace({ tools = [] }) {
  if (!tools.length) return null;
  const unique = [...new Set(tools.map(t => t.tool))];
  return (
    <div className="ra-tool-trace" aria-label="Agent steps executed">
      {unique.map(name => (
        <span key={name} className="ra-tool-pill">
          {TOOL_LABELS[name] || name}
        </span>
      ))}
    </div>
  );
}

export function AgentFilterAppliedBar({ filter, onApply, onClear }) {
  if (!filter?.target) return null;
  const targetLabel = filter.target === 'jobs' ? 'Vacancies' : 'Applicants';
  return (
    <div className="ra-filter-applied">
      <div>
        <small>LIVE FILTER · {targetLabel.toUpperCase()} ({filter.total_matched ?? 0})</small>
        <div className="ra-chip-row">
          {filter.summary_chips?.length
            ? filter.summary_chips.map(chip => <span key={chip} className="ra-filter-chip">{chip}</span>)
            : <span className="ra-filter-chip">All {targetLabel.toLowerCase()}</span>}
        </div>
      </div>
      <div className="ra-filter-actions">
        <button type="button" className="ra-mini-btn" onClick={onApply}>
          View <ArrowRight size={11} />
        </button>
        {onClear && (
          <button type="button" className="ra-mini-btn ra-mini-btn-ghost" onClick={onClear}>
            Clear
          </button>
        )}
      </div>
    </div>
  );
}

export function AgentVacancyCard({ job, onRank }) {
  return (
    <article className="ra-result-card">
      <div className="ra-result-top">
        <span className="ra-result-icon"><BriefcaseBusiness size={14} /></span>
        <div className="ra-result-copy">
          <strong>{job.title}</strong>
          <span>
            <MapPin size={11} /> {[job.city, job.country].filter(Boolean).join(', ') || 'Location flexible'}
            {' · '}{job.applications_count ?? 0} applicant{job.applications_count === 1 ? '' : 's'}
          </span>
        </div>
        <StatusPill tone={job.is_active ? 'success' : 'neutral'}>{job.is_active ? 'Active' : 'Closed'}</StatusPill>
      </div>
      <div className="ra-result-meta">
        <span>{job.category_display || job.category}</span>
        <span>{job.experience_level_display || job.experience_level}</span>
        {salaryText(job) && <span>{salaryText(job)}</span>}
      </div>
      {job.skills?.length > 0 && (
        <div className="ra-skill-row">
          {job.skills.slice(0, 5).map(skill => <span key={skill}>{skill}</span>)}
        </div>
      )}
      <div className="ra-card-actions">
        <Link to={`/employer/applications?job=${job.id}`} className="ra-card-link">
          Applicants <ArrowRight size={11} />
        </Link>
        <Link to={`/employer/jobs/${job.id}/edit`} className="ra-card-link">Edit</Link>
        {onRank && (
          <button type="button" className="ra-card-link ra-card-link-ai" onClick={() => onRank(job)}>
            AI rank
          </button>
        )}
      </div>
    </article>
  );
}

export function AgentApplicantCard({ application, onScreen }) {
  const score = application.match?.score ?? 0;
  const scoreTone = score >= 75 ? 'high' : score >= 50 ? 'mid' : 'low';
  const cand = application.candidate || {};
  return (
    <article className="ra-result-card ra-applicant-result">
      <div className="ra-result-top">
        <div className={`ra-score-ring ra-score-${scoreTone}`} title={`AI match score: ${score}%`}>
          <strong>{score}%</strong>
        </div>
        <div className="ra-result-copy">
          <strong>{cand.name || 'Candidate'}</strong>
          <span>
            {application.job_title}
            {cand.years_experience ? ` · ${cand.years_experience} yrs` : ''}
            {(cand.city || cand.country) ? ` · ${[cand.city, cand.country].filter(Boolean).join(', ')}` : ''}
          </span>
        </div>
        <StatusPill>{application.status_display || application.status}</StatusPill>
      </div>
      {(application.match?.matched_skills?.length > 0 || application.match?.missing_skills?.length > 0) && (
        <div className="ra-skill-row">
          {application.match.matched_skills.slice(0, 4).map(s => (
            <span key={`m-${s}`} className="ra-skill-hit"><Check size={9} /> {s}</span>
          ))}
          {application.match.missing_skills.slice(0, 2).map(s => (
            <span key={`g-${s}`} className="ra-skill-miss">{s}</span>
          ))}
        </div>
      )}
      <div className="ra-card-actions">
        <button type="button" className="ra-card-link ra-card-link-ai" onClick={() => onScreen(application.id)}>
          AI Screen Brief
        </button>
        {application.resume_details?.file_url && (
          <a href={application.resume_details.file_url} target="_blank" rel="noreferrer" className="ra-card-link">
            <FileText size={11} /> Resume
          </a>
        )}
        <Link to={`/employer/applications?job=${application.job}`} className="ra-card-link">
          Open <ArrowRight size={11} />
        </Link>
      </div>
    </article>
  );
}

export function AgentComparisonTable({ comparison, onScreen }) {
  if (!comparison?.candidates?.length) return null;
  return (
    <div className="ra-comparison">
      <small>{comparison.vacancy || 'SIDE-BY-SIDE COMPARISON'}</small>
      <div className="ra-comparison-scroll">
        <table>
          <thead>
            <tr>
              <th>Candidate</th>
              <th>Match</th>
              <th>Exp</th>
              <th>Location</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {comparison.candidates.map(app => (
              <tr key={app.id}>
                <td>
                  <strong>{app.candidate?.name}</strong>
                  <span>{app.job_title}</span>
                </td>
                <td><b>{app.match?.score ?? 0}%</b></td>
                <td>{app.candidate?.years_experience ?? 0} yrs</td>
                <td>{[app.candidate?.city, app.candidate?.country].filter(Boolean).join(', ') || '—'}</td>
                <td>{app.status_display}</td>
                <td>
                  <button type="button" className="ra-mini-btn" onClick={() => onScreen(app.id)}>Screen</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AgentAnalyticsCard({ analytics }) {
  if (!analytics) return null;
  const stats = [
    { label: 'Active roles', value: analytics.vacancies_active },
    { label: 'No applicants', value: analytics.vacancies_zero_applicants },
    { label: 'Applicants', value: analytics.applicants_total },
    { label: 'Avg match', value: `${analytics.average_match_score}%` },
  ];
  return (
    <div className="ra-analytics-card">
      <div className="ra-analytics-kpis">
        {stats.map(s => (
          <div key={s.label}>
            <strong>{s.value}</strong>
            <span>{s.label}</span>
          </div>
        ))}
      </div>
      {analytics.top_skills?.length > 0 && (
        <div className="ra-analytics-skills">
          <small>TOP SKILLS IN DEMAND</small>
          <div className="ra-skill-row">
            {analytics.top_skills.slice(0, 6).map(skill => <span key={skill}>{skill}</span>)}
          </div>
        </div>
      )}
    </div>
  );
}

export function AgentPendingActionCard({ action, busy, onConfirm, onCancel }) {
  if (!action) return null;
  if (action.executed) {
    return (
      <div className="ra-action-card ra-action-done">
        <CheckCircle2 size={16} />
        <span>{action.result_message || 'Action completed.'}</span>
      </div>
    );
  }
  if (action.cancelled) {
    return (
      <div className="ra-action-card ra-action-cancelled">
        <span>Action cancelled — no changes were made.</span>
      </div>
    );
  }
  return (
    <div className="ra-action-card">
      <div className="ra-action-head">
        <ShieldCheck size={16} />
        <div>
          <small>CONFIRM ACTION</small>
          <strong>{action.summary}</strong>
        </div>
      </div>
      {action.targets?.length > 0 && (
        <ul className="ra-action-targets">
          {action.targets.map(t => (
            <li key={t.id}>
              <strong>{t.name}</strong> — {t.job_title} <span>({t.current_status})</span>
            </li>
          ))}
        </ul>
      )}
      {action.error && <p className="ra-action-err">{action.error}</p>}
      <div className="ra-action-buttons">
        <Button type="button" className="button-small" disabled={busy} onClick={onConfirm}>
          <Check size={13} /> {busy ? 'Applying…' : 'Confirm & apply'}
        </Button>
        <Button type="button" variant="outline" className="button-small" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

export function AgentOutreachCard({ draft }) {
  const [copied, setCopied] = useState(false);
  if (!draft) return null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`Subject: ${draft.subject}\n\n${draft.body}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch { /* ignore */ }
  };
  const mailto = `mailto:${encodeURIComponent(draft.candidate_email || '')}?subject=${encodeURIComponent(draft.subject || '')}&body=${encodeURIComponent(draft.body || '')}`;
  return (
    <div className="ra-outreach-card">
      <header>
        <div>
          <small>DRAFTED OUTREACH · {draft.candidate_name}</small>
          <strong>{draft.subject}</strong>
        </div>
        <div className="ra-outreach-actions">
          <button type="button" className="ra-mini-btn" onClick={copy}>
            {copied ? <><Check size={11} /> Copied</> : <><Copy size={11} /> Copy</>}
          </button>
          {draft.candidate_email && (
            <a className="ra-mini-btn ra-mini-btn-ghost" href={mailto}>
              <Mail size={11} /> Mail
            </a>
          )}
        </div>
      </header>
      <pre>{draft.body}</pre>
    </div>
  );
}

export function ScreeningBriefModal() {
  const agent = useRecruiterAgent();
  const [applying, setApplying] = useState(false);
  const [applyNote, setApplyNote] = useState('');
  const [applyErr, setApplyErr] = useState('');
  const state = agent?.screeningState;
  if (!state?.open) return null;

  const brief = state.data?.brief;
  const recAction = brief?.recommended_action;

  const applyRecommended = async () => {
    if (!state.data?.application_id || !recAction) return;
    setApplying(true);
    setApplyErr('');
    setApplyNote('');
    try {
      await api.patch(`/employer/applications/${state.data.application_id}/`, {
        status: recAction,
        note: `AI Screening recommendation: ${brief.recommended_reason || brief.verdict}`.slice(0, 280),
      });
      setApplyNote(`Status updated to ${recAction.replaceAll('_', ' ')}.`);
      window.dispatchEvent(new CustomEvent('theadal:employer-data-updated'));
      agent.refreshInsights();
    } catch (err) {
      setApplyErr(errorMessage(err));
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="detail-backdrop ra-screen-backdrop" onClick={agent.closeScreeningModal}>
      <section className="dialog-card ra-screen-modal" role="dialog" aria-modal="true" aria-label="AI Candidate Screening Brief" onClick={e => e.stopPropagation()}>
        <div className="dialog-heading">
          <div>
            <div className="eyebrow">AI SCREENING BRIEF</div>
            <h2>{state.data?.candidate_name || 'Analyzing candidate…'}</h2>
            {state.data?.job_title && <p>{state.data.job_title}</p>}
          </div>
          <button type="button" className="icon-button" aria-label="Close screening brief" onClick={agent.closeScreeningModal}>
            <X />
          </button>
        </div>

        {state.loading && <Loading label="AI is evaluating skills, experience, resume, and answers…" />}
        {state.error && <Notice>{state.error}</Notice>}

        {brief && (
          <div className="ra-screen-body">
            <div className="ra-screen-score-row">
              <div className={`ra-screen-gauge ${brief.fit_score >= 75 ? 'high' : brief.fit_score >= 50 ? 'mid' : 'low'}`}>
                <strong>{brief.fit_score}%</strong>
                <span>FIT SCORE</span>
              </div>
              <div className="ra-screen-summary">
                <div className="ra-screen-badges">
                  <StatusPill tone={brief.fit_score >= 70 ? 'success' : 'neutral'}>{brief.verdict}</StatusPill>
                  <span className="ra-ai-tag">{brief.ai_powered ? 'AI analysis' : 'Rule-based fallback'}</span>
                </div>
                <p>{brief.executive_summary}</p>
                <button type="button" className="ra-mini-btn" onClick={() => agent.speakText(brief.spoken_brief, 'en', true)}>
                  <Volume2 size={12} /> Read summary aloud
                </button>
              </div>
            </div>

            <div className="ra-screen-cols">
              <section className="ra-screen-box ra-screen-good">
                <h3><CheckCircle2 size={14} /> Strengths</h3>
                <ul>{brief.strengths?.map((item, idx) => <li key={idx}>{item}</li>)}</ul>
              </section>
              <section className="ra-screen-box ra-screen-warn">
                <h3><AlertTriangle size={14} /> Gaps & checks</h3>
                <ul>{brief.gaps_and_risks?.map((item, idx) => <li key={idx}>{item}</li>)}</ul>
              </section>
            </div>

            <section className="ra-screen-box ra-screen-qs">
              <h3>Suggested interview questions</h3>
              <ol>{brief.interview_questions?.map((q, idx) => <li key={idx}>{q}</li>)}</ol>
            </section>

            <div className="ra-screen-rec">
              <div>
                <small>RECOMMENDED NEXT STEP</small>
                <strong>{recAction?.replaceAll('_', ' ')}</strong>
                <p>{brief.recommended_reason}</p>
              </div>
              {state.data?.current_status !== 'withdrawn' && recAction && (
                <Button type="button" onClick={applyRecommended} disabled={applying}>
                  <Check size={14} /> {applying ? 'Updating…' : `Mark ${recAction.replaceAll('_', ' ')}`}
                </Button>
              )}
            </div>
            {applyNote && <Notice tone="success">{applyNote}</Notice>}
            {applyErr && <Notice>{applyErr}</Notice>}
          </div>
        )}
      </section>
    </div>
  );
}
