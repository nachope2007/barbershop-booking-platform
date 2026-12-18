-- =========================================================
-- BARBER SHAST — Seguridad (RLS), Triggers y Funciones RPC
-- Ejecutar en Supabase -> SQL Editor -> New query -> Run
-- (Después de haber ejecutado supabase/schema.sql)
-- =========================================================

-- 1. Tabla privada para el PIN hasheado del admin (solo accesible vía RPC SECURITY DEFINER)
-- Reemplazar con el hash SHA-256 del PIN de administrador antes de desplegar
create table if not exists public.admin_secrets (
  id integer primary key default 1 check (id = 1),
  admin_pin_hash text not null default 'tu-pin-sha256-hash',
  updated_at timestamptz not null default now()
);

insert into public.shop_settings (id) values (1) on conflict (id) do nothing;

insert into public.admin_secrets (id, admin_pin_hash)
values (1, 'tu-pin-sha256-hash')
on conflict (id) do nothing;

alter table public.admin_secrets enable row level security;

-- 2. Función helper: verifica si el usuario autenticado es admin
create or replace function public.is_admin()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
  );
$$;

-- 3. Trigger automático: al crearse un usuario en Auth, crea su perfil en public.profiles
-- Asigna role = 'admin' únicamente al email de administrador configurado
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(trim(coalesce(new.email, '')));
  v_role text := case when v_email = 'tu-email-admin@ejemplo.com' then 'admin' else 'client' end;
  v_first text := coalesce(nullif(trim(new.raw_user_meta_data ->> 'first_name'), ''), case when v_role = 'admin' then 'Admin' else 'Cliente' end);
  v_last text := coalesce(nullif(trim(new.raw_user_meta_data ->> 'last_name'), ''), case when v_role = 'admin' then 'Barber Shast' else '' end);
  v_phone text := coalesce(nullif(trim(new.raw_user_meta_data ->> 'phone'), ''), case when v_role = 'admin' then 'tu-whatsapp' else '' end);
  v_digits text := regexp_replace(v_phone, '\D', '', 'g');
begin
  if length(v_digits) >= 10 then
    v_digits := right(v_digits, 10);
  end if;
  if v_digits = '' then
    v_digits := 'u-' || left(new.id::text, 12);
  end if;

  insert into public.profiles (id, role, first_name, last_name, phone, phone_digits, email)
  values (new.id, v_role, v_first, v_last, v_phone, v_digits, v_email)
  on conflict (id) do update
    set role = excluded.role,
        first_name = excluded.first_name,
        last_name = excluded.last_name,
        phone = excluded.phone,
        phone_digits = excluded.phone_digits,
        email = excluded.email;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- 4. RPC pública: chequear si email o teléfono ya están registrados (sin exponer perfiles)
create or replace function public.check_registration_duplicates(
  p_email text,
  p_phone_digits text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email_exists boolean;
  v_phone_exists boolean;
  v_digits text := regexp_replace(coalesce(p_phone_digits, ''), '\D', '', 'g');
  v_norm text := case when length(v_digits) >= 10 then right(v_digits, 10) else v_digits end;
begin
  select exists (
    select 1 from public.profiles where lower(email) = lower(trim(p_email))
  ) into v_email_exists;

  select exists (
    select 1 from public.profiles
    where v_norm <> ''
      and (
        case
          when length(regexp_replace(coalesce(phone_digits, ''), '\D', '', 'g')) >= 10
            then right(regexp_replace(coalesce(phone_digits, ''), '\D', '', 'g'), 10)
          else regexp_replace(coalesce(phone_digits, ''), '\D', '', 'g')
        end
      ) = v_norm
  ) into v_phone_exists;

  return jsonb_build_object(
    'emailExists', v_email_exists,
    'phoneExists', v_phone_exists
  );
end;
$$;

-- 5. RPC pública: verificar si un email corresponde a la cuenta admin (para mostrar campo PIN)
create or replace function public.is_admin_email(p_email text)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select lower(trim(coalesce(p_email, ''))) = 'tu-email-admin@ejemplo.com'
    or exists (
      select 1 from public.profiles
      where lower(email) = lower(trim(coalesce(p_email, '')))
        and role = 'admin'
    );
$$;

-- 6. RPC pública: validar el PIN hasheado del admin en servidor
create or replace function public.verify_admin_pin(p_pin_hash text)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.admin_secrets
    where id = 1
      and admin_pin_hash = coalesce(p_pin_hash, '')
  );
$$;

-- 7. RPC pública: devolver solo fechas y horarios ocupados (protege privacidad de clientes)
create or replace function public.get_busy_slots()
returns table (
  booking_date date,
  booking_time text,
  duration_minutes integer,
  is_mensual boolean,
  status text
)
language sql
security definer
stable
set search_path = public
as $$
  select b.booking_date, b.booking_time, b.duration_minutes, b.is_mensual, b.status
  from public.bookings b
  where b.status in ('pending', 'approved')
    and b.booking_date >= (now() at time zone 'America/Argentina/Buenos_Aires')::date;
$$;

