-- =========================================================
-- BARBER SHAST — Sistema de Cupones (Admin + Validación + Cupos Atómicos)
-- Ejecutar en Supabase -> SQL Editor -> New query -> Run
-- (Después de loyalty_setup.sql y winback_setup.sql)
-- =========================================================

-- 1. Tabla privada de cupones (solo el admin la lee/edita; los clientes validan por RPC)
create table if not exists public.coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  description text not null default '',
  discount_type text not null check (discount_type in ('percent', 'fixed', 'free')),
  discount_value integer not null default 0 check (discount_value >= 0),
  eligible_service_ids text[] not null default '{}',
  max_uses integer check (max_uses is null or max_uses > 0),
  used_count integer not null default 0 check (used_count >= 0),
  single_use_per_client boolean not null default true,
  expires_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_coupons_code_upper on public.coupons (upper(code));

alter table public.coupons enable row level security;

drop policy if exists "coupons_admin_all" on public.coupons;
create policy "coupons_admin_all" on public.coupons
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 2. Columnas de cupón en public.bookings y ampliación de constraints
alter table public.bookings
  add column if not exists coupon_code text not null default '',
  add column if not exists coupon_discount_amount integer not null default 0,
  add column if not exists coupon_reserved boolean not null default false;

alter table public.bookings
  drop constraint if exists bookings_loyalty_discount_pct_check;
alter table public.bookings
  add constraint bookings_loyalty_discount_pct_check
  check (loyalty_discount_pct >= 0 and loyalty_discount_pct <= 100);

alter table public.bookings
  drop constraint if exists bookings_discount_source_check;
alter table public.bookings
  add constraint bookings_discount_source_check
  check (discount_source in ('', 'loyalty', 'winback', 'coupon'));

create index if not exists idx_bookings_coupon_code on public.bookings (upper(coupon_code)) where coupon_code <> '';

-- 3. RPC pública segura: valida un cupón SIN exponer la lista completa de cupones
create or replace function public.validate_coupon(
  p_code text,
  p_service_id text,
  p_price integer,
  p_email text default '',
  p_phone_digits text default ''
)
returns jsonb
language plpgsql
security definer
stable
set search_path = public
as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_service_id text := trim(coalesce(p_service_id, ''));
  v_price integer := greatest(0, coalesce(p_price, 0));
  v_email text := lower(trim(coalesce(p_email, '')));
  v_phone text := regexp_replace(coalesce(p_phone_digits, ''), '\D', '', 'g');
  v_phone_norm text := case when length(v_phone) >= 10 then right(v_phone, 10) else v_phone end;
  v_coupon public.coupons%rowtype;
  v_already_used boolean := false;
  v_discount_amount integer := 0;
  v_final_price integer := v_price;
  v_pct integer := 0;
  v_label text := '';
