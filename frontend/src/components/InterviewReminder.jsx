import { useCallback, useEffect, useRef, useState } from 'react';
import { BellRing, CalendarDays, Clock3, PhoneCall, Square, Volume2, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';

const DISMISSED_KEY = 'theadal.reminder24h.dismissed';
const SNOOZED_KEY = 'theadal.reminder24h.snoozed';
const POLL_MS = 60_000;
const SNOOZE_MS = 60 * 60 * 1000;

const FEMALE_VOICE_HINTS = [
  /neerja/i,
  /heera/i,
  /veena/i,
  /lekha/i,
  /swara/i,
  /aria/i,
  /jenny/i,
  /sonia/i,
  /libby/i,
  /zira/i,
  /samantha/i,
  /victoria/i,
  /karen/i,
  /moira/i,
  /tessa/i,
  /hazel/i,
  /susan/i,
  /natasha/i,
  /ava/i,
  /emma/i,
  /olivia/i,
  /google uk english female/i,
  /google us english/i,
  /female|woman/i,
];

const MALE_VOICE_EXCLUSIONS = /\b(male|david|mark|rishi|prabhat|george|daniel|james|alex|fred|thomas|oliver|ryan|guy|eric|christopher|andrew|brian|richard|william|pablo|ravi|arjun|steffan|roger)\b/i;

function readMap(storageKey) {
  try {
    const raw = localStorage.getItem(storageKey);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeMap(storageKey, value) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(value));
  } catch {
    /* Ignore storage quota errors. */
  }
}

function reminderSlotKey(item) {
  return `${item.id}:${item.starts_at}`;
}

function selectFemaleVoice(voices) {
  if (!voices?.length) return null;
  const english = voices.filter(v => /^en\b/i.test(v.lang));
  const pool = english.length ? english : voices;
  const nonMale = pool.filter(v => !MALE_VOICE_EXCLUSIONS.test(v.name));

  // First prefer Indian English female voices, then other known female voices
  const indianFemale = nonMale.find(
    v => /en[-_]in/i.test(v.lang) && FEMALE_VOICE_HINTS.some(pattern => pattern.test(v.name)),
  );
  if (indianFemale) return indianFemale;

  for (const pattern of FEMALE_VOICE_HINTS) {
    const match = nonMale.find(v => pattern.test(v.name));
    if (match) return match;
  }

  return nonMale[0] || pool[0] || null;
}

function playGentleChime() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const notes = [523.25, 659.25];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.2);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.2);
      gain.gain.exponentialRampToValueAtTime(0.09, now + idx * 0.2 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.2 + 0.52);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.2);
      osc.stop(now + idx * 0.2 + 0.56);
    });
    window.setTimeout(() => {
      try { ctx.close(); } catch { /* Already closed. */ }
    }, 1100);
  } catch {
    /* Audio playback optional if blocked. */
  }
}

