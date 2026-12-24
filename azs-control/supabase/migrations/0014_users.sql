-- =====================================================================
-- AZS CONTROL — 0014: тіркелу және бірнеше қолданушы
--  • Кез келген адам тіркеле алады, бірақ жаңа аккаунт "pending" (күтуде): деректі көре алмайды.
--  • Иесі (owner) Баптаулар → Қолданушылар бөлімінде растайды ("staff") немесе жояды.
--  • staff: күнделікті жұмыстың бәрін жасайды; қолданушыларды басқара алмайды, көшірмеден қалпына келтіре алмайды.
-- =====================================================================
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('owner','staff','pending'));
alter table public.profiles alter column role set default 'pending';
alter table public.profiles add column if not exists login text;

drop trigger if exists block_extra_signup on auth.users;
drop function if exists public._block_extra_signup();

-- бұрынғы иесінің логині
update public.profiles p set login = split_part(u.email, '@', 1) from auth.users u where u.id = p.id and p.login is null;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_login text := split_part(coalesce(new.email, ''), '@', 1);
        v_name text := nullif(trim(coalesce(to_jsonb(new)->'raw_user_meta_data'->>'name', '')), '');
begin
  if not exists (select 1 from public.profiles) then
    insert into public.profiles (id, role, full_name, login) values (new.id, 'owner', coalesce(v_name, 'Иесі'), v_login);
  else
    insert into public.profiles (id, role, full_name, login) values (new.id, 'pending', coalesce(v_name, v_login), v_login);
  end if;
  return new;
end $$;

-- Supabase-те email растау қажет емес (жалған домен): тіркелген бойда белсенді
do $do$
begin
  if exists (select 1 from information_schema.columns where table_schema='auth' and table_name='users' and column_name='email_confirmed_at') then
    execute 'create or replace function public._autoconfirm() returns trigger language plpgsql as $b$ begin new.email_confirmed_at := coalesce(new.email_confirmed_at, now()); return new; end $b$';
    execute 'drop trigger if exists autoconfirm on auth.users';
    execute 'create trigger autoconfirm before insert on auth.users for each row execute function public._autoconfirm()';
  end if;
end $do$;

-- is_owner(): расталған қолданушы (owner немесе staff)
create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role in ('owner','staff'));
$$;

create or replace function public._assert_admin() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and role = 'owner') then
    raise exception 'Рұқсат жоқ: бұл әрекетті тек бекет иесі орындай алады';
  end if;
end $$;

-- көшірмеден қалпына келтіру тек иесіне
do $$
declare d text;
begin
  select pg_get_functiondef('public.import_backup(jsonb)'::regprocedure) into d;
  d := replace(d, '_assert_owner()', '_assert_admin()');
  execute d;
end $$;

create or replace function public.list_users() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform _assert_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'login', login, 'name', full_name, 'role', role, 'created_at', created_at)
                                    order by (role = 'pending') desc, created_at) from profiles), '[]'::jsonb);
end $$;

create or replace function public.set_user_role(p_id uuid, p_role text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _assert_admin();
  if p_role not in ('staff','pending') then raise exception 'Рөл: қызметкер немесе күтуде'; end if;
  if exists (select 1 from profiles where id = p_id and role = 'owner') then raise exception 'Иесінің рөлін өзгертуге болмайды'; end if;
  update profiles set role = p_role where id = p_id;
  if not found then raise exception 'Қолданушы табылмады'; end if;
end $$;

create or replace function public.delete_user(p_id uuid) returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  perform _assert_admin();
  if exists (select 1 from profiles where id = p_id and role = 'owner') then raise exception 'Иесін жоюға болмайды'; end if;
  delete from auth.users where id = p_id;
end $$;

do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
  loop
    execute format('revoke execute on function %s from public, anon', r.sig);
    if r.proname !~ '^_' and r.proname not in ('handle_new_user','audit_row','create_inventory_row') then
      execute format('grant execute on function %s to authenticated', r.sig);
    else
      execute format('revoke execute on function %s from authenticated', r.sig);
    end if;
  end loop;
end $$;