begin
  if v_code = '' then
    return jsonb_build_object('ok', false, 'error', 'Ingresá un código de cupón.');
  end if;

  select * into v_coupon
    from public.coupons
   where upper(code) = v_code
   limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'El código de cupón no existe.');
  end if;

  if not v_coupon.active then
    return jsonb_build_object('ok', false, 'error', 'Este cupón está pausado o inactivo.');
  end if;

  if v_coupon.expires_at is not null and now() > v_coupon.expires_at then
    return jsonb_build_object('ok', false, 'error', 'Este cupón ya venció.');
  end if;

  if v_coupon.max_uses is not null and v_coupon.used_count >= v_coupon.max_uses then
    return jsonb_build_object('ok', false, 'error', 'Este cupón ya alcanzó el límite máximo de cupos.');
  end if;

  if array_length(v_coupon.eligible_service_ids, 1) is not null
     and not (v_service_id = any(v_coupon.eligible_service_ids)) then
    return jsonb_build_object('ok', false, 'error', 'Este cupón no aplica para el servicio seleccionado.');
  end if;

  if v_coupon.single_use_per_client then
    select exists (
      select 1
        from public.bookings b
       where upper(b.coupon_code) = v_code
         and b.status <> 'rejected'
         and (
           (auth.uid() is not null and b.user_id = auth.uid())
           or (v_email <> '' and lower(b.client_email) = v_email)
           or (
             length(v_phone_norm) >= 8
             and (
               case
                 when length(regexp_replace(coalesce(b.client_phone, ''), '\D', '', 'g')) >= 10
                   then right(regexp_replace(coalesce(b.client_phone, ''), '\D', '', 'g'), 10)
                 else regexp_replace(coalesce(b.client_phone, ''), '\D', '', 'g')
               end
             ) = v_phone_norm
           )
         )
    ) into v_already_used;

    if v_already_used then
      return jsonb_build_object('ok', false, 'error', 'Ya utilizaste este cupón anteriormente (1 uso por cliente).');
    end if;
  end if;

  if v_coupon.discount_type = 'free' then
    v_discount_amount := v_price;
    v_final_price := 0;
    v_pct := 100;
    v_label := 'Regalo 100% GRATIS';
  elsif v_coupon.discount_type = 'percent' then
    v_pct := least(100, greatest(1, v_coupon.discount_value));
    v_discount_amount := round(v_price * (v_pct::numeric / 100.0))::integer;
    v_final_price := greatest(0, v_price - v_discount_amount);
    v_label := v_pct || '% OFF';
  else
    v_discount_amount := least(v_price, greatest(0, v_coupon.discount_value));
    v_final_price := greatest(0, v_price - v_discount_amount);
    v_pct := case when v_price > 0 then least(100, round((v_discount_amount::numeric / v_price::numeric) * 100.0)::integer) else 0 end;
    v_label := '$' || v_discount_amount || ' OFF';
  end if;

  return jsonb_build_object(
    'ok', true,
    'coupon', jsonb_build_object(
      'id', v_coupon.id,
      'code', v_coupon.code,
      'description', v_coupon.description,
      'discountType', v_coupon.discount_type,
      'discountValue', v_coupon.discount_value,
      'discountPct', v_pct,
      'discountAmount', v_discount_amount,
      'originalPrice', v_price,
      'finalPrice', v_final_price,
      'isFree', (v_final_price = 0),
      'label', v_label
    )
  );
end;
$$;

grant execute on function public.validate_coupon(text, text, integer, text, text) to anon, authenticated;

-- 4. Trigger atómico BEFORE INSERT en public.bookings:
--    valida fecha (hora AR), resuelve precio real desde BD, valida fidelidad/promo 15 días
--    y, si hay cupón, lo valida con FOR UPDATE, recalcula el precio y reserva 1 cupo.
create or replace function public.handle_booking_coupon_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today_ar date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_code text := upper(trim(coalesce(new.coupon_code, '')));
  v_coupon public.coupons%rowtype;
  v_phone text := regexp_replace(coalesce(new.client_phone, ''), '\D', '', 'g');
  v_phone_norm text := case when length(v_phone) >= 10 then right(v_phone, 10) else v_phone end;
  v_email text := lower(trim(coalesce(new.client_email, '')));
  v_already_used boolean := false;
  v_db_price integer := null;
  v_base_price integer;
  v_disc_amount integer := 0;
  v_pct integer := 0;
  v_stamps integer := 0;
  v_winback_pct integer := 0;
  v_winback_exp timestamptz := null;
  v_loyalty_pct integer := 0;
  v_avail_winback_pct integer := 0;
  v_loyalty_reserved boolean := false;
  v_winback_reserved boolean := false;
  v_final_pct integer := 0;
  v_final_source text := '';
