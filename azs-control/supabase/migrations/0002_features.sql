-- =====================================================================
-- AZS CONTROL — 0002: жаңа мүмкіндіктер
--   * қарыз мерзімі (кешіккен қарыздар)
--   * ауысымдар (оператор, касса сәйкестігі)
--   * күнді жабу (жабылған күнді өзгертуге болмайды)
--   * қойма өлшемі (нақты өлшем мен жүйе айырмасы)
--   * баптаулар (ай мақсаты, кешіктіру күні, т.б.)
--   * қойма жетуін болжау
-- 0001 орындалғаннан кейін бір рет іске қосылады.
-- =====================================================================

-- ---------- Баптаулар ----------
create table public.app_settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);
insert into public.app_settings (key, value) values
  ('overdue_days', '30'::jsonb),     -- қанша күннен кейін қарыз «кешіккен» болады
  ('monthly_goal', '0'::jsonb),      -- айлық таза пайда мақсаты, ₸
  ('lock_minutes', '5'::jsonb);      -- қолданба қанша минуттан кейін құлыпталады

-- ---------- Ауысымдар ----------
create table public.shifts (
  id            uuid primary key default gen_random_uuid(),
  operator      text not null check (length(trim(operator)) > 0),
  started_at    timestamptz not null default now(),
  ended_at      timestamptz,
  opening_cash  numeric(14,2) not null default 0 check (opening_cash >= 0),
  expected_cash numeric(14,2),
  counted_cash  numeric(14,2) check (counted_cash is null or counted_cash >= 0),
  difference    numeric(14,2) generated always as (counted_cash - expected_cash) stored,
  sales_total   numeric(14,2),
  sales_liters  numeric(14,3),
  note          text,
  created_at    timestamptz not null default now()
);
create unique index shifts_one_open on public.shifts ((true)) where ended_at is null;

-- ---------- Күнді жабу ----------
create table public.day_closures (
  day       date primary key,
  closed_at timestamptz not null default now(),
  note      text
);

-- ---------- Қойма өлшемі ----------
create table public.stock_checks (
  id           uuid primary key default gen_random_uuid(),
  check_date   date not null,
  product_id   uuid not null references public.products(id),
  measured_qty numeric(14,3) not null check (measured_qty >= 0),
  system_qty   numeric(14,3) not null,
  diff_qty     numeric(14,3) generated always as (measured_qty - system_qty) stored,
  note         text,
  created_at   timestamptz not null default now()
);
create index on public.stock_checks (check_date desc);

-- ---------- Қарыз мерзімі: ең ескі төленбеген қарыз күні (FIFO) ----------
create or replace view public.customer_balances with (security_invoker = true) as
select c.id, c.full_name, c.phone, c.car_number, c.created_at,
       coalesce(d.total_debt, 0) as total_debt,
       coalesce(d.liters, 0)     as liters,
       d.last_debt_date,
       coalesce(p.total_paid, 0) as total_paid,
       p.last_payment_date,
       coalesce(d.total_debt, 0) - coalesce(p.total_paid, 0) as balance,
       (select min(x.debt_date) from (
          select debt_date, sum(amount) over (order by debt_date, created_at, id) as cum
            from public.customer_debts where customer_id = c.id) x
         where x.cum > coalesce(p.total_paid, 0)) as oldest_unpaid_date
  from public.customers c
  left join (select customer_id, sum(amount) total_debt, sum(liters) liters, max(debt_date) last_debt_date
               from public.customer_debts group by customer_id) d on d.customer_id = c.id
  left join (select customer_id, sum(amount) total_paid, max(paid_at) last_payment_date
               from public.debt_payments group by customer_id) p on p.customer_id = c.id;

-- =====================================================================
-- Жабылған күнді қорғау
-- =====================================================================
create or replace function public._guard_closed_day() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_col text := tg_argv[0]; v_old date; v_new date; v_d date;
begin
  if tg_op in ('UPDATE','DELETE') then v_old := (to_jsonb(old) ->> v_col)::date; end if;
  if tg_op in ('UPDATE','INSERT') then v_new := (to_jsonb(new) ->> v_col)::date; end if;
  foreach v_d in array array[v_old, v_new] loop
    if v_d is not null and exists (select 1 from day_closures where day = v_d) then
      raise exception 'Бұл күн жабылған (%). Өзгерту үшін алдымен «Күнді қайта ашу» батырмасын басыңыз.', to_char(v_d, 'DD.MM.YYYY');
    end if;
  end loop;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create trigger guard_closed_sales    before insert or update or delete on public.sales
  for each row execute function public._guard_closed_day('sale_date');
create trigger guard_closed_purchase before insert or update or delete on public.purchases
  for each row execute function public._guard_closed_day('purchase_date');
create trigger guard_closed_expense  before insert or update or delete on public.expenses
  for each row execute function public._guard_closed_day('expense_date');
create trigger guard_closed_payment  before insert or update or delete on public.debt_payments
  for each row execute function public._guard_closed_day('paid_at');
create trigger guard_closed_cash     before insert or update or delete on public.cash_transactions
  for each row execute function public._guard_closed_day('tx_date');

