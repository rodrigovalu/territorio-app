-- =============================================================================
-- v4: corredores de demonstração
-- Perfis marcados com is_demo aparecem no mapa e nos rankings com o selo "DEMO",
-- não recebem alertas nem medalhas e podem ser removidos de uma vez:
--   select public.remove_demo_runners();
-- Como a disputa zera todo dia 1º, demo_refresh_month() copia os km dos demos para o
-- mês novo (agendado com pg_cron).
-- =============================================================================

alter table public.profiles add column is_demo boolean not null default false;
-- (is_demo não está entre as colunas que o usuário pode alterar)

-- ---------- leituras com o selo -------------------------------------------------
drop function if exists public.get_territories(text[], date);
create function public.get_territories(p_cells text[], p_month date default null)
returns table (cell_id text, owner_id uuid, owner_name text, owner_color text,
               owner_km numeric, runner_up_km numeric, runners integer, my_km numeric,
               owner_is_demo boolean)
language sql stable security definer set search_path = '' as $$
  with params as (
    select coalesce(p_month, public.month_of(now())) as m,
           (select auth.uid()) as me
  ),
  cells as (
    select distinct c from unnest(p_cells[1:400]) c where c ~ '^-?\d{1,6}_-?\d{1,6}$'
  ),
  ranked as (
    select t.cell_id, t.user_id, t.km,
           row_number() over (partition by t.cell_id order by t.km desc, t.first_at) rn,
           count(*) over (partition by t.cell_id) n
      from public.cell_month_totals t, params
     where t.month = params.m and t.cell_id in (select c from cells) and t.km > 0
  )
  select r1.cell_id, r1.user_id, p.display_name, p.color, r1.km,
         coalesce(r2.km, 0), r1.n::int,
         coalesce((select t.km from public.cell_month_totals t, params
                    where t.month = params.m and t.cell_id = r1.cell_id and t.user_id = params.me), 0),
         p.is_demo
    from ranked r1
    join public.profiles p on p.id = r1.user_id
    left join ranked r2 on r2.cell_id = r1.cell_id and r2.rn = 2
   where r1.rn = 1
     and (select auth.uid()) is not null
$$;

drop function if exists public.get_cell_ranking(text, date, int);
create function public.get_cell_ranking(p_cell text, p_month date default null, p_limit int default 20)
returns table (pos integer, user_id uuid, display_name text, color text, avatar_url text, km numeric,
               is_demo boolean)
language sql stable security definer set search_path = '' as $$
  select (row_number() over (order by t.km desc, t.first_at))::int, t.user_id,
         p.display_name, p.color, p.avatar_url, t.km, p.is_demo
    from public.cell_month_totals t
    join public.profiles p on p.id = t.user_id
   where t.month = coalesce(p_month, public.month_of(now()))
     and t.cell_id = p_cell and t.km > 0
     and (select auth.uid()) is not null
   order by t.km desc, t.first_at
   limit least(greatest(p_limit, 1), 50)
$$;

drop function if exists public.get_leaderboard(date, int);
create function public.get_leaderboard(p_month date default null, p_limit int default 50)
returns table (pos integer, user_id uuid, display_name text, color text, avatar_url text,
               territories integer, total_km numeric, is_demo boolean)
language sql stable security definer set search_path = '' as $$
  with m as (select coalesce(p_month, public.month_of(now())) as m),
  owners as (
    select distinct on (t.cell_id) t.cell_id, t.user_id
      from public.cell_month_totals t, m
     where t.month = m.m and t.km > 0
     order by t.cell_id, t.km desc, t.first_at
  ),
  totals as (
    select t.user_id, sum(t.km) as km from public.cell_month_totals t, m
     where t.month = m.m group by t.user_id
  ),
  agg as (
    select tt.user_id, coalesce(o.n, 0) as territories, tt.km
      from totals tt
      left join (select user_id, count(*) n from owners group by user_id) o on o.user_id = tt.user_id
  )
  select (row_number() over (order by a.territories desc, a.km desc))::int, a.user_id,
         p.display_name, p.color, p.avatar_url, a.territories::int, a.km, p.is_demo
    from agg a join public.profiles p on p.id = a.user_id
   where (select auth.uid()) is not null
   order by a.territories desc, a.km desc
   limit least(greatest(p_limit, 1), 100)
$$;

revoke all on function public.get_territories(text[], date) from public, anon;
revoke all on function public.get_cell_ranking(text, date, int) from public, anon;
revoke all on function public.get_leaderboard(date, int) from public, anon;
grant execute on function public.get_territories(text[], date) to authenticated;
grant execute on function public.get_cell_ranking(text, date, int) to authenticated;
grant execute on function public.get_leaderboard(date, int) to authenticated;

