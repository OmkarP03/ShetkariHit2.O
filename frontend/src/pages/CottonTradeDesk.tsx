import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import Icon from '@/components/WorkspaceIcon';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/i18n';
import { supabase } from '@/services/supabase';
import type { Database, Tables, TablesInsert } from '@/types/database';

type Requirement = Tables<'cotton_buyer_requirements'>;
type Lot = Tables<'cotton_market_lots'>;
type Order = Tables<'cotton_market_offers'> & { lot: Lot | null };
type Match = Database['public']['Functions']['cotton_buyer_matches']['Returns'][number];
type Tab = 'buy' | 'sell' | 'orders';

const PAGE_SIZE = 12;
const QUERY_TIMEOUT_MS = 12_000;
const textFields = [{ key: 'district', length: 80 }, { key: 'variety', length: 80 }, { key: 'grade', length: 60 }] as const;
const numberFields = [
  { key: 'minimum_quintals', min: '0.001', max: '10000', step: '0.001' },
  { key: 'maximum_quintals', min: '0.001', max: '10000', step: '0.001' },
  { key: 'maximum_price', min: '0.01', max: '100000', step: '0.01' },
] as const;

function requestError(error: unknown, status?: number) {
  const code = (error as { code?: string } | null)?.code;
  if (code === 'PGRST205' || code === 'PGRST202' || code === '42P01') return 'tradeDesk.setup';
  if (code === '23514') return 'tradeDesk.invalidRange';
  if (status === 401 || code === 'PGRST301') return 'tradeDesk.session';
  if (status === 403 || code === '42501') return 'tradeDesk.access';
  if (status === 503 || code === 'PGRST002' || code === 'PGRST001') return 'tradeDesk.unavailable';
  if (status === 504 || code === 'PGRST003') return 'tradeDesk.timeout';
  return 'trade.requestError';
}

export default function CottonTradeDesk() {
  const { user } = useAuth();
  return user ? <TradeDesk key={user.id} id={user.id} /> : null;
}