begin
  -- Bloquear fechas del pasado en zona horaria Argentina (UTC-3)
  if new.booking_date < v_today_ar then
    raise exception 'No se puede reservar un turno en una fecha pasada.';
  end if;

  -- Resolver precio base real desde service_prices / services (anti-manipulación)
  select sp.price into v_db_price
    from public.service_prices sp
   where sp.service_id = new.service_id
   limit 1;

  if v_db_price is null and to_regclass('public.services') is not null then
    select s.price into v_db_price
      from public.services s
     where s.id = new.service_id
       and s.price is not null
     limit 1;

    if v_db_price is null then
      select (v ->> 'price')::integer into v_db_price
        from public.services s,
             jsonb_array_elements(coalesce(s.variants, '[]'::jsonb)) as v
       where v ->> 'id' = new.service_id
         and (v ->> 'price') ~ '^\d+$'
       limit 1;
    end if;
  end if;

  if v_db_price is not null and v_db_price > 0 then
    v_base_price := v_db_price;
  else
    v_base_price := greatest(0, coalesce(new.original_price, new.price, 0));
  end if;

  if v_base_price <= 0 then
    raise exception 'El servicio seleccionado no tiene un precio válido.';
  end if;

  -- Caso SIN cupón: validar en servidor elegibilidad real de fidelidad y promo 15 días
  if v_code = '' then
    new.coupon_code := '';
    new.coupon_discount_amount := 0;
    new.coupon_reserved := false;
    new.original_price := v_base_price;

    if new.user_id is not null
       and new.service_id in ('corte', 'corte-barba')
       and (coalesce(new.loyalty_discount_pct, 0) > 0 or coalesce(new.discount_source, '') in ('loyalty', 'winback')) then
      select coalesce(p.loyalty_stamps, 0),
             coalesce(p.winback_discount_pct, 0),
             p.winback_expires_at
        into v_stamps, v_winback_pct, v_winback_exp
        from public.profiles p
       where p.id = new.user_id
         and p.role = 'client';

      if found then
        v_loyalty_pct := case
          when v_stamps = 2 then 20
          when v_stamps = 4 then 10
          when v_stamps = 5 then 100
          else 0
        end;

        if v_loyalty_pct > 0 then
          select exists (
            select 1
              from public.bookings b
             where b.status = 'pending'
               and coalesce(b.loyalty_discount_pct, 0) > 0
               and coalesce(b.discount_source, '') in ('', 'loyalty')
               and (b.user_id = new.user_id or (v_email <> '' and lower(b.client_email) = v_email))
          ) into v_loyalty_reserved;
          if v_loyalty_reserved then
            v_loyalty_pct := 0;
          end if;
        end if;

        if v_winback_pct = 10 and v_winback_exp is not null and v_winback_exp > now() then
          select exists (
            select 1
              from public.bookings b
             where b.status = 'pending'
               and coalesce(b.loyalty_discount_pct, 0) > 0
               and b.discount_source = 'winback'
               and (b.user_id = new.user_id or (v_email <> '' and lower(b.client_email) = v_email))
          ) into v_winback_reserved;
          if not v_winback_reserved then
            v_avail_winback_pct := 10;
          end if;
        end if;

        if v_loyalty_pct > 0 or v_avail_winback_pct > 0 then
          if v_loyalty_pct >= v_avail_winback_pct then
            v_final_pct := v_loyalty_pct;
            v_final_source := 'loyalty';
          else
            v_final_pct := v_avail_winback_pct;
            v_final_source := 'winback';
          end if;
        end if;
      end if;
    end if;

    new.loyalty_discount_pct := v_final_pct;
    new.discount_source := v_final_source;
    new.price := case
      when v_final_pct = 100 then 0
      when v_final_pct > 0 then greatest(0, v_base_price - round(v_base_price * (v_final_pct::numeric / 100.0))::integer)
      else v_base_price
    end;
    return new;
  end if;

  select * into v_coupon
    from public.coupons
   where upper(code) = v_code
   for update;

  if not found then
    raise exception 'El cupón "%" no existe.', v_code;
  end if;
  if not v_coupon.active then
    raise exception 'El cupón "%" está inactivo.', v_code;
  end if;
  if v_coupon.expires_at is not null and now() > v_coupon.expires_at then
    raise exception 'El cupón "%" ya venció.', v_code;
  end if;
  if v_coupon.max_uses is not null and v_coupon.used_count >= v_coupon.max_uses then
    raise exception 'El cupón "%" ya no tiene cupos disponibles.', v_code;
  end if;
  if array_length(v_coupon.eligible_service_ids, 1) is not null
     and not (coalesce(new.service_id, '') = any(v_coupon.eligible_service_ids)) then
    raise exception 'El cupón "%" no aplica a este servicio.', v_code;
  end if;

  if v_coupon.single_use_per_client then
    select exists (
      select 1
        from public.bookings b
       where upper(b.coupon_code) = v_code
         and b.status <> 'rejected'
         and (
           (new.user_id is not null and b.user_id = new.user_id)
           or (v_email <> '' and lower(b.client_email) = v_email)
           or (
             length(v_phone_norm) >= 8
             and (
               case
                 when length(regexp_replace(coalesce(b.client_phone, ''), '\D', '', 'g')) >= 10
                   then right(regexp_replace(coalesce(b.client_phone, ''), '\D', '', 'g'), 10)
                 else regexp_replace(coalesce(b.client_phone, ''), '\D', '', 'g')
               end
             ) = v_phone_norm
           )
         )
    ) into v_already_used;

    if v_already_used then
      raise exception 'Ya utilizaste el cupón "%" anteriormente.', v_code;
    end if;
  end if;

  -- Recalcular el descuento y precio final del lado del servidor sobre v_base_price real
  if v_coupon.discount_type = 'free' then
    v_disc_amount := v_base_price;
    v_pct := 100;
  elsif v_coupon.discount_type = 'percent' then
    v_pct := least(100, greatest(1, v_coupon.discount_value));
    v_disc_amount := round(v_base_price * (v_pct::numeric / 100.0))::integer;
  else
    v_disc_amount := least(v_base_price, greatest(0, v_coupon.discount_value));
    v_pct := case when v_base_price > 0 then least(100, round((v_disc_amount::numeric / v_base_price::numeric) * 100.0)::integer) else 0 end;
  end if;

  update public.coupons
     set used_count = used_count + 1,
         updated_at = now()
   where id = v_coupon.id;

  new.original_price := v_base_price;
  new.coupon_discount_amount := v_disc_amount;
  new.price := greatest(0, v_base_price - v_disc_amount);
  new.loyalty_discount_pct := v_pct;
  new.coupon_code := v_coupon.code;
  new.discount_source := 'coupon';
  new.coupon_reserved := true;
  return new;
