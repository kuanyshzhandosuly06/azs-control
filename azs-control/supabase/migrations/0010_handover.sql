-- =====================================================================
-- AZS CONTROL — 0010: ауысым соңында оператор нақты тапсырған ақша (қолма-қол / Kaspi) және айырма
-- =====================================================================
create table public.shift_handovers (
  id         uuid primary key default gen_random_uuid(),
  shift_date date not null,
  label      text not null default '',
  cash       numeric(14,2) not null default 0 check (cash >= 0),
  card       numeric(14,2) not null default 0 check (card >= 0),
  created_at timestamptz not null default now(),
  unique (shift_date, label)
);
alter table public.shift_handovers enable row level security;
create trigger audit_shift_handovers after insert or update or delete on public.shift_handovers
  for each row execute function public.audit_row();
create policy owner_read on public.shift_handovers for select using (public.is_owner());
revoke all on public.shift_handovers from anon, authenticated;
grant select on public.shift_handovers to authenticated;

-- Нақты тапсырылған соманы жазады немесе жаңартады (p_cash null болса — өшіреді)
create or replace function public.set_shift_handover(p_date date, p_label text, p_cash numeric, p_card numeric)
returns void language plpgsql security definer set search_path = public as $$
declare v_label text := coalesce(nullif(trim(coalesce(p_label, '')), ''), '');
begin
  perform _assert_owner();
  if p_cash is null and p_card is null then
    delete from shift_handovers where shift_date = p_date and label = v_label;
    return;
  end if;
  if coalesce(p_cash, 0) < 0 or coalesce(p_card, 0) < 0 then raise exception 'Сома теріс болмауы керек'; end if;
  insert into shift_handovers (shift_date, label, cash, card)
    values (p_date, v_label, round(coalesce(p_cash, 0), 2), round(coalesce(p_card, 0), 2))
  on conflict (shift_date, label) do update set cash = excluded.cash, card = excluded.card;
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
  delete from shift_handovers where shift_date = p_date and label = coalesce(nullif(trim(coalesce(p_label, '')), ''), '');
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
  delete from shift_handovers where shift_date = p_date;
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
    'shift_handovers', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from shift_handovers t),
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
