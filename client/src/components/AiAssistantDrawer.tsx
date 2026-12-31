import { useEffect, useRef, useState } from 'react';
import {
  MessageSquare,
  X,
  Send,
  Mic,
  MicOff,
  Volume2,
  Maximize2,
  Minimize2,
  Plus,
  AlertTriangle,
  CheckCircle2,
  MapPin,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { apiFetch } from '../api/client';
import { LANGUAGES } from '../i18n/translations';
import { useAuth } from '../context/AuthContext';
import type { FuelStation } from '../types/models';
import { AvailabilityDot } from './StatusTags';

interface PendingAction {
  type: 'create_support_ticket' | 'create_emergency_request';
  label: string;
  payload: Record<string, unknown>;
}

interface ChatItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  stations?: FuelStation[];
  sources?: string[];
  pendingAction?: PendingAction | null;
  actionConfirmed?: boolean;
}

const SUGGESTED_PROMPTS = [
  'Find the nearest EV charging station',
  'How far can my vehicle travel with remaining fuel?',
  'Show CNG stations open 24 hours',
  'My EV battery is at 5%. What should I do?',
  'Summarize my monthly fuel expenses',
  'Which petrol station near Bengaluru is cheaper?',
];

export function AiAssistantDrawer({ portal = 'user' }: { portal?: string }) {
  const { t, i18n } = useTranslation();
  const { activeVehicleId, user } = useAuth();
  const navigate = useNavigate();

  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [messages, setMessages] = useState<ChatItem[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Hello. Ask me to locate compatible stations, estimate remaining range, compare verified fuel prices, check expenses, or handle a low-fuel emergency. Voice and 8 Indian languages are supported.',
      sources: ['FUELMAP Tool Engine'],
    },
  ]);

  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, open]);

  if (!user) return null;

  const sendMessage = async (text: string) => {
    const clean = text.trim();
    if (!clean || busy) return;
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', content: clean }]);
    setInput('');
    setBusy(true);
    try {
      const res = await apiFetch<{
        conversationId: string;
        reply: string;
        stations: FuelStation[];
        sources: string[];
        pendingAction: PendingAction | null;
      }>('/api/ai/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: clean,
          conversationId,
          vehicleId: activeVehicleId || undefined,
          lat: user.defaultLat ?? 12.9716,
          lng: user.defaultLng ?? 77.5946,
          language: i18n.language,
          portal,
        }),
      });
      setConversationId(res.conversationId);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: res.reply,
          stations: res.stations,
          sources: res.sources,
          pendingAction: res.pendingAction,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          content: err instanceof Error ? err.message : 'Unable to reach assistant service.',
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const confirmAction = async (msgId: string, action: PendingAction) => {
    try {
      if (action.type === 'create_support_ticket') {
        const res = await apiFetch<{ ticketNumber: string }>('/api/crm/tickets/submit', {
          method: 'POST',
          body: JSON.stringify(action.payload),
        });
        setMessages((prev) => [
          ...prev.map((m) => (m.id === msgId ? { ...m, actionConfirmed: true } : m)),
          {
            id: `ok-${Date.now()}`,
            role: 'assistant',
            content: `Support ticket **${res.ticketNumber}** created. Our CRM team will review it.`,
          },
        ]);
      } else {
        const res = await apiFetch<{ id: string; notice: string }>('/api/emergency/requests', {
          method: 'POST',
          body: JSON.stringify({ ...action.payload, locationShared: true }),
        });
        setMessages((prev) => [
          ...prev.map((m) => (m.id === msgId ? { ...m, actionConfirmed: true } : m)),
          {
            id: `em-${Date.now()}`,
            role: 'assistant',
            content: `Assistance request **${res.id.slice(0, 8)}** logged. ${res.notice}`,
          },
        ]);
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { id: `err-${Date.now()}`, role: 'assistant', content: err instanceof Error ? err.message : 'Action failed' },
      ]);
    }
  };

  const toggleVoiceInput = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        onerror: () => void;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        onerror: () => void;
        start: () => void;
        stop: () => void;
      };
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      setMessages((prev) => [
        ...prev,
        {
          id: `v-${Date.now()}`,
          role: 'assistant',
          content: 'Voice input is not supported in this browser. Please type your question below.',
        },
      ]);
      return;
    }
    const langObj = LANGUAGES.find((l) => l.code === i18n.language) || LANGUAGES[0];
    const rec = new SR();
    rec.lang = langObj.speech;
    rec.interimResults = false;
    rec.onresult = (e) => {
      const transcript = e.results?.[0]?.[0]?.transcript;
      if (transcript) setInput(transcript);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const speakText = (text: string) => {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const cleaned = text.replace(/\*\*/g, '').replace(/_/g, '').replace(/`/g, '');
    const utter = new SpeechSynthesisUtterance(cleaned);
    const langObj = LANGUAGES.find((l) => l.code === i18n.language) || LANGUAGES[0];
    utter.lang = langObj.speech;
    window.speechSynthesis.speak(utter);
  };

  const clearChat = () => {
    setConversationId(undefined);
    setMessages([messages[0]]);
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="no-print fixed bottom-20 right-4 z-40 inline-flex items-center gap-2 rounded-md border border-navy-800 bg-navy-900 px-3.5 py-2.5 text-sm font-medium text-white shadow-lg transition-colors hover:bg-navy-800 md:bottom-5 md:right-5 dark:border-signal dark:bg-signal dark:text-white dark:hover:bg-signal-hover"
        aria-label={t('common.aiTitle')}
      >
        <MessageSquare className="h-4 w-4" />
        <span>{t('common.aiTitle')}</span>
      </button>
    );
  }

  return (
    <div
      className={`no-print fixed z-50 flex flex-col border border-line-strong bg-surface-panel shadow-2xl ${
        expanded
          ? 'inset-3 rounded-md md:inset-6'
          : 'bottom-16 right-2 left-2 h-[540px] max-h-[82vh] rounded-md md:left-auto md:bottom-5 md:right-5 md:w-[410px]'
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-line bg-navy-900 px-3.5 py-2.5 text-white rounded-t-md">
        <div className="flex items-center gap-2 min-w-0">
          <MessageSquare className="h-4 w-4 text-signal shrink-0" />
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold">{t('common.aiTitle')}</div>
            <div className="text-[10px] uppercase tracking-wider text-slate-300">
              Grounded tool engine · {portal}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <select
            aria-label="Assistant Language"
            value={i18n.language}
            onChange={(e) => {
              i18n.changeLanguage(e.target.value);
              localStorage.setItem('fm_lang', e.target.value);
            }}
            className="rounded border border-navy-700 bg-navy-800 px-1.5 py-1 text-[11px] text-white focus:outline-none"
          >
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.native}
              </option>
            ))}
          </select>
          <button onClick={clearChat} className="rounded p-1 hover:bg-navy-800" title={t('common.clearChat')}>
            <Plus className="h-4 w-4" />
          </button>
          <button onClick={() => setExpanded((e) => !e)} className="rounded p-1 hover:bg-navy-800" title="Expand">
            {expanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
          <button onClick={() => setOpen(false)} className="rounded p-1 hover:bg-navy-800" title="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 bg-surface-canvas/60">
        {messages.map((m) => (
          <div key={m.id} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
            <div
              className={`max-w-[92%] rounded-md border px-3 py-2 text-sm leading-relaxed whitespace-pre-line ${
                m.role === 'user'
                  ? 'border-navy-900 bg-navy-900 text-white dark:border-signal dark:bg-signal'
                  : 'border-line bg-surface-panel text-ink'
              }`}
            >
              {m.content.replace(/\*\*/g, '')}

              {m.stations && m.stations.length > 0 && (
                <div className="mt-2.5 space-y-1.5 border-t border-line pt-2">
                  {m.stations.slice(0, 3).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        navigate(`/map?station=${s.id}`);
                      }}
                      className="flex w-full items-start justify-between gap-2 rounded border border-line bg-surface-subtle/60 p-2 text-left text-xs hover:border-navy-700"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-ink">{s.name}</div>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-ink-muted">
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3 w-3" />
                            {s.roadDistanceKm ? `${s.roadDistanceKm} km` : s.city}
                          </span>
                          <AvailabilityDot status={s.availabilityStatus} />
                        </div>
                      </div>
                      <span className="font-mono text-[10px] uppercase text-navy-700 dark:text-signal shrink-0">
                        Map
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {m.pendingAction && (
                <div className="mt-2.5 rounded border border-amber-500/40 bg-amber-500/10 p-2">
                  {m.actionConfirmed ? (
                    <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Confirmed and logged.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                        <AlertTriangle className="h-3.5 w-3.5" /> User confirmation required
                      </div>
                      <button
                        type="button"
                        onClick={() => confirmAction(m.id, m.pendingAction!)}
                        className="fm-btn-primary w-full py-1.5 text-xs"
                      >
                        {m.pendingAction.label}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {m.role === 'assistant' && m.sources && m.sources.length > 0 && (
                <div className="mt-2 flex items-center justify-between gap-2 border-t border-line pt-1.5 text-[10px] text-ink-faint">
                  <span className="truncate font-mono">Source: {m.sources.join(' · ')}</span>
                  <button
                    type="button"
                    onClick={() => speakText(m.content)}
                    className="inline-flex items-center gap-1 hover:text-ink shrink-0"
                    title={t('common.listen')}
                  >
                    <Volume2 className="h-3 w-3" />
                  </button>
                </div>
              )}
            </div>
          </div>
        ))}
        {busy && <div className="text-xs font-mono text-ink-faint px-1">Running station &amp; vehicle tools...</div>}
        <div ref={endRef} />
      </div>

      {/* Suggested prompts */}
      <div className="flex gap-1.5 overflow-x-auto border-t border-line bg-surface-panel px-2.5 py-2">
        {SUGGESTED_PROMPTS.slice(0, 4).map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => sendMessage(p)}
            className="whitespace-nowrap rounded-sm border border-line bg-surface-subtle px-2 py-1 text-[11px] text-ink-muted hover:border-navy-700 hover:text-ink"
          >
            {p}
          </button>
        ))}
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage(input);
        }}
        className="flex items-center gap-2 border-t border-line bg-surface-panel p-2.5 rounded-b-md"
      >
        <button
          type="button"
          onClick={toggleVoiceInput}
          className={`rounded-md border p-2 transition-colors ${
            listening
              ? 'border-red-600 bg-red-600 text-white'
              : 'border-line bg-surface-subtle text-ink-muted hover:text-ink'
          }`}
          title={listening ? t('common.stopVoice') : t('common.speak')}
        >
          {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={t('common.aiPlaceholder')}
          className="fm-input flex-1 py-2"
        />
        <button type="submit" disabled={busy || !input.trim()} className="fm-btn-primary px-3 py-2" aria-label="Send">
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
