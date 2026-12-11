import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Icon from '@/components/WorkspaceIcon';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/i18n';
import { supabase } from '@/services/supabase';
import type { Tables } from '@/types/database';

type Lot = Tables<'cotton_market_lots'>;
type Offer = Tables<'cotton_market_offers'> & { lot: Lot | null };
type Tab = 'browse' | 'mine' | 'offers';
type Form = { district: string; variety: string; grade: string; quantity: string; price: string };
const emptyForm: Form = { district: '', variety: '', grade: '', quantity: '', price: '' };
const fields = [
  { key: 'district', maxLength: 80 }, { key: 'variety', maxLength: 80 }, { key: 'grade', maxLength: 60 },
  { key: 'quantity', type: 'number', min: '0.001', max: '10000', step: '0.001' },
  { key: 'price', type: 'number', min: '0.01', max: '100000', step: '0.01' },
] as const;
const BROWSE_PAGE_SIZE = 12;

function errorKey(error: unknown) {
  const code = (error as { code?: string } | undefined)?.code;
  if (code === 'PGRST205' || code === 'PGRST202' || code === '42P01') return 'trade.setup';
  if (code === '23505') return 'trade.duplicate';
  if (code === '55000') return 'trade.closedError';
  if (code === '22023' || code === '23514') return 'trade.invalid';
  return 'trade.requestError';
}

export default function CottonMarketplace() {
  const { t } = useI18n();
  const { user, profile, ready } = useAuth();
  const [params] = useSearchParams();
  const candidate = params.get('lot');
  const lotId = candidate && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(candidate) ? candidate : null;

  return (
    <div className="page-shell">
      <header className="workspace-title">
        <div><h1>{t('trade.title')}</h1><p>{t('trade.intro')}</p></div>
        <Link className="detail-link" to="/market">{t('workspace.market')}<Icon name="arrow" /></Link>
      </header>
      {user && <div className="mb-4">
        <Link className="hero-action" to="/marketplace/desk">{t('tradeDesk.title')}<Icon name="arrow" /></Link>
      </div>}
      {!ready ? <p role="status">{t('common.loading')}</p>
        : user ? <MarketplaceSession key={`${user.id}:${lotId ?? ''}`} id={user.id} district={profile?.district} lotId={lotId} />
        : <section className="white-card marketplace-guest">
          <span className="tool-icon"><Icon name="market" /></span>
          <div>
            <h2 className="text-lg font-bold">{t('trade.signInTitle')}</h2>
            <p className="text-sm text-ink-muted">{t('trade.signInBody')}</p>
            <Link className="detail-link mt-2" to="/login" state={{ from: '/marketplace' }}>{t('welcome.login')}<Icon name="arrow" /></Link>
          </div>
        </section>}
    </div>
  );
}

