begin;

create table public.cotton_market_lots (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references auth.users(id) on delete cascade,
  district text not null check (char_length(btrim(district)) between 1 and 80),
  variety text not null check (char_length(btrim(variety)) between 1 and 80),
  grade text not null check (char_length(btrim(grade)) between 1 and 60),
  quantity_quintals numeric(10,3) not null check (quantity_quintals > 0 and quantity_quintals <= 10000),
  asking_price numeric(10,2) not null check (asking_price > 0 and asking_price <= 100000),
  status text not null default 'OPEN' check (status in ('OPEN', 'ACCEPTED', 'CLOSED')),
  created_at timestamptz not null default now()
);

create table public.cotton_market_offers (
  id uuid primary key default gen_random_uuid(),
  lot_id uuid not null references public.cotton_market_lots(id) on delete cascade,
  buyer_id uuid not null references auth.users(id) on delete cascade,
  seller_id uuid not null references auth.users(id) on delete cascade,
  price_per_quintal numeric(10,2) not null check (price_per_quintal > 0 and price_per_quintal <= 100000),
  status text not null default 'PENDING' check (status in ('PENDING', 'ACCEPTED', 'DECLINED', 'WITHDRAWN')),
  created_at timestamptz not null default now(),
  unique (lot_id, buyer_id),
  check (buyer_id <> seller_id)
);

create unique index cotton_one_accepted_offer on public.cotton_market_offers(lot_id) where status = 'ACCEPTED';
create index cotton_lots_status_created on public.cotton_market_lots(status, created_at desc);
create index cotton_lots_seller_created on public.cotton_market_lots(seller_id, created_at desc);
create index cotton_offers_seller_created on public.cotton_market_offers(seller_id, created_at desc);
create index cotton_offers_buyer_created on public.cotton_market_offers(buyer_id, created_at desc);

alter table public.cotton_market_lots enable row level security;
alter table public.cotton_market_offers enable row level security;
revoke all on public.cotton_market_lots, public.cotton_market_offers from public, anon, authenticated;
grant select on public.cotton_market_lots, public.cotton_market_offers to authenticated;
grant insert (id, seller_id, district, variety, grade, quantity_quintals, asking_price)
  on public.cotton_market_lots to authenticated;

create policy cotton_lot_browse on public.cotton_market_lots
  for select to authenticated using (
    status = 'OPEN' or seller_id = (select auth.uid()) or exists (
      select 1 from public.cotton_market_offers o
      where o.lot_id = cotton_market_lots.id and o.buyer_id = (select auth.uid())
    )
  );
create policy cotton_lot_publish on public.cotton_market_lots
  for insert to authenticated with check (seller_id = (select auth.uid()) and status = 'OPEN');
create policy cotton_offer_party on public.cotton_market_offers
  for select to authenticated using (buyer_id = (select auth.uid()) or seller_id = (select auth.uid()));

create function public.make_cotton_offer(p_lot_id uuid, p_price numeric)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  lot public.cotton_market_lots%rowtype;
  existing public.cotton_market_offers%rowtype;
  result uuid;
begin
  if actor is null then raise exception 'Sign in to make an offer.' using errcode = '42501'; end if;
  select * into lot from public.cotton_market_lots where id = p_lot_id for update;
  if not found or lot.seller_id = actor then
    raise exception 'This lot is unavailable for offers.' using errcode = '42501';
  end if;
  if p_price is null or not (p_price > 0 and p_price <= 100000) or round(p_price, 2) <> p_price then
    raise exception 'Enter a valid offer price.' using errcode = '22023';
  end if;
  select * into existing from public.cotton_market_offers where lot_id = p_lot_id and buyer_id = actor;
  if found then
    if existing.price_per_quintal = p_price then return existing.id; end if;
    raise exception 'You already submitted an offer for this lot.' using errcode = '23505';
  end if;
  if lot.status <> 'OPEN' then raise exception 'This lot is closed.' using errcode = '55000'; end if;
  insert into public.cotton_market_offers (lot_id, buyer_id, seller_id, price_per_quintal)
    values (lot.id, actor, lot.seller_id, p_price) returning id into result;
  return result;
end;
$$;

create function public.resolve_cotton_offer(p_offer_id uuid, p_action text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  offer public.cotton_market_offers%rowtype;
  lot public.cotton_market_lots%rowtype;
  next_status text;
begin
  if actor is null then raise exception 'Sign in to manage offers.' using errcode = '42501'; end if;
  select * into offer from public.cotton_market_offers
    where id = p_offer_id and (seller_id = actor or buyer_id = actor);
  if not found then raise exception 'Offer unavailable.' using errcode = '42501'; end if;
  case
    when p_action = 'accept' and offer.seller_id = actor then next_status := 'ACCEPTED';
    when p_action = 'decline' and offer.seller_id = actor then next_status := 'DECLINED';
    when p_action = 'withdraw' and offer.buyer_id = actor then next_status := 'WITHDRAWN';
    else raise exception 'Offer action unavailable.' using errcode = '42501';
  end case;
  select * into lot from public.cotton_market_lots where id = offer.lot_id for update;
  if not found then raise exception 'Lot unavailable.' using errcode = '42501'; end if;
  select * into offer from public.cotton_market_offers where id = p_offer_id;
  if not found then raise exception 'Offer unavailable.' using errcode = '42501'; end if;
  if offer.status = next_status then return; end if;
  if lot.status <> 'OPEN' or offer.status <> 'PENDING' then
    raise exception 'This offer is already resolved.' using errcode = '55000';
  end if;
  update public.cotton_market_offers set status = next_status where id = p_offer_id;
  if next_status = 'ACCEPTED' then
    update public.cotton_market_lots set status = 'ACCEPTED' where id = lot.id;
    update public.cotton_market_offers set status = 'DECLINED'
      where lot_id = lot.id and status = 'PENDING';
  end if;
end;
$$;

create function public.close_cotton_lot(p_lot_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  lot public.cotton_market_lots%rowtype;
begin
  select * into lot from public.cotton_market_lots where id = p_lot_id and seller_id = auth.uid() for update;
  if not found then raise exception 'Lot unavailable.' using errcode = '42501'; end if;
  if lot.status = 'CLOSED' then return; end if;
  if lot.status <> 'OPEN' then raise exception 'This lot has an accepted offer.' using errcode = '55000'; end if;
  update public.cotton_market_lots set status = 'CLOSED' where id = p_lot_id;
  update public.cotton_market_offers set status = 'DECLINED' where lot_id = p_lot_id and status = 'PENDING';
end;
$$;

revoke execute on function public.make_cotton_offer(uuid, numeric),
  public.resolve_cotton_offer(uuid, text), public.close_cotton_lot(uuid) from public, anon;
grant execute on function public.make_cotton_offer(uuid, numeric),
  public.resolve_cotton_offer(uuid, text), public.close_cotton_lot(uuid) to authenticated;

commit;
