-- =====================================================================
-- AZS CONTROL — 0012: қауіпсіздікті күшейту (Supabase / бұлттық нұсқа үшін)
--  1) Ішкі (_...) функциялар мен триггер функцияларын API арқылы шақыруға болмайды
--  2) Тіркелуге тыйым: бұл жүйеде тек бір иесі бар, басқа аккаунт құруға болмайды
--  3) Оқу функциялары да тек иесіне ғана жауап береді
-- Телефондағы (офлайн) нұсқаға қажет емес.
-- =====================================================================

do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
              and (p.proname ~ '^_' or p.proname in ('handle_new_user', 'audit_row', 'create_inventory_row'))
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', r.sig);
  end loop;
end $$;

create or replace function public._block_extra_signup() returns trigger
language plpgsql security definer set search_path = public, auth as $$
begin
  if exists (select 1 from auth.users) then
    raise exception 'Тіркелу жабық: бұл жүйеде бір ғана иесі бар';
  end if;
  return new;
end $$;
revoke execute on function public._block_extra_signup() from public, anon, authenticated;
create trigger block_extra_signup before insert on auth.users
  for each row execute function public._block_extra_signup();

create or replace function public.customer_balance(p_customer uuid) returns numeric
language plpgsql stable security definer set search_path = public as $$
begin
  perform _assert_owner();
  return coalesce((select sum(amount) from customer_debts where customer_id = p_customer), 0)
       - coalesce((select sum(amount) from debt_payments  where customer_id = p_customer), 0);
end $$;

create or replace function public.unnamed_debt_days() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform _assert_owner();
  return coalesce((select jsonb_agg(jsonb_build_object('day', day, 'amount', amt) order by day desc)
    from (select d.debt_date as day, sum(d.amount) as amt
            from customer_debts d join customers c on c.id = d.customer_id
           where c.full_name = 'Аты жазылмаған қарыз' group by d.debt_date having sum(d.amount) > 0) x), '[]'::jsonb);
end $$;
revoke execute on function public.customer_balance(uuid), public.unnamed_debt_days() from public, anon;
grant execute on function public.customer_balance(uuid), public.unnamed_debt_days() to authenticated;