function MarketplaceSession({ id, district, lotId }: { id: string; district?: string | null; lotId: string | null }) {
  const { t, lang } = useI18n();
  const [tab, setTab] = useState<Tab>('browse');
  const [page, setPage] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [board, setBoard] = useState<{ lots: Lot[]; mine: Lot[]; offers: Offer[]; more: boolean }>();
  const [loadError, setLoadError] = useState<string>();
  const [notice, setNotice] = useState<{ key: string; error: boolean }>();
  const [busy, setBusy] = useState(false);
  const [newLot, setNewLot] = useState(false);
  const [form, setForm] = useState<Form>(emptyForm);
  const lastDraft = useRef<{ fingerprint: string; id: string }>();
  const [offerDraft, setOfferDraft] = useState<{ lot: string; price: string }>();
  const locale = lang === 'mr' ? 'mr-IN' : 'en-IN';
  const currency = new Intl.NumberFormat(locale, { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
  const money = (value: number) => currency.format(value);
  const units = (value: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(value);

  useEffect(() => {
    let mounted = true;
    const first = page * BROWSE_PAGE_SIZE;
    setLoadError(undefined);
    const openLots = supabase.from('cotton_market_lots').select('*').eq('status', 'OPEN');
    void Promise.all([
      lotId ? openLots.eq('id', lotId) : openLots.order('created_at', { ascending: false })
        .order('id', { ascending: false }).range(first, first + BROWSE_PAGE_SIZE),
      supabase.from('cotton_market_lots').select('*').eq('seller_id', id).order('created_at', { ascending: false }),
      supabase.from('cotton_market_offers').select('*, lot:cotton_market_lots(*)')
        .or(`seller_id.eq.${id},buyer_id.eq.${id}`).order('created_at', { ascending: false }),
    ]).then(([lots, mine, offers]) => {
      if (!mounted) return;
      if (lots.error || mine.error || offers.error) {
        setLoadError(errorKey(lots.error ?? mine.error ?? offers.error));
        return;
      }
      setBoard({ lots: (lots.data ?? []).slice(0, BROWSE_PAGE_SIZE), mine: mine.data ?? [], offers: offers.data ?? [],
        more: (lots.data?.length ?? 0) > BROWSE_PAGE_SIZE });
    }).catch(() => { if (mounted) setLoadError('trade.requestError'); });
    return () => { mounted = false; };
  }, [id, lotId, page, refresh]);

  async function run(work: () => PromiseLike<{ error: unknown }>, success: string, after?: () => void) {
    if (busy) return;
    setBusy(true);
    setNotice(undefined);
    try {
      const { error } = await work();
      if (error) throw error;
      setNotice({ key: success, error: false });
      after?.();
      setRefresh((value) => value + 1);
    } catch (error) {
      setNotice({ key: errorKey(error), error: true });
      setRefresh((value) => value + 1);
    } finally {
      setBusy(false);
    }
  }

  function publish(event: FormEvent) {
    event.preventDefault();
    const values = {
      seller_id: id, district: form.district.trim(), variety: form.variety.trim(), grade: form.grade.trim(),
      quantity_quintals: Number(form.quantity), asking_price: Number(form.price),
    };
    if (!values.district || !values.variety || !values.grade || !Number.isFinite(values.quantity_quintals)
      || !Number.isFinite(values.asking_price) || values.quantity_quintals <= 0 || values.quantity_quintals > 10000
      || values.asking_price <= 0 || values.asking_price > 100000) {
      setNotice({ key: 'trade.invalid', error: true });
      return;
    }
    const fingerprint = JSON.stringify(values);
    if (lastDraft.current?.fingerprint !== fingerprint) lastDraft.current = { fingerprint, id: crypto.randomUUID() };
    const lotId = lastDraft.current.id;
    void run(async () => {
      const result = await supabase.from('cotton_market_lots').insert({ ...values, id: lotId });
      if (result.error?.code === '23505') {
        const existing = await supabase.from('cotton_market_lots').select('id').eq('id', lotId)
          .eq('seller_id', id).maybeSingle();
        if (existing.data) return { error: null };
      }
      return result;
    }, 'trade.published', () => {
      lastDraft.current = undefined;
      setForm(emptyForm);
      setNewLot(false);
      setTab('mine');
      setPage(0);
    });
  }

  function offer(event: FormEvent, lot: Lot) {
    event.preventDefault();
    if (!offerDraft || offerDraft.lot !== lot.id) return;
    const price = Number(offerDraft.price);
    if (!Number.isFinite(price) || price <= 0 || price > 100000) {
      setNotice({ key: 'trade.invalid', error: true });
      return;
    }
    void run(() => supabase.rpc('make_cotton_offer', { p_lot_id: lot.id, p_price: price }),
      'trade.offerSent', () => { setOfferDraft(undefined); setTab('offers'); });
  }

  function resolve(entry: Offer, action: 'accept' | 'decline' | 'withdraw') {
    void run(() => supabase.rpc('resolve_cotton_offer', { p_offer_id: entry.id, p_action: action }), 'trade.offerUpdated');
  }

  const sentOffers = new Map(board?.offers.filter((entry) => entry.buyer_id === id).map((entry) => [entry.lot_id, entry]));
  const lots = tab === 'browse' ? board?.lots : board?.mine;

  return (
    <>
      <div className="forecast-modes !mt-0 mb-4" role="group" aria-label={t('trade.title')}>
        {(['browse', 'mine', 'offers'] as const).map((item) => <button key={item} type="button"
          aria-pressed={tab === item} onClick={() => { setTab(item); setNotice(undefined); }}>{t(`trade.${item}`)}</button>)}
        {board && !newLot && <button type="button" onClick={() => {
          setForm({ ...emptyForm, district: district ?? '' }); setNewLot(true); setTab('mine'); setNotice(undefined);
        }}>{t('trade.create')}</button>}
      </div>
      {loadError && <section className="notice-card error-notice mb-4" role="alert">
        <p>{t(loadError)}</p>
        <button className="detail-link" type="button" onClick={() => setRefresh(refresh + 1)}>{t('common.retry')}</button>
      </section>}
      {!board && !loadError && <p role="status">{t('common.loading')}</p>}
      {notice && <p className={notice.error ? 'notice-card error-notice mb-4' : 'white-card mb-4 text-leaf'}
        role={notice.error ? 'alert' : 'status'}>{t(notice.key)}</p>}

      {newLot && tab === 'mine' && <form className="white-card mb-4" onSubmit={publish}>
        <h2 className="mb-3 text-lg font-bold">{t('trade.create')}</h2>
        <fieldset disabled={busy || Boolean(loadError)}>
          <div className="field-grid">
            {fields.map(({ key, ...input }) => <label key={key}><span>{t(`trade.${key}`)}</span>
              <input className="field" {...input} required value={form[key]}
                onChange={(event) => setForm((previous) => ({ ...previous, [key]: event.target.value }))} />
            </label>)}
          </div>
          <div className="trade-actions">
            <button className="hero-action" type="submit">{t('trade.publish')}</button>
            <button className="detail-link" type="button" onClick={() => setNewLot(false)}>{t('common.cancel')}</button>
          </div>
        </fieldset>
      </form>}

      {board && tab !== 'offers' && <>
        {lotId && tab === 'browse' && <Link className="detail-link mb-3" to="/marketplace">{t('trade.browse')}<Icon name="arrow" /></Link>}
        {!lots?.length && <p className="empty-panel">{t(tab === 'mine' ? 'trade.noMine' : lotId ? 'tradeDesk.lotUnavailable' : 'trade.noLots')}</p>}
        <div className="trade-grid">
          {lots?.map((lot) => <article className="white-card trade-card" key={lot.id}>
            <div className="trade-card-title">
              <div><h2>{lot.variety} · {lot.grade}</h2><p>{lot.district}</p></div>
              <span className={`data-pill ${lot.status === 'OPEN' ? 'available' : ''}`}>{t(`trade.status.${lot.status}`)}</span>
            </div>
            <dl className="trade-facts">
              <div><dt>{t('trade.quantity')}</dt><dd>{units(lot.quantity_quintals)}</dd></div>
              <div><dt>{t('trade.price')}</dt><dd>{money(lot.asking_price)}</dd></div>
            </dl>
            {lot.seller_id === id && lot.status === 'OPEN' && <button type="button" className="detail-link"
              disabled={busy} onClick={() => void run(() => supabase.rpc('close_cotton_lot', { p_lot_id: lot.id }), 'trade.lotClosed')}>
              {t('trade.close')}
            </button>}
            {tab === 'browse' && lot.seller_id !== id && !sentOffers.has(lot.id) && (
              offerDraft?.lot === lot.id ? <form onSubmit={(event) => offer(event, lot)} className="mt-3">
                <label className="block text-sm font-bold">{t('trade.offerPrice')}
                  <input className="field mt-1" required type="number" min="0.01" max="100000" step="0.01"
                    value={offerDraft.price} onChange={(event) => setOfferDraft({ lot: lot.id, price: event.target.value })} />
                </label>
                <p className="mt-1 text-sm text-ink-muted">{t('trade.wholeLot')}</p>
                <div className="trade-actions">
                  <button className="hero-action" type="submit" disabled={busy}>{t('trade.submitOffer')}</button>
                  <button className="detail-link" type="button" onClick={() => setOfferDraft(undefined)}>{t('common.cancel')}</button>
                </div>
              </form> : <button className="detail-link" type="button" onClick={() => setOfferDraft({ lot: lot.id, price: String(lot.asking_price) })}>
                {t('trade.makeOffer')}<Icon name="arrow" />
              </button>
            )}
            {sentOffers.has(lot.id) && <button className="detail-link" type="button" onClick={() => setTab('offers')}>{t('trade.offers')}<Icon name="arrow" /></button>}
          </article>)}
        </div>
        {tab === 'browse' && (board.more || page > 0) && <div className="market-pagination mt-3">
          <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>{t('common.back')}</button>
          <span>{page + 1}</span>
          <button type="button" disabled={!board.more} onClick={() => setPage(page + 1)}>{t('common.next')}</button>
        </div>}
      </>}

      {board && tab === 'offers' && <>
        {!board.offers.length && <p className="empty-panel">{t('trade.noOffers')}</p>}
        <div className="trade-grid">
          {board.offers.map((entry) => {
            const seller = entry.seller_id === id;
            return <article className="white-card trade-card" key={entry.id}>
              <div className="trade-card-title">
                <div><h2>{t(seller ? 'trade.received' : 'trade.sent')}</h2><p>{entry.lot ? `${entry.lot.variety} · ${entry.lot.district}` : '—'}</p></div>
                <span className={`data-pill ${entry.status === 'ACCEPTED' ? 'available' : ''}`}>{t(`trade.status.${entry.status}`)}</span>
              </div>
              <dl className="trade-facts">
                <div><dt>{t('trade.price')}</dt><dd>{money(entry.price_per_quintal)}</dd></div>
                {entry.lot && <div><dt>{t('trade.totalValue')}</dt><dd>{money(entry.price_per_quintal * entry.lot.quantity_quintals)}</dd></div>}
              </dl>
              {entry.status === 'PENDING' && <div className="trade-actions">
                {seller ? <>
                  <button type="button" className="hero-action" disabled={busy} onClick={() => resolve(entry, 'accept')}>{t('trade.accept')}</button>
                  <button type="button" className="detail-link" disabled={busy} onClick={() => resolve(entry, 'decline')}>{t('trade.decline')}</button>
                </> : <button type="button" className="detail-link" disabled={busy} onClick={() => resolve(entry, 'withdraw')}>{t('trade.withdraw')}</button>}
              </div>}
            </article>;
          })}
        </div>
      </>}
    </>
  );
}
