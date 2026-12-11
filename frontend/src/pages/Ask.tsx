import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '@/i18n';
import { useFarm } from '@/context/FarmContext';
import { fetchToday } from '@/services/advisories';
import { listen, sttSupported, type ListenHandle } from '@/services/voice';
import type { ResolvedAdvisory } from '@/types/advisory';
import Icon from '@/components/WorkspaceIcon';

const topics = [
  { id: 'prices', pattern: /price|market|mandi|भाव|बाजार/i, to: '/market', label: 'workspace.market' },
  { id: 'weather', pattern: /weather|rain|wind|हवामान|पाऊस|वारा/i, to: '/weather', label: 'workspace.weather' },
  { id: 'schemes', pattern: /scheme|benefit|योजना|अनुदान/i, to: '/schemes', label: 'nav.schemes' },
  { id: 'advisory', pattern: /advice|advisory|task|today|irrigat|pest|सल्|आज|पाणी|कीड/i, to: '/advisory', label: 'askPage.advisories' },
] as const;

export default function Ask() {
  const { t, lang } = useI18n();
  const { plots, selected, select } = useFarm();
  const [text, setText] = useState('');
  const [question, setQuestion] = useState('');
  const [topic, setTopic] = useState<(typeof topics)[number]>();
  const [response, setResponse] = useState<{ rows?: ResolvedAdvisory[] }>();
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState(false);
  const handle = useRef<ListenHandle | null>(null);

  const plotNames = useMemo(() => new Map(plots.map(({ plot, crop }) => [
    plot.id, { plotName: plot.plot_name, cropName: crop?.crop_name ?? '' },
  ])), [plots]);

  useEffect(() => () => handle.current?.stop(), []);
  useEffect(() => {
    if (topic?.id !== 'advisory') return;
    let active = true;
    setResponse(undefined);
    fetchToday(lang, plotNames, selected).then((rows) => {
      if (active) setResponse({ rows });
    }).catch(() => {
      if (active) setResponse({});
    });
    return () => { active = false; };
  }, [topic, question, lang, selected, plotNames]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const value = text.trim();
    if (!value) return;
    setQuestion(value);
    setTopic(topics.find((item) => item.pattern.test(value)));
  }

  function toggleVoice() {
    if (listening) { handle.current?.stop(); return; }
    setVoiceError(false);
    if (!sttSupported()) { setVoiceError(true); return; }
    setListening(true);
    handle.current = listen(lang, {
      onInterim: setText,
      onResult: setText,
      onError: () => { setListening(false); setVoiceError(true); },
      onEnd: () => setListening(false),
    });
  }

  return (
    <div className="page-shell">
      <header className="workspace-title">
        <div><h1>{t('nav.ask')}</h1><p>{t('askPage.subtitle')}</p></div>
        <Link className="detail-link" to="/advisor">{t('farmAdvisor.title')}<Icon name="arrow" /></Link>
      </header>
      <section className="white-card">
        <form className="space-y-4" onSubmit={submit}>
          <div className="field-grid">
            <label><span>{t('workspace.field')}</span><select value={selected ?? ''} onChange={(event) => select(event.target.value || null)}>
              <option value="">{t('askPage.allFields')}</option>
              {plots.map(({ plot }) => <option key={plot.id} value={plot.id}>{plot.plot_name}</option>)}
            </select></label>
            <label><span>{t('askPage.question')}</span>
              <input className="field" required value={text} maxLength={300} onChange={(event) => setText(event.target.value)} />
            </label>
          </div>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="btn-secondary w-auto px-4" aria-pressed={listening} onClick={toggleVoice}>
              {t(listening ? 'askPage.stop' : 'askPage.voice')}
            </button>
            <button type="submit" className="btn-primary w-auto px-4">{t('nav.ask')}</button>
          </div>
          {voiceError && <p role="alert" className="text-danger">{t('askPage.voiceError')}</p>}
        </form>
      </section>
      {question && <section className="white-card mt-4" aria-live="polite">
        <h2 className="font-bold">{question}</h2>
        {!topic && <p className="mt-2 text-ink-muted">{t('askPage.unknown')}</p>}
        {topic?.id === 'advisory' && (
          !response ? <p className="mt-2">{t('common.loading')}</p>
            : !response.rows ? <p className="mt-2 text-danger">{t('common.errorGeneric')}</p>
            : response.rows.length ? <ul className="mt-3 space-y-4">{response.rows.map((row) => (
              <li key={row.id}>
                <Link className="detail-link" to={`/advisory/${row.id}`}>{row.title}<Icon name="arrow" /></Link>
                <p className="text-sm text-ink-muted">{row.plotName ? `${row.plotName} · ` : ''}{row.recommendedAction || row.message}</p>
              </li>
            ))}</ul> : <p className="mt-2 text-ink-muted">{t('askPage.noAdvisories')}</p>
        )}
        {topic && <Link className="detail-link mt-3" to={topic.to}>{t(topic.label)}<Icon name="arrow" /></Link>}
      </section>}
      <div className="mt-4 flex flex-wrap gap-x-5">
        {topics.map((item) => <Link className="detail-link" key={item.id} to={item.to}>{t(item.label)}<Icon name="arrow" /></Link>)}
      </div>
    </div>
  );
}