-- ---------- demos não recebem medalhas ------------------------------------------
create or replace function public.evaluate_achievements(p_user uuid, p_run_id uuid default null)
returns setof text
language sql volatile security definer set search_path = '' as $$
  insert into public.user_achievements (user_id, achievement_id, run_id)
  select p_user, p.achievement_id, p_run_id
    from public.achievement_progress(p_user) p
   where p.achieved
     and not coalesce((select is_demo from public.profiles where id = p_user), false)
  on conflict (user_id, achievement_id) do nothing
  returning achievement_id
$$;
revoke all on function public.evaluate_achievements(uuid, uuid) from public, anon, authenticated;

-- ---------- demos não recebem alertas -------------------------------------------
create or replace function public.territory_events(p_user uuid, p_month date, p_cells text[], p_before jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_now record;
  v_prev uuid;
  v_name text;
  v_out jsonb := '[]'::jsonb;
  v_id uuid;
begin
  select display_name into v_name from public.profiles where id = p_user;
  for v_now in select * from public.cell_leaders(p_month, p_cells) loop
    v_prev := nullif(p_before ->> v_now.cell_id, '')::uuid;

    if v_prev is not null and v_prev <> p_user and v_now.user_id = p_user
       and not coalesce((select is_demo from public.profiles where id = v_prev), false) then
      insert into public.territory_alerts (user_id, kind, cell_id, month, challenger_id, challenger_name, my_km, challenger_km)
      values (v_prev, 'lost', v_now.cell_id, p_month, p_user, coalesce(v_name, 'Alguém'),
              coalesce((select km from public.cell_month_totals where month = p_month and cell_id = v_now.cell_id and user_id = v_prev), 0),
              v_now.km)
      returning id into v_id;
      v_out := v_out || jsonb_build_object('id', v_id, 'user_id', v_prev, 'kind', 'lost', 'cell_id', v_now.cell_id,
                                           'challenger', v_name, 'gap_km', 0);

    elsif v_now.user_id <> p_user and v_now.second_user = p_user
          and not coalesce((select is_demo from public.profiles where id = v_now.user_id), false)
          and v_now.km - v_now.second_km <= greatest(1, v_now.km * 0.2)
          and not exists (select 1 from public.territory_alerts a
                           where a.user_id = v_now.user_id and a.cell_id = v_now.cell_id and a.kind = 'threat'
                             and a.created_at > now() - interval '12 hours') then
      insert into public.territory_alerts (user_id, kind, cell_id, month, challenger_id, challenger_name, my_km, challenger_km)
      values (v_now.user_id, 'threat', v_now.cell_id, p_month, p_user, coalesce(v_name, 'Alguém'), v_now.km, v_now.second_km)
      returning id into v_id;
      v_out := v_out || jsonb_build_object('id', v_id, 'user_id', v_now.user_id, 'kind', 'threat', 'cell_id', v_now.cell_id,
                                           'challenger', v_name, 'gap_km', round(v_now.km - v_now.second_km, 2));
    end if;
  end loop;
  return v_out;
end $$;
revoke all on function public.territory_events(uuid, date, text[], jsonb) from public, anon, authenticated;

-- ---------- manutenção -----------------------------------------------------------
-- Copia os km dos demos do último mês em que tiveram km para o mês atual (se ainda não houver)
create or replace function public.demo_refresh_month() returns integer
language plpgsql security definer set search_path = '' as $$
declare v_m date := public.month_of(now()); v_n integer;
begin
  insert into public.cell_month_totals (month, cell_id, user_id, km, first_at)
  select v_m, t.cell_id, t.user_id, t.km, now()
    from public.cell_month_totals t
    join public.profiles p on p.id = t.user_id and p.is_demo
   where t.month = (select max(month) from public.cell_month_totals x
                     where x.user_id = t.user_id and x.month < v_m)
     and not exists (select 1 from public.cell_month_totals y
                      where y.user_id = t.user_id and y.month = v_m)
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public.demo_refresh_month() from public, anon, authenticated;

create extension if not exists pg_cron;

-- Apaga todos os corredores de demonstração (e, em cascata, corridas e km)
create or replace function public.remove_demo_runners() returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  delete from auth.users u using public.profiles p where p.id = u.id and p.is_demo;
  get diagnostics v_n = row_count;
  perform cron.unschedule('pacehunter-demo-refresh')
    where exists (select 1 from cron.job where jobname = 'pacehunter-demo-refresh');
  return v_n;
end $$;
revoke all on function public.remove_demo_runners() from public, anon, authenticated;

-- todo dia 1º às 00:05 de Brasília (03:05 UTC)
select cron.schedule('pacehunter-demo-refresh', '5 3 1 * *', 'select public.demo_refresh_month()');
