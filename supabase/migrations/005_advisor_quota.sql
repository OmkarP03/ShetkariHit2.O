begin;

create table public.farm_advisor_requests (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  requested_at timestamptz not null default now()
);

create index farm_advisor_requests_user_time on public.farm_advisor_requests(user_id, requested_at);
alter table public.farm_advisor_requests enable row level security;
revoke all on public.farm_advisor_requests from public, anon, authenticated;

create function public.reserve_farm_advisor_request(p_user_id uuid, p_request_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  used integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
  delete from public.farm_advisor_requests
    where user_id = p_user_id and requested_at < now() - interval '1 hour';
  select count(*) into used from public.farm_advisor_requests where user_id = p_user_id;
  if used >= 10 then return -1; end if;
  insert into public.farm_advisor_requests(id, user_id) values (p_request_id, p_user_id);
  return 9 - used;
end;
$$;

create function public.release_farm_advisor_request(p_user_id uuid, p_request_id uuid)
returns void language sql security definer set search_path = '' as $$
  delete from public.farm_advisor_requests where id = p_request_id and user_id = p_user_id;
$$;

revoke execute on function public.reserve_farm_advisor_request(uuid, uuid),
  public.release_farm_advisor_request(uuid, uuid) from public, anon, authenticated;
grant execute on function public.reserve_farm_advisor_request(uuid, uuid),
  public.release_farm_advisor_request(uuid, uuid) to service_role;

commit;
