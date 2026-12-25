import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { api, errorMessage } from '../services/api';

const RecruiterAgentContext = createContext(null);

const VOICE_PREFS_KEY = 'theadal.recruiter.voicePrefs.v1';

const DEFAULT_VOICE_PREFS = {
  lang: 'en-IN', // 'en-IN' (English + Tanglish), 'ta-IN' (Tamil), 'en-US'
  autoSend: true,
  handsFree: false,
  readAloud: true,
  hdVoice: false, // true = Gemini TTS audio, false = instant browser voice
};

function loadVoicePrefs() {
  try {
    const raw = localStorage.getItem(VOICE_PREFS_KEY);
    return raw ? { ...DEFAULT_VOICE_PREFS, ...JSON.parse(raw) } : DEFAULT_VOICE_PREFS;
  } catch {
    return DEFAULT_VOICE_PREFS;
  }
}

function selectPreferredVoice(voices, lang) {
  if (!voices?.length) return null;
  if (lang === 'ta-IN') {
    const tamil = voices.find(v => /^ta[-_]/i.test(v.lang)) || voices.find(v => /tamil/i.test(v.name));
    if (tamil) return tamil;
  }
  const indianEn = voices.filter(v => /en[-_]in/i.test(v.lang));
  const preferredHints = [/neerja/i, /heera/i, /veena/i, /aria/i, /jenny/i, /sonia/i, /zira/i, /samantha/i, /google.*english/i];
  for (const hint of preferredHints) {
    const hit = indianEn.find(v => hint.test(v.name));
    if (hit) return hit;
  }
  if (indianEn.length) return indianEn[0];
  const anyEn = voices.filter(v => /^en\b/i.test(v.lang));
  for (const hint of preferredHints) {
    const hit = anyEn.find(v => hint.test(v.name));
    if (hit) return hit;
  }
  return anyEn[0] || voices[0] || null;
}

function voiceErrorText(code) {
  if (code === 'not-allowed' || code === 'permission-denied') {
    return 'Microphone access is blocked. Allow Microphone permission in your browser address bar and try again.';
  }
  if (code === 'service-not-allowed') {
    return 'Speech recognition is blocked in this browser. Try Google Chrome or Microsoft Edge.';
  }
  if (code === 'audio-capture') {
    return 'No microphone detected. Check your Windows Sound input settings.';
  }
  if (code === 'no-speech') {
    return 'No speech detected. Tap the mic and speak clearly.';
  }
  if (code === 'network') {
    return 'Could not reach browser speech recognition. Check your internet connection or try Chrome / Edge.';
  }
  if (code === 'aborted') return '';
  return `Voice input issue (${code || 'unknown'}). You can also type your request.`;
}

function buildFilterQueryString(params = {}) {
  const sp = new URLSearchParams();
  Object.entries(params || {}).forEach(([key, value]) => {
    if (value === null || value === undefined || value === '' || key === 'job_label') return;
    sp.set(key, String(value));
  });
  return sp.toString();
}

