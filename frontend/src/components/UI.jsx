import { useId } from 'react';
import { AlertCircle, CheckCircle2, LoaderCircle, Search } from 'lucide-react';

export const FORM_SUGGESTIONS = {
  roles: ['Software Engineer', 'Frontend Developer', 'Backend Developer', 'Full Stack Developer', 'Data Analyst', 'Data Scientist', 'Product Manager', 'Product Designer', 'UX Designer', 'Marketing Specialist', 'Business Analyst', 'Project Coordinator', 'Customer Success Associate', 'Research Associate', 'Administrative Officer'],
  locations: ['Remote', 'Bengaluru, India', 'Chennai, India', 'Delhi, India', 'Hyderabad, India', 'Mumbai, India', 'Pune, India', 'Singapore', 'Dubai, UAE', 'London, UK', 'Toronto, Canada', 'Berlin, Germany', 'Sydney, Australia', 'New York, USA'],
  countries: ['India', 'United States', 'United Kingdom', 'Canada', 'Australia', 'Germany', 'Singapore', 'United Arab Emirates', 'France', 'Japan'],
  skills: ['JavaScript', 'React', 'Python', 'Django', 'SQL', 'TypeScript', 'HTML', 'CSS', 'Node.js', 'Java', 'C++', 'Data analysis', 'Communication', 'Project management', 'Figma', 'User research', 'Excel', 'AWS', 'Git'],
  industries: ['Technology', 'Finance', 'Healthcare', 'Education', 'Manufacturing', 'Retail', 'Consulting', 'Government', 'Telecommunications', 'Media', 'Research', 'Non-profit'],
  qualifications: ['High school', 'Diploma', 'Bachelor’s degree', 'Master’s degree', 'Doctorate', 'Professional certification', 'Other'],
  institutions: ['Anna University', 'University of Delhi', 'University of Mumbai', 'University of Madras', 'Indian Institute of Technology', 'National Institute of Technology'],
  companies: ['Google', 'Microsoft', 'Amazon', 'Tata Consultancy Services', 'Infosys', 'Wipro', 'Accenture', 'Zoho', 'Freshworks'],
  headlines: ['Software Engineer', 'Frontend Developer', 'Full Stack Developer', 'Data Analyst', 'Product Designer', 'Business Analyst', 'Marketing Specialist', 'Recent Graduate'],
  interviewTitles: ['Recruiter screening', 'Technical interview', 'HR interview', 'Hiring manager interview', 'Final interview', 'Portfolio review'],
  interviewNotes: ['Ask about the team and day-to-day responsibilities', 'Confirm the next steps and hiring timeline', 'Send a follow-up thank-you note'],
  resumeTitles: ['Software Engineer Resume', 'Frontend Developer Resume', 'Data Analyst Resume', 'Product Designer Resume', 'Graduate Resume'],
  fieldsOfStudy: ['Computer Science', 'Information Technology', 'Business Administration', 'Mechanical Engineering', 'Electrical Engineering', 'Data Science', 'Finance', 'Marketing', 'Psychology', 'Communications'],
  educationEntries: ['Bachelor’s degree in [field]', 'Master’s degree in [field]', 'Diploma in [field]', 'Relevant coursework: [courses]', 'Graduation project: [project title]'],
  aboutIntros: ['Recent graduate with a foundation in [field] and strengths in [skills].', 'Experienced professional specializing in [area] with a focus on [outcome].', 'Career changer bringing experience in [transferable skill] and an interest in [field].'],
  experienceStatements: ['Led [project or team] and achieved [measurable result].', 'Improved [process] by [result] using [tools or skills].', 'Collaborated with [team] to deliver [outcome] by [timeframe].'],
  projectEntries: ['Project: [name] · Tools: [tools] · Result: [outcome]', 'Certification: [name] · Issuer: [organization] · Year: [year]'],
  experienceYears: ['0', '1', '2', '3', '5', '8', '10', '15'],
};
FORM_SUGGESTIONS.searchTerms = [...new Set([...FORM_SUGGESTIONS.roles, ...FORM_SUGGESTIONS.skills, ...FORM_SUGGESTIONS.companies])];

