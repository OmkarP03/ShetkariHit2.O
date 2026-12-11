import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '@/i18n';
import { supabase } from '@/services/supabase';
import PasswordField from '@/components/PasswordField';
import GoogleButton from '@/components/GoogleButton';
import PhoneOtpForm from '@/components/PhoneOtpForm';
import { friendlyAuthError } from '@/services/validation';

export default function Login() {
  const { t } = useI18n();
  const [method, setMethod] = useState<'email' | 'phone'>('email');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (err) { setError(friendlyAuthError(err.message)); return; }
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col px-5 pt-12">
      <h1 className="text-display">{t('auth.loginTitle')}</h1>

      <div className="mt-6">
        <GoogleButton onError={setError} />
      </div>

      <div className="my-6 flex items-center gap-3">
        <span className="h-px flex-1 bg-hairline" />
        <span className="text-body text-ink-faint">{t('phoneOtp.or')}</span>
        <span className="h-px flex-1 bg-hairline" />
      </div>

      <div className="forecast-modes !mt-0 mb-4" role="group" aria-label={t('phoneOtp.method')}>
        {(['email', 'phone'] as const).map((option) => <button key={option} type="button"
          aria-pressed={method === option} disabled={busy} onClick={() => { setMethod(option); setError(null); }}>
          {t(option === 'email' ? 'auth.email' : 'phoneOtp.title')}
        </button>)}
      </div>
      {error && (
        <p role="alert" className="mb-4 rounded-card border border-danger/40 bg-danger/10 p-3 text-body text-danger">
          {error}
        </p>
      )}
      {method === 'phone' ? <PhoneOtpForm mode="signIn" /> : <form onSubmit={onSubmit} className="space-y-4">
        <label className="block">
          <span className="mb-1.5 block text-body text-ink-muted">{t('auth.email')}</span>
          <input type="email" required autoComplete="email" inputMode="email"
            value={email} onChange={(e) => setEmail(e.target.value)} className="field" />
        </label>

        <PasswordField
          label={t('auth.password')} required
          value={password} onChange={setPassword}
          autoComplete="current-password"
        />

        <div className="text-right">
          <Link to="/forgot-password" className="inline-flex h-11 items-center text-body font-medium text-leaf">
            {t('auth.forgot')}
          </Link>
        </div>

        <button type="submit" disabled={busy} className="btn-primary">
          {busy ? t('common.loading') : t('auth.login')}
        </button>
      </form>}

      <p className="mt-6 text-center text-body text-ink-muted">
        {t('auth.noAccount')}{' '}
        <Link to="/signup" className="inline-flex h-11 items-center px-2 font-medium text-leaf">{t('auth.signup')}</Link>
      </p>
      <Link to="/today" className="mx-auto my-4 text-sm font-semibold text-leaf">{t('nav.home')}</Link>
    </div>
  );
}
