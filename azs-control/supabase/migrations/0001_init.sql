-- =====================================================================
-- AZS CONTROL — деректер базасының құрылымы
-- Жанармай құю бекетін басқару және қаржылық есеп жүйесі
-- Барлық қаржылық операциялар тек транзакциялық функциялар (RPC) арқылы жасалады.
-- =====================================================================

-- ---------- Пайдаланушы рөлі (тек OWNER) ----------
create table public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  role       text not null default 'owner' check (role in ('owner')),
  full_name  text,
  created_at timestamptz not null default now()
);

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'owner');
$$;

-- Бірінші құрылған пайдаланушы ғана OWNER болады. Басқалар еш деректі көре алмайды.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.profiles) then
    insert into public.profiles (id, role, full_name) values (new.id, 'owner', 'Иесі');
  end if;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- Өнімдер ----------
create table public.products (
  id             uuid primary key default gen_random_uuid(),
  code           text unique not null,
  name           text not null,
  kind           text not null check (kind in ('fuel','oil')),
  brand          text,
  unit           text not null default 'л',
  sell_price     numeric(14,2) not null default 0 check (sell_price >= 0),
  purchase_price numeric(14,2) not null default 0 check (purchase_price >= 0), -- соңғы сатып алу бағасы
  cost_price     numeric(14,4) not null default 0 check (cost_price >= 0),     -- орташа өлшенген өзіндік құн
  min_stock      numeric(14,3) not null default 0 check (min_stock >= 0),
  is_active      boolean not null default true,
  sort_order     int not null default 100,
  created_at     timestamptz not null default now()
);

-- ---------- Колонкалар ----------
create table public.dispensers (
  id          uuid primary key default gen_random_uuid(),
  number      int  unique not null check (number > 0),
  name        text not null,
  product_id  uuid not null references public.products(id),
  meter_start numeric(14,3) not null default 0 check (meter_start >= 0), -- бастапқы есептегіш
  meter_last  numeric(14,3) not null default 0 check (meter_last >= 0),  -- соңғы есептегіш
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);

create table public.dispenser_readings (
  id            uuid primary key default gen_random_uuid(),
  dispenser_id  uuid not null references public.dispensers(id),
  reading_date  date not null,
  start_reading numeric(14,3) not null check (start_reading >= 0),
  end_reading   numeric(14,3) not null,
  liters        numeric(14,3) generated always as (end_reading - start_reading) stored,
  note          text,
  created_at    timestamptz not null default now(),
  check (end_reading >= start_reading)
);

-- ---------- Клиенттер (қарыз алушылар) ----------
create table public.customers (
  id         uuid primary key default gen_random_uuid(),
  full_name  text not null check (length(trim(full_name)) > 0),
  phone      text,
  car_number text,
  note       text,
  created_at timestamptz not null default now()
);

-- ---------- Сатылым ----------
create table public.sales (
  id            uuid primary key default gen_random_uuid(),
  sale_date     date not null,
  product_id    uuid not null references public.products(id),
  dispenser_id  uuid references public.dispensers(id),
  liters        numeric(14,3) not null check (liters > 0),
  price         numeric(14,2) not null check (price >= 0),
  total         numeric(14,2) not null check (total > 0),
  cost_price    numeric(14,4) not null default 0,   -- сатылған сәттегі өзіндік құн
  customer_id   uuid references public.customers(id),
  customer_name text,
  note          text,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  check (total = round(liters * price, 2))
);

create table public.sale_payments (
  id      uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id) on delete cascade,
  method  text not null check (method in ('cash','card','debt')),
  amount  numeric(14,2) not null check (amount > 0)
);

-- ---------- Жанармай сатып алу ----------
create table public.purchases (
  id            uuid primary key default gen_random_uuid(),
  purchase_date date not null,
  product_id    uuid not null references public.products(id),
  liters        numeric(14,3) not null check (liters > 0),
  unit_price    numeric(14,2) not null check (unit_price >= 0),
  total         numeric(14,2) not null check (total >= 0),
  supplier      text,
  note          text,
  created_at    timestamptz not null default now(),
  check (total = round(liters * unit_price, 2))
);

-- ---------- Қойма ----------
create table public.inventory (
  product_id     uuid primary key references public.products(id),
  opening_qty    numeric(14,3) not null default 0,
  received_qty   numeric(14,3) not null default 0,
  sold_qty       numeric(14,3) not null default 0,
  adjustment_qty numeric(14,3) not null default 0,
  -- Соңғы қалдық = Бастапқы + Келген − Сатылған − Түзету
  balance        numeric(14,3) generated always as (opening_qty + received_qty - sold_qty - adjustment_qty) stored,
  updated_at     timestamptz not null default now()
);

