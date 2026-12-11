create or replace function public.create_plot_with_crop(
  p_plot_id uuid,
  p_farm_id uuid,
  p_plot_name text,
  p_area_acres numeric,
  p_soil_type text,
  p_irrigation_type text,
  p_crop_category_id uuid,
  p_crop_name text,
  p_variety text,
  p_sowing_date date
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owned_farm public.farms%rowtype;
  next_plot_number integer;
  used_acres numeric;
begin
  -- Serialize plot creation per farm. RLS still applies to every write.
  select * into owned_farm
    from public.farms
    where id = p_farm_id and farmer_id = (select auth.uid()) and is_active
    for update;
  if not found then
    raise exception 'Farm unavailable.' using errcode = '42501';
  end if;

  if exists (
    select 1 from public.farm_plots p join public.crop_cycles c on c.plot_id = p.id
    where p.id = p_plot_id and p.farm_id = p_farm_id
  ) then
    return p_plot_id;
  end if;

  if p_plot_id is null or p_area_acres is null or not (p_area_acres > 0 and p_area_acres < 'Infinity'::numeric)
    or nullif(btrim(p_plot_name), '') is null or nullif(btrim(p_crop_name), '') is null
    or nullif(btrim(p_variety), '') is null or p_sowing_date is null
    or p_sowing_date > (current_timestamp at time zone 'Asia/Kolkata')::date then
    raise exception 'Enter a plot name, positive area, crop, variety and valid sowing date.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.crop_categories where id = p_crop_category_id and is_active) then
    raise exception 'Choose an active crop category.' using errcode = '22023';
  end if;

  select coalesce(max(plot_number), 0) + 1, coalesce(sum(area_acres) filter (where is_active), 0)
    into next_plot_number, used_acres
    from public.farm_plots
    where farm_id = p_farm_id;
  if owned_farm.total_area_acres > 0 and used_acres + p_area_acres > owned_farm.total_area_acres + 0.001 then
    raise exception 'The plot would exceed the farm area.' using errcode = '22023';
  end if;

  insert into public.farm_plots (
    id, farm_id, plot_name, plot_number, area_acres, soil_type, irrigation_type, water_source, is_active
  ) values (
    p_plot_id, p_farm_id, btrim(p_plot_name), next_plot_number, p_area_acres,
    p_soil_type, p_irrigation_type, owned_farm.primary_water_source, true
  );
  insert into public.crop_cycles (
    plot_id, crop_category_id, crop_name, variety, area_acres, actual_sowing_date, status, current_stage, is_active
  ) values (
    p_plot_id, p_crop_category_id, btrim(p_crop_name), btrim(p_variety), p_area_acres,
    p_sowing_date, 'SOWN', 'ESTABLISHMENT', true
  );
  return p_plot_id;
end;
$$;

revoke execute on function public.create_plot_with_crop(uuid, uuid, text, numeric, text, text, uuid, text, text, date)
  from public, anon;
grant execute on function public.create_plot_with_crop(uuid, uuid, text, numeric, text, text, uuid, text, text, date)
  to authenticated;
