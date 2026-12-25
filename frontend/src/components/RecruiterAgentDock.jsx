import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Maximize2,
  Mic,
  MicOff,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useRecruiterAgent } from '../context/RecruiterAgentContext';
import {
  AgentAnalyticsCard,
  AgentComparisonTable,
  AgentFilterAppliedBar,
  AgentOutreachCard,
  AgentPendingActionCard,
  AgentToolTrace,
  AgentVacancyCard,
  AgentApplicantCard,
  ScreeningBriefModal,
} from './RecruiterAgentCards';

const WAVE_BARS = [0.32, 0.54, 0.85, 0.62, 0.98, 0.72, 0.45, 0.88, 0.6, 0.35];

export function RecruiterMessageContent({ message, onFollowUp, compact = false }) {
  const agent = useRecruiterAgent();
  return (
    <article className={`ra-msg ra-msg-${message.from} ${message.isError ? 'ra-msg-error' : ''}`}>
      {message.from === 'assistant' && message.tool_trace?.length > 0 && (
        <AgentToolTrace tools={message.tool_trace} />
      )}
      <p className="ra-msg-text">{message.text}</p>

      {message.active_filters?.target && (
        <AgentFilterAppliedBar
          filter={message.active_filters}
          onApply={() => agent.applyFilters(message.active_filters.target, message.active_filters.params, { navigateIfDifferent: true })}
          onClear={() => {
            agent.setActiveAgentFilter(null);
            agent.applyFilters(message.active_filters.target, {}, { navigateIfDifferent: true });
          }}
        />
      )}

      {message.analytics && <AgentAnalyticsCard analytics={message.analytics} />}

      {message.vacancies?.length > 0 && (
        <div className="ra-results-grid">
          {message.vacancies.slice(0, compact ? 4 : 8).map(job => (
            <AgentVacancyCard
              key={job.id}
              job={job}
              onRank={j => agent.askAgent(`Rank top applicants for ${j.title}`, { openDrawer: true })}
            />
          ))}
        </div>
      )}

      {message.applicants?.length > 0 && (
        <div className="ra-results-grid">
          {message.applicants.slice(0, compact ? 4 : 8).map(app => (
            <AgentApplicantCard key={app.id} application={app} onScreen={id => agent.screenApplication(id)} />
          ))}
        </div>
      )}

      {message.comparison && (
        <AgentComparisonTable comparison={message.comparison} onScreen={id => agent.screenApplication(id)} />
      )}

      {message.pending_action && (
        <AgentPendingActionCard
          action={message.pending_action}
          busy={agent.actionBusyId === message.id}
          onConfirm={() => agent.confirmPendingAction(message.id, message.pending_action)}
          onCancel={() => agent.cancelPendingAction(message.id)}
        />
      )}

      {message.outreach_draft && <AgentOutreachCard draft={message.outreach_draft} />}

      {message.from === 'assistant' && message.spoken_reply && (
        <div className="ra-msg-footer">
          <button
            type="button"
            className="ra-speak-btn"
            onClick={() => (agent.speaking ? agent.stopSpeaking() : agent.speakText(message.spoken_reply, message.language || 'en', true))}
          >
            {agent.speaking ? <><Square size={10} /> Stop</> : <><Volume2 size={11} /> Speak</>}
          </button>
          {message.model && !message.ai_powered && (
            <span className="ra-model-badge">Local fallback</span>
          )}
        </div>
      )}

      {message.follow_up_suggestions?.length > 0 && onFollowUp && (
        <div className="ra-followups">
          {message.follow_up_suggestions.map(s => (
            <button key={s} type="button" onClick={() => onFollowUp(s)} disabled={agent.busy}>
              {s}
            </button>
          ))}
        </div>
      )}
    </article>
  );
}