function TradeDesk({ id }: { id: string }) {
  const { t, lang } = useI18n();
  const [tab, setTab] = useState<Tab>('buy');
  const [page, setPage] = useState(0);
  const [matchPage, setMatchPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const [showForm, setShowForm] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [list, setList] = useState<Requirement[] | Lot[] | Order[]>();
  const [matches, setMatches] = useState<Match[]>();
  const [loadError, setLoadError] = useState<string>();
  const [matchError, setMatchError] = useState<string>();
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>();
  const [busy, setBusy] = useState(false);
  const draft = useRef<{ fingerprint: string; id: string }>();
  const locale = lang === 'mr' ? 'mr-IN' : 'en-IN';
  const currency = new Intl.NumberFormat(locale, { style: 'currency', currency: 'INR' });
  const quantity = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  const refresh = () => setRevision((value) => value + 1);

  useEffect(() => {
    const request = new AbortController();
    const timeout = AbortSignal.timeout(QUERY_TIMEOUT_MS);
    const onError = (error: unknown, status?: number) => {
      if (!request.signal.aborted) setLoadError(timeout.aborted ? 'tradeDesk.timeout' : requestError(error, status));
    };
    setList(undefined);
    setLoadError(undefined);
    const query = tab === 'buy'
      ? supabase.from('cotton_buyer_requirements').select('*').eq('buyer_id', id)
      : tab === 'sell'
        ? supabase.from('cotton_market_lots').select('*').eq('seller_id', id).eq('status', 'OPEN')
        : supabase.from('cotton_market_offers').select('*, lot:cotton_market_lots(*)')
          .or(`buyer_id.eq.${id},seller_id.eq.${id}`).eq('status', 'ACCEPTED');
    void Promise.resolve(query.order('created_at', { ascending: false }).order('id', { ascending: false })
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).retry(false)
      .abortSignal(AbortSignal.any([request.signal, timeout]))).then(({ data, error, status }) => {
      if (request.signal.aborted) return;
      if (error) onError(error, status);
      else setList(data ?? []);
    }).catch(onError);
    return () => request.abort();
  }, [id, tab, page, revision]);

  useEffect(() => {
    setMatchError(undefined);
    setMatches(undefined);
    if (!selected || tab === 'orders') return;
    const request = new AbortController();
    const timeout = AbortSignal.timeout(QUERY_TIMEOUT_MS);
    const onError = (error: unknown, status?: number) => {
      if (!request.signal.aborted) setMatchError(timeout.aborted ? 'tradeDesk.timeout' : requestError(error, status));
    };
    void Promise.resolve(supabase.rpc('cotton_buyer_matches', { p_id: selected, p_find_lots: tab === 'buy' })
      .order('price', { ascending: tab === 'buy' }).order('id')
      .range(matchPage * PAGE_SIZE, (matchPage + 1) * PAGE_SIZE).retry(false)
      .abortSignal(AbortSignal.any([request.signal, timeout]))).then(({ data, error, status }) => {
      if (request.signal.aborted) return;
      if (error) onError(error, status);
      else setMatches(data ?? []);
    }).catch(onError);
    return () => request.abort();
  }, [selected, tab, matchPage, revision]);

  async function save(work: () => PromiseLike<{ error: unknown; status: number }>, success: string, after: () => void) {
    if (busy) return;
    setBusy(true);
    setNotice(undefined);
    try {
      const result = await work();
      if (result.error) {
        setNotice({ text: requestError(result.error, result.status), error: true });
        return;
      }
      after();
      setNotice({ text: success });
      refresh();
    } catch (error) {
      setNotice({ text: requestError(error), error: true });
    } finally {
      setBusy(false);
    }
  }

  function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const read = (key: string) => String(form.get(key) ?? '').trim();
    const values: Omit<TablesInsert<'cotton_buyer_requirements'>, 'id'> = {
      buyer_id: id,
      district: read('district') || null,
      variety: read('variety') || null,
      grade: read('grade') || null,
      minimum_quintals: Number(read('minimum_quintals')),
      maximum_quintals: Number(read('maximum_quintals')),
      maximum_price: Number(read('maximum_price')),
    };
    if (values.minimum_quintals > values.maximum_quintals) {
      setNotice({ text: 'tradeDesk.invalidRange', error: true });
      return;
    }
    const fingerprint = JSON.stringify(values);
    if (draft.current?.fingerprint !== fingerprint) draft.current = { fingerprint, id: crypto.randomUUID() };
    const requirementId = draft.current.id;
    void save(() => supabase.from('cotton_buyer_requirements')
      .upsert({ ...values, id: requirementId }, { onConflict: 'id', ignoreDuplicates: true }),
    'tradeDesk.published', () => {
      draft.current = undefined;
      setShowForm(false);
      setPage(0);
      setSelected(requirementId);
      setMatchPage(0);
    });
  }

  function changeTab(next: Tab) {
    if (tab === next) return;
    setList(undefined);
    setLoadError(undefined);
    setSelected(undefined);
    setNotice(undefined);
    setPage(0);
    setTab(next);
  }

  function findMatches(recordId: string) {
    setMatches(undefined);
    setMatchPage(0);
    setSelected(selected === recordId ? undefined : recordId);
  }

  const formatRange = (minimum: number, maximum: number) =>
    minimum === maximum ? quantity.format(minimum) : `${quantity.format(minimum)}–${quantity.format(maximum)}`;

  function criteriaCard(entry: Match, findLots: boolean) {
    return <>
      <h2 className="font-bold">{entry.variety ?? t('tradeDesk.anyVariety')} · {entry.grade ?? t('tradeDesk.anyGrade')}</h2>
      <p className="text-sm text-ink-muted">{entry.district ?? t('tradeDesk.anyDistrict')}</p>
      <dl className="trade-facts">
        <div><dt>{t('trade.quantity')}</dt><dd>{formatRange(entry.minimum_quintals, entry.maximum_quintals)}</dd></div>
        <div><dt>{t(findLots ? 'trade.price' : 'tradeDesk.maximum_price')}</dt><dd>{currency.format(entry.price)}</dd></div>
      </dl>
    </>;
  }

  const visibleList = list?.slice(0, PAGE_SIZE);
  return (
    <div className="page-shell">
      <header className="workspace-title">
        <div><h1>{t('tradeDesk.title')}</h1><p>{t('tradeDesk.intro')}</p></div>
        <Link className="detail-link" to="/marketplace">{t('trade.title')}<Icon name="arrow" /></Link>
      </header>
      <div className="forecast-modes !mt-0 mb-4" role="group" aria-label={t('tradeDesk.title')}>
        {(['buy', 'sell', 'orders'] as const).map((item) => <button key={item} type="button"
          disabled={busy} aria-pressed={tab === item} onClick={() => changeTab(item)}>{t(`tradeDesk.${item}`)}</button>)}
      </div>
      {notice && <p className={notice.error ? 'notice-card error-notice mb-4' : 'white-card mb-4 text-leaf'}
        role={notice.error ? 'alert' : 'status'}>{t(notice.text)}</p>}
      {tab === 'buy' && !showForm && <button className="hero-action mb-4" type="button"
        disabled={!list} onClick={() => setShowForm(true)}>{t('tradeDesk.newRequest')}</button>}
      {tab === 'buy' && showForm && <form className="white-card mb-4" onSubmit={publish}>
        <fieldset disabled={busy}>
          <legend className="mb-2 text-lg font-bold">{t('tradeDesk.newRequest')}</legend>
          <p className="mb-3 text-sm text-ink-muted">{t('tradeDesk.rules')}</p>
          <div className="field-grid">
            {textFields.map(({ key, length }) => <label key={key}>
              <span>{t(`trade.${key}`)}</span>
              <input className="field" name={key} maxLength={length} placeholder={t('tradeDesk.optional')} />
            </label>)}
            {numberFields.map(({ key, ...input }) => <label key={key}>
              <span>{t(`tradeDesk.${key}`)}</span>
              <input className="field" name={key} type="number" required {...input} />
            </label>)}
          </div>
          <div className="trade-actions">
            <button className="hero-action" type="submit">{t('trade.publish')}</button>
            <button className="detail-link" type="button" onClick={() => setShowForm(false)}>{t('common.cancel')}</button>
          </div>
        </fieldset>
      </form>}
      {tab === 'sell' && <p className="white-card mb-4">{t('tradeDesk.sellerNote')}</p>}
      {tab === 'orders' && <p className="white-card mb-4">{t('tradeDesk.orderNote')}</p>}
      {loadError && <section className="notice-card error-notice mb-4" role="alert">
        <p>{t(loadError)}</p><button className="detail-link" type="button" onClick={refresh}>{t('common.retry')}</button>
      </section>}
      {!list && !loadError && <p role="status">{t('common.loading')}</p>}
      {visibleList?.length === 0 && <p className="empty-panel">{t(`tradeDesk.empty.${tab}`)}</p>}
      <div className="trade-grid">
        {visibleList?.map((entry) => {
          if ('price_per_quintal' in entry) return <article className="white-card trade-card" key={entry.id}>
            <div className="trade-card-title">
              <div>
                <h2>{t(entry.buyer_id === id ? 'tradeDesk.purchase' : 'tradeDesk.sale')}</h2>
                <p>{entry.lot ? `${entry.lot.variety} · ${entry.lot.grade} · ${entry.lot.district}` : '—'}</p>
              </div>
              <span className="data-pill available">{t('trade.status.ACCEPTED')}</span>
            </div>
            <dl className="trade-facts">
              {entry.lot && <div><dt>{t('trade.quantity')}</dt><dd>{quantity.format(entry.lot.quantity_quintals)}</dd></div>}
              <div><dt>{t('trade.price')}</dt><dd>{currency.format(entry.price_per_quintal)}</dd></div>
              {entry.lot && <div><dt>{t('trade.totalValue')}</dt><dd>{currency.format(entry.price_per_quintal * entry.lot.quantity_quintals)}</dd></div>}
            </dl>
            <p className="break-all text-sm text-ink-muted">{t('tradeDesk.reference', { id: entry.id })}</p>
          </article>;
          const requirement = 'maximum_price' in entry;
          const open = !requirement || !entry.closed_at;
          const card = requirement ? { ...entry, price: entry.maximum_price } : {
            ...entry, minimum_quintals: entry.quantity_quintals, maximum_quintals: entry.quantity_quintals,
            price: entry.asking_price,
          };
          return <article className="white-card trade-card" key={entry.id}>
            <span className={`data-pill mb-2 ${open ? 'available' : ''}`}>{t(`trade.status.${open ? 'OPEN' : 'CLOSED'}`)}</span>
            {criteriaCard(card, !requirement)}
            {open && <div className="trade-actions">
              <button className="detail-link" type="button" aria-expanded={selected === entry.id}
                disabled={busy} onClick={() => findMatches(entry.id)}>{t(requirement ? 'tradeDesk.findLots' : 'tradeDesk.findBuyers')}</button>
              {requirement && <button className="detail-link" type="button" disabled={busy}
                onClick={() => void save(() => supabase.rpc('close_cotton_requirement', { p_id: entry.id }),
                  'tradeDesk.closed', () => { if (selected === entry.id) setSelected(undefined); })}>{t('tradeDesk.close')}</button>}
            </div>}
          </article>;
        })}
      </div>
      {list && <Pagination page={page} more={list.length > PAGE_SIZE} onChange={(next) => {
        setList(undefined); setSelected(undefined); setPage(next);
      }} />}
      {selected && tab !== 'orders' && <section className="mt-5" aria-labelledby="cotton-matches">
        <h2 id="cotton-matches" className="mb-3 text-xl font-bold">{t(tab === 'buy' ? 'tradeDesk.findLots' : 'tradeDesk.findBuyers')}</h2>
        {matchError && <section className="notice-card error-notice mb-4" role="alert">
          <p>{t(matchError)}</p><button className="detail-link" type="button" onClick={refresh}>{t('common.retry')}</button>
        </section>}
        {!matches && !matchError && <p role="status">{t('common.loading')}</p>}
        {matches?.length === 0 && <p className="empty-panel">{t('tradeDesk.noMatches')}</p>}
        <div className="trade-grid">
          {matches?.slice(0, PAGE_SIZE).map((entry) => <article className="white-card trade-card" key={entry.id}>
            {criteriaCard(entry, tab === 'buy')}
            {tab === 'buy' && <Link className="detail-link" to={`/marketplace?lot=${entry.id}`}>
              {t('tradeDesk.viewLot')}<Icon name="arrow" />
            </Link>}
          </article>)}
        </div>
        {matches && <Pagination page={matchPage} more={matches.length > PAGE_SIZE} onChange={(next) => {
          setMatches(undefined); setMatchPage(next);
        }} />}
      </section>}
    </div>
  );
}

function Pagination({ page, more, onChange }: { page: number; more: boolean; onChange: (page: number) => void }) {
  const { t } = useI18n();
  if (!more && page === 0) return null;
  return <div className="market-pagination mt-3">
    <button type="button" disabled={page === 0} onClick={() => onChange(page - 1)}>{t('common.back')}</button>
    <span>{page + 1}</span>
    <button type="button" disabled={!more} onClick={() => onChange(page + 1)}>{t('common.next')}</button>
  </div>;
}