function buildLocalMessage(item, firstName) {
  const start = new Date(item.starts_at);
  const diffMs = Math.max(0, start.getTime() - Date.now());
  const hours = Math.floor(diffMs / 3_600_000);
  const mins = Math.max(1, Math.floor((diffMs % 3_600_000) / 60_000));
  const countdown = hours >= 1
    ? `${hours} hour${hours === 1 ? '' : 's'}${mins > 0 ? ` and ${mins} minute${mins === 1 ? '' : 's'}` : ''}`
    : `${mins} minute${mins === 1 ? '' : 's'}`;
  const whenStr = start.toLocaleString(undefined, {
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  return `Hello ${firstName || 'there'}, this is your Theadal interview reminder. You have ${item.title} with ${item.company_name || 'your employer'} in ${countdown}, on ${whenStr}, via ${(item.mode_display || item.mode || 'video').toLowerCase()}. Take a moment to review your notes, and best of luck!`;
}

export default function InterviewReminder() {
  const { user } = useAuth();
  const [active, setActive] = useState(null);
  const [speaking, setSpeaking] = useState(false);
  const [voiceName, setVoiceName] = useState('');
  const [browserNotifState, setBrowserNotifState] = useState(() => (
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  ));
  const autoSpokenKeysRef = useRef(new Set());
  const voicesRef = useRef([]);
  const hasShownNotifRef = useRef(new Set());

  const loadVoices = useCallback(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
    const list = window.speechSynthesis.getVoices() || [];
    voicesRef.current = list;
    const chosen = selectFemaleVoice(list);
    if (chosen) setVoiceName(chosen.name);
    return list;
  }, []);

  const stopVoice = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch { /* Ignore cancel errors. */ }
    }
    setSpeaking(false);
  }, []);

  const speakReminder = useCallback((item, withChime = true) => {
    if (!item || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    stopVoice();
    if (withChime) playGentleChime();

    const text = item.spoken_message || buildLocalMessage(item, user?.first_name);
    const delay = withChime ? 420 : 0;

    window.setTimeout(() => {
      try {
        const utterance = new SpeechSynthesisUtterance(text);
        const voices = voicesRef.current.length ? voicesRef.current : loadVoices();
        const femaleVoice = selectFemaleVoice(voices);
        if (femaleVoice) {
          utterance.voice = femaleVoice;
          utterance.lang = femaleVoice.lang;
          setVoiceName(femaleVoice.name);
        } else {
          utterance.lang = 'en-IN';
        }
        utterance.rate = 0.96;
        utterance.pitch = 1.08;
        utterance.volume = 1;
        utterance.onstart = () => setSpeaking(true);
        utterance.onend = () => setSpeaking(false);
        utterance.onerror = () => setSpeaking(false);
        setSpeaking(true);
        window.speechSynthesis.speak(utterance);
      } catch {
        setSpeaking(false);
      }
    }, delay);
  }, [loadVoices, stopVoice, user?.first_name]);

  const checkReminders = useCallback(async () => {
    if (user?.account_type !== 'job_seeker') return;
    try {
      const { data } = await api.get('/interviews/reminders/');
      if (!data?.enabled) return;
      const list = data.reminders || [];
      const dismissed = readMap(DISMISSED_KEY);
      const snoozed = readMap(SNOOZED_KEY);
      const now = Date.now();

      const due = list.find(item => {
        const key = reminderSlotKey(item);
        if (dismissed[key]) return false;
        if (snoozed[key] && Number(snoozed[key]) > now) return false;
        return true;
      });

      if (!due) return;

      setActive(current => (current?.isPreview ? current : due));

      const key = reminderSlotKey(due);
      if ('Notification' in window && Notification.permission === 'granted' && !hasShownNotifRef.current.has(key)) {
        hasShownNotifRef.current.add(key);
        try {
          new Notification(`Interview in ${due.countdown_label}`, {
            body: `${due.title} · ${due.company_name}`,
          });
        } catch { /* Notification API blocked in some contexts. */ }
      }

      if (!autoSpokenKeysRef.current.has(key)) {
        autoSpokenKeysRef.current.add(key);
        speakReminder(due, true);
      }
    } catch {
      /* Silently retry on the next poll cycle. */
    }
  }, [speakReminder, user?.account_type]);

  useEffect(() => {
    loadVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
    }
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
      }
      stopVoice();
    };
  }, [loadVoices, stopVoice]);

  useEffect(() => {
    checkReminders();
    const interval = window.setInterval(checkReminders, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') checkReminders();
    };
    const onInterviewsUpdated = () => checkReminders();
    const onTestReminder = (event) => {
      const provided = event.detail;
      const previewStart = provided?.starts_at || new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      const previewItem = {
        id: provided?.id || 'preview',
        title: provided?.title || 'Technical Interview — Sample Role',
        company_name: provided?.company_name || 'Kaveri Systems',
        starts_at: previewStart,
        mode: provided?.mode || 'video',
        mode_display: provided?.mode_display || 'Video',
        location: provided?.location || '',
        countdown_label: '24 hours (preview)',
        spoken_message: provided?.starts_at
          ? buildLocalMessage(provided, user?.first_name)
          : `Hello ${user?.first_name || 'there'}, this is a preview of your 24-hour Theadal interview reminder. Your upcoming interview with Kaveri Systems is tomorrow at this time. Review your notes, stay confident, and best of luck!`,
        isPreview: true,
      };
      setActive(previewItem);
      speakReminder(previewItem, true);
    };

    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('theadal:interviews-updated', onInterviewsUpdated);
    window.addEventListener('theadal:test-interview-reminder', onTestReminder);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('theadal:interviews-updated', onInterviewsUpdated);
      window.removeEventListener('theadal:test-interview-reminder', onTestReminder);
    };
  }, [checkReminders, speakReminder, user?.first_name]);

  const dismiss = () => {
    stopVoice();
    if (active && !active.isPreview) {
      const dismissed = readMap(DISMISSED_KEY);
      dismissed[reminderSlotKey(active)] = Date.now();
      writeMap(DISMISSED_KEY, dismissed);
    }
    setActive(null);
  };

  const snooze = () => {
    stopVoice();
    if (active && !active.isPreview) {
      const snoozed = readMap(SNOOZED_KEY);
      snoozed[reminderSlotKey(active)] = Date.now() + SNOOZE_MS;
      writeMap(SNOOZED_KEY, snoozed);
    }
    setActive(null);
  };

  const enableBrowserAlerts = async () => {
    if (!('Notification' in window)) return;
    try {
      const result = await Notification.requestPermission();
      setBrowserNotifState(result);
    } catch {
      /* Ignore permission prompt errors. */
    }
  };

  if (!active) return null;

  const formattedWhen = new Date(active.starts_at).toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

  return <aside className="interview-reminder-dock" role="alertdialog" aria-label="24-hour interview reminder">
    <section className="interview-reminder-card">
      <header className="interview-reminder-header">
        <span className={`interview-reminder-badge ${speaking ? 'is-speaking' : ''}`} aria-hidden="true">
          <PhoneCall size={18} />
        </span>
        <div>
          <small>{active.isPreview ? 'VOICE REMINDER PREVIEW' : '24-HOUR INTERVIEW REMINDER'}</small>
          <strong>{active.title}</strong>
        </div>
        <button type="button" className="interview-reminder-close" aria-label="Dismiss reminder" onClick={dismiss}>
          <X size={16} />
        </button>
      </header>

      <div className="interview-reminder-meta">
        <span><Clock3 size={14} /> In {active.countdown_label} · {formattedWhen}</span>
        <span><CalendarDays size={14} /> {active.company_name} · {active.mode_display || active.mode}</span>
      </div>

      <div className={`interview-reminder-voice ${speaking ? 'is-speaking' : ''}`}>
        <div className="reminder-wave-bars" aria-hidden="true">
          <i /><i /><i /><i /><i /><i /><i /><i />
        </div>
        <span>
          <Volume2 size={14} />
          {speaking ? 'Playing female voice reminder…' : `Female voice ready${voiceName ? ` · ${voiceName}` : ''}`}
        </span>
      </div>

      <div className="interview-reminder-actions">
        {speaking ? (
          <button type="button" className="button button-outline button-small" onClick={stopVoice}>
            <Square size={13} /> Stop voice
          </button>
        ) : (
          <button type="button" className="button button-gold button-small" onClick={() => speakReminder(active, true)}>
            <Volume2 size={14} /> Play voice
          </button>
        )}
        {!active.isPreview && (
          <button type="button" className="button button-outline button-small" onClick={snooze}>
            Snooze 1h
          </button>
        )}
        <Link className="button button-outline button-small" to="/interviews" onClick={stopVoice}>
          Calendar
        </Link>
      </div>

      {browserNotifState === 'default' && (
        <button type="button" className="interview-reminder-perm" onClick={enableBrowserAlerts}>
          <BellRing size={13} /> Enable desktop alert notifications
        </button>
      )}
    </section>
  </aside>;
}
