-- =====================================================================
-- AZS CONTROL — 0015: Kaspi QR төлемдері (Kaspi Бизнес есебінен жүктеледі)
-- Бұл төлемдер кассаға қосылмайды (ауысымдағы Kaspi соммасы бұрыннан бар), тек салыстыру үшін.
-- =====================================================================
create table if not exists public.kaspi_payments (
  id         uuid primary key default gen_random_uuid(),
  key        text not null unique,
  paid_at    timestamp not null,
  pay_date   date not null,
  amount     numeric(14,2) not null check (amount > 0),
  ref        text,
  note       text,
  created_at timestamptz not null default now()
);
create index if not exists kaspi_payments_date on public.kaspi_payments (pay_date);
alter table public.kaspi_payments enable row level security;
revoke all on public.kaspi_payments from anon, public;
grant select on public.kaspi_payments to authenticated;
drop policy if exists owner_read_kaspi on public.kaspi_payments;
create policy owner_read_kaspi on public.kaspi_payments for select using (public.is_owner());

-- p_rows: [{key, paid_at 'YYYY-MM-DD HH:MM[:SS]', amount, ref, note}]
create or replace function public.import_kaspi(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb; v_add int := 0; v_skip int := 0; v_ts timestamp; v_amt numeric; v_n int;
begin
  perform _assert_owner();
  if jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'Файл форматы дұрыс емес'; end if;
  if jsonb_array_length(p_rows) > 20000 then raise exception 'Бір файлда 20 000 жолдан артық болмауы керек'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    v_ts := (r->>'paid_at')::timestamp; v_amt := round((r->>'amount')::numeric, 2);
    if v_amt is null or v_amt <= 0 or v_ts is null or coalesce(r->>'key', '') = '' then v_skip := v_skip + 1; continue; end if;
    insert into kaspi_payments (key, paid_at, pay_date, amount, ref, note)
      values (r->>'key', v_ts, v_ts::date, v_amt, nullif(r->>'ref', ''), nullif(left(coalesce(r->>'note', ''), 200), ''))
      on conflict (key) do nothing;
    get diagnostics v_n = row_count;
    if v_n > 0 then v_add := v_add + 1; else v_skip := v_skip + 1; end if;
  end loop;
  return jsonb_build_object('added', v_add, 'skipped', v_skip);
end $$;

create or replace function public.delete_kaspi_day(p_date date) returns int
language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  perform _assert_owner();
  delete from kaspi_payments where pay_date = p_date;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
  loop
    execute format('revoke execute on function %s from public, anon', r.sig);
    if r.proname !~ '^_' and r.proname not in ('handle_new_user','audit_row','create_inventory_row') then
      execute format('grant execute on function %s to authenticated', r.sig);
    else
      execute format('revoke execute on function %s from authenticated', r.sig);
    end if;
  end loop;
end $$;
