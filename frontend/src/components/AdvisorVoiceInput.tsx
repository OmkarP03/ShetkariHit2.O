import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/i18n';
import { recordingSupported, recordVoice, transcribeOnDevice, type AdvisorSpeechLanguage } from '@/services/advisorVoice';

type Phase = 'idle' | 'permission' | 'recording' | 'loading' | 'transcribing';

function voiceError(code: string) {
  if (['not-allowed', 'NotAllowedError', 'SecurityError'].includes(code)) return 'advisorVoice.permission';
  if (['audio-capture', 'NotFoundError', 'NotReadableError'].includes(code)) return 'advisorVoice.device';
  if (code === 'no-speech') return 'advisorVoice.noSpeech';
  if (code === 'unreliable-transcript') return 'advisorVoice.unreliable';
  if (code === 'audio-length') return 'advisorVoice.length';
  if (code === 'audio-format') return 'advisorVoice.format';
  return 'advisorVoice.localError';
}

export default function AdvisorVoiceInput({ disabled, onTranscript }: {
  disabled: boolean; onTranscript: (text: string) => void;
}) {
  const { t } = useI18n();
  const [language, setLanguage] = useState<AdvisorSpeechLanguage>('mr');
  const [phase, setPhase] = useState<Phase>('idle');
  const [notice, setNotice] = useState('');
  const job = useRef<AbortController>();
  const finish = useRef<() => void>();

  useEffect(() => () => job.current?.abort(), []);

  useEffect(() => {
    if (!disabled) return;
    job.current?.abort();
    job.current = undefined;
    finish.current = undefined;
    setPhase('idle');
  }, [disabled]);

  async function onDevice(file?: File) {
    if (phase !== 'idle' || disabled || job.current) return;
    if (!file && !recordingSupported()) { setNotice('advisorVoice.micUnsupported'); return; }
    const request = new AbortController();
    job.current = request;
    setNotice('');
    setPhase(file ? 'loading' : 'permission');
    try {
      const audio = file ?? await recordVoice(request.signal, (stop) => { finish.current = stop; setPhase('recording'); });
      request.signal.throwIfAborted();
      setPhase('loading');
      const text = await transcribeOnDevice(audio, language, request.signal, () => setPhase('transcribing'));
      if (!request.signal.aborted) onTranscript(text);
    } catch (error) {
      if (!request.signal.aborted) {
        const code = error instanceof DOMException ? error.name : error instanceof Error ? error.message : 'local-failed';
        setNotice(voiceError(code));
      }
    } finally {
      if (job.current === request) {
        job.current = undefined;
        finish.current = undefined;
        if (!request.signal.aborted) setPhase('idle');
      }
    }
  }

  const active = phase !== 'idle';
  return <div className="min-w-0 space-y-2">
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <label className="flex items-center gap-2 text-sm">
        <span>{t('advisorVoice.language')}</span>
        <select className="field !h-10 !w-auto" value={language} disabled={disabled || active}
          onChange={(event) => setLanguage(event.target.value === 'en' ? 'en' : 'mr')}>
          <option value="mr">मराठी</option>
          <option value="en">English</option>
        </select>
      </label>
      <button type="button" className="detail-link"
        disabled={disabled || (active && phase !== 'recording')} onClick={() => {
          if (phase === 'recording') finish.current?.();
          else void onDevice();
        }}>{t(phase === 'recording' ? 'advisorVoice.finish' : 'askPage.voice')}</button>
      <label className={`detail-link relative focus-within:outline focus-within:outline-2 ${disabled || active ? 'opacity-60' : 'cursor-pointer'}`}>
        {t('advisorVoice.audioFile')}
        <input className="sr-only" type="file" accept="audio/*,.webm,.mp4,.m4a,.opus" disabled={disabled || active} onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void onDevice(file);
        }} />
      </label>
      {active && <button type="button" className="detail-link" onClick={() => {
        job.current?.abort(); job.current = undefined; finish.current = undefined; setPhase('idle');
      }}>{t('common.cancel')}</button>}
    </div>
    {active && <p className="text-sm text-ink-muted" role="status">{t(`advisorVoice.status.${phase}`)}</p>}
    {notice && <p className="text-sm text-danger" role="alert">{t(notice)}</p>}
    <p className="text-sm text-ink-muted">{t(language === 'mr' ? 'advisorVoice.marathiHint' : 'advisorVoice.localHint')}</p>
  </div>;
}
