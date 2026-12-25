import { useState } from 'react';
import { ArrowRight, Maximize2, X } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import theadalLogo from '../assets/theadal-logo.png';
import { useAuth } from '../context/AuthContext';
import { api, errorMessage } from '../services/api';
import LanguageSelect from './LanguageSelect';
import { findLanguage, saveLanguage, savedLanguage, searchHint } from '../utils/languages';

const assistantSuggestions = [
  'Find jobs that match my skills',
  'Show foreign jobs in Germany',
  'Find government exam opportunities',
  'Help me prepare for an interview',
];

export default function AssistantLauncher({ to = '/assistant' }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [messages, setMessages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [language, setLanguage] = useState(savedLanguage);
  const chooseLanguage = id => { setLanguage(id); saveLanguage(id); };
  const navigate = useNavigate();

  const expand = (message = prompt) => {
    saveLanguage(language);
    setOpen(false);
    navigate(to, to === '/assistant' && message.trim() ? { state: { assistantPrompt: message.trim() } } : undefined);
  };

  const submit = async (event) => {
    event.preventDefault();
    const question = prompt.trim();
    if (!question || busy) return;
    const history = messages.slice(-6).map(({ from, text }) => ({ from, text }));
    setPrompt('');
    setMessages(items => [...items, { id: `user-${Date.now()}`, from: 'user', text: question }]);
    setBusy(true);
    try {
      const { data } = await api.post('/assistant/chat/', { message: question, history, language, search_hint: searchHint(question) });
      setMessages(items => [...items, { id: `assistant-${Date.now()}`, from: 'assistant', text: data.reply, jobs: data.jobs || [] }]);
    } catch (error) {
      const fallbackJobs = error?.response?.data?.jobs || [];
      setMessages(items => [...items, { id: `assistant-${Date.now()}`, from: 'assistant', text: errorMessage(error), jobs: fallbackJobs }]);
    } finally {
      setBusy(false);
    }
  };

  const jobLinkFor = (job) => {
    const base = user?.account_type === 'job_seeker' ? '/jobs' : '/explore';
    return `${base}/${job.category || 'private'}?search=${encodeURIComponent(job.title)}`;
  };

  return <div className="assistant-launcher">
    {open && <section className="assistant-popup" role="dialog" aria-label="AI Career Assistant">
      <header className="assistant-popup-header">
        <div><img className="assistant-popup-wordmark" src={theadalLogo} alt="Theadal.IN" /><strong>AI Career Assistant</strong></div>
        <button type="button" aria-label="Expand assistant" title="Expand assistant" onClick={() => expand()}><Maximize2 size={17} /></button>
        <button type="button" aria-label="Close assistant" title="Close" onClick={() => setOpen(false)}><X size={18} /></button>
      </header>
      <div className="assistant-popup-language"><LanguageSelect value={language} onChange={chooseLanguage} /></div>
      <div className="assistant-popup-body">
        {!messages.length && <>
          <p className="assistant-popup-greeting">Hi! I can help you find roles and see how they fit your skills.</p>
          <button type="button" className="assistant-popup-suggestion" onClick={() => setPrompt(findLanguage(language).prompts[0])}>{findLanguage(language).prompts[0]} <ArrowRight size={15} /></button>
        </>}
        {messages.map(message => <article className={`assistant-popup-message assistant-popup-message-${message.from}`} key={message.id}>
          <p>{message.text}</p>
          {message.jobs?.length > 0 && <div className="assistant-popup-job-results">{message.jobs.map(job => <Link key={job.id} to={jobLinkFor(job)}><strong>{job.title}</strong><span>{job.company_name || job.company || 'Company'} · {[job.city, job.country].filter(Boolean).join(', ')}</span></Link>)}</div>}
        </article>)}
        {busy && <div className="assistant-popup-working">Thinking…</div>}
      </div>
      <form className="assistant-popup-form" onSubmit={submit}>
        <input aria-label="Ask the career assistant" placeholder="Ask about jobs or skills…" list="assistant-popup-suggestions" value={prompt} onChange={event => setPrompt(event.target.value)} />
        <datalist id="assistant-popup-suggestions">{assistantSuggestions.map(value => <option key={value} value={value} />)}</datalist>
        <button type="submit" aria-label="Send message" disabled={!prompt.trim() || busy}><ArrowRight size={17} /></button>
      </form>
      <button type="button" className="assistant-popup-expand" onClick={() => expand()}>Expand assistant <Maximize2 size={14} /></button>
    </section>}
    <button type="button" className="assistant-fab" aria-expanded={open} onClick={() => { if (!open) setLanguage(savedLanguage()); setOpen(value => !value); }}>{open ? 'Close assistant' : 'AI Assistant'}</button>
  </div>;
}
