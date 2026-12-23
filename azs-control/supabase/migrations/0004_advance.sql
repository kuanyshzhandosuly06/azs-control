-- =====================================================================
-- AZS CONTROL — 0004: сдача / артық төленген ақша (клиенттің алдын ала төлемі)
-- Касса қызметкерінде қайтаратын сдача болмаса, клиент артық ақша қалдырады.
-- Ол клиент карточкасында «артық ақша» болып тұрады және келесі қарызға автоматты есептеледі.
-- 0001, 0002, 0003 орындалғаннан кейін бір рет іске қосылады.
-- =====================================================================

alter table public.debt_payments add column is_advance boolean not null default false;

-- Нақты (қарызды жабатын) төлемдер қарыздан артық болмауы керек; алдын ала төлемдерге бұл шек жоқ
create or replace function public._check_customer_balance(p_customer uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v numeric;
begin
  if p_customer is null then return; end if;
  select coalesce((select sum(amount) from customer_debts where customer_id = p_customer), 0)
       - coalesce((select sum(amount) from debt_payments  where customer_id = p_customer and not is_advance), 0) into v;
  if v < 0 then
    raise exception 'Бұл әрекет мүмкін емес: клиенттің төлеген сомасы қарызынан артық болып кетеді. Алдымен төлемді түзетіңіз';
  end if;
end $$;

-- Алдын ала төлем / сдача: клиент атымен (карточка жоқ болса, ашылады)
create or replace function public.create_customer_advance(
  p_name text, p_amount numeric, p_date date, p_method text default 'cash',
  p_customer uuid default null, p_note text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid := gen_random_uuid(); v_cust uuid; v_date date := coalesce(p_date, current_date);
begin
  perform _assert_owner();
  if p_amount is null or p_amount <= 0 then raise exception 'Сома нөлден үлкен болуы керек'; end if;
  if p_method not in ('cash','card') then raise exception 'Төлем түрі: қолма-қол немесе Kaspi / карта'; end if;
  v_cust := _find_or_create_customer(p_customer, p_name);
  insert into debt_payments (id, customer_id, paid_at, amount, method, note, is_advance)
    values (v_id, v_cust, v_date, round(p_amount, 2), p_method, coalesce(nullif(trim(coalesce(p_note,'')), ''), 'Сдача / артық ақша'), true);
  -- Ақша кассаға түседі (клиенттің ақшасы кассада тұр), бірақ сатылым емес
  insert into cash_transactions (tx_date, direction, method, amount, source_type, ref_id, title)
    values (v_date, 'in', p_method, round(p_amount, 2), 'debt_payment', v_id, 'Артық ақша (сдача)');
  return v_id;
end $$;

-- Қарыз бойынша төлем тек таза қарыз (қарыз − алдын ала төлем) шегінде
create or replace function public.create_debt_payment(
  p_customer uuid, p_date date, p_amount numeric, p_method text, p_note text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid := gen_random_uuid(); v_bal numeric;
begin
  perform _assert_owner();
  if not exists (select 1 from customers where id = p_customer) then raise exception 'Клиент табылмады'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Төлем сомасы нөлден үлкен болуы керек'; end if;
  if p_method not in ('cash','card') then raise exception 'Төлем түрі: қолма-қол немесе Kaspi / карта'; end if;
  v_bal := customer_balance(p_customer);
  if round(p_amount, 2) > v_bal then
    raise exception 'Төлем сомасы қалған қарыздан (% ₸) артық болмауы керек. Артық ақша үшін «Сдача / артық ақша» әрекетін қолданыңыз', v_bal;
  end if;
  insert into debt_payments (id, customer_id, paid_at, amount, method, note)
    values (v_id, p_customer, coalesce(p_date, current_date), round(p_amount, 2), p_method,
            nullif(trim(coalesce(p_note,'')), ''));
  insert into cash_transactions (tx_date, direction, method, amount, source_type, ref_id, title)
    values (coalesce(p_date, current_date), 'in', p_method, round(p_amount, 2), 'debt_payment', v_id, 'Қарыз қайтарымы');
  return v_id;
end $$;

-- Алдын ала төлемді жою: кассадан да алынады
create or replace function public.delete_debt_payment(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_cust uuid;
begin
  perform _assert_owner();
  select customer_id into v_cust from debt_payments where id = p_id;
  if v_cust is null then raise exception 'Төлем табылмады'; end if;
  delete from cash_transactions where ref_id = p_id and source_type = 'debt_payment';
  delete from debt_payments where id = p_id;
  perform _check_customer_balance(v_cust);
end $$;

-- Қарыз: тек оң қалдықтар (бір адамның артық ақшасы басқаның қарызын жаппайды)
create or replace function public.debt_as_of(p_date date) returns numeric
language sql stable set search_path = public as $$
  select coalesce(sum(greatest(b, 0)), 0) from (
    select coalesce((select sum(amount) from customer_debts where customer_id = c.id and debt_date <= p_date), 0)
         - coalesce((select sum(amount) from debt_payments  where customer_id = c.id and paid_at   <= p_date), 0) as b
      from customers c) x;
$$;

-- Кассада тұрған клиенттердің артық ақшасы (біз қарызбыз)
create or replace function public.credit_as_of(p_date date default current_date) returns numeric
language sql stable set search_path = public as $$
  select coalesce(sum(greatest(-b, 0)), 0) from (
    select coalesce((select sum(amount) from customer_debts where customer_id = c.id and debt_date <= p_date), 0)
         - coalesce((select sum(amount) from debt_payments  where customer_id = c.id and paid_at   <= p_date), 0) as b
      from customers c) x;
$$;

create or replace function public.report_summary(p_from date, p_to date) returns jsonb
language plpgsql stable set search_path = public as $$
declare
  v_revenue numeric; v_liters numeric; v_cogs numeric;
  v_cash numeric; v_card numeric; v_debt numeric;
  v_other numeric; v_exp numeric; v_exp_cat jsonb;
  v_pur numeric; v_pur_l numeric;
  v_dr numeric; v_dr_cash numeric; v_dr_card numeric;
  v_byp jsonb; v_byd jsonb; v_adv numeric;
begin
  select coalesce(sum(total),0), coalesce(sum(liters),0), coalesce(sum(round(liters*cost_price,2)),0)
    into v_revenue, v_liters, v_cogs from sales where sale_date between p_from and p_to;

  select coalesce(sum(sp.amount) filter (where sp.method='cash'),0),
         coalesce(sum(sp.amount) filter (where sp.method='card'),0),
         coalesce(sum(sp.amount) filter (where sp.method='debt'),0)
    into v_cash, v_card, v_debt
    from sale_payments sp join sales s on s.id = sp.sale_id where s.sale_date between p_from and p_to;

  select coalesce(sum(amount),0) into v_other from cash_transactions
    where source_type = 'other_income' and tx_date between p_from and p_to;

  select coalesce(sum(amount),0) into v_exp from expenses where expense_date between p_from and p_to;
  select coalesce(jsonb_object_agg(category, s), '{}'::jsonb) into v_exp_cat
    from (select category, sum(amount) s from expenses where expense_date between p_from and p_to group by category) t;

  select coalesce(sum(total),0), coalesce(sum(liters),0) into v_pur, v_pur_l
    from purchases where purchase_date between p_from and p_to;

  select coalesce(sum(amount),0), coalesce(sum(amount) filter (where method='cash'),0),
         coalesce(sum(amount) filter (where method='card'),0)
    into v_dr, v_dr_cash, v_dr_card from debt_payments where paid_at between p_from and p_to and not is_advance;

  select coalesce(sum(amount),0) into v_adv from debt_payments where paid_at between p_from and p_to and is_advance;

  select coalesce(jsonb_agg(jsonb_build_object(
      'product_id', pr.id, 'code', pr.code, 'name', pr.name, 'kind', pr.kind,
      'liters', coalesce(x.liters,0), 'revenue', coalesce(x.revenue,0), 'cogs', coalesce(x.cogs,0),
      'profit', coalesce(x.revenue,0) - coalesce(x.cogs,0),
      'purchased_liters', coalesce(pu.liters,0), 'purchased_total', coalesce(pu.total,0)
    ) order by pr.sort_order, pr.name), '[]'::jsonb) into v_byp
  from products pr
  left join (select product_id, sum(liters) liters, sum(total) revenue, sum(round(liters*cost_price,2)) cogs
               from sales where sale_date between p_from and p_to group by product_id) x on x.product_id = pr.id
  left join (select product_id, sum(liters) liters, sum(total) total
               from purchases where purchase_date between p_from and p_to group by product_id) pu on pu.product_id = pr.id;

  select coalesce(jsonb_agg(jsonb_build_object(
      'dispenser_id', d.id, 'number', d.number, 'name', d.name, 'product_id', d.product_id,
      'liters', coalesce(x.liters,0), 'revenue', coalesce(x.revenue,0),
      'cogs', coalesce(x.cogs,0), 'profit', coalesce(x.revenue,0) - coalesce(x.cogs,0),
      'meter_liters', coalesce(m.liters,0)
    ) order by d.number), '[]'::jsonb) into v_byd
  from dispensers d
  left join (select dispenser_id, sum(liters) liters, sum(total) revenue, sum(round(liters*cost_price,2)) cogs
               from sales where sale_date between p_from and p_to and dispenser_id is not null group by dispenser_id) x on x.dispenser_id = d.id
  left join (select dispenser_id, sum(liters) liters
               from dispenser_readings where reading_date between p_from and p_to group by dispenser_id) m on m.dispenser_id = d.id;

  return jsonb_build_object(
    'revenue', v_revenue, 'liters', v_liters, 'cogs', v_cogs,
    'cash', v_cash, 'card', v_card, 'debt_sales', v_debt,
    'gross_profit', v_revenue - v_cogs,
    'other_income', v_other, 'expenses', v_exp, 'expenses_by_category', v_exp_cat,
    'net_profit', (v_revenue - v_cogs) + v_other - v_exp,
    'purchases_total', v_pur, 'purchases_liters', v_pur_l,
    'advances', v_adv, 'debt_repaid', v_dr, 'debt_repaid_cash', v_dr_cash, 'debt_repaid_card', v_dr_card,
    'by_product', v_byp, 'by_dispenser', v_byd
  );
end $$;

create or replace function public.report_series(p_from date, p_to date, p_bucket text default 'day')
returns table (bucket date, revenue numeric, cogs numeric, liters numeric, cash numeric, card numeric,
               debt_sales numeric, expenses numeric, other_income numeric, debt_repaid numeric)
language plpgsql stable set search_path = public as $$
#variable_conflict use_column
begin
  if p_bucket not in ('day','month','year') then raise exception 'Белгісіз кезең'; end if;
  return query
  with b as (
    select generate_series(date_trunc(p_bucket, p_from)::date, date_trunc(p_bucket, p_to)::date,
                           ('1 ' || p_bucket)::interval)::date as bucket
  ),
  s as (select date_trunc(p_bucket, sale_date)::date as k, sum(total) as revenue, sum(liters) as liters,
               sum(round(liters*cost_price,2)) as cogs
          from sales where sale_date between p_from and p_to group by 1),
  p as (select date_trunc(p_bucket, s2.sale_date)::date as k,
               sum(sp.amount) filter (where sp.method='cash') as cash,
               sum(sp.amount) filter (where sp.method='card') as card,
               sum(sp.amount) filter (where sp.method='debt') as debt
          from sale_payments sp join sales s2 on s2.id = sp.sale_id
         where s2.sale_date between p_from and p_to group by 1),
  e as (select date_trunc(p_bucket, expense_date)::date as k, sum(amount) as amt
          from expenses where expense_date between p_from and p_to group by 1),
  o as (select date_trunc(p_bucket, tx_date)::date as k, sum(amount) as amt
          from cash_transactions where source_type='other_income' and tx_date between p_from and p_to group by 1),
  d as (select date_trunc(p_bucket, paid_at)::date as k, sum(amount) as amt
          from debt_payments where paid_at between p_from and p_to group by 1)
  select b.bucket,
         coalesce(s.revenue,0), coalesce(s.cogs,0), coalesce(s.liters,0),
         coalesce(p.cash,0), coalesce(p.card,0), coalesce(p.debt,0),
         coalesce(e.amt,0), coalesce(o.amt,0), coalesce(d.amt,0)
    from b
    left join s on s.k = b.bucket left join p on p.k = b.bucket
    left join e on e.k = b.bucket left join o on o.k = b.bucket left join d on d.k = b.bucket
   order by b.bucket;
end $$;

-- Таңдалған күннің соңындағы қойма қалдығы
create or replace function public.stock_as_of(p_date date)
returns table (product_id uuid, balance numeric)
language sql stable set search_path = public as $$
  select pr.id, coalesce(sum(m.qty) filter (where m.mv_date <= p_date), 0)
    from products pr left join inventory_movements m on m.product_id = pr.id
   group by pr.id;
$$;

create or replace function public.report_series(p_from date, p_to date, p_bucket text default 'day')
returns table (bucket date, revenue numeric, cogs numeric, liters numeric, cash numeric, card numeric,
               debt_sales numeric, expenses numeric, other_income numeric, debt_repaid numeric)
language plpgsql stable set search_path = public as $$
#variable_conflict use_column
begin
  if p_bucket not in ('day','month','year') then raise exception 'Белгісіз кезең'; end if;
  return query
  with b as (
    select generate_series(date_trunc(p_bucket, p_from)::date, date_trunc(p_bucket, p_to)::date,
                           ('1 ' || p_bucket)::interval)::date as bucket
  ),
  s as (select date_trunc(p_bucket, sale_date)::date as k, sum(total) as revenue, sum(liters) as liters,
               sum(round(liters*cost_price,2)) as cogs
          from sales where sale_date between p_from and p_to group by 1),
  p as (select date_trunc(p_bucket, s2.sale_date)::date as k,
               sum(sp.amount) filter (where sp.method='cash') as cash,
               sum(sp.amount) filter (where sp.method='card') as card,
               sum(sp.amount) filter (where sp.method='debt') as debt
          from sale_payments sp join sales s2 on s2.id = sp.sale_id
         where s2.sale_date between p_from and p_to group by 1),
  e as (select date_trunc(p_bucket, expense_date)::date as k, sum(amount) as amt
          from expenses where expense_date between p_from and p_to group by 1),
  o as (select date_trunc(p_bucket, tx_date)::date as k, sum(amount) as amt
          from cash_transactions where source_type='other_income' and tx_date between p_from and p_to group by 1),
  d as (select date_trunc(p_bucket, paid_at)::date as k, sum(amount) as amt
          from debt_payments where paid_at between p_from and p_to and not is_advance group by 1)
  select b.bucket,
         coalesce(s.revenue,0), coalesce(s.cogs,0), coalesce(s.liters,0),
         coalesce(p.cash,0), coalesce(p.card,0), coalesce(p.debt,0),
         coalesce(e.amt,0), coalesce(o.amt,0), coalesce(d.amt,0)
    from b
    left join s on s.k = b.bucket left join p on p.k = b.bucket
    left join e on e.k = b.bucket left join o on o.k = b.bucket left join d on d.k = b.bucket
   order by b.bucket;
end $$;

-- Таңдалған күннің соңындағы қойма қалдығы
create or replace function public.stock_as_of(p_date date)
returns table (product_id uuid, balance numeric)
language sql stable set search_path = public as $$
  select pr.id, coalesce(sum(m.qty) filter (where m.mv_date <= p_date), 0)
    from products pr left join inventory_movements m on m.product_id = pr.id
   group by pr.id;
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