end;
$$;

drop trigger if exists trg_booking_coupon_insert on public.bookings;
create trigger trg_booking_coupon_insert
  before insert on public.bookings
  for each row
  execute function public.handle_booking_coupon_insert();

-- 5. Actualizar trigger de fidelidad + devolución automática de cupo de cupón:
--    * Los turnos CON cupón NO suman sello en la Tarjeta de Fidelidad.
--    * Si un turno con cupón es RECHAZADO o CANCELADO (futuro), el cupo se devuelve (+1 disponible).
create or replace function public.handle_booking_loyalty_stamp()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_stamps integer;
  v_cards integer;
  v_has_coupon boolean;
begin
  if tg_op = 'DELETE' then
    -- Devolver cupo de cupón si el turno futuro se cancela o elimina (hora Argentina)
    if coalesce(old.coupon_reserved, false)
       and coalesce(old.coupon_code, '') <> ''
       and old.booking_date >= (now() at time zone 'America/Argentina/Buenos_Aires')::date then
      update public.coupons
         set used_count = greatest(0, used_count - 1),
             updated_at = now()
       where upper(code) = upper(old.coupon_code);
    end if;

    -- Revertir sello de fidelidad si era un turno aprobado futuro sin cupón (hora Argentina)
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

  v_has_coupon := (coalesce(new.coupon_code, '') <> '' or coalesce(new.discount_source, '') = 'coupon');

  -- Devolver cupo de cupón al rechazar el turno
  if new.status = 'rejected' and coalesce(old.coupon_reserved, false) and coalesce(old.coupon_code, '') <> '' then
    update public.coupons
       set used_count = greatest(0, used_count - 1),
           updated_at = now()
     where upper(code) = upper(old.coupon_code);
    new.coupon_reserved := false;
  -- Re-reservar cupo si el admin vuelve a aprobar un turno con cupón previamente rechazado
  elsif new.status = 'approved' and v_has_coupon and not coalesce(old.coupon_reserved, false) and coalesce(new.coupon_code, '') <> '' then
    update public.coupons
       set used_count = used_count + 1,
           updated_at = now()
     where upper(code) = upper(new.coupon_code)
       and active = true
       and (max_uses is null or used_count < max_uses);
    if not found then
      raise exception 'No se puede volver a aprobar: el cupón "%" está inactivo o ya agotó sus cupos.', new.coupon_code;
    end if;
    new.coupon_reserved := true;
  end if;

  -- Los turnos con cupón NO suman sello en la Tarjeta de Fidelidad
  if v_has_coupon or new.user_id is null then
    return new;
  end if;

  -- Caso A: el barbero ACEPTA el turno (sin cupón) -> suma sello + consume promo 15 días si aplicó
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
