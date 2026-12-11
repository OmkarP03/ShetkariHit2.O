import {
  createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode,
} from 'react';
import { supabase } from '@/services/supabase';
import { useI18n } from '@/i18n';
import { useAuth } from './AuthContext';
import type { Tables } from '@/types/database';

export type Farm = Tables<'farms'>;
export type Plot = Tables<'farm_plots'>;
export type CropCycle = Tables<'crop_cycles'>;
export interface PlotWithCrop { plot: Plot; crop: CropCycle | null }
export type Selection = string | null;

interface FarmValue {
  farm: Farm | null;
  plots: PlotWithCrop[];
  selected: Selection;
  select: (plotId: Selection) => void;
  selectedPlot: PlotWithCrop | null;
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
}

const FarmContext = createContext<FarmValue | null>(null);
const SELECTION_KEY = 'shetkarihit.selectedPlot';
const noPlots: PlotWithCrop[] = [];

export function FarmProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { t } = useI18n();
  const userId = user?.id;
  const requestId = useRef(0);
  const [data, setData] = useState<{ owner: string; farm: Farm | null; plots: PlotWithCrop[] }>();
  const [selected, setSelected] = useState<Selection>(() => localStorage.getItem(SELECTION_KEY) || null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(async () => {
    const request = ++requestId.current;
    if (!userId) {
      setData(undefined); setLoading(false); setFailed(false);
      return;
    }
    setLoading(true);
    setFailed(false);
    try {
      const { data: farms, error: farmError } = await supabase.from('farms').select('*')
        .eq('farmer_id', userId).eq('is_active', true).order('created_at').limit(1);
      if (farmError) throw farmError;
      const farm = farms[0] ?? null;
      const plots: PlotWithCrop[] = [];
      if (farm) {
        const { data: plotRows, error: plotError } = await supabase.from('farm_plots').select('*')
          .eq('farm_id', farm.id).eq('is_active', true).order('plot_number');
        if (plotError) throw plotError;
        if (plotRows.length) {
          const { data: cropRows, error: cropError } = await supabase.from('crop_cycles').select('*')
            .in('plot_id', plotRows.map((plot) => plot.id)).eq('is_active', true)
            .order('created_at', { ascending: false });
          if (cropError) throw cropError;
          const byPlot = new Map<string, CropCycle>();
          for (const crop of cropRows) if (!byPlot.has(crop.plot_id)) byPlot.set(crop.plot_id, crop);
          for (const plot of plotRows) plots.push({ plot, crop: byPlot.get(plot.id) ?? null });
        }
      }
      if (request === requestId.current) setData({ owner: userId, farm, plots });
    } catch {
      if (request === requestId.current) setFailed(true);
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void reload();
    return () => { requestId.current += 1; };
  }, [reload]);

  const select = useCallback((plotId: Selection) => {
    setSelected(plotId);
    if (plotId) localStorage.setItem(SELECTION_KEY, plotId);
    else localStorage.removeItem(SELECTION_KEY);
  }, []);

  const own = data?.owner === userId ? data : undefined;
  const plots = own?.plots ?? noPlots;
  const selectedPlot = plots.find((item) => item.plot.id === selected) ?? null;

  useEffect(() => {
    if (own && selected && !selectedPlot) select(null);
  }, [own, selected, selectedPlot, select]);

  const value: FarmValue = {
    farm: own?.farm ?? null, plots, selected: selectedPlot?.plot.id ?? null, select, selectedPlot,
    loading: Boolean(userId) && (loading || (!own && !failed)), error: failed ? t('onboarding.farmLoadError') : null, reload,
  };
  return <FarmContext.Provider value={value}>{children}</FarmContext.Provider>;
}

export function useFarm(): FarmValue {
  const ctx = useContext(FarmContext);
  if (!ctx) throw new Error('useFarm must be used inside <FarmProvider>');
  return ctx;
}
