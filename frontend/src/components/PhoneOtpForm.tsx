import { useEffect, useId, useState, type FormEvent } from 'react';
import type { AuthError } from '@supabase/supabase-js';
import { useI18n } from '@/i18n';
import { supabase } from '@/services/supabase';
import { toE164 } from '@/services/validation';

const OTP_LENGTH = 6;
const RESEND_DELAY_MS = 60_000;

function asciiDigits(value: string) {
  return value.replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - '०'.charCodeAt(0)));
}

function phoneNumber(value: string) {
  const match = /^(?:\+?91)?([6-9]\d{9})$/.exec(asciiDigits(value).replace(/[\s()-]/g, ''));
  return match ? toE164(match[1]) : null;
}

function errorMessage(error: AuthError, phase: 'send' | 'verify') {
  const code = error.code;
  if (error.status === 429 || code === 'over_sms_send_rate_limit' || code === 'over_request_rate_limit') return 'phoneOtp.rate';
  if (code === 'phone_provider_disabled' || code === 'otp_disabled' || code === 'provider_disabled') return 'phoneOtp.disabled';
  if (code === 'phone_exists' || code === 'identity_already_exists' || code === 'user_already_exists') return 'phoneOtp.inUse';
  if (code === 'session_expired' || code === 'session_not_found' || code === 'reauthentication_needed') return 'phoneOtp.session';
  if (code === 'otp_expired' || (phase === 'verify' && code === 'invalid_credentials')) return 'phoneOtp.badCode';
  if (code === 'sms_send_failed') return 'phoneOtp.smsFailed';
  return phase === 'send' ? 'phoneOtp.sendFailed' : 'phoneOtp.verifyFailed';
}

export default function PhoneOtpForm({ mode, initialNumber = '' }: {
  mode: 'signIn' | 'link'; initialNumber?: string;
}) {
  const { t } = useI18n();
  const phoneId = useId();
  const [input, setInput] = useState(initialNumber);
  const [destination, setDestination] = useState<string>();
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [verified, setVerified] = useState(false);
  const [resendAt, setResendAt] = useState(0);
  const linking = mode === 'link';

  useEffect(() => {
    if (!resendAt) return;
    const timer = window.setTimeout(() => setResendAt(0), Math.max(0, resendAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [resendAt]);

  async function sendCode() {
    if (busy) return;
    const phone = destination ?? phoneNumber(input);
    if (!phone) { setError('phoneOtp.invalidPhone'); return; }
    setBusy(true);
    setError(undefined);
    try {
      const { error: failure } = linking
        ? destination
          ? await supabase.auth.resend({ type: 'phone_change', phone })
          : await supabase.auth.updateUser({ phone })
        : await supabase.auth.signInWithOtp({ phone, options: { channel: 'sms', shouldCreateUser: false } });
      if (failure) { setError(errorMessage(failure, 'send')); return; }
      setDestination(phone);
      setOtp('');
      setResendAt(Date.now() + RESEND_DELAY_MS);
    } catch {
      setError('phoneOtp.sendFailed');
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!destination) { await sendCode(); return; }
    if (!/^\d{6}$/.test(otp)) { setError('phoneOtp.invalidCode'); return; }
    setBusy(true);
    setError(undefined);
    try {
      const { data, error: failure } = await supabase.auth.verifyOtp({
        phone: destination, token: otp, type: linking ? 'phone_change' : 'sms',
      });
      if (failure) setError(errorMessage(failure, 'verify'));
      else if (linking && data.user?.phone_confirmed_at && phoneNumber(data.user.phone ?? '') === destination) setVerified(true);
      else if (!linking && data.session) setVerified(true);
      else setError('phoneOtp.verifyFailed');
    } catch {
      setError('phoneOtp.verifyFailed');
    } finally {
      setBusy(false);
    }
  }

  if (verified) return <p className="text-sm text-leaf" role="status">{t(linking ? 'phoneOtp.linked' : 'phoneOtp.signedIn')}</p>;

  return <form className="space-y-4" onSubmit={submit}>
    {!destination ? <>
      <p className="text-sm text-ink-muted">{t(linking ? 'phoneOtp.linkHint' : 'phoneOtp.loginHint')}</p>
      <label className="block" htmlFor={phoneId}>
        <span className="mb-1.5 block text-body text-ink-muted">{t('phoneOtp.number')}</span>
        <input id={phoneId} className="field" type="tel" inputMode="tel" autoComplete="tel" required
          placeholder="+91" value={input} disabled={busy} onChange={(event) => setInput(event.target.value)} />
      </label>
    </> : <>
      <p className="text-sm text-ink-muted" role="status">{t('phoneOtp.sentTo', { phone: destination })}</p>
      <label className="block">
        <span className="mb-1.5 block text-body text-ink-muted">{t('phoneOtp.code')}</span>
        <input className="field" inputMode="numeric" autoComplete="one-time-code" maxLength={OTP_LENGTH} required
          value={otp} disabled={busy} onChange={(event) => setOtp(asciiDigits(event.target.value).replace(/\D/g, ''))} />
      </label>
    </>}
    {error && <p className="rounded-card border border-danger/40 bg-danger/10 p-3 text-sm text-danger" role="alert">{t(error)}</p>}
    <button type="submit" className="btn-primary" disabled={busy || Boolean(destination && otp.length !== OTP_LENGTH)}>
      {t(busy ? 'common.loading' : destination ? 'phoneOtp.verify' : 'phoneOtp.send')}
    </button>
    {destination && <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
      <button type="button" className="detail-link" disabled={busy} onClick={() => {
        setDestination(undefined); setOtp(''); setError(undefined);
      }}>{t('phoneOtp.changeNumber')}</button>
      <button type="button" className="detail-link disabled:opacity-60" disabled={busy || Boolean(resendAt)}
        onClick={() => void sendCode()}>{t(resendAt ? 'phoneOtp.resendWait' : 'phoneOtp.resend')}</button>
    </div>}
  </form>;
}
