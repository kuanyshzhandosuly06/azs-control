-- =====================================================================
-- AZS CONTROL — 0005: колонка есептегіштері бойынша күндік есеп
-- Күн соңында әр колонканың кешегі және бүгінгі цифры енгізіледі:
--   литр = бүгінгі − кешегі,  сома = литр × баға,  барлық колонканың сомасы қосылады.
-- Жалпы сомадан Kaspi мен қарыз алынады, қалғаны — қолма-қол.
-- Қарыз алғандардың аттары күн соңында жазылмайды: ол «Аты жазылмаған қарыз» болып тұрады,
-- аттарын кейін біртіндеп бөліп жазасыз (assign_unnamed_debt).
-- 0001–0004 орындалғаннан кейін бір рет іске қосылады.
-- =====================================================================

create or replace function public._unnamed_customer() returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  select id into v from customers where full_name = 'Аты жазылмаған қарыз' order by created_at limit 1;
  if v is null then
    insert into customers (full_name, note) values ('Аты жазылмаған қарыз', 'Күндік есептегі жалпы қарыз. Аттарын кейін бөліп жазыңыз')
      returning id into v;
  end if;
  return v;
end $$;

-- p_readings: [{dispenser_id, start, end, price?}]
-- Әр колонкаға есептегіш көрсеткіші мен сатылым жасалады. Бәрі немесе ешқайсысы.
-- Kaspi мен қарыз колонкаларға тізбектей бөлінеді, қалғаны қолма-қол болады (жалпы сомалар дәл сақталады).
create or replace function public.save_day_report(
  p_date date, p_readings jsonb, p_card numeric, p_debt numeric, p_note text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r jsonb; v_d dispensers%rowtype; v_prod products%rowtype;
  v_start numeric; v_end numeric; v_l numeric; v_price numeric; v_t numeric;
  v_total numeric := 0; v_liters numeric := 0; v_n int := 0;
  v_card numeric := round(coalesce(p_card, 0), 2); v_debt numeric := round(coalesce(p_debt, 0), 2);
  v_cardleft numeric; v_debtleft numeric; v_c numeric; v_dd numeric; v_cash numeric;
  v_pay jsonb; v_cust uuid;
  v_items jsonb := '[]'::jsonb;
begin
  perform _assert_owner();
  if p_date is null then raise exception 'Күнді көрсетіңіз'; end if;
  if p_readings is null or jsonb_typeof(p_readings) <> 'array' or jsonb_array_length(p_readings) = 0 then
    raise exception 'Колонка көрсеткіштерін енгізіңіз';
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
      v_c := least(v_t, v_cardleft); v_cardleft := v_cardleft - v_c;
      v_dd := least(v_t - v_c, v_debtleft); v_debtleft := v_debtleft - v_dd;
      v_pay := '[]'::jsonb;
      if v_t - v_c - v_dd > 0 then v_pay := v_pay || jsonb_build_object('method', 'cash', 'amount', v_t - v_c - v_dd); end if;
      if v_c > 0 then v_pay := v_pay || jsonb_build_object('method', 'card', 'amount', v_c); end if;
      if v_dd > 0 then v_pay := v_pay || jsonb_build_object('method', 'debt', 'amount', v_dd); end if;
      perform create_sale(p_date, v_d.product_id, v_d.id, v_l, v_price, v_pay,
                          case when v_dd > 0 then v_cust else null end, null, null, null,
                          coalesce(nullif(trim(coalesce(p_note, '')), ''), 'Күндік есеп'), true);
      v_n := v_n + 1;
      v_items := v_items || jsonb_build_object('dispenser', v_d.name, 'liters', v_l, 'total', v_t);
    end if;
  end loop;

  return jsonb_build_object('total', v_total, 'liters', v_liters, 'cash', v_cash, 'card', v_card, 'debt', v_debt,
                            'sales', v_n, 'items', v_items);
end $$;

-- Аты жазылмаған қарыз күндер бойынша: [{day, amount}]
create or replace function public.unnamed_debt_days() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('day', day, 'amount', amt) order by day desc), '[]'::jsonb)
    from (select d.debt_date as day, sum(d.amount) as amt
            from customer_debts d join customers c on c.id = d.customer_id
           where c.full_name = 'Аты жазылмаған қарыз' group by d.debt_date having sum(d.amount) > 0) x;
$$;

-- Күннің жалпы қарызын нақты адамдарға бөлу (біртіндеп, бірнеше рет жасауға болады)
-- p_rows: [{name, customer_id?, phone?, amount, note?}]
create or replace function public.assign_unnamed_debt(p_date date, p_rows jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_un uuid; r jsonb; i int := 0; v_amt numeric; v_left numeric; v_cust uuid; v_take numeric; d record;
  v_sum numeric := 0; v_avail numeric;
begin
  perform _assert_owner();
  select id into v_un from customers where full_name = 'Аты жазылмаған қарыз' order by created_at limit 1;
  if v_un is null then raise exception 'Аты жазылмаған қарыз жоқ'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'Кемінде бір адамды енгізіңіз';
  end if;
  select coalesce(sum(amount), 0) into v_avail from customer_debts where customer_id = v_un and debt_date = p_date;
  for r in select * from jsonb_array_elements(p_rows) loop
    v_sum := v_sum + round((r->>'amount')::numeric, 2);
  end loop;
  if v_sum > v_avail then
    raise exception 'Енгізілген сома (%) сол күнгі аты жазылмаған қарыздан (%) артық болмауы керек', v_sum, v_avail;
  end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    v_amt := round((r->>'amount')::numeric, 2);
    if v_amt is null or v_amt <= 0 then raise exception '% жол: сома нөлден үлкен болуы керек', i; end if;
    v_cust := _find_or_create_customer(nullif(r->>'customer_id', '')::uuid, r->>'name', r->>'phone');
    if v_cust = v_un then raise exception '% жол: нақты адамның атын жазыңыз', i; end if;
    -- аты жазылмаған қарыздан азайту (ескіден жаңаға қарай)
    v_left := v_amt;
    for d in select id, amount from customer_debts where customer_id = v_un and debt_date = p_date order by created_at, id loop
      exit when v_left <= 0;
      v_take := least(d.amount, v_left);
      if v_take = d.amount then delete from customer_debts where id = d.id;
      else update customer_debts set amount = amount - v_take where id = d.id; end if;
      v_left := v_left - v_take;
    end loop;
    insert into customer_debts (customer_id, sale_id, debt_date, product_id, liters, amount, note)
      values (v_cust, null, p_date, null, 0, v_amt, coalesce(nullif(trim(coalesce(r->>'note', '')), ''), 'Күндік есептен бөлінді'));
  end loop;
  perform _check_customer_balance(v_un);
  return i;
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
