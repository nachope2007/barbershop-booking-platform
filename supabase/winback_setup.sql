-- =========================================================
-- BARBER SHAST — Recordatorio automático cada 15 días (10% OFF)
-- Ejecutar en Supabase -> SQL Editor -> New query -> Run
-- (Después de haber ejecutado supabase/loyalty_setup.sql)
-- =========================================================

-- 1. Columnas de promo de reactivación (15 días) en public.profiles
alter table public.profiles
  add column if not exists winback_discount_pct integer not null default 0,
  add column if not exists winback_expires_at timestamptz,
  add column if not exists winback_last_sent_at timestamptz,
  add column if not exists marketing_opt_out boolean not null default false;

alter table public.profiles
  drop constraint if exists profiles_winback_discount_pct_check;
alter table public.profiles
  add constraint profiles_winback_discount_pct_check
  check (winback_discount_pct in (0, 10));

-- 2. Registrar el origen del descuento en public.bookings
alter table public.bookings
  add column if not exists discount_source text not null default '';

alter table public.bookings
  drop constraint if exists bookings_loyalty_discount_pct_check;
alter table public.bookings
  add constraint bookings_loyalty_discount_pct_check
  check (loyalty_discount_pct in (0, 10, 20, 100));

alter table public.bookings
  drop constraint if exists bookings_discount_source_check;
alter table public.bookings
  add constraint bookings_discount_source_check
  check (discount_source in ('', 'loyalty', 'winback'));

-- 3. Proteger columnas de descuentos en public.profiles contra edición del cliente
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

-- 4. Actualizar trigger de aprobación: además de sumar el sello de fidelidad,
--    consume la promo de 10% OFF cuando se aprueba un turno que la utilizó.
create or replace function public.handle_booking_loyalty_stamp()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_stamps integer;
  v_cards integer;
begin
  if tg_op = 'DELETE' then
    if old.user_id is not null
       and coalesce(old.loyalty_stamp_applied, false)
       and old.booking_date >= (now() at time zone 'America/Argentina/Buenos_Aires')::date then
      select loyalty_stamps, loyalty_completed_cards
        into v_stamps, v_cards
        from public.profiles
       where id = old.user_id
         and role = 'client'
       for update;

      if found then
        if v_stamps > 0 then
          update public.profiles set loyalty_stamps = v_stamps - 1 where id = old.user_id;
        elsif v_cards > 0 then
          update public.profiles
             set loyalty_stamps = 5,
                 loyalty_completed_cards = v_cards - 1
           where id = old.user_id;
        end if;
      end if;
    end if;
    return old;
  end if;

  if new.user_id is null then
    return new;
  end if;

  -- Caso A: el barbero ACEPTA el turno
  if new.status = 'approved' and not coalesce(old.loyalty_stamp_applied, false) then
    select loyalty_stamps, loyalty_completed_cards
      into v_stamps, v_cards
      from public.profiles
     where id = new.user_id
       and role = 'client'
     for update;

    if found then
      if v_stamps >= 5 then
        update public.profiles
           set loyalty_stamps = 0,
               loyalty_completed_cards = v_cards + 1,
               winback_discount_pct = case when new.discount_source = 'winback' then 0 else winback_discount_pct end,
               winback_expires_at = case when new.discount_source = 'winback' then null else winback_expires_at end
         where id = new.user_id;
      else
        update public.profiles
           set loyalty_stamps = v_stamps + 1,
               winback_discount_pct = case when new.discount_source = 'winback' then 0 else winback_discount_pct end,
               winback_expires_at = case when new.discount_source = 'winback' then null else winback_expires_at end
         where id = new.user_id;
      end if;
      new.loyalty_stamp_applied := true;
    end if;

  -- Caso B: el barbero RECHAZA un turno que antes había aprobado -> revertir sello
  elsif new.status = 'rejected' and coalesce(old.loyalty_stamp_applied, false) then
    select loyalty_stamps, loyalty_completed_cards
      into v_stamps, v_cards
      from public.profiles
     where id = new.user_id
       and role = 'client'
     for update;

    if found then
      if v_stamps > 0 then
        update public.profiles set loyalty_stamps = v_stamps - 1 where id = new.user_id;
      elsif v_cards > 0 then
        update public.profiles
           set loyalty_stamps = 5,
               loyalty_completed_cards = v_cards - 1
         where id = new.user_id;
      end if;
      new.loyalty_stamp_applied := false;
    end if;
  end if;

  return new;
end;
$$;
