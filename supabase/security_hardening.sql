-- =========================================================
-- BARBER SHAST — Parche Unificado de Seguridad y Zona Horaria AR
-- Script idempotente para bases ya creadas (ejecutar una sola vez en SQL Editor).
-- Aplica:
--   * Bloqueo de email en profiles_update_own (junto con role, fidelidad y winback)
--   * cancel_my_booking validando contra auth.jwt() ->> 'email'
--   * get_busy_slots en zona horaria Argentina (UTC-3)
--   * Normalización de últimos 10 dígitos de teléfono en registro/duplicados
-- NOTA: Ejecutar luego supabase/coupons_setup.sql (o ambos juntos en este orden).
-- =========================================================

-- 1. Bloquear edición de email, role, fidelidad y winback en public.profiles
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update using (id = auth.uid())
  with check (
    id = auth.uid()
    and role = (select p.role from public.profiles p where p.id = auth.uid())
    and email = (select p.email from public.profiles p where p.id = auth.uid())
    and loyalty_stamps = (select p.loyalty_stamps from public.profiles p where p.id = auth.uid())
    and loyalty_completed_cards = (select p.loyalty_completed_cards from public.profiles p where p.id = auth.uid())
    and winback_discount_pct = (select p.winback_discount_pct from public.profiles p where p.id = auth.uid())
    and winback_expires_at is not distinct from (select p.winback_expires_at from public.profiles p where p.id = auth.uid())
    and winback_last_sent_at is not distinct from (select p.winback_last_sent_at from public.profiles p where p.id = auth.uid())
  );

-- 2. Normalizar teléfonos argentinos (últimos 10 dígitos) al registrar y chequear duplicados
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

-- 3. get_busy_slots en zona horaria Argentina (evita desfase UTC de 21:00 a 23:59 AR)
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

-- 4. cancel_my_booking validando contra email verificado del JWT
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
