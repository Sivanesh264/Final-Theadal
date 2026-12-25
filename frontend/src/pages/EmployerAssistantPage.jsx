import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import { useRecruiterAgent } from '../context/RecruiterAgentContext';
import { RecruiterMessageContent } from '../components/RecruiterAgentDock';
import { Button, Notice, PageHeading } from '../components/UI';

const STUDIO_BARS = [0.22, 0.36, 0.52, 0.3, 0.68, 0.48, 0.86, 0.6, 0.96, 0.72, 0.84, 0.54, 0.7, 0.42, 0.58, 0.34, 0.44, 0.24];

const VOICE_EXAMPLES = [
  'Show active vacancies with no applicants yet',
  'Rank top applicants by AI match score',
  'Chennai la irukura active vacancies kaattu',
  'React therinja applicants filter pannu',
  'Compare top 2 applicants side by side',
  'Give me a hiring pipeline overview',
  'Draft an interview invite for the top match',
];

export default function EmployerAssistantPage() {
  const agent = useRecruiterAgent();
  const [input, setInput] = useState('');
  const streamRef = useRef(null);

  useEffect(() => {
    if (streamRef.current) {
      streamRef.current.scrollTop = streamRef.current.scrollHeight;
    }
  }, [agent?.messages, agent?.busy]);

  if (!agent) return null;

  const submit = async (event) => {
    event?.preventDefault();
    const text = input.trim();
    if (!text || agent.busy) return;
    setInput('');
    await agent.askAgent(text, { autoApplyFilters: false });
  };

  return (
    <div className="ra-studio-page">
      <PageHeading
        eyebrow="AI · VOICE CO-PILOT"
        title="Recruiter AI Agent"
        description="Speak or type in English, Tanglish, or Tamil to filter vacancies, rank candidates, compare profiles, and take action."
        action={
          <div className="ra-studio-top-actions">
            <Link to="/employer/jobs" className="button button-outline">Vacancies</Link>
            <Link to="/employer/applications" className="button button-outline">Applicants <ArrowRight size={14} /></Link>
          </div>
        }
      />

      <Notice>{agent.voiceError}</Notice>

      <div className="ra-studio-grid">
        <aside className="ra-studio-aside">
          <section className="ra-voice-studio-card">
            <header className="ra-voice-studio-head">
              <h2><Mic size={16} /> Voice Assistant</h2>
              <span>{agent.voicePrefs.lang === 'ta-IN' ? 'TA · IN' : agent.voicePrefs.lang === 'en-US' ? 'EN · US' : 'EN / TANGLISH'}</span>
            </header>

            <button
              type="button"
              className={`ra-orb-mic ${agent.listening ? 'is-live' : agent.speaking ? 'is-speaking' : ''}`}
              aria-label={agent.listening ? 'Stop voice recognition' : 'Start voice recognition'}
              onClick={() => agent.startVoice({ openDrawer: false })}
            >
              {agent.listening ? <MicOff size={30} /> : <Mic size={30} />}
            </button>

            <div className={`ra-studio-meter ${agent.listening || agent.speaking ? 'is-live' : ''}`} aria-hidden="true">
              {STUDIO_BARS.map((height, idx) => {
                const dyn = agent.listening
                  ? Math.max(0.16, Math.min(1, 0.18 + agent.audioLevel * 1.6 * height))
                  : agent.speaking
                    ? Math.max(0.2, height * 0.78)
                    : height * 0.35;
                return (
                  <span
                    key={idx}
                    style={{
                      transform: `scaleY(${dyn.toFixed(3)})`,
                      animationDelay: `${(idx % 6) * 85}ms`,
                    }}
                  />
                );
              })}
            </div>

            <strong className="ra-studio-state">
              {agent.listening ? 'Listening… tap to stop' : agent.speaking ? 'Speaking AI reply…' : 'Tap orb to speak'}
            </strong>
            <p className="ra-studio-transcript">
              {agent.transcript || 'Try saying: "Chennai la irukura active vacancies kaattu" or "Rank top applicants"'}
            </p>

            {agent.speaking && (
              <Button type="button" variant="outline" className="button-small" onClick={agent.stopSpeaking}>
                <Square size={12} /> Stop speaking
              </Button>
            )}

            <div className="ra-studio-langs">
              {[
                { id: 'en-IN', label: 'EN / Tanglish' },
                { id: 'ta-IN', label: 'தமிழ்' },
                { id: 'en-US', label: 'EN-US' },
              ].map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  className={agent.voicePrefs.lang === opt.id ? 'is-active' : ''}
                  onClick={() => agent.updateVoicePrefs({ lang: opt.id })}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="ra-studio-options">
              <label>
                <input
                  type="checkbox"
                  checked={agent.voicePrefs.autoSend}
                  onChange={e => agent.updateVoicePrefs({ autoSend: e.target.checked })}
                />
                Auto-send after speaking
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={agent.voicePrefs.readAloud}
                  onChange={e => agent.updateVoicePrefs({ readAloud: e.target.checked })}
                />
                <Volume2 size={13} /> Speak replies aloud
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={agent.voicePrefs.handsFree}
                  onChange={e => agent.updateVoicePrefs({ handsFree: e.target.checked })}
                />
                Hands-free conversation loop
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={agent.voicePrefs.hdVoice}
                  onChange={e => agent.updateVoicePrefs({ hdVoice: e.target.checked })}
                />
                HD Voice
              </label>
            </div>
          </section>

          {agent.insights?.alerts?.length > 0 && (
            <section className="ra-studio-card">
              <h3>Live Hiring Alerts</h3>
              <div className="ra-alert-list">
                {agent.insights.alerts.map(alert => (
                  <button
                    key={alert.title}
                    type="button"
                    className={`ra-alert-item ra-alert-${alert.tone}`}
                    onClick={() => agent.askAgent(alert.prompt, { autoApplyFilters: false })}
                    disabled={agent.busy}
                  >
                    <strong>{alert.title}</strong>
                    <span>Ask AI <ArrowRight size={12} /></span>
                  </button>
                ))}
              </div>
            </section>
          )}

          <section className="ra-studio-card">
            <h3>Try Voice / Chat Commands</h3>
            <div className="ra-prompt-list">
              {VOICE_EXAMPLES.map(prompt => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => agent.askAgent(prompt, { autoApplyFilters: false })}
                  disabled={agent.busy}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </section>
        </aside>

        <section className="ra-studio-chat">
          <header className="ra-studio-chat-head">
            <div>
              <h2>Hiring Co-Pilot Workspace</h2>
              <span className="ra-status-line ra-status-dark">
                <i className={agent.aiStatus?.configured ? 'is-online' : ''} />
                {agent.aiStatus?.configured
                  ? 'Connected · 8 live tools enabled'
                  : 'Local smart filter mode'}
              </span>
            </div>
            <Button type="button" variant="outline" className="button-small" onClick={agent.clearChat}>
              <RotateCcw size={13} /> New session
            </Button>
          </header>

          <div className="ra-studio-stream" ref={streamRef}>
            {agent.messages.map(msg => (
              <RecruiterMessageContent
                key={msg.id}
                message={msg}
                onFollowUp={prompt => agent.askAgent(prompt, { autoApplyFilters: false })}
              />
            ))}
            {agent.busy && (
              <div className="ra-thinking">
                <span /><span /><span />
                <small>AI agent querying company vacancies & candidates…</small>
              </div>
            )}
          </div>

          <form className="ra-studio-composer" onSubmit={submit}>
            <button
              type="button"
              className={`ra-mic-btn ${agent.listening ? 'is-live' : ''}`}
              aria-label={agent.listening ? 'Stop listening' : 'Start voice input'}
              onClick={() => agent.startVoice({ openDrawer: false })}
            >
              {agent.listening ? <MicOff size={18} /> : <Mic size={18} />}
            </button>
            <input
              value={input}
              onChange={e => setInput(e.target.value)}
              placeholder="Ask in English, Tanglish, or Tamil… e.g. 'Shortlisted React candidates show pannu'"
            />
            <Button type="submit" disabled={!input.trim() || agent.busy}>
              Send <Send size={14} />
            </Button>
          </form>
        </section>
      </div>
    </div>
  );
}
