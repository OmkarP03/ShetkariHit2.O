import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { FunctionsHttpError } from '@supabase/supabase-js';
import Icon from '@/components/WorkspaceIcon';
import AdvisorVoiceInput from '@/components/AdvisorVoiceInput';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/i18n';
import { answerPrice, type AdvisorAnswer } from '@/services/priceAdvisor';
import { supabase } from '@/services/supabase';
import { speak } from '@/services/voice';

type Category = 'price' | 'other';
type Turn = { question: string; category: Category; answer: AdvisorAnswer };
type Chat = { id: string; turns: Turn[] };
const QUESTION_LIMIT = 1200;

function savedChats(key: string): Chat[] {
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(stored) ? stored.filter((chat) => typeof chat?.id === 'string' && Array.isArray(chat.turns)) : [];
  } catch {
    return [];
  }
}

async function generalAnswer(question: string, history: Turn[], language: string, district?: string | null) {
  const { data, error } = await supabase.functions.invoke('farm-advisor', { body: {
    question, language, district,
    history: history.filter((turn) => turn.category === 'other').slice(-3).flatMap(({ question, answer }) =>
      [{ role: 'user', text: question }, { role: 'model', text: answer.text }]),
  } });
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const response = error.context as Response;
      const payload = await response.json().catch(() => undefined);
      if (response.status === 404 || payload?.code === 'setup') throw new Error('farmAdvisor.setup');
      if (response.status === 429 || payload?.code === 'busy') throw new Error('farmAdvisor.limit');
      if (response.status === 401) throw new Error('farmAdvisor.signIn');
    }
    throw new Error('farmAdvisor.error');
  }
  if (typeof data?.text !== 'string' || !data.text.trim()) throw new Error('farmAdvisor.error');
  const answer: AdvisorAnswer = { text: data.text, source: 'gemini' };
  return { answer, remaining: typeof data.remaining === 'number' ? data.remaining : null };
}

export default function AdvisorScreen() {
  const { user, profile } = useAuth();
  const workspace = user?.id ?? 'guest';
  return <AdvisorSession key={workspace} storageKey={`shetkarihit.advisor.${workspace}`}
    signedIn={Boolean(user)} district={profile?.district} />;
}

