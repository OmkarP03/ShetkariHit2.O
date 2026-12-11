import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { localized, useI18n } from '@/i18n';
import { useFarm } from '@/context/FarmContext';
import { supabase } from '@/services/supabase';
import { marketDate } from '@/services/cottonForecast';
import { Select } from './SetupFarm';
import type { Tables } from '@/types/database';

const IRRIGATION = ['Drip', 'Sprinkler', 'Flood', 'Furrow', 'Rainfed'];
const SOIL_TYPES = ['Medium Black', 'Deep Black', 'Shallow Black', 'Red', 'Sandy Loam', 'Clay Loam', 'Laterite'];
const emptyFields = { plotName: '', area: '', crop: '', variety: '', sowingDate: '', categoryId: '' };

export default function AddPlot() {
  const { t, lang } = useI18n();
  const { farm, loading, error: farmError, reload } = useFarm();
  const navigate = useNavigate();
  const plotId = useRef<string>();
  const [categories, setCategories] = useState<Tables<'crop_categories'>[]>();
  const [form, setForm] = useState({ ...emptyFields, irrigation: IRRIGATION[0], soilType: SOIL_TYPES[0] });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void supabase.from('crop_categories').select('*').eq('is_active', true).order('category_name')
      .then(({ data }) => { if (active) setCategories(data ?? []); });
    return () => { active = false; };
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!farm || busy) return;
    const addAnother = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'another';
    const acres = Number(form.area);
    if (!form.plotName.trim() || !form.crop.trim() || !form.variety.trim()
      || !form.sowingDate || !form.categoryId || !Number.isFinite(acres) || acres <= 0) {
      setError(t('onboarding.plotRequired'));
      return;
    }

    setBusy(true);
    setError(null);
    try {
      plotId.current ??= crypto.randomUUID();
      const { data: savedId, error: saveError } = await supabase.rpc('create_plot_with_crop', {
        p_plot_id: plotId.current,
        p_farm_id: farm.id,
        p_plot_name: form.plotName,
        p_area_acres: acres,
        p_soil_type: form.soilType,
        p_irrigation_type: form.irrigation,
        p_crop_category_id: form.categoryId,
        p_crop_name: form.crop,
        p_variety: form.variety,
        p_sowing_date: form.sowingDate,
      });
      if (saveError) {
        setError(saveError.code === 'PGRST202' ? t('onboarding.plotMigration') : saveError.message);
        return;
      }
      plotId.current = undefined;
      await reload();
      if (addAnother) setForm((previous) => ({ ...previous, ...emptyFields }));
      else navigate(`/field/${savedId}`, { replace: true });
    } catch {
      setError(t('common.errorGeneric'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page-shell max-w-xl">
      <header className="workspace-title">
        <div><h1>{t('onboarding.plotTitle')}</h1><p>{t('onboarding.plotSub')}</p></div>
      </header>
      {farmError && <p role="alert" className="text-danger">{farmError} <button onClick={() => void reload()}>{t('common.retry')}</button></p>}
      {!farm && !loading && !farmError && <Link className="btn-primary" to="/setup/farm">{t('onboarding.farmTitle')}</Link>}
      {!farm && loading && <p role="status">{t('common.loading')}</p>}
      {categories?.length === 0 && <p role="alert" className="text-danger">{t('onboarding.categoryUnavailable')}</p>}
      {farm && !farmError && (
        <form onSubmit={onSubmit} className="white-card">
          <fieldset disabled={busy} className="space-y-4">
            <div className="field-grid">
              {([
                { key: 'plotName', label: 'plotName' }, { key: 'area', label: 'plotArea', type: 'number', step: '0.01', min: '0.01' },
                { key: 'crop', label: 'crop' }, { key: 'variety', label: 'variety' },
                { key: 'sowingDate', label: 'sowingDate', type: 'date', max: marketDate() },
              ] as const).map(({ key, label, ...input }) => (
                <label key={key}><span>{t(`onboarding.${label}`)}</span>
                  <input {...input} className="field" required value={form[key]}
                    onChange={(event) => setForm((previous) => ({ ...previous, [key]: event.target.value }))} />
                </label>
              ))}
              <label><span>{t('onboarding.category')}</span>
                <select required value={form.categoryId} onChange={(event) => setForm({ ...form, categoryId: event.target.value })}>
                  <option value="">{t(categories ? 'onboarding.chooseCategory' : 'common.loading')}</option>
                  {categories?.map((category) => <option key={category.id} value={category.id}>
                    {localized(category, 'category_name', lang)}
                  </option>)}
                </select>
              </label>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Select label={t('onboarding.irrigation')} options={IRRIGATION} value={form.irrigation}
                onChange={(irrigation) => setForm({ ...form, irrigation })} required />
              <Select label={t('onboarding.soilType')} options={SOIL_TYPES} value={form.soilType}
                onChange={(soilType) => setForm({ ...form, soilType })} required />
            </div>
            {error && <p role="alert" className="text-danger">{error}</p>}
            <button type="submit" disabled={!categories?.length} className="btn-primary">{busy ? t('common.loading') : t('onboarding.finish')}</button>
            <button type="submit" value="another" disabled={!categories?.length} className="btn-secondary">{t('onboarding.addAnother')}</button>
          </fieldset>
        </form>
      )}
    </div>
  );
}