create table public.inventory_movements (
  id         uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id),
  mv_date    date not null,
  type       text not null check (type in ('opening','purchase','sale','adjustment')),
  qty        numeric(14,3) not null,  -- қалдыққа әсері (+ көбейтеді, − азайтады)
  ref_id     uuid,
  note       text,
  created_at timestamptz not null default now()
);

-- ---------- Қарыздар ----------
create table public.customer_debts (
  id          uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id),
  sale_id     uuid not null references public.sales(id) on delete cascade,
  debt_date   date not null,
  product_id  uuid not null references public.products(id),
  liters      numeric(14,3) not null default 0,
  amount      numeric(14,2) not null check (amount > 0),
  note        text,
  created_at  timestamptz not null default now()
);

create table public.debt_payments (
  id          uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id),
  paid_at     date not null,
  amount      numeric(14,2) not null check (amount > 0),
  method      text not null check (method in ('cash','card')),
  note        text,
  created_at  timestamptz not null default now()
);

-- ---------- Шығындар ----------
create table public.expenses (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (length(trim(title)) > 0),
  amount       numeric(14,2) not null check (amount > 0),
  expense_date date not null,
  category     text not null check (category in ('salary','electricity','repair','transport','rent','tax','other')),
  method       text not null default 'cash' check (method in ('cash','card')),
  note         text,
  created_at   timestamptz not null default now()
);

-- ---------- Касса қозғалысы ----------
create table public.cash_transactions (
  id          uuid primary key default gen_random_uuid(),
  tx_date     date not null,
  direction   text not null check (direction in ('in','out')),
  method      text not null check (method in ('cash','card')),
  amount      numeric(14,2) not null check (amount > 0),
  source_type text not null check (source_type in ('sale','debt_payment','purchase','expense','other_income')),
  ref_id      uuid,
  title       text,
  note        text,
  created_at  timestamptz not null default now()
);

-- ---------- Өзгерістер тарихы ----------
create table public.audit_logs (
  id         bigint generated always as identity primary key,
  table_name text not null,
  record_id  text,
  action     text not null,
  old_data   jsonb,
  new_data   jsonb,
  user_id    uuid default auth.uid(),
  created_at timestamptz not null default now()
);

-- ---------- Индекстер ----------
create index on public.sales (sale_date);
create index on public.sales (product_id);
create index on public.sales (dispenser_id);
create index on public.sale_payments (sale_id);
create index on public.purchases (purchase_date);
create index on public.inventory_movements (product_id, mv_date);
create index on public.inventory_movements (ref_id);
create index on public.customer_debts (customer_id);
create index on public.customer_debts (sale_id);
create index on public.debt_payments (customer_id);
create index on public.debt_payments (paid_at);
create index on public.expenses (expense_date);
create index on public.cash_transactions (tx_date);
create index on public.cash_transactions (source_type, ref_id);
create index on public.dispenser_readings (dispenser_id, reading_date);
create index on public.customers (lower(full_name));
create index on public.audit_logs (created_at desc);

-- ---------- Қойма жолын автоматты құру ----------
create or replace function public.create_inventory_row() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.inventory (product_id) values (new.id) on conflict do nothing;
  return new;
end $$;
create trigger products_inventory after insert on public.products
  for each row execute function public.create_inventory_row();

-- ---------- Аудит триггері ----------
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    insert into public.audit_logs(table_name, record_id, action, old_data)
      values (tg_table_name, to_jsonb(old)->>'id', 'DELETE', to_jsonb(old));
    return old;
  elsif tg_op = 'UPDATE' then
    insert into public.audit_logs(table_name, record_id, action, old_data, new_data)
      values (tg_table_name, to_jsonb(new)->>'id', 'UPDATE', to_jsonb(old), to_jsonb(new));
    return new;
  else
    insert into public.audit_logs(table_name, record_id, action, new_data)
      values (tg_table_name, to_jsonb(new)->>'id', 'INSERT', to_jsonb(new));
    return new;
  end if;
end $$;

do $$
declare t text;
begin
  foreach t in array array['products','dispensers','dispenser_readings','customers','sales','sale_payments',
                           'purchases','customer_debts','debt_payments','expenses','cash_transactions']
  loop
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$s
                    for each row execute function public.audit_row()', t);
  end loop;