export default function RecruiterAgentDock() {
  const agent = useRecruiterAgent();
  const location = useLocation();
  const navigate = useNavigate();
  const [input, setInput] = useState('');
  const [showPrefs, setShowPrefs] = useState(false);
  const bodyRef = useRef(null);

  const onFullAssistantPage = location.pathname.startsWith('/employer/assistant');

  useEffect(() => {
    if (agent?.open && bodyRef.current) {
      bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
    }
  }, [agent?.open, agent?.messages, agent?.busy]);

  if (!agent) return null;

  const submit = async (event) => {
    event?.preventDefault();
    const text = input.trim();
    if (!text || agent.busy) return;
    setInput('');
    await agent.askAgent(text);
  };

  const handleQuickMic = () => {
    agent.startVoice({ openDrawer: true });
  };

  const expand = () => {
    agent.setOpen(false);
    navigate('/employer/assistant');
  };

  return (
    <>
      <ScreeningBriefModal />
      {!onFullAssistantPage && (
        <div className="ra-dock" aria-label="Recruiter AI Voice Assistant">
          {agent.open && (
            <section className="ra-drawer" role="dialog" aria-label="Theadal Recruiter AI Agent">
              <header className="ra-drawer-header">
                <div className="ra-drawer-brand">
                  <div>
                    <strong>Recruiter AI Agent</strong>
                    <span className="ra-status-line">
                      <i className={agent.aiStatus?.configured ? 'is-online' : ''} />
                      {agent.aiStatus?.configured ? 'Online' : 'Local filter mode'}
                    </span>
                  </div>
                </div>
                <div className="ra-header-btns">
                  <button
                    type="button"
                    aria-label="Voice settings"
                    title="Voice & language settings"
                    onClick={() => setShowPrefs(v => !v)}
                    className={showPrefs ? 'is-active' : ''}
                  >
                    <SlidersHorizontal size={15} />
                  </button>
                  <button type="button" aria-label="Reset chat" title="New conversation" onClick={agent.clearChat}>
                    <RotateCcw size={15} />
                  </button>
                  <button type="button" aria-label="Expand AI workspace" title="Expand full view" onClick={expand}>
                    <Maximize2 size={15} />
                  </button>
                  <button type="button" aria-label="Close AI agent" title="Close" onClick={() => agent.setOpen(false)}>
                    <X size={17} />
                  </button>
                </div>
              </header>

              {showPrefs && (
                <div className="ra-prefs-bar">
                  <div className="ra-prefs-langs">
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
                  <div className="ra-prefs-toggles">
                    <label>
                      <input
                        type="checkbox"
                        checked={agent.voicePrefs.autoSend}
                        onChange={e => agent.updateVoicePrefs({ autoSend: e.target.checked })}
                      />
                      Auto-send voice
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={agent.voicePrefs.readAloud}
                        onChange={e => agent.updateVoicePrefs({ readAloud: e.target.checked })}
                      />
                      Speak replies
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={agent.voicePrefs.handsFree}
                        onChange={e => agent.updateVoicePrefs({ handsFree: e.target.checked })}
                      />
                      Hands-free loop
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={agent.voicePrefs.hdVoice}
                        onChange={e => agent.updateVoicePrefs({ hdVoice: e.target.checked })}
                      />
                      HD voice
                    </label>
                  </div>
                </div>
              )}

              {(agent.listening || agent.speaking || agent.voiceError) && (
                <div className={`ra-voice-banner ${agent.listening ? 'is-listening' : agent.speaking ? 'is-speaking' : 'is-error'}`}>
                  {agent.voiceError ? (
                    <>
                      <span>{agent.voiceError}</span>
                      <button type="button" onClick={() => agent.setVoiceError('')}><X size={13} /></button>
                    </>
                  ) : (
                    <>
                      <div className="ra-wave" aria-hidden="true">
                        {WAVE_BARS.map((base, idx) => {
                          const scale = agent.listening
                            ? Math.min(1, 0.25 + agent.audioLevel * 1.4 * base + base * 0.25)
                            : base * 0.7;
                          return <i key={idx} style={{ transform: `scaleY(${scale.toFixed(2)})` }} />;
                        })}
                      </div>
                      <span className="ra-voice-caption">
                        {agent.listening
                          ? (agent.transcript || 'Listening… speak English, Tanglish, or Tamil')
                          : 'Speaking response…'}
                      </span>
                      <button
                        type="button"
                        className="ra-voice-stop"
                        onClick={() => (agent.listening ? agent.stopListening() : agent.stopSpeaking())}
                      >
                        <Square size={11} /> Stop
                      </button>
                    </>
                  )}
                </div>
              )}

              <div className="ra-drawer-body" ref={bodyRef}>
                {agent.messages.map(msg => (
                  <RecruiterMessageContent
                    key={msg.id}
                    message={msg}
                    compact
                    onFollowUp={prompt => agent.askAgent(prompt)}
                  />
                ))}
                {agent.busy && (
                  <div className="ra-thinking">
                    <span /><span /><span />
                    <small>AI agent analyzing vacancies & candidates…</small>
                  </div>
                )}
              </div>

              <form className="ra-composer" onSubmit={submit}>
                <button
                  type="button"
                  className={`ra-mic-btn ${agent.listening ? 'is-live' : ''}`}
                  aria-label={agent.listening ? 'Stop listening' : 'Speak command'}
                  title={agent.listening ? 'Stop listening' : 'Speak filter command'}
                  onClick={() => agent.startVoice({ openDrawer: true })}
                >
                  {agent.listening ? <MicOff size={17} /> : <Mic size={17} />}
                </button>
                <input
                  value={input}
                  onChange={e => setInput(e.target.value)}
                  placeholder="Ask or filter… e.g. 'Chennai senior roles'"
                  aria-label="Ask the Recruiter AI Agent"
                />
                <button
                  type="button"
                  className="ra-mute-btn"
                  aria-label={agent.voicePrefs.readAloud ? 'Mute voice replies' : 'Enable voice replies'}
                  title={agent.voicePrefs.readAloud ? 'Voice replies ON' : 'Voice replies OFF'}
                  onClick={() => {
                    if (agent.speaking) agent.stopSpeaking();
                    agent.updateVoicePrefs({ readAloud: !agent.voicePrefs.readAloud });
                  }}
                >
                  {agent.voicePrefs.readAloud ? <Volume2 size={16} /> : <VolumeX size={16} />}
                </button>
                <button type="submit" className="ra-send-btn" disabled={!input.trim() || agent.busy} aria-label="Send">
                  <ArrowRight size={17} />
                </button>
              </form>
            </section>
          )}

          <div className="ra-fab-group">
            <button
              type="button"
              className={`ra-fab-mic ${agent.listening ? 'is-live' : ''}`}
              aria-label={agent.listening ? 'Stop voice assistant' : 'Speak to Recruiter AI'}
              title="Tap & speak to filter vacancies or applicants"
              onClick={handleQuickMic}
            >
              <Mic size={18} />
            </button>
            <button
              type="button"
              className="ra-fab"
              aria-expanded={agent.open}
              onClick={() => agent.setOpen(v => !v)}
            >
              <span>{agent.open ? 'Close AI' : 'AI Recruiter'}</span>
            </button>
          </div>
        </div>
      )}
    </>
  );
}
