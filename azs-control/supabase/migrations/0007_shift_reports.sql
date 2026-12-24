-- =====================================================================
-- AZS CONTROL — 0007: бір күнде бірнеше ауысым есебі
-- Ауысым кез келген уақытта ауысады (мысалы 10:00 және 21:00), сондықтан бір күнде бірнеше есеп болады.
-- Әр есеп уақытымен белгіленеді (p_note = 'HH:MM'). Әр есепті жеке жоюға болады.
-- 0001–0006 орындалғаннан кейін бір рет іске қосылады.
-- =====================================================================

create or replace function public.save_day_report(
  p_date date, p_readings jsonb, p_card numeric, p_debt numeric, p_note text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r jsonb; v_d dispensers%rowtype; v_prod products%rowtype;
  v_start numeric; v_end numeric; v_l numeric; v_price numeric; v_t numeric;
  v_total numeric := 0; v_liters numeric := 0; v_n int := 0;
  v_card numeric := round(coalesce(p_card, 0), 2); v_debt numeric := round(coalesce(p_debt, 0), 2);
  v_cardleft numeric; v_debtleft numeric; v_c numeric; v_dd numeric; v_cash numeric;
  v_pay jsonb; v_cust uuid; v_cnt int := 0; v_idx int := 0;
  v_items jsonb := '[]'::jsonb;
  v_note text := 'Күндік есеп' || case when nullif(trim(coalesce(p_note, '')), '') is not null then ' · ' || trim(p_note) else '' end;
begin
  perform _assert_owner();
  if p_date is null then raise exception 'Күнді көрсетіңіз'; end if;
  if p_readings is null or jsonb_typeof(p_readings) <> 'array' or jsonb_array_length(p_readings) = 0 then
    raise exception 'Колонка көрсеткіштерін енгізіңіз';
  end if;
  if exists (select 1 from sales where sale_date = p_date and note = v_note) then
    raise exception 'Бұл уақыттағы есеп (%) сақталып қойған. Басқа уақыт көрсетіңіз немесе алдымен жойыңыз', v_note;
  end if;
  if v_card < 0 or v_debt < 0 then raise exception 'Kaspi мен қарыз сомасы теріс болмауы керек'; end if;

  -- 1-өту: жалпы сома
  for r in select * from jsonb_array_elements(p_readings) loop
    select * into v_d from dispensers where id = (r->>'dispenser_id')::uuid;
    if not found then raise exception 'Колонка табылмады'; end if;
    select * into v_prod from products where id = v_d.product_id;
    v_start := (r->>'start')::numeric; v_end := (r->>'end')::numeric;
    if v_start is null or v_end is null then raise exception '% : көрсеткіштерді енгізіңіз', v_d.name; end if;
    if v_end < v_start then raise exception '%: бүгінгі көрсеткіш (%) кешегіден (%) кем болмауы керек', v_d.name, v_end, v_start; end if;
    v_price := coalesce(nullif(r->>'price', '')::numeric, v_prod.sell_price);
    if v_end - v_start > 0 and (v_price is null or v_price <= 0) then
      raise exception '%: бір литр бағасын көрсетіңіз', v_d.name;
    end if;
    v_total := v_total + round((v_end - v_start) * coalesce(v_price, 0), 2);
    v_liters := v_liters + (v_end - v_start);
  end loop;
  if v_total <= 0 then raise exception 'Литр нөл: ең болмағанда бір колонкада көрсеткіш өзгеруі керек'; end if;
  if v_card + v_debt > v_total then
    raise exception 'Kaspi (%) мен қарыздың (%) қосындысы жалпы сомадан (%) артық болмауы керек', v_card, v_debt, v_total;
  end if;
  v_cash := v_total - v_card - v_debt;

  v_cardleft := v_card; v_debtleft := v_debt;
  for r in select * from jsonb_array_elements(p_readings) loop
    if (r->>'end')::numeric - (r->>'start')::numeric > 0 then v_cnt := v_cnt + 1; end if;
  end loop;
  if v_debt > 0 then v_cust := _unnamed_customer(); end if;

  -- 2-өту: жазу
  for r in select * from jsonb_array_elements(p_readings) loop
    select * into v_d from dispensers where id = (r->>'dispenser_id')::uuid;
    select * into v_prod from products where id = v_d.product_id;
    v_start := (r->>'start')::numeric; v_end := (r->>'end')::numeric; v_l := v_end - v_start;
    v_price := coalesce(nullif(r->>'price', '')::numeric, v_prod.sell_price);
    perform add_meter_reading(v_d.id, p_date, v_start, v_end, p_note);
    if v_l > 0 then
      v_t := round(v_l * v_price, 2);
      v_idx := v_idx + 1;
      if v_idx = v_cnt then
        v_c := v_cardleft; v_dd := v_debtleft;      -- соңғы колонка қалдықты алады (сомалар дәл сақталады)
      else
        v_c := round(v_card * v_t / v_total, 2);    -- қалғандары үлесіне қарай бөлінеді
        v_dd := least(round(v_debt * v_t / v_total, 2), v_t - v_c);
      end if;
      v_cardleft := v_cardleft - v_c; v_debtleft := v_debtleft - v_dd;
      v_pay := '[]'::jsonb;
      if v_t - v_c - v_dd > 0 then v_pay := v_pay || jsonb_build_object('method', 'cash', 'amount', v_t - v_c - v_dd); end if;
      if v_c > 0 then v_pay := v_pay || jsonb_build_object('method', 'card', 'amount', v_c); end if;
      if v_dd > 0 then v_pay := v_pay || jsonb_build_object('method', 'debt', 'amount', v_dd); end if;
      perform create_sale(p_date, v_d.product_id, v_d.id, v_l, v_price, v_pay,
                          case when v_dd > 0 then v_cust else null end, null, null, null,
                          v_note, true);
      v_n := v_n + 1;
      v_items := v_items || jsonb_build_object('dispenser', v_d.name, 'liters', v_l, 'total', v_t);
    end if;
  end loop;

  return jsonb_build_object('total', v_total, 'liters', v_liters, 'cash', v_cash, 'card', v_card, 'debt', v_debt,
                            'sales', v_n, 'items', v_items);
end $$;

-- Бір ауысым есебін жою (күннің басқа есептері қалады)
create or replace function public.delete_shift_report(p_date date, p_label text default null) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_note text := 'Күндік есеп' || case when nullif(trim(coalesce(p_label, '')), '') is not null then ' · ' || trim(p_label) else '' end;
  v_un uuid; r record; n int := 0;
begin
  perform _assert_owner();
  if not exists (select 1 from sales where sale_date = p_date and note = v_note) then raise exception 'Есеп табылмады'; end if;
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

-- Күннің барлық есептерін жою
create or replace function public.delete_day_report(p_date date) returns integer
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  perform _assert_owner();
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