end $$;

-- =====================================================================
-- ІШКІ ФУНКЦИЯЛАР (клиентке ашылмайды)
-- =====================================================================
create or replace function public._assert_owner() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_owner() then
    raise exception 'Рұқсат жоқ: бұл әрекетті тек бекет иесі орындай алады';
  end if;
end $$;

-- Қойма қалдығын қозғалыстардан қайта есептеу
create or replace function public._recalc_inventory(p_product uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into inventory (product_id) values (p_product) on conflict do nothing;
  update inventory i set
    opening_qty    = coalesce((select sum(qty)  from inventory_movements m where m.product_id = p_product and m.type = 'opening'), 0),
    received_qty   = coalesce((select sum(qty)  from inventory_movements m where m.product_id = p_product and m.type = 'purchase'), 0),
    sold_qty       = coalesce((select -sum(qty) from inventory_movements m where m.product_id = p_product and m.type = 'sale'), 0),
    adjustment_qty = coalesce((select -sum(qty) from inventory_movements m where m.product_id = p_product and m.type = 'adjustment'), 0),
    updated_at     = now()
  where i.product_id = p_product;
end $$;

create or replace function public._check_customer_balance(p_customer uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v numeric;
begin
  if p_customer is null then return; end if;
  select coalesce((select sum(amount) from customer_debts where customer_id = p_customer), 0)
       - coalesce((select sum(amount) from debt_payments  where customer_id = p_customer), 0) into v;
  if v < 0 then
    raise exception 'Бұл әрекет мүмкін емес: клиенттің төлеген сомасы қарызынан артық болып кетеді. Алдымен төлемді түзетіңіз';
  end if;
end $$;

create or replace function public._sale_apply(
  p_id uuid, p_date date, p_product uuid, p_dispenser uuid, p_liters numeric, p_price numeric,
  p_payments jsonb, p_customer_id uuid, p_customer_name text, p_customer_phone text, p_car text,
  p_note text, p_cost numeric, p_allow_negative boolean
) returns uuid  -- қарыз клиентінің id
language plpgsql security definer set search_path = public as $$
declare
  v_total  numeric(14,2);
  v_sum    numeric(14,2) := 0;
  v_debt   numeric(14,2) := 0;
  v_p      jsonb;
  v_method text;
  v_amount numeric(14,2);
  v_cust   uuid := p_customer_id;
  v_disp   uuid := p_dispenser;
  v_kind   text;
  v_bal    numeric;
  v_buyer  text := nullif(trim(coalesce(p_customer_name, '')), '');
begin
  select kind into v_kind from products where id = p_product;
  if v_kind is null then raise exception 'Өнім табылмады'; end if;
  if p_date is null then raise exception 'Күнді көрсетіңіз'; end if;
  if p_liters is null or p_liters <= 0 then raise exception 'Литр саны нөлден үлкен болуы керек'; end if;
  if p_price is null or p_price < 0 then raise exception 'Бір литр бағасы дұрыс емес'; end if;
  v_total := round(p_liters * p_price, 2);
  if v_total <= 0 then raise exception 'Жалпы сома нөлден үлкен болуы керек (бағаны тексеріңіз)'; end if;

  if v_kind = 'fuel' then
    if v_disp is null then
      select id into v_disp from dispensers where product_id = p_product and is_active order by number limit 1;
    elsif not exists (select 1 from dispensers where id = v_disp and product_id = p_product) then
      raise exception 'Таңдалған колонка бұл жанармай түріне сәйкес емес';
    end if;
  else
    v_disp := null;
  end if;

  if p_payments is null or jsonb_typeof(p_payments) <> 'array' or jsonb_array_length(p_payments) = 0 then
    raise exception 'Төлем түрін көрсетіңіз';
  end if;
  for v_p in select * from jsonb_array_elements(p_payments) loop
    v_method := v_p->>'method';
    v_amount := round((v_p->>'amount')::numeric, 2);
    if v_method is null or v_method not in ('cash','card','debt') then raise exception 'Белгісіз төлем түрі'; end if;
    if v_amount is null or v_amount <= 0 then raise exception 'Әр төлемнің сомасы нөлден үлкен болуы керек'; end if;
    v_sum := v_sum + v_amount;
    if v_method = 'debt' then v_debt := v_debt + v_amount; end if;
  end loop;
  if v_sum <> v_total then
    raise exception 'Төлемдер сомасы (%) жалпы сомаға (%) тең болуы керек', v_sum, v_total;
  end if;

  if v_debt > 0 then
    if v_cust is null then
      if v_buyer is null then raise exception 'Қарызға сату үшін сатып алушының аты-жөнін көрсетіңіз'; end if;
      -- Бір адам — бір карточка: дәл сондай аты (және телефоны) бар клиент болса, соған қосамыз
      if nullif(trim(coalesce(p_customer_phone, '')), '') is not null then
        select id into v_cust from customers
         where lower(trim(full_name)) = lower(v_buyer) and phone = trim(p_customer_phone)
         order by created_at limit 1;
      elsif (select count(*) from customers where lower(trim(full_name)) = lower(v_buyer)) = 1 then
        select id into v_cust from customers where lower(trim(full_name)) = lower(v_buyer);
      end if;
    end if;
    if v_cust is null then
      insert into customers (full_name, phone, car_number)
        values (v_buyer, nullif(trim(coalesce(p_customer_phone, '')), ''), nullif(trim(coalesce(p_car, '')), ''))
        returning id into v_cust;
    end if;
    if not exists (select 1 from customers where id = v_cust) then
      raise exception 'Клиент табылмады';
    end if;
    if v_buyer is null then select full_name into v_buyer from customers where id = v_cust; end if;
  end if;

  insert into sales (id, sale_date, product_id, dispenser_id, liters, price, total, cost_price,
                     customer_id, customer_name, note)
    values (p_id, p_date, p_product, v_disp, p_liters, p_price, v_total, coalesce(p_cost, 0),
            v_cust, v_buyer, nullif(trim(coalesce(p_note, '')), ''));

  for v_p in select * from jsonb_array_elements(p_payments) loop
    v_method := v_p->>'method';
    v_amount := round((v_p->>'amount')::numeric, 2);
    insert into sale_payments (sale_id, method, amount) values (p_id, v_method, v_amount);
    if v_method = 'debt' then
      insert into customer_debts (customer_id, sale_id, debt_date, product_id, liters, amount)
        values (v_cust, p_id, p_date, p_product, round(p_liters * v_amount / v_total, 3), v_amount);
    else
      insert into cash_transactions (tx_date, direction, method, amount, source_type, ref_id, title)
        values (p_date, 'in', v_method, v_amount, 'sale', p_id, 'Сатылым');
    end if;
  end loop;

  insert into inventory_movements (product_id, mv_date, type, qty, ref_id, note)
    values (p_product, p_date, 'sale', -p_liters, p_id, 'Сатылым');
  perform _recalc_inventory(p_product);

  select balance into v_bal from inventory where product_id = p_product;
  if v_bal < 0 and not p_allow_negative then
    raise exception 'Қоймада өнім жеткіліксіз. Қазіргі қалдық: % л', (v_bal + p_liters);
  end if;
  return v_cust;
end $$;

-- Сатылымның барлық әсерін қайтару; қарыз клиентін қайтарады
create or replace function public._sale_remove(p_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_product uuid; v_cust uuid;
begin
  select product_id into v_product from sales where id = p_id;
  if v_product is null then raise exception 'Сатылым табылмады'; end if;
  select customer_id into v_cust from customer_debts where sale_id = p_id limit 1;
  delete from inventory_movements where ref_id = p_id and type = 'sale';
  delete from cash_transactions   where ref_id = p_id and source_type = 'sale';
  delete from sales where id = p_id;  -- sale_payments және customer_debts каскадты түрде өшеді
  perform _recalc_inventory(v_product);
  return v_cust;
end $$;

-- =====================================================================
-- RPC: САТЫЛЫМ
-- =====================================================================
create or replace function public.create_sale(
  p_date date, p_product uuid, p_dispenser uuid, p_liters numeric, p_price numeric, p_payments jsonb,
  p_customer_id uuid default null, p_customer_name text default null, p_customer_phone text default null,
  p_car text default null, p_note text default null, p_allow_negative boolean default false
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid := gen_random_uuid(); v_cost numeric; v_cust uuid;
begin
  perform _assert_owner();
  select cost_price into v_cost from products where id = p_product;
  v_cust := _sale_apply(v_id, p_date, p_product, p_dispenser, p_liters, p_price, p_payments,
                        p_customer_id, p_customer_name, p_customer_phone, p_car, p_note, v_cost, p_allow_negative);
  return v_id;
end $$;

create or replace function public.update_sale(
  p_id uuid, p_date date, p_product uuid, p_dispenser uuid, p_liters numeric, p_price numeric, p_payments jsonb,
  p_customer_id uuid default null, p_customer_name text default null, p_customer_phone text default null,
  p_car text default null, p_note text default null, p_allow_negative boolean default false
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_old sales%rowtype; v_cost numeric; v_old_cust uuid; v_new_cust uuid;
begin
  perform _assert_owner();
  select * into v_old from sales where id = p_id;
  if not found then raise exception 'Сатылым табылмады'; end if;
  if v_old.product_id = p_product then
    v_cost := v_old.cost_price;
  else
    select cost_price into v_cost from products where id = p_product;
  end if;
  v_old_cust := _sale_remove(p_id);
  v_new_cust := _sale_apply(p_id, p_date, p_product, p_dispenser, p_liters, p_price, p_payments,
                            p_customer_id, p_customer_name, p_customer_phone, p_car, p_note, v_cost, p_allow_negative);
  perform _check_customer_balance(v_old_cust);
  perform _check_customer_balance(v_new_cust);
  return p_id;
end $$;

create or replace function public.delete_sale(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_cust uuid;
begin
  perform _assert_owner();
  v_cust := _sale_remove(p_id);
  perform _check_customer_balance(v_cust);
end $$;

-- =====================================================================
-- RPC: ЖАНАРМАЙ САТЫП АЛУ ЖӘНЕ ҚОЙМА
-- =====================================================================
create or replace function public.create_purchase(
  p_date date, p_product uuid, p_liters numeric, p_unit_price numeric,
  p_supplier text default null, p_note text default null, p_method text default 'cash'
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := gen_random_uuid(); v_total numeric(14,2); v_stock numeric; v_cost numeric; v_new numeric;
begin
  perform _assert_owner();
  if p_date is null then raise exception 'Күнді көрсетіңіз'; end if;
  if p_liters is null or p_liters <= 0 then raise exception 'Литр саны нөлден үлкен болуы керек'; end if;
  if p_unit_price is null or p_unit_price < 0 then raise exception 'Сатып алу бағасы дұрыс емес'; end if;
  if p_method not in ('cash','card') then raise exception 'Белгісіз төлем түрі'; end if;
  select cost_price into v_cost from products where id = p_product;
  if not found then raise exception 'Өнім табылмады'; end if;
  select coalesce(balance, 0) into v_stock from inventory where product_id = p_product;
  v_total := round(p_liters * p_unit_price, 2);

  -- орташа өлшенген өзіндік құн
  if coalesce(v_stock, 0) <= 0 then v_new := p_unit_price;
  else v_new := (v_stock * v_cost + p_liters * p_unit_price) / (v_stock + p_liters);
  end if;

  insert into purchases (id, purchase_date, product_id, liters, unit_price, total, supplier, note)
    values (v_id, p_date, p_product, p_liters, p_unit_price, v_total,
            nullif(trim(coalesce(p_supplier, '')), ''), nullif(trim(coalesce(p_note, '')), ''));
  insert into inventory_movements (product_id, mv_date, type, qty, ref_id, note)
    values (p_product, p_date, 'purchase', p_liters, v_id, 'Сатып алу');
  perform _recalc_inventory(p_product);
  update products set cost_price = round(v_new, 4), purchase_price = p_unit_price where id = p_product;
  if v_total > 0 then
    insert into cash_transactions (tx_date, direction, method, amount, source_type, ref_id, title)
      values (p_date, 'out', p_method, v_total, 'purchase', v_id, 'Жанармай сатып алу');
  end if;
  return v_id;
end $$;

create or replace function public.delete_purchase(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_product uuid; v_bal numeric;
begin
  perform _assert_owner();
  select product_id into v_product from purchases where id = p_id;
  if v_product is null then raise exception 'Сатып алу операциясы табылмады'; end if;
  delete from inventory_movements where ref_id = p_id and type = 'purchase';
  delete from cash_transactions   where ref_id = p_id and source_type = 'purchase';
  delete from purchases where id = p_id;
  perform _recalc_inventory(v_product);
  select balance into v_bal from inventory where product_id = v_product;
  if v_bal < 0 then
    raise exception 'Бұл операцияны жоюға болмайды: қойма қалдығы теріс болып кетеді (% л)', v_bal;
  end if;
end $$;

-- Бастапқы қалдықты орнату
create or replace function public.set_opening_stock(p_product uuid, p_qty numeric, p_cost numeric default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform _assert_owner();
  if p_qty is null or p_qty < 0 then raise exception 'Бастапқы қалдық теріс болмауы керек'; end if;
  delete from inventory_movements where product_id = p_product and type = 'opening';
  if p_qty > 0 then
    insert into inventory_movements (product_id, mv_date, type, qty, note)
      values (p_product, date '2000-01-01', 'opening', p_qty, 'Бастапқы қалдық');
  end if;
  perform _recalc_inventory(p_product);
  if p_cost is not null and p_cost >= 0 then
    update products set cost_price = p_cost where id = p_product;
  end if;
end $$;

-- Түзету: оң сан қалдықты азайтады (шығын, ағып кету), теріс сан көбейтеді
create or replace function public.adjust_inventory(p_product uuid, p_qty numeric, p_date date, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid := gen_random_uuid();
begin
  perform _assert_owner();
  if p_qty is null or p_qty = 0 then raise exception 'Түзету көлемін көрсетіңіз'; end if;
  insert into inventory_movements (id, product_id, mv_date, type, qty, note)
    values (v_id, p_product, coalesce(p_date, current_date), 'adjustment', -p_qty, nullif(trim(coalesce(p_note,'')), ''));
  perform _recalc_inventory(p_product);
  return v_id;
end $$;

create or replace function public.delete_adjustment(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_product uuid;
begin
  perform _assert_owner();
  select product_id into v_product from inventory_movements where id = p_id and type = 'adjustment';
  if v_product is null then raise exception 'Түзету табылмады'; end if;
  delete from inventory_movements where id = p_id;
  perform _recalc_inventory(v_product);
end $$;

-- =====================================================================
-- RPC: КОЛОНКА ЕСЕПТЕГІШІ
-- =====================================================================
create or replace function public._sync_meter(p_dispenser uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update dispensers d set meter_last = coalesce(
    (select end_reading from dispenser_readings r where r.dispenser_id = d.id
      order by reading_date desc, created_at desc limit 1), d.meter_start)
  where d.id = p_dispenser;
end $$;

create or replace function public.add_meter_reading(
  p_dispenser uuid, p_date date, p_start numeric, p_end numeric, p_note text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid := gen_random_uuid();
begin
  perform _assert_owner();
  if p_start is null or p_end is null then raise exception 'Бастапқы және соңғы көрсеткішті енгізіңіз'; end if;
  if p_start < 0 or p_end < 0 then raise exception 'Көрсеткіш теріс болмауы керек'; end if;
  if p_end < p_start then
    raise exception 'Қате: соңғы көрсеткіш (%) бастапқыдан (%) кем болмауы керек', p_end, p_start;
  end if;
  if not exists (select 1 from dispensers where id = p_dispenser) then raise exception 'Колонка табылмады'; end if;
  insert into dispenser_readings (id, dispenser_id, reading_date, start_reading, end_reading, note)
    values (v_id, p_dispenser, p_date, p_start, p_end, nullif(trim(coalesce(p_note,'')), ''));
  perform _sync_meter(p_dispenser);
  return v_id;
end $$;

create or replace function public.delete_meter_reading(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_d uuid;
begin
  perform _assert_owner();
  select dispenser_id into v_d from dispenser_readings where id = p_id;
  if v_d is null then raise exception 'Көрсеткіш табылмады'; end if;
  delete from dispenser_readings where id = p_id;
  perform _sync_meter(v_d);
end $$;

-- =====================================================================
-- RPC: ҚАРЫЗ ҚАЙТАРУ
-- =====================================================================
create or replace function public.customer_balance(p_customer uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((select sum(amount) from customer_debts where customer_id = p_customer), 0)
       - coalesce((select sum(amount) from debt_payments  where customer_id = p_customer), 0);
$$;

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
    raise exception 'Төлем сомасы қалған қарыздан (% ₸) артық болмауы керек', v_bal;
  end if;
  insert into debt_payments (id, customer_id, paid_at, amount, method, note)
    values (v_id, p_customer, coalesce(p_date, current_date), round(p_amount, 2), p_method,
            nullif(trim(coalesce(p_note,'')), ''));
  -- Қарыз қайтарымы сатылым емес: тек касса қозғалысы
  insert into cash_transactions (tx_date, direction, method, amount, source_type, ref_id, title)
    values (coalesce(p_date, current_date), 'in', p_method, round(p_amount, 2), 'debt_payment', v_id, 'Қарыз қайтарымы');
  return v_id;
end $$;

create or replace function public.delete_debt_payment(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _assert_owner();
  if not exists (select 1 from debt_payments where id = p_id) then raise exception 'Төлем табылмады'; end if;
  delete from cash_transactions where ref_id = p_id and source_type = 'debt_payment';
  delete from debt_payments where id = p_id;
end $$;

-- =====================================================================
-- RPC: ШЫҒЫН ЖӘНЕ БАСҚА КІРІС
-- =====================================================================
create or replace function public.create_expense(
  p_title text, p_amount numeric, p_date date, p_category text,
  p_note text default null, p_method text default 'cash'
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid := gen_random_uuid();
begin
  perform _assert_owner();
  insert into expenses (id, title, amount, expense_date, category, method, note)
    values (v_id, trim(p_title), round(p_amount, 2), p_date, p_category, coalesce(p_method, 'cash'),
            nullif(trim(coalesce(p_note,'')), ''));
  insert into cash_transactions (tx_date, direction, method, amount, source_type, ref_id, title)
    values (p_date, 'out', coalesce(p_method, 'cash'), round(p_amount, 2), 'expense', v_id, trim(p_title));
  return v_id;
end $$;

create or replace function public.update_expense(
  p_id uuid, p_title text, p_amount numeric, p_date date, p_category text,
  p_note text default null, p_method text default 'cash'
) returns void language plpgsql security definer set search_path = public as $$
begin
  perform _assert_owner();
  update expenses set title = trim(p_title), amount = round(p_amount, 2), expense_date = p_date,
         category = p_category, method = coalesce(p_method, 'cash'), note = nullif(trim(coalesce(p_note,'')), '')
   where id = p_id;
  if not found then raise exception 'Шығын табылмады'; end if;
  delete from cash_transactions where ref_id = p_id and source_type = 'expense';
  insert into cash_transactions (tx_date, direction, method, amount, source_type, ref_id, title)
    values (p_date, 'out', coalesce(p_method, 'cash'), round(p_amount, 2), 'expense', p_id, trim(p_title));
end $$;

create or replace function public.delete_expense(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _assert_owner();
  delete from cash_transactions where ref_id = p_id and source_type = 'expense';
  delete from expenses where id = p_id;
  if not found then raise exception 'Шығын табылмады'; end if;
end $$;

create or replace function public.create_income(
  p_title text, p_amount numeric, p_date date, p_method text default 'cash', p_note text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid := gen_random_uuid();
begin
  perform _assert_owner();
  if p_amount is null or p_amount <= 0 then raise exception 'Сома нөлден үлкен болуы керек'; end if;
  if p_title is null or length(trim(p_title)) = 0 then raise exception 'Атауын көрсетіңіз'; end if;
  insert into cash_transactions (id, tx_date, direction, method, amount, source_type, ref_id, title, note)
    values (v_id, p_date, 'in', coalesce(p_method, 'cash'), round(p_amount, 2), 'other_income', v_id,
            trim(p_title), nullif(trim(coalesce(p_note,'')), ''));
  return v_id;
end $$;

create or replace function public.delete_income(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _assert_owner();
  delete from cash_transactions where id = p_id and source_type = 'other_income';
  if not found then raise exception 'Кіріс табылмады'; end if;
end $$;

-- =====================================================================
-- ЕСЕПТЕР
-- Жалпы пайда = Сатылым түсімі − Сатылған өнімнің өзіндік құны
-- Таза пайда  = Жалпы пайда + Басқа кіріс − Шығындар
-- (жанармай сатып алу құны шығынға екінші рет қосылмайды: ол өзіндік құн арқылы есептеледі)
-- =====================================================================
create or replace function public.report_summary(p_from date, p_to date) returns jsonb
language plpgsql stable set search_path = public as $$
declare
  v_revenue numeric; v_liters numeric; v_cogs numeric;
  v_cash numeric; v_card numeric; v_debt numeric;
  v_other numeric; v_exp numeric; v_exp_cat jsonb;
  v_pur numeric; v_pur_l numeric;
  v_dr numeric; v_dr_cash numeric; v_dr_card numeric;
  v_byp jsonb; v_byd jsonb;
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
    into v_dr, v_dr_cash, v_dr_card from debt_payments where paid_at between p_from and p_to;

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
    'debt_repaid', v_dr, 'debt_repaid_cash', v_dr_cash, 'debt_repaid_card', v_dr_card,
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

-- Таңдалған күнге барлық адамдардың қалған қарызы
create or replace function public.debt_as_of(p_date date) returns numeric
language sql stable set search_path = public as $$
  select coalesce((select sum(amount) from customer_debts where debt_date <= p_date), 0)
       - coalesce((select sum(amount) from debt_payments  where paid_at   <= p_date), 0);
$$;

-- Резервтік көшірме (JSON)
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
    'audit_logs', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from audit_logs t)
  );
end $$;

-- ---------- Клиент қарыздарының жиынтық көрінісі ----------
create view public.customer_balances with (security_invoker = true) as
select c.id, c.full_name, c.phone, c.car_number, c.created_at,
       coalesce(d.total_debt, 0) as total_debt,
       coalesce(d.liters, 0)     as liters,
       d.last_debt_date,
       coalesce(p.total_paid, 0) as total_paid,
       p.last_payment_date,
       coalesce(d.total_debt, 0) - coalesce(p.total_paid, 0) as balance
  from public.customers c
  left join (select customer_id, sum(amount) total_debt, sum(liters) liters, max(debt_date) last_debt_date
               from public.customer_debts group by customer_id) d on d.customer_id = c.id
  left join (select customer_id, sum(amount) total_paid, max(paid_at) last_payment_date
               from public.debt_payments group by customer_id) p on p.customer_id = c.id;

-- =====================================================================
-- ҚАУІПСІЗДІК: Row Level Security
-- Тек OWNER оқи алады. Қаржылық кестелерге тікелей жазуға тыйым:
-- олар тек жоғарыдағы RPC функциялар арқылы өзгереді (тұтастық кепілі).
-- =====================================================================
do $$
declare t text;
begin
  foreach t in array array['profiles','products','dispensers','dispenser_readings','customers','sales','sale_payments',
                           'purchases','inventory','inventory_movements','customer_debts','debt_payments',
                           'expenses','cash_transactions','audit_logs']
  loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

create policy owner_read_profiles on public.profiles for select using (id = auth.uid());

-- Тікелей өзгертуге рұқсат: өнімдер (баға), колонкалар, клиенттер
create policy owner_all_products   on public.products   for all using (public.is_owner()) with check (public.is_owner());
create policy owner_all_dispensers on public.dispensers for all using (public.is_owner()) with check (public.is_owner());
create policy owner_all_customers  on public.customers  for all using (public.is_owner()) with check (public.is_owner());

-- Қалғандары: тек оқу
create policy owner_read on public.dispenser_readings  for select using (public.is_owner());
create policy owner_read on public.sales               for select using (public.is_owner());
create policy owner_read on public.sale_payments       for select using (public.is_owner());
create policy owner_read on public.purchases           for select using (public.is_owner());
create policy owner_read on public.inventory           for select using (public.is_owner());
create policy owner_read on public.inventory_movements for select using (public.is_owner());
create policy owner_read on public.customer_debts      for select using (public.is_owner());
create policy owner_read on public.debt_payments       for select using (public.is_owner());
create policy owner_read on public.expenses            for select using (public.is_owner());
create policy owner_read on public.cash_transactions   for select using (public.is_owner());
create policy owner_read on public.audit_logs          for select using (public.is_owner());

-- Құқықтар
revoke all on all tables in schema public from anon, authenticated;
grant usage on schema public to authenticated;
grant select on all tables in schema public to authenticated;
grant insert, update, delete on public.products, public.dispensers, public.customers to authenticated;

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

-- =====================================================================
-- БАСТАПҚЫ ДЕРЕКТЕР: үш жанармай және үш құю нүктесі
-- (бағаларды иесі «Баптаулар» бетінде өзі енгізеді)
-- =====================================================================
insert into public.products (code, name, kind, sort_order) values
  ('ai92',   'АИ-92 бензині',   'fuel', 1),
  ('diesel', 'Дизель отыны',    'fuel', 2),
  ('gas',    'Автокөлік газы',  'fuel', 3);

insert into public.dispensers (number, name, product_id)
  select 1, '1-колонка', id from public.products where code = 'ai92';
insert into public.dispensers (number, name, product_id)
  select 2, '2-колонка', id from public.products where code = 'diesel';
insert into public.dispensers (number, name, product_id)
  select 3, '3-құю нүктесі', id from public.products where code = 'gas';
