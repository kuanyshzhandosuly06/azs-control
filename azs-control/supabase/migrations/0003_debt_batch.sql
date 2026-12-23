-- =====================================================================
-- AZS CONTROL — 0003: бірнеше адамға қарызды бірден енгізу, бұрынғы қарыз, ортақ касса қалдығы
-- 0001 және 0002 орындалғаннан кейін бір рет іске қосылады.
-- =====================================================================

-- Бұрынғы қарыз (жанармай мен литрсіз, тек сома) үшін бұл өрістер бос болуы мүмкін
alter table public.customer_debts alter column sale_id drop not null;
alter table public.customer_debts alter column product_id drop not null;

create trigger guard_closed_debts before insert or update or delete on public.customer_debts
  for each row execute function public._guard_closed_day('debt_date');

-- Бір адам — бір карточка: аты бойынша бар клиентті табады немесе жаңасын ашады
create or replace function public._find_or_create_customer(p_id uuid, p_name text, p_phone text default null, p_car text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_cust uuid := p_id; v_name text := nullif(trim(coalesce(p_name, '')), '');
begin
  if v_cust is not null then
    if not exists (select 1 from customers where id = v_cust) then raise exception 'Клиент табылмады'; end if;
    return v_cust;
  end if;
  if v_name is null then raise exception 'Адамның аты-жөнін көрсетіңіз'; end if;
  if nullif(trim(coalesce(p_phone, '')), '') is not null then
    select id into v_cust from customers where lower(trim(full_name)) = lower(v_name) and phone = trim(p_phone) order by created_at limit 1;
  elsif (select count(*) from customers where lower(trim(full_name)) = lower(v_name)) = 1 then
    select id into v_cust from customers where lower(trim(full_name)) = lower(v_name);
  end if;
  if v_cust is null then
    insert into customers (full_name, phone, car_number)
      values (v_name, nullif(trim(coalesce(p_phone, '')), ''), nullif(trim(coalesce(p_car, '')), ''))
      returning id into v_cust;
  end if;
  return v_cust;
end $$;

-- Бұрынғы қарыз: тек сома (касса мен қойма өзгермейді, сатылым болып есептелмейді)
create or replace function public.create_manual_debt(
  p_name text, p_amount numeric, p_date date, p_customer uuid default null,
  p_phone text default null, p_note text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid := gen_random_uuid(); v_cust uuid;
begin
  perform _assert_owner();
  if p_amount is null or p_amount <= 0 then raise exception 'Қарыз сомасы нөлден үлкен болуы керек'; end if;
  if p_date is null then raise exception 'Күнді көрсетіңіз'; end if;
  v_cust := _find_or_create_customer(p_customer, p_name, p_phone);
  insert into customer_debts (id, customer_id, sale_id, debt_date, product_id, liters, amount, note)
    values (v_id, v_cust, null, p_date, null, 0, round(p_amount, 2), nullif(trim(coalesce(p_note, '')), ''));
  return v_id;
end $$;

create or replace function public.delete_manual_debt(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_cust uuid;
begin
  perform _assert_owner();
  select customer_id into v_cust from customer_debts where id = p_id and sale_id is null;
  if v_cust is null then raise exception 'Бұрынғы қарыз табылмады'; end if;
  delete from customer_debts where id = p_id;
  perform _check_customer_balance(v_cust);
end $$;

-- Бір күнде бірнеше адамға қарызды бірден енгізу (бәрі немесе ешқайсысы)
-- p_rows: [{name, customer_id?, phone?, product_id?, liters?, price?, amount?, note?}]
-- product_id бар болса — қарызға сатылым, жоқ болса — бұрынғы қарыз (amount)
create or replace function public.create_debt_batch(p_date date, p_rows jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare r jsonb; i int := 0; v_total numeric;
begin
  perform _assert_owner();
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'Кемінде бір адамды енгізіңіз';
  end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    begin
      if nullif(r->>'product_id', '') is not null then
        v_total := round((r->>'liters')::numeric * (r->>'price')::numeric, 2);
        perform create_sale(p_date, (r->>'product_id')::uuid, null, (r->>'liters')::numeric, (r->>'price')::numeric,
                            jsonb_build_array(jsonb_build_object('method', 'debt', 'amount', v_total)),
                            nullif(r->>'customer_id', '')::uuid, r->>'name', r->>'phone', null, r->>'note', false);
      else
        perform create_manual_debt(r->>'name', (r->>'amount')::numeric, p_date, nullif(r->>'customer_id', '')::uuid, r->>'phone', r->>'note');
      end if;
    exception when others then
      raise exception '% жол (%): %', i, coalesce(r->>'name', '—'), sqlerrm;
    end;
  end loop;
  return i;
end $$;

-- Ортақ касса: барлық колонкадан түскен ақшаның қалдығы (қолма-қол және карта бөлек)
create or replace function public.cash_balance(p_asof date default current_date) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object(
    'cash', coalesce(sum(case when direction = 'in' then amount else -amount end) filter (where method = 'cash'), 0),
    'card', coalesce(sum(case when direction = 'in' then amount else -amount end) filter (where method = 'card'), 0))
  from cash_transactions where tx_date <= p_asof;
$$;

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