function AdvisorSession({ storageKey, signedIn, district }: { storageKey: string; signedIn: boolean; district?: string | null }) {
  const { lang, t } = useI18n();
  const [chats, setChats] = useState(() => savedChats(storageKey));
  const [chatId, setChatId] = useState(() => chats[0]?.id ?? '');
  const [category, setCategory] = useState<Category>('price');
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState('');
  const [notice, setNotice] = useState('');
  const [remaining, setRemaining] = useState<number | null>(null);
  const conversation = useRef<HTMLDivElement>(null);
  const turns = chats.find((chat) => chat.id === chatId)?.turns ?? [];
  const blocked = Boolean(pending) || (category === 'other' && !signedIn);

  useEffect(() => {
    if (conversation.current) conversation.current.scrollTop = conversation.current.scrollHeight;
  }, [chats, chatId, pending]);

  function openChat(id: string) {
    setChatId(id);
    setDraft('');
    setNotice('');
  }

  async function send(value: string) {
    const question = value.trim().slice(0, QUESTION_LIMIT);
    if (blocked || !question) return;
    setNotice('');
    setDraft('');
    setPending(question);
    try {
      const previous = [...turns].reverse().find((turn) => turn.category === 'price')?.answer.context;
      const result = category === 'price'
        ? { answer: await answerPrice(question, lang, district, previous), remaining: null }
        : await generalAnswer(question, turns, lang, district);
      if (category === 'other') setRemaining(result.remaining);
      const id = chatId || crypto.randomUUID();
      const updated: Chat = { id, turns: [...turns, { question, category, answer: result.answer }].slice(-50) };
      const next = [updated, ...chats.filter((chat) => chat.id !== id)].slice(0, 15);
      setChatId(id);
      setChats(next);
      try { localStorage.setItem(storageKey, JSON.stringify(next)); }
      catch { setNotice('farmAdvisor.storageError'); }
    } catch (error) {
      const message = error instanceof Error && error.message.startsWith('farmAdvisor.') ? error.message : 'farmAdvisor.error';
      setNotice(message);
      setDraft(question);
    } finally {
      setPending('');
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send(draft);
  }

  return <div className="page-shell">
    <header className="workspace-title">
      <div><h1>{t('farmAdvisor.title')}</h1><p>{t('farmAdvisor.intro')}</p></div>
      <Link className="detail-link" to="/advisory">{t('askPage.advisories')}<Icon name="arrow" /></Link>
    </header>
    <section className="white-card">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-hairline pb-4">
        <label className="min-w-0 max-w-full text-sm font-semibold">
          <span>{t('farmAdvisor.history')}</span>
          <select className="field mt-1" value={chatId} disabled={Boolean(pending)}
            onChange={(event) => openChat(event.target.value)}>
            <option value="">{t('farmAdvisor.newChat')}</option>
            {chats.map((chat) => <option key={chat.id} value={chat.id}>
              {chat.turns[0]?.question.slice(0, 65) || t('farmAdvisor.title')}
            </option>)}
          </select>
        </label>
        <button className="detail-link" type="button" disabled={Boolean(pending)} onClick={() => openChat('')}>
          {t('farmAdvisor.newChat')}
        </button>
      </div>
      <div className="my-4 max-h-[52vh] space-y-4 overflow-y-auto" ref={conversation} aria-live="polite">
        {!turns.length && !pending && <p className="empty-panel">{t('farmAdvisor.example')}</p>}
        {turns.map(({ question, answer }, index) => <article className="space-y-2" key={index}>
          <p className="ml-auto max-w-[90%] whitespace-pre-wrap break-words rounded-card bg-leaf-soft px-4 py-3 text-ink">{question}</p>
          <div className="mr-auto max-w-[96%] rounded-card border border-hairline bg-raised px-4 py-3">
            <p className="whitespace-pre-wrap break-words">{answer.text}</p>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              <span className="text-ink-muted">{t(answer.source === 'gemini' ? 'farmAdvisor.aiSource' : 'farmAdvisor.priceSource')}</span>
              <button type="button" className="detail-link" onClick={() => {
                const onError = () => setNotice('advisorVoice.playback');
                if (!speak(answer.text, /[\u0900-\u097f]/.test(answer.text) ? 'mr' : 'en', onError)) onError();
              }}>{t('common.listen')}</button>
              {answer.links?.filter(({ to }) => /^\/(market|prices)(\/|\?|$)/.test(to)).map(({ label, to }) =>
                <Link key={to} to={to} className="detail-link">{label}<Icon name="arrow" /></Link>)}
            </div>
          </div>
        </article>)}
        {pending && <div role="status">
          <p className="rounded-card bg-leaf-soft p-3">{pending}</p>
          <p className="mt-2 text-sm">{t('common.loading')}</p>
        </div>}
      </div>
      <form onSubmit={submit} className="space-y-3 border-t border-hairline pt-4">
        <div className="field-grid">
          <label><span>{t('farmAdvisor.category')}</span>
            <select value={category} disabled={Boolean(pending)} onChange={(event) => {
              setCategory(event.target.value as Category); setNotice('');
            }}>
              <option value="price">{t('farmAdvisor.price')}</option>
              <option value="other">{t('farmAdvisor.other')}</option>
            </select>
          </label>
        </div>
        {category === 'other' && <p className="text-sm text-ink-muted">{signedIn ? t('farmAdvisor.generalNote')
          : <Link className="detail-link" to="/login" state={{ from: '/advisor' }}>{t('farmAdvisor.signIn')}</Link>}</p>}
        <label className="block text-sm font-semibold"><span>{t('askPage.question')}</span>
          <textarea className="field mt-1 min-h-24 py-2" rows={3} required value={draft} maxLength={QUESTION_LIMIT}
            disabled={blocked} onChange={(event) => setDraft(event.target.value)} />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <button className="hero-action" type="submit" disabled={blocked || !draft.trim()}>{t('farmAdvisor.send')}<Icon name="arrow" /></button>
          {category === 'other' && remaining !== null && <span className="text-sm text-ink-muted">{t('farmAdvisor.remaining', { count: remaining })}</span>}
        </div>
        <AdvisorVoiceInput key={`${chatId}:${category}:${lang}`} disabled={blocked}
          onTranscript={(text) => setDraft(text.slice(0, QUESTION_LIMIT))} />
        {notice && <p role="alert" className="text-sm text-danger">{t(notice)}</p>}
      </form>
    </section>
  </div>;
}