-- 8. RPC cliente: cancelar turno propio validando 48 horas en el servidor
create or replace function public.cancel_my_booking(p_booking_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_booking public.bookings%rowtype;
  v_user_email text;
  v_start_ts timestamptz;
  v_hours numeric;
begin
  if auth.uid() is null then
    return jsonb_build_object('ok', false, 'error', 'Tenés que iniciar sesión como cliente.');
  end if;

  select * into v_booking from public.bookings where id = p_booking_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'No se encontró el turno.');
  end if;

  v_user_email := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  if v_booking.user_id is distinct from auth.uid()
     and (v_user_email = '' or lower(v_booking.client_email) is distinct from v_user_email) then
    return jsonb_build_object('ok', false, 'error', 'No tenés permiso para cancelar este turno.');
  end if;

  if v_booking.status = 'rejected' then
    return jsonb_build_object('ok', false, 'error', 'Este turno ya fue rechazado.');
  end if;

  -- Zona horaria Argentina (UTC-3)
  v_start_ts := (
    v_booking.booking_date::text || ' ' ||
    case
      when v_booking.is_mensual or v_booking.booking_time is null or position(':' in v_booking.booking_time) = 0
        then '00:00'
      else v_booking.booking_time
    end
  )::timestamp at time zone 'America/Argentina/Buenos_Aires';

  v_hours := extract(epoch from (v_start_ts - now())) / 3600.0;

  if v_hours <= 0 then
    return jsonb_build_object('ok', false, 'error', 'Este turno ya pasó y no puede cancelarse.');
  end if;
  if v_hours < 48 then
    return jsonb_build_object('ok', false, 'error', 'Solo podés cancelar un turno con al menos 48 horas de antelación.');
  end if;

  delete from public.bookings where id = p_booking_id;
  return jsonb_build_object('ok', true);
end;
$$;

-- Permisos de ejecución de RPCs
grant execute on function public.check_registration_duplicates(text, text) to anon, authenticated;
grant execute on function public.is_admin_email(text) to anon, authenticated;
grant execute on function public.verify_admin_pin(text) to anon, authenticated;
grant execute on function public.get_busy_slots() to anon, authenticated;
grant execute on function public.cancel_my_booking(uuid) to authenticated;

-- =========================================================
-- ROW LEVEL SECURITY (RLS) EN TODAS LAS TABLAS
-- =========================================================

alter table public.profiles enable row level security;
alter table public.bookings enable row level security;
alter table public.service_prices enable row level security;
alter table public.shop_settings enable row level security;
alter table public.blocked_dates enable row level security;
alter table public.blocked_slots enable row level security;
alter table public.email_notifications enable row level security;

-- PROFILES
drop policy if exists "profiles_select_own_or_admin" on public.profiles;
create policy "profiles_select_own_or_admin" on public.profiles
  for select using (id = auth.uid() or public.is_admin());

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update using (id = auth.uid())
  with check (
    id = auth.uid()
    and role = (select p.role from public.profiles p where p.id = auth.uid())
    and email = (select p.email from public.profiles p where p.id = auth.uid())
  );

-- BOOKINGS
drop policy if exists "bookings_insert_public" on public.bookings;
create policy "bookings_insert_public" on public.bookings
  for insert to anon, authenticated
  with check (status = 'pending' and (user_id is null or user_id = auth.uid()));

drop policy if exists "bookings_select_own_or_admin" on public.bookings;
create policy "bookings_select_own_or_admin" on public.bookings
  for select to authenticated
  using (
    public.is_admin()
    or user_id = auth.uid()
    or lower(client_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );

drop policy if exists "bookings_update_admin" on public.bookings;
create policy "bookings_update_admin" on public.bookings
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "bookings_delete_admin" on public.bookings;
create policy "bookings_delete_admin" on public.bookings
  for delete to authenticated
  using (public.is_admin());

-- SERVICE PRICES
drop policy if exists "prices_select_all" on public.service_prices;
create policy "prices_select_all" on public.service_prices
  for select to anon, authenticated using (true);

drop policy if exists "prices_write_admin" on public.service_prices;
create policy "prices_write_admin" on public.service_prices
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- SHOP SETTINGS (lectura pública, escritura solo admin)
drop policy if exists "settings_select_all" on public.shop_settings;
create policy "settings_select_all" on public.shop_settings
  for select to anon, authenticated using (true);

drop policy if exists "settings_write_admin" on public.shop_settings;
create policy "settings_write_admin" on public.shop_settings
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- BLOCKED DATES
drop policy if exists "blocked_dates_select_all" on public.blocked_dates;
create policy "blocked_dates_select_all" on public.blocked_dates
  for select to anon, authenticated using (true);

drop policy if exists "blocked_dates_write_admin" on public.blocked_dates;
create policy "blocked_dates_write_admin" on public.blocked_dates
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- BLOCKED SLOTS
drop policy if exists "blocked_slots_select_all" on public.blocked_slots;
create policy "blocked_slots_select_all" on public.blocked_slots
  for select to anon, authenticated using (true);

drop policy if exists "blocked_slots_write_admin" on public.blocked_slots;
create policy "blocked_slots_write_admin" on public.blocked_slots
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- EMAIL NOTIFICATIONS (solo escribe el backend con service_role; solo lee/actualiza el admin)
drop policy if exists "notifs_insert_public" on public.email_notifications;

drop policy if exists "notifs_select_update_admin" on public.email_notifications;
create policy "notifs_select_update_admin" on public.email_notifications
  for select to authenticated using (public.is_admin());

drop policy if exists "notifs_update_admin" on public.email_notifications;
create policy "notifs_update_admin" on public.email_notifications
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());