function suggestionsForField(label, props) {
  const type = String(props.type || 'text').toLowerCase();
  if (['password', 'email', 'tel', 'url', 'date', 'datetime-local', 'time', 'file', 'hidden'].includes(type)) return [];

  const descriptor = `${label || ''} ${props.name || ''} ${props.placeholder || ''} ${props['aria-label'] || ''}`.toLowerCase();
  if (descriptor.includes('interview title')) return FORM_SUGGESTIONS.interviewTitles;
  if (descriptor.includes('resume title')) return FORM_SUGGESTIONS.resumeTitles;
  if (descriptor.includes('interview notes')) return FORM_SUGGESTIONS.interviewNotes;
  if (descriptor.includes('skill')) return FORM_SUGGESTIONS.skills;
  if (descriptor.includes('industry')) return FORM_SUGGESTIONS.industries;
  if (descriptor.includes('qualification') || descriptor.includes('degree')) return FORM_SUGGESTIONS.qualifications;
  if (descriptor.includes('field of study')) return FORM_SUGGESTIONS.fieldsOfStudy;
  if (descriptor.includes('institution')) return FORM_SUGGESTIONS.institutions;
  if (descriptor.includes('company') || descriptor.includes('employer')) return FORM_SUGGESTIONS.companies;
  if (descriptor.includes('country')) return FORM_SUGGESTIONS.countries;
  if (descriptor.includes('location') || descriptor.includes('city')) return FORM_SUGGESTIONS.locations;
  if (descriptor.includes('headline') || descriptor.includes('job title') || descriptor.includes('role')) return FORM_SUGGESTIONS.headlines;
  if (descriptor.includes('years of experience')) return FORM_SUGGESTIONS.experienceYears;
  if (descriptor.includes('education')) return FORM_SUGGESTIONS.educationEntries;
  if (descriptor.includes('work experience')) return FORM_SUGGESTIONS.experienceStatements;
  if (descriptor.includes('project') || descriptor.includes('certification')) return FORM_SUGGESTIONS.projectEntries;
  if (descriptor.includes('about') || descriptor.includes('summary')) return FORM_SUGGESTIONS.aboutIntros;
  return [];
}

export function PageHeading({ eyebrow, title, description, action }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1>{description && <p>{description}</p>}</div>{action && <div className="heading-action">{action}</div>}</div>;
}

export function Notice({ children, tone = 'error' }) {
  if (!children) return null;
  const Icon = tone === 'success' ? CheckCircle2 : AlertCircle;
  return <div className={`notice notice-${tone}`} role="status"><Icon size={17} /> <span>{children}</span></div>;
}

export function Loading({ label = 'Loading your workspace' }) {
  return <div className="loading-state"><LoaderCircle className="spin" size={23} /><span>{label}</span></div>;
}

export function EmptyState({ title, body, action }) {
  return <div className="empty-state"><div className="empty-mark" aria-hidden="true"><Search size={20} strokeWidth={2} /></div><h3>{title}</h3><p>{body}</p>{action}</div>;
}

export function Field({ label, className = '', ...props }) {
  const listId = useId();
  const { suggestions: providedSuggestions, ...inputProps } = props;
  const suggestions = providedSuggestions || suggestionsForField(label, inputProps);
  return <label className={`field ${className}`}><span>{label}</span><input {...inputProps} list={suggestions.length ? listId : props.list} />{suggestions.length > 0 && <datalist id={listId}>{suggestions.map(value => <option key={value} value={value} />)}</datalist>}</label>;
}

export function SelectField({ label, children, className = '', ...props }) {
  return <label className={`field ${className}`}><span>{label}</span><select {...props}>{children}</select></label>;
}

export function TextAreaField({ label, className = '', ...props }) {
  const labelId = useId();
  const { suggestions: providedSuggestions, id, ...textareaProps } = props;
  const suggestions = providedSuggestions || suggestionsForField(label, textareaProps);
  const appendSuggestion = event => {
    const value = event.target.value;
    if (!value) return;
    const current = String(textareaProps.value || '').trimEnd();
    const alreadyAdded = current.split(/[\n,]/).some(item => item.trim().toLowerCase() === value.toLowerCase());
    if (!alreadyAdded) textareaProps.onChange?.({ target: { value: `${current}${current ? '\n' : ''}${value}` } });
    event.target.value = '';
  };
  return <div className={`field ${className}`}><span id={labelId}>{label}</span><textarea {...textareaProps} id={id || labelId + '-input'} aria-labelledby={labelId} />{suggestions.length > 0 && <select className="field-suggestion-select" aria-label={`Add a ${label.toLowerCase()} suggestion`} defaultValue="" onChange={appendSuggestion}><option value="">Add a suggestion…</option>{suggestions.map(value => <option key={value} value={value}>{value}</option>)}</select>}</div>;
}

export function StatusPill({ children, tone = 'neutral' }) {
  const normalized = String(children || 'Applied').toLowerCase().replaceAll(' ', '-');
  return <span className={`status-pill status-${tone === 'neutral' ? normalized : tone}`}>{children}</span>;
}

export function Button({ children, variant = 'primary', className = '', ...props }) {
  return <button className={`button button-${variant} ${className}`} {...props}>{children}</button>;
}