create or replace function public.close_day(p_day date, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _assert_owner();
  if p_day > current_date then raise exception 'Болашақ күнді жабуға болмайды'; end if;
  insert into day_closures (day, note) values (p_day, nullif(trim(coalesce(p_note,'')), ''))
    on conflict (day) do nothing;
end $$;

create or replace function public.reopen_day(p_day date) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _assert_owner();
  delete from day_closures where day = p_day;
end $$;

-- =====================================================================
-- Ауысымдар
-- =====================================================================
create or replace function public.start_shift(p_operator text, p_opening_cash numeric default 0) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := gen_random_uuid();
begin
  perform _assert_owner();
  if exists (select 1 from shifts where ended_at is null) then
    raise exception 'Ашық ауысым бар. Алдымен оны жабыңыз';
  end if;
  insert into shifts (id, operator, opening_cash) values (v_id, trim(p_operator), coalesce(p_opening_cash, 0));
  return v_id;
end $$;

create or replace function public.end_shift(p_id uuid, p_counted numeric, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s shifts%rowtype; v_in numeric; v_out numeric; v_exp numeric; v_st numeric; v_sl numeric;
begin
  perform _assert_owner();
  select * into s from shifts where id = p_id and ended_at is null;
  if not found then raise exception 'Ашық ауысым табылмады'; end if;
  select coalesce(sum(amount) filter (where direction = 'in'), 0), coalesce(sum(amount) filter (where direction = 'out'), 0)
    into v_in, v_out from cash_transactions where method = 'cash' and created_at >= s.started_at;
  v_exp := s.opening_cash + v_in - v_out;
  select coalesce(sum(total), 0), coalesce(sum(liters), 0) into v_st, v_sl from sales where created_at >= s.started_at;
  update shifts set ended_at = now(), expected_cash = v_exp, counted_cash = round(p_counted, 2),
         sales_total = v_st, sales_liters = v_sl, note = nullif(trim(coalesce(p_note,'')), '')
   where id = p_id;
  return jsonb_build_object('expected', v_exp, 'counted', round(p_counted, 2), 'difference', round(p_counted, 2) - v_exp,
                            'sales_total', v_st, 'sales_liters', v_sl);
end $$;

create or replace function public.delete_shift(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _assert_owner();
  delete from shifts where id = p_id;
end $$;

-- =====================================================================
-- Қойма өлшемі: нақты өлшем − жүйедегі қалдық
-- (теріс айырма = жетіспейді, оң = артық)
-- =====================================================================
create or replace function public.add_stock_check(p_product uuid, p_date date, p_measured numeric, p_note text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := gen_random_uuid(); v_sys numeric;
begin
  perform _assert_owner();
  if p_measured is null or p_measured < 0 then raise exception 'Өлшем теріс болмауы керек'; end if;
  select balance into v_sys from stock_as_of(p_date) where product_id = p_product;
  if v_sys is null then raise exception 'Өнім табылмады'; end if;
  insert into stock_checks (id, check_date, product_id, measured_qty, system_qty, note)
    values (v_id, p_date, p_product, p_measured, v_sys, nullif(trim(coalesce(p_note,'')), ''));
  return v_id;
end $$;

create or replace function public.delete_stock_check(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _assert_owner();
  delete from stock_checks where id = p_id;
end $$;

-- =====================================================================
-- Қойма қанша күнге жетеді (соңғы 14 күннің орташа сатылымы бойынша)
-- =====================================================================
create or replace function public.stock_forecast(p_asof date default current_date)
returns table (product_id uuid, balance numeric, avg_daily numeric, days_left numeric)
language sql stable set search_path = public as $$
  select pr.id, coalesce(i.balance, 0),
         coalesce(s.liters, 0) / 14.0,
         case when coalesce(s.liters, 0) > 0 then round(coalesce(i.balance, 0) / (s.liters / 14.0), 1) end
    from products pr
    left join inventory i on i.product_id = pr.id
    left join (select product_id, sum(liters) liters from sales
                where sale_date > p_asof - 14 and sale_date <= p_asof group by product_id) s on s.product_id = pr.id
   where pr.kind = 'fuel' and pr.is_active
   order by pr.sort_order;
$$;

-- =====================================================================
-- Резервтік көшірме: жаңа кестелер қосылды
-- =====================================================================
create or replace function public.export_backup() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform _assert_owner();
  return jsonb_build_object(
    'exported_at', now(),
    'products', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from products t),
    'dispensers', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from dispensers t),
    'dispenser_readings', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from dispenser_readings t),
    'sales', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from sales t),
    'sale_payments', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from sale_payments t),
    'purchases', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from purchases t),
    'inventory', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from inventory t),
    'inventory_movements', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from inventory_movements t),
    'customers', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from customers t),
    'customer_debts', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from customer_debts t),
    'debt_payments', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from debt_payments t),
    'expenses', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from expenses t),
    'cash_transactions', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from cash_transactions t),
    'app_settings', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from app_settings t),
    'shifts', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from shifts t),
    'day_closures', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from day_closures t),
    'stock_checks', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from stock_checks t),
    'audit_logs', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from audit_logs t)
  );
end $$;

-- =====================================================================
-- Өзгерістер тарихы, RLS және құқықтар
-- =====================================================================
do $$
declare t text;
begin
  foreach t in array array['shifts','day_closures','stock_checks','app_settings']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$s
                    for each row execute function public.audit_row()', t);
    execute format('create policy owner_read on public.%I for select using (public.is_owner())', t);
  end loop;
end $$;

create policy owner_write on public.app_settings for all using (public.is_owner()) with check (public.is_owner());

revoke all on public.app_settings, public.shifts, public.day_closures, public.stock_checks from anon, authenticated;
grant select on public.app_settings, public.shifts, public.day_closures, public.stock_checks to authenticated;
grant insert, update, delete on public.app_settings to authenticated;
grant select on public.customer_balances to authenticated;

do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig, p.proname from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
  loop
    execute format('revoke execute on function %s from public, anon', r.sig);
    if r.proname !~ '^_' and r.proname not in ('handle_new_user','audit_row','create_inventory_row') then
      execute format('grant execute on function %s to authenticated', r.sig);
    end if;
  end loop;
end $$;
