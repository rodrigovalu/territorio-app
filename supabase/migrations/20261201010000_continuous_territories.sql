-- =============================================================================
-- v5: disputa contínua (sem zerar no dia 1º)
-- Os km de cada corredor em cada território acumulam para sempre; o dono é quem tem mais km
-- e só perde a liderança quando alguém o ultrapassa.
-- Implementação: o "período" passa a ser único (2000-01-01). A coluna month continua existindo
-- (chave das tabelas), mas todas as funções usam month_of(), que agora devolve sempre esse valor.
-- =============================================================================

create or replace function public.month_of(ts timestamptz) returns date
language sql immutable set search_path = '' as $$
  select date '2000-01-01'
$$;

-- junta os km de todos os meses anteriores no período contínuo
with merged as (
  select cell_id, user_id, sum(km) km, min(first_at) first_at, max(updated_at) updated_at
    from public.cell_month_totals group by cell_id, user_id
), del as (
  delete from public.cell_month_totals returning 1
)
insert into public.cell_month_totals (month, cell_id, user_id, km, first_at, updated_at)
select date '2000-01-01', m.cell_id, m.user_id, m.km, m.first_at, m.updated_at
  from merged m, (select count(*) from del) d;

update public.runs set month = date '2000-01-01';
update public.territory_alerts set month = date '2000-01-01';

-- não existe mais virada de mês para os corredores de demonstração
select cron.unschedule('pacehunter-demo-refresh')
 where exists (select 1 from cron.job where jobname = 'pacehunter-demo-refresh');
drop function if exists public.demo_refresh_month();

create or replace function public.remove_demo_runners() returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  delete from auth.users u using public.profiles p where p.id = u.id and p.is_demo;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public.remove_demo_runners() from public, anon, authenticated;

update public.achievements set description = 'Seja dono de um território.' where id = 'terr_1';
