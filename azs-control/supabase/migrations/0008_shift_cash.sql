-- =====================================================================
-- AZS CONTROL — 0008: ауысымға қарыз қайтарымы, артық ақша (сдача) және операторға берілген сдача қоры
--  • save_shift: ауысымды бір әрекетпен сақтайды (цифрлар, Kaspi, қарыз, қайтарылған қарыз, артық ақша, сдача қоры)
--  • shift_floats: операторға клиенттерге сдача беру үшін қосымша берілген ақша
-- 0001–0007 орындалғаннан кейін бір рет іске қосылады.
-- =====================================================================

create table public.shift_floats (
  id         uuid primary key default gen_random_uuid(),
  shift_date date not null,
  label      text not null default '',
  amount     numeric(14,2) not null check (amount >= 0),
  created_at timestamptz not null default now(),
  unique (shift_date, label)
);

alter table public.shift_floats enable row level security;
create trigger audit_shift_floats after insert or update or delete on public.shift_floats
  for each row execute function public.audit_row();
create policy owner_read on public.shift_floats for select using (public.is_owner());
revoke all on public.shift_floats from anon, authenticated;
grant select on public.shift_floats to authenticated;

-- p_repay:   [{customer_id, amount, method}]            — қарыз қайтарымы
-- p_advance: [{name, customer_id?, amount, method}]      — артық қалдырған ақша (сдача)
create or replace function public.save_shift(
  p_date date, p_readings jsonb, p_card numeric, p_debt numeric, p_label text,
  p_float numeric, p_repay jsonb, p_advance jsonb
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v jsonb; r jsonb; v_label text := coalesce(nullif(trim(coalesce(p_label, '')), ''), '');
  v_note text := 'Ауысым' || case when coalesce(nullif(trim(coalesce(p_label, '')), ''), '') <> '' then ' ' || trim(p_label) else '' end;
  v_rep numeric := 0; v_adv numeric := 0;
begin
  perform _assert_owner();
  v := save_day_report(p_date, p_readings, p_card, p_debt, nullif(v_label, ''));
  if p_repay is not null and jsonb_typeof(p_repay) = 'array' then
    for r in select * from jsonb_array_elements(p_repay) loop
      perform create_debt_payment((r->>'customer_id')::uuid, p_date, (r->>'amount')::numeric, coalesce(r->>'method', 'cash'), v_note);
      v_rep := v_rep + (r->>'amount')::numeric;
    end loop;
  end if;
  if p_advance is not null and jsonb_typeof(p_advance) = 'array' then
    for r in select * from jsonb_array_elements(p_advance) loop
      perform create_customer_advance(r->>'name', (r->>'amount')::numeric, p_date, coalesce(r->>'method', 'cash'), nullif(r->>'customer_id', '')::uuid, v_note);
      v_adv := v_adv + (r->>'amount')::numeric;
    end loop;
  end if;
  if coalesce(p_float, 0) > 0 then
    insert into shift_floats (shift_date, label, amount) values (p_date, v_label, round(p_float, 2));
  end if;
  return v || jsonb_build_object('repaid', v_rep, 'advances', v_adv, 'float', coalesce(p_float, 0));
end $$;

create or replace function public.delete_shift_report(p_date date, p_label text default null) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_note text := 'Күндік есеп' || case when nullif(trim(coalesce(p_label, '')), '') is not null then ' · ' || trim(p_label) else '' end;
  v_un uuid; r record; n int := 0;
begin
  perform _assert_owner();
  if not exists (select 1 from sales where sale_date = p_date and note = v_note) then raise exception 'Есеп табылмады'; end if;
  -- ауысымда қабылданған қарыз қайтарымдары, артық ақша және сдача қоры
  for r in select id from debt_payments where paid_at = p_date and note = ('Ауысым' || case when nullif(trim(coalesce(p_label, '')), '') is not null then ' ' || trim(p_label) else '' end) loop
    perform delete_debt_payment(r.id);
  end loop;
  delete from shift_floats where shift_date = p_date and label = coalesce(nullif(trim(coalesce(p_label, '')), ''), '');
  -- аты жазылған қарыздар жалпы қарызға қайтады (аттарын кейін қайта жазасыз)
  for r in select id from customer_debts where debt_date = p_date and sale_id is null and note = 'Күндік есептен бөлінді' loop
    perform unassign_unnamed_debt(r.id);
  end loop;
  for r in select id from sales where sale_date = p_date and note = v_note loop
    perform delete_sale(r.id); n := n + 1;
  end loop;
  for r in select id from dispenser_readings where reading_date = p_date and note is not distinct from nullif(trim(coalesce(p_label, '')), '') loop
    perform delete_meter_reading(r.id);
  end loop;
  -- жалпы қарыз күннің қалған есептері бойынша қайта құрылады
  v_un := _unnamed_customer();
  delete from customer_debts where customer_id = v_un and debt_date = p_date;
  insert into customer_debts (customer_id, sale_id, debt_date, product_id, liters, amount)
    select v_un, s.id, s.sale_date, s.product_id, round(s.liters * sp.amount / s.total, 3), sp.amount
      from sales s join sale_payments sp on sp.sale_id = s.id and sp.method = 'debt'
     where s.sale_date = p_date and s.note like 'Күндік есеп%' and s.customer_id = v_un;
  perform _check_customer_balance(v_un);
  return n;
end $$;

create or replace function public.delete_day_report(p_date date) returns integer
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  perform _assert_owner();
  for r in select id from debt_payments where paid_at = p_date and note like 'Ауысым%' loop
    perform delete_debt_payment(r.id);
  end loop;
  delete from shift_floats where shift_date = p_date;
  for r in select id from customer_debts where debt_date = p_date and sale_id is null and note = 'Күндік есептен бөлінді' loop
    perform unassign_unnamed_debt(r.id);
  end loop;
  for r in select id from sales where sale_date = p_date and note like 'Күндік есеп%' loop
    perform delete_sale(r.id); n := n + 1;
  end loop;
  for r in select id from dispenser_readings where reading_date = p_date loop
    perform delete_meter_reading(r.id);
  end loop;
  delete from customer_debts where debt_date = p_date and sale_id is null and note = 'Аты жазылмаған қарыз'
    and customer_id = _unnamed_customer();
  return n;
end $$;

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
    'shift_floats', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from shift_floats t),
    'audit_logs', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from audit_logs t)
  );
end $$;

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
