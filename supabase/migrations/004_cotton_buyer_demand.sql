begin;

create table public.cotton_buyer_requirements (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null references auth.users(id) on delete cascade,
  district text check (char_length(btrim(district)) between 1 and 80),
  variety text check (char_length(btrim(variety)) between 1 and 80),
  grade text check (char_length(btrim(grade)) between 1 and 60),
  minimum_quintals numeric(10,3) not null check (minimum_quintals > 0),
  maximum_quintals numeric(10,3) not null check (maximum_quintals between minimum_quintals and 10000),
  maximum_price numeric(10,2) not null check (maximum_price > 0 and maximum_price <= 100000),
  closed_at timestamptz,
  created_at timestamptz not null default now()
);

create index cotton_requirements_buyer_created on public.cotton_buyer_requirements(buyer_id, created_at desc);
create index cotton_open_requirements_price on public.cotton_buyer_requirements(maximum_price) where closed_at is null;

alter table public.cotton_buyer_requirements enable row level security;
revoke all on public.cotton_buyer_requirements from public, anon, authenticated;
grant select on public.cotton_buyer_requirements to authenticated;
grant insert (id, buyer_id, district, variety, grade, minimum_quintals, maximum_quintals, maximum_price)
  on public.cotton_buyer_requirements to authenticated;

create policy cotton_requirement_read on public.cotton_buyer_requirements
  for select to authenticated using (closed_at is null or buyer_id = (select auth.uid()));
create policy cotton_requirement_publish on public.cotton_buyer_requirements
  for insert to authenticated with check (closed_at is null and buyer_id = (select auth.uid()));

create function public.close_cotton_requirement(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.cotton_buyer_requirements
    set closed_at = coalesce(closed_at, now())
    where id = p_id and buyer_id = auth.uid();
  if not found then raise exception 'Requirement unavailable.' using errcode = '42501'; end if;
end;
$$;

-- Both directions use the same matching rules and keep the caller's table permissions.
create function public.cotton_buyer_matches(p_id uuid, p_find_lots boolean)
returns table (
  id uuid, district text, variety text, grade text,
  minimum_quintals numeric, maximum_quintals numeric, price numeric
)
language sql stable security invoker set search_path = '' as $$
  select
    case when p_find_lots then l.id else r.id end as id,
    case when p_find_lots then l.district else r.district end,
    case when p_find_lots then l.variety else r.variety end,
    case when p_find_lots then l.grade else r.grade end,
    case when p_find_lots then l.quantity_quintals else r.minimum_quintals end,
    case when p_find_lots then l.quantity_quintals else r.maximum_quintals end,
    case when p_find_lots then l.asking_price else r.maximum_price end as price
  from public.cotton_buyer_requirements r
  join public.cotton_market_lots l on
    l.seller_id <> r.buyer_id
    and l.status = 'OPEN'
    and l.quantity_quintals between r.minimum_quintals and r.maximum_quintals
    and l.asking_price <= r.maximum_price
    and (r.district is null or lower(btrim(l.district)) = lower(btrim(r.district)))
    and (r.variety is null or lower(btrim(l.variety)) = lower(btrim(r.variety)))
    and (r.grade is null or lower(btrim(l.grade)) = lower(btrim(r.grade)))
  where r.closed_at is null and (
    (p_find_lots and r.id = p_id and r.buyer_id = (select auth.uid()))
    or (not p_find_lots and l.id = p_id and l.seller_id = (select auth.uid()))
  );
$$;

revoke execute on function public.cotton_buyer_matches(uuid, boolean),
  public.close_cotton_requirement(uuid) from public, anon;
grant execute on function public.cotton_buyer_matches(uuid, boolean),
  public.close_cotton_requirement(uuid) to authenticated;

commit;