export function RecruiterAgentProvider({ children }) {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [open, setOpen] = useState(false);
  const [aiStatus, setAiStatus] = useState(null);
  const [insights, setInsights] = useState(null);
  const [messages, setMessages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [voiceError, setVoiceError] = useState('');
  const [audioLevel, setAudioLevel] = useState(0);
  const [voicePrefs, setVoicePrefs] = useState(loadVoicePrefs);
  const [screeningState, setScreeningState] = useState({ open: false, loading: false, error: '', data: null });
  const [activeAgentFilter, setActiveAgentFilter] = useState(null);
  const [actionBusyId, setActionBusyId] = useState(null);

  const recognitionRef = useRef(null);
  const audioStreamRef = useRef(null);
  const audioCtxRef = useRef(null);
  const rafRef = useRef(null);
  const htmlAudioRef = useRef(null);
  const voicesRef = useRef([]);
  const messagesRef = useRef(messages);
  const voicePrefsRef = useRef(voicePrefs);
  const busyRef = useRef(busy);
  const finalTranscriptRef = useRef('');
  const startVoiceRef = useRef(null);

  useEffect(() => { messagesRef.current = messages; }, [messages]);
  useEffect(() => { voicePrefsRef.current = voicePrefs; }, [voicePrefs]);
  useEffect(() => { busyRef.current = busy; }, [busy]);

  // Seed initial welcome greeting when recruiter info arrives
  useEffect(() => {
    if (!user || messages.length > 0) return;
    setMessages([{
      id: 'welcome',
      from: 'assistant',
      text: `Hi ${user.first_name || 'there'}! I’m your Theadal Recruiter AI Agent. Speak or type in English, Tanglish, or Tamil — I can filter vacancies, rank applicants, compare profiles, run AI screening briefs, and prepare shortlist actions.`,
      follow_up_suggestions: [
        'Show active vacancies with no applicants yet',
        'Rank top applicants by match score',
        'Give me a hiring pipeline summary',
      ],
    }]);
  }, [user, messages.length]);

  const updateVoicePrefs = useCallback((patch) => {
    setVoicePrefs(current => {
      const next = { ...current, ...patch };
      try { localStorage.setItem(VOICE_PREFS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }, []);

  const loadVoices = useCallback(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
    const list = window.speechSynthesis.getVoices() || [];
    voicesRef.current = list;
    return list;
  }, []);

  useEffect(() => {
    loadVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
    }
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
      }
    };
  }, [loadVoices]);

  const refreshStatusAndInsights = useCallback(async () => {
    if (user?.account_type !== 'employer') return;
    try {
      const { data } = await api.get('/employer/ai-agent/status/');
      setAiStatus(data);
      if (data?.insights) setInsights(data.insights);
    } catch {
      /* Retry silently later */
    }
  }, [user?.account_type]);

  const refreshInsights = useCallback(async () => {
    if (user?.account_type !== 'employer') return;
    try {
      const { data } = await api.get('/employer/ai-agent/insights/');
      setInsights(data);
    } catch {
      /* Ignore transient error */
    }
  }, [user?.account_type]);

  useEffect(() => {
    refreshStatusAndInsights();
    const onDataUpdated = () => refreshInsights();
    window.addEventListener('theadal:employer-data-updated', onDataUpdated);
    return () => window.removeEventListener('theadal:employer-data-updated', onDataUpdated);
  }, [refreshStatusAndInsights, refreshInsights]);

  const stopAudioMeter = useCallback(() => {
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      try { audioCtxRef.current.close(); } catch { /* ignore */ }
      audioCtxRef.current = null;
    }
    if (audioStreamRef.current) {
      audioStreamRef.current.getTracks().forEach(track => track.stop());
      audioStreamRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const startAudioMeter = useCallback((stream) => {
    stopAudioMeter();
    audioStreamRef.current = stream;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) sum += data[i];
        const avg = sum / (data.length * 255);
        setAudioLevel(Math.min(1, avg * 2.2));
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      /* Audio meter optional */
    }
  }, [stopAudioMeter]);

  const stopSpeaking = useCallback(() => {
    if (htmlAudioRef.current) {
      try {
        htmlAudioRef.current.pause();
        htmlAudioRef.current.currentTime = 0;
      } catch { /* ignore */ }
      htmlAudioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
    }
    setSpeaking(false);
  }, []);

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try { recognitionRef.current.stop(); } catch { /* ignore */ }
      recognitionRef.current = null;
    }
    stopAudioMeter();
    setListening(false);
  }, [stopAudioMeter]);

  const speakBrowser = useCallback((text, langHint, onDone) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) {
      onDone?.();
      return;
    }
    try {
      const utter = new SpeechSynthesisUtterance(text);
      const targetLang = langHint === 'ta' ? 'ta-IN' : voicePrefsRef.current.lang || 'en-IN';
      const voices = voicesRef.current.length ? voicesRef.current : loadVoices();
      const chosen = selectPreferredVoice(voices, targetLang);
      if (chosen) {
        utter.voice = chosen;
        utter.lang = chosen.lang;
      } else {
        utter.lang = targetLang;
      }
      utter.rate = 1.0;
      utter.pitch = 1.04;
      utter.onstart = () => setSpeaking(true);
      utter.onend = () => { setSpeaking(false); onDone?.(); };
      utter.onerror = () => { setSpeaking(false); onDone?.(); };
      setSpeaking(true);
      window.speechSynthesis.speak(utter);
    } catch {
      setSpeaking(false);
      onDone?.();
    }
  }, [loadVoices]);

  const speakText = useCallback(async (text, langHint = 'en', force = false) => {
    const cleaned = String(text || '').trim();
    if (!cleaned) return;
    if (!force && !voicePrefsRef.current.readAloud) return;
    stopSpeaking();

    const afterSpeak = () => {
      if (voicePrefsRef.current.handsFree && !force) {
        window.setTimeout(() => {
          if (!busyRef.current && startVoiceRef.current) {
            startVoiceRef.current({ openDrawer: true });
          }
        }, 450);
      }
    };

    if (voicePrefsRef.current.hdVoice) {
      try {
        setSpeaking(true);
        const { data } = await api.post('/employer/ai-agent/tts/', { text: cleaned, voice_name: 'Kore' });
        if (data?.audio_base64) {
          const audio = new Audio(`data:${data.mime_type || 'audio/wav'};base64,${data.audio_base64}`);
          htmlAudioRef.current = audio;
          audio.onended = () => { htmlAudioRef.current = null; setSpeaking(false); afterSpeak(); };
          audio.onerror = () => { htmlAudioRef.current = null; setSpeaking(false); speakBrowser(cleaned, langHint, afterSpeak); };
          await audio.play();
          return;
        }
      } catch {
        // Gracefully fall back to instant browser speech synthesis
      }
    }
    speakBrowser(cleaned, langHint, afterSpeak);
  }, [speakBrowser, stopSpeaking]);

  const pageContext = useMemo(() => {
    const sp = new URLSearchParams(location.search);
    const params = {};
    sp.forEach((v, k) => { params[k] = v; });
    let screen = 'dashboard';
    if (location.pathname.startsWith('/employer/jobs')) screen = 'jobs';
    else if (location.pathname.startsWith('/employer/applications')) screen = 'applications';
    else if (location.pathname.startsWith('/employer/profile')) screen = 'profile';
    else if (location.pathname.startsWith('/employer/assistant')) screen = 'assistant';
    return { screen, pathname: location.pathname, current_filters: params };
  }, [location.pathname, location.search]);

  const applyFilters = useCallback((target, params = {}, options = { navigateIfDifferent: true }) => {
    const base = target === 'applications' ? '/employer/applications' : '/employer/jobs';
    const qs = buildFilterQueryString(params);
    const dest = qs ? `${base}?${qs}` : base;
    if (options.navigateIfDifferent || location.pathname === base) {
      navigate(dest);
    }
  }, [location.pathname, navigate]);

  const askAgent = useCallback(async (rawMessage, { autoApplyFilters = true, openDrawer = false, language } = {}) => {
    const question = String(rawMessage || '').trim();
    if (!question || busyRef.current) return null;
    if (openDrawer) setOpen(true);
    stopListening();
    stopSpeaking();
    setVoiceError('');
    setTranscript('');
    setBusy(true);

    const history = messagesRef.current
      .filter(m => m.id !== 'welcome')
      .slice(-8)
      .map(({ from, text }) => ({ from, text }));

    setMessages(items => [...items, { id: `user-${Date.now()}`, from: 'user', text: question }]);

    try {
      const apiLang = language || (voicePrefsRef.current.lang === 'ta-IN' ? 'ta' : undefined);
      const { data } = await api.post('/employer/ai-agent/chat/', {
        message: question,
        history,
        page_context: pageContext,
        language: apiLang,
      });
      const assistantMsg = {
        id: `assistant-${Date.now()}`,
        from: 'assistant',
        text: data.reply || 'Done.',
        spoken_reply: data.spoken_reply || data.reply || '',
        language: data.language || 'en',
        tool_trace: data.tool_trace || [],
        active_filters: data.active_filters || null,
        navigate_to: data.navigate_to || null,
        vacancies: data.vacancies || [],
        applicants: data.applicants || [],
        comparison: data.comparison || null,
        analytics: data.analytics || null,
        pending_action: data.pending_action || null,
        outreach_draft: data.outreach_draft || null,
        follow_up_suggestions: data.follow_up_suggestions || [],
        ai_powered: data.ai_powered,
        model: data.model,
      };
      setMessages(items => [...items, assistantMsg]);

      if (data.active_filters?.target) {
        setActiveAgentFilter(data.active_filters);
        const onAssistantPage = location.pathname.startsWith('/employer/assistant');
        if (autoApplyFilters && !onAssistantPage) {
          applyFilters(data.active_filters.target, data.active_filters.params, { navigateIfDifferent: true });
        }
      }

      if (data.spoken_reply || data.reply) {
        speakText(data.spoken_reply || data.reply, data.language || 'en');
      }
      return data;
    } catch (error) {
      const msg = errorMessage(error);
      setMessages(items => [...items, {
        id: `assistant-err-${Date.now()}`,
        from: 'assistant',
        text: msg,
        isError: true,
      }]);
      return null;
    } finally {
      setBusy(false);
    }
  }, [applyFilters, location.pathname, pageContext, speakText, stopListening, stopSpeaking]);

  const startVoice = useCallback(async ({ onResult, onFinal, openDrawer = false } = {}) => {
    if (listening) {
      stopListening();
      return;
    }
    if (openDrawer) setOpen(true);
    stopSpeaking();

    if (!window.isSecureContext) {
      setVoiceError('Voice assistant requires http://localhost:5174 or HTTPS.');
      return;
    }
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) {
      setVoiceError('Voice recognition is not supported in this browser. Try Google Chrome or Microsoft Edge.');
      return;
    }

    setVoiceError('');
    setTranscript('');
    finalTranscriptRef.current = '';

    if (navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        startAudioMeter(stream);
      } catch (err) {
        const code = err?.name;
        if (code === 'NotAllowedError' || code === 'PermissionDeniedError') {
          setVoiceError('Microphone permission denied. Allow mic access in browser and Windows Privacy settings.');
        } else if (code === 'NotFoundError' || code === 'DevicesNotFoundError') {
          setVoiceError('No microphone detected on this device.');
        } else {
          setVoiceError(`Could not access microphone (${code || 'error'}).`);
        }
        return;
      }
    }

    const launch = (lang, retried = false) => {
      const recognition = new Recognition();
      recognitionRef.current = recognition;
      recognition.lang = lang;
      recognition.interimResults = true;
      recognition.continuous = false;
      recognition.maxAlternatives = 1;
      let retryFallback = false;

      recognition.onresult = (event) => {
        let combined = '';
        for (let i = 0; i < event.results.length; i += 1) {
          combined += event.results[i][0].transcript;
        }
        const cleaned = combined.trim();
        finalTranscriptRef.current = cleaned;
        setTranscript(cleaned);
        onResult?.(cleaned);
      };
      recognition.onerror = (event) => {
        if (event.error === 'language-not-supported' && !retried) {
          retryFallback = true;
          return;
        }
        const errText = voiceErrorText(event.error);
        if (errText) setVoiceError(errText);
      };
      recognition.onend = () => {
        if (retryFallback) {
          launch('en-US', true);
          return;
        }
        recognitionRef.current = null;
        setListening(false);
        stopAudioMeter();
        const spoken = finalTranscriptRef.current.trim();
        finalTranscriptRef.current = '';
        if (spoken) {
          if (onFinal) {
            onFinal(spoken);
          } else if (voicePrefsRef.current.autoSend && !onResult) {
            askAgent(spoken, { openDrawer: openDrawer && !location.pathname.startsWith('/employer/assistant') });
          }
        }
      };

      try {
        setListening(true);
        recognition.start();
      } catch (err) {
        recognitionRef.current = null;
        setListening(false);
        stopAudioMeter();
        setVoiceError(`Voice input could not start (${err?.name || 'error'}).`);
      }
    };

    launch(voicePrefsRef.current.lang || 'en-IN', false);
  }, [askAgent, listening, location.pathname, startAudioMeter, stopListening, stopSpeaking]);

  useEffect(() => { startVoiceRef.current = startVoice; }, [startVoice]);

  // Clean up mic & speech on unmount
  useEffect(() => () => {
    stopListening();
    stopSpeaking();
  }, [stopListening, stopSpeaking]);

  const confirmPendingAction = useCallback(async (messageId, action) => {
    setActionBusyId(messageId);
    try {
      const { data } = await api.post('/employer/ai-agent/action/', action);
      setMessages(items => items.map(msg => (
        msg.id === messageId
          ? { ...msg, pending_action: { ...msg.pending_action, executed: true, result_message: data.message } }
          : msg
      )));
      window.dispatchEvent(new CustomEvent('theadal:employer-data-updated'));
      refreshInsights();
      if (data.message) speakText(data.message, 'en');
    } catch (error) {
      const errMsg = errorMessage(error);
      setMessages(items => items.map(msg => (
        msg.id === messageId
          ? { ...msg, pending_action: { ...msg.pending_action, error: errMsg } }
          : msg
      )));
    } finally {
      setActionBusyId(null);
    }
  }, [refreshInsights, speakText]);

  const cancelPendingAction = useCallback((messageId) => {
    setMessages(items => items.map(msg => (
      msg.id === messageId
        ? { ...msg, pending_action: { ...msg.pending_action, cancelled: true } }
        : msg
    )));
  }, []);

  const screenApplication = useCallback(async (applicationId, language = 'en') => {
    setScreeningState({ open: true, loading: true, error: '', data: null });
    try {
      const apiLang = language === 'auto'
        ? (voicePrefsRef.current.lang === 'ta-IN' ? 'ta' : 'en')
        : language;
      const { data } = await api.post(`/employer/ai-agent/screen/${applicationId}/`, { language: apiLang });
      setScreeningState({ open: true, loading: false, error: '', data });
      if (data?.brief?.spoken_brief && voicePrefsRef.current.readAloud) {
        speakText(data.brief.spoken_brief, apiLang);
      }
    } catch (error) {
      setScreeningState({ open: true, loading: false, error: errorMessage(error), data: null });
    }
  }, [speakText]);

  const closeScreeningModal = useCallback(() => {
    stopSpeaking();
    setScreeningState({ open: false, loading: false, error: '', data: null });
  }, [stopSpeaking]);

  const openWithPrompt = useCallback((prompt, autoSend = true) => {
    setOpen(true);
    if (prompt && autoSend) {
      askAgent(prompt, { openDrawer: true });
    } else if (prompt) {
      setTranscript(prompt);
    }
  }, [askAgent]);

  const clearChat = useCallback(() => {
    stopSpeaking();
    setMessages([{
      id: 'welcome',
      from: 'assistant',
      text: `Fresh session ready, ${user?.first_name || 'Recruiter'}. Ask me to filter vacancies, rank applicants, or inspect your hiring pipeline.`,
      follow_up_suggestions: [
        'Show active vacancies with no applicants yet',
        'Rank top applicants by match score',
        'Give me a hiring pipeline summary',
      ],
    }]);
  }, [stopSpeaking, user?.first_name]);

  const value = useMemo(() => ({
    open,
    setOpen,
    aiStatus,
    insights,
    messages,
    busy,
    listening,
    speaking,
    transcript,
    setTranscript,
    voiceError,
    setVoiceError,
    audioLevel,
    voicePrefs,
    updateVoicePrefs,
    activeAgentFilter,
    setActiveAgentFilter,
    actionBusyId,
    screeningState,
    askAgent,
    startVoice,
    stopListening,
    speakText,
    stopSpeaking,
    applyFilters,
    confirmPendingAction,
    cancelPendingAction,
    screenApplication,
    closeScreeningModal,
    openWithPrompt,
    clearChat,
    refreshInsights,
  }), [
    open, aiStatus, insights, messages, busy, listening, speaking, transcript,
    voiceError, audioLevel, voicePrefs, updateVoicePrefs, activeAgentFilter,
    actionBusyId, screeningState, askAgent, startVoice, stopListening,
    speakText, stopSpeaking, applyFilters, confirmPendingAction,
    cancelPendingAction, screenApplication, closeScreeningModal, openWithPrompt,
    clearChat, refreshInsights,
  ]);

  return <RecruiterAgentContext.Provider value={value}>{children}</RecruiterAgentContext.Provider>;
}

export function useRecruiterAgent() {
  return useContext(RecruiterAgentContext);
}
