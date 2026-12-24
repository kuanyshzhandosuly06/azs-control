-- =====================================================================
-- AZS CONTROL — 0011: көшірме файлынан (JSON) деректерді толық қалпына келтіру
-- Телефондағы (офлайн) нұсқадан бұлттағы базаға көшу үшін. Тек иесі шақыра алады.
-- Қазіргі барлық деректер өшіріліп, файлдағы деректермен ауыстырылады.
-- =====================================================================
create or replace function public.import_backup(p_data jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  t text; v_cols text; v_n int; v_total int := 0; v_res jsonb := '{}'::jsonb;
  -- тәуелділік ретімен (ата-кестелер алдымен)
  v_order text[] := array['products','dispensers','customers','dispenser_readings','sales','sale_payments','purchases',
    'inventory','inventory_movements','customer_debts','debt_payments','expenses','cash_transactions',
    'app_settings','shifts','day_closures','stock_checks','shift_floats','shift_handovers','audit_logs'];
begin
  perform _assert_owner();
  if p_data is null or coalesce(jsonb_typeof(p_data), '') <> 'object'
     or coalesce(jsonb_typeof(p_data->'products'), '') <> 'array' or coalesce(jsonb_typeof(p_data->'sales'), '') <> 'array'
     or coalesce(jsonb_typeof(p_data->'customers'), '') <> 'array' then
    raise exception 'Бұл AZS CONTROL көшірме файлы емес';
  end if;

  -- триггерлер (аудит, күн жабу тексеруі) импорт кезінде өшіріледі
  foreach t in array v_order loop execute format('alter table public.%I disable trigger user', t); end loop;

  begin
    execute 'truncate ' || (select string_agg('public.' || quote_ident(x), ', ') from unnest(v_order) x) || ' restart identity cascade';
    foreach t in array v_order loop
      if jsonb_typeof(p_data->t) = 'array' and jsonb_array_length(p_data->t) > 0 then
        select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into v_cols
          from information_schema.columns
         where table_schema = 'public' and table_name = t and is_generated = 'NEVER'
           and (identity_generation is null or t = 'audit_logs');
        execute format('insert into public.%I (%s) %s select %s from jsonb_populate_recordset(null::public.%I, $1)',
                       t, v_cols, case when t = 'audit_logs' then 'overriding system value' else '' end, v_cols, t) using p_data->t;
        get diagnostics v_n = row_count;
        v_total := v_total + v_n;
        v_res := v_res || jsonb_build_object(t, v_n);
      end if;
    end loop;
    insert into app_settings (key, value) values ('overdue_days','30'),('monthly_goal','0'),('lock_minutes','5') on conflict (key) do nothing;
    perform setval(pg_get_serial_sequence('public.audit_logs','id'), greatest((select coalesce(max(id), 0) from audit_logs), 1));
    -- қойма қалдығын қозғалыстардан қайта есептеу
    perform _recalc_inventory(id) from products;
    update dispensers d set meter_last = coalesce((select end_reading from dispenser_readings r where r.dispenser_id = d.id order by reading_date desc, created_at desc limit 1), d.meter_start);
  exception when others then
    foreach t in array v_order loop execute format('alter table public.%I enable trigger user', t); end loop;
    raise;
  end;

  foreach t in array v_order loop execute format('alter table public.%I enable trigger user', t); end loop;
  return jsonb_build_object('rows', v_total, 'tables', v_res);
end $$;

revoke execute on function public.import_backup(jsonb) from public, anon;
grant execute on function public.import_backup(jsonb) to authenticated;
