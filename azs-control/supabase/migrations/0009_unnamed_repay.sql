-- =====================================================================
-- AZS CONTROL — 0009: ауысымдағы қайтарылған қарыз жалпы сомамен жазылады, аттары кейін тіркеледі
--  • debt_payments.customer_id бос болуы мүмкін = «аты жазылмаған қайтарым» (касса мен есепке бірден кіреді)
--  • create_unnamed_repayment, assign_unnamed_repayment
-- =====================================================================

alter table public.debt_payments alter column customer_id drop not null;

create or replace function public.create_unnamed_repayment(
  p_date date, p_amount numeric, p_method text, p_note text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid := gen_random_uuid();
begin
  perform _assert_owner();
  if p_amount is null or p_amount <= 0 then raise exception 'Қайтарылған сома нөлден үлкен болуы керек'; end if;
  if p_method not in ('cash','card') then raise exception 'Төлем түрі: қолма-қол немесе Kaspi / карта'; end if;
  insert into debt_payments (id, customer_id, paid_at, amount, method, note)
    values (v_id, null, coalesce(p_date, current_date), round(p_amount, 2), p_method, nullif(trim(coalesce(p_note,'')), ''));
  insert into cash_transactions (tx_date, direction, method, amount, source_type, ref_id, title)
    values (coalesce(p_date, current_date), 'in', p_method, round(p_amount, 2), 'debt_payment', v_id, 'Қарыз қайтарымы (аты жазылмаған)');
  return v_id;
end $$;

create or replace function public.delete_debt_payment(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_cust uuid;
begin
  perform _assert_owner();
  if not exists (select 1 from debt_payments where id = p_id) then raise exception 'Төлем табылмады'; end if;
  select customer_id into v_cust from debt_payments where id = p_id;
  delete from cash_transactions where ref_id = p_id and source_type = 'debt_payment';
  delete from debt_payments where id = p_id;
  perform _check_customer_balance(v_cust);
end $$;

-- p_rows: [{customer_id? , name?, amount}] — аты жазылмаған қайтарымды адамдарға бөледі
create or replace function public.assign_unnamed_repayment(p_id uuid, p_rows jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare
  p debt_payments%rowtype; r jsonb; v_sum numeric := 0; v_amt numeric; v_cust uuid; i int := 0;
begin
  perform _assert_owner();
  select * into p from debt_payments where id = p_id and customer_id is null and not is_advance;
  if not found then raise exception 'Аты жазылмаған қайтарым табылмады'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'Кемінде бір адамды енгізіңіз';
  end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    v_sum := v_sum + round((r->>'amount')::numeric, 2);
  end loop;
  if v_sum > p.amount then
    raise exception 'Енгізілген сома (%) аты жазылмаған қайтарымнан (%) артық болмауы керек', v_sum, p.amount;
  end if;
  delete from cash_transactions where ref_id = p_id and source_type = 'debt_payment';
  delete from debt_payments where id = p_id;
  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    v_amt := round((r->>'amount')::numeric, 2);
    if v_amt is null or v_amt <= 0 then raise exception '% жол: сома нөлден үлкен болуы керек', i; end if;
    v_cust := nullif(r->>'customer_id', '')::uuid;
    if v_cust is null then
      select id into v_cust from customers where lower(trim(full_name)) = lower(trim(coalesce(r->>'name', ''))) order by created_at limit 1;
    end if;
    if v_cust is null then raise exception '% жол: бұл атпен клиент табылмады', i; end if;
    perform create_debt_payment(v_cust, p.paid_at, v_amt, p.method, p.note);
  end loop;
  if p.amount - v_sum > 0 then
    perform create_unnamed_repayment(p.paid_at, p.amount - v_sum, p.method, p.note);
  end if;
  return i;
end $$;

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
      if nullif(r->>'customer_id', '') is null then
        perform create_unnamed_repayment(p_date, (r->>'amount')::numeric, coalesce(r->>'method', 'cash'), v_note);
      else
        perform create_debt_payment((r->>'customer_id')::uuid, p_date, (r->>'amount')::numeric, coalesce(r->>'method', 'cash'), v_note);
      end if;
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
