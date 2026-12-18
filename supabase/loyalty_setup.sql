-- =========================================================
-- BARBER SHAST — Tarjeta de Fidelidad Real en la Nube
-- Ejecutar en Supabase -> SQL Editor -> New query -> Run
-- =========================================================

-- 1. Columnas de fidelidad en public.profiles
alter table public.profiles
  add column if not exists loyalty_stamps integer not null default 0,
  add column if not exists loyalty_completed_cards integer not null default 0;

alter table public.profiles
  drop constraint if exists profiles_loyalty_stamps_check;
alter table public.profiles
  add constraint profiles_loyalty_stamps_check
  check (loyalty_stamps >= 0 and loyalty_stamps <= 5);

-- 2. Columnas de descuento y control de sello en public.bookings
alter table public.bookings
  add column if not exists original_price integer,
  add column if not exists loyalty_discount_pct integer not null default 0,
  add column if not exists loyalty_stamp_applied boolean not null default false;

-- Permitir price = 0 para "CORTE GRATIS" (100% OFF por fidelidad)
alter table public.bookings
  drop constraint if exists bookings_price_check;
alter table public.bookings
  add constraint bookings_price_check
  check (price >= 0);

alter table public.bookings
  drop constraint if exists bookings_loyalty_discount_pct_check;
alter table public.bookings
  add constraint bookings_loyalty_discount_pct_check
  check (loyalty_discount_pct in (0, 10, 20, 100));

-- 3. Proteger loyalty_stamps y loyalty_completed_cards para que ningún cliente pueda alterarlos
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update using (id = auth.uid())
  with check (
    id = auth.uid()
    and role = (select p.role from public.profiles p where p.id = auth.uid())
    and loyalty_stamps = (select p.loyalty_stamps from public.profiles p where p.id = auth.uid())
    and loyalty_completed_cards = (select p.loyalty_completed_cards from public.profiles p where p.id = auth.uid())
  );

-- 4. Trigger automático: suma 1 sello cuando el barbero ACEPTA el turno de un cliente con cuenta
--    (al completar el 6º sello reinicia la tarjeta a 0 y suma +1 tarjeta completada).
--    Si un turno aprobado se pasa a rechazado, o un turno futuro aprobado se cancela/elimina, revierte el sello.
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
       and old.booking_date >= current_date then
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

  -- Solo aplica a turnos de clientes registrados (user_id no nulo)
  if new.user_id is null then
    return new;
  end if;

  -- Caso A: el barbero ACEPTA el turno y todavía no se había sumado el sello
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
               loyalty_completed_cards = v_cards + 1
         where id = new.user_id;
      else
        update public.profiles
           set loyalty_stamps = v_stamps + 1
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
        update public.profiles
           set loyalty_stamps = v_stamps - 1
         where id = new.user_id;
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

drop trigger if exists trg_booking_loyalty_stamp on public.bookings;
create trigger trg_booking_loyalty_stamp
  before update of status on public.bookings
  for each row
  execute function public.handle_booking_loyalty_stamp();

drop trigger if exists trg_booking_loyalty_delete on public.bookings;
create trigger trg_booking_loyalty_delete
  before delete on public.bookings
  for each row
  execute function public.handle_booking_loyalty_stamp();
