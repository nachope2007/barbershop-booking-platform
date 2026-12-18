-- =========================================================
-- BARBER SHAST — Esquema SQL preparado para Supabase (PostgreSQL)
-- Ejecutar en el SQL Editor de Supabase cuando se migre a la nube.
-- =========================================================

-- 1. Perfiles de usuarios (vinculados a auth.users de Supabase)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'client' check (role in ('client', 'admin')),
  first_name text not null,
  last_name text not null,
  phone text not null,
  phone_digits text not null unique,
  email text not null unique,
  created_at timestamptz not null default now()
);

-- 2. Turnos reservados
create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  admin_note text default '',
  service_id text not null,
  service_name text not null,
  price integer not null check (price > 0),
  duration_minutes integer not null default 0,
  is_mensual boolean not null default false,
  booking_date date not null,
  end_date date,
  booking_time text,
  client_name text not null,
  client_phone text not null,
  client_email text not null,
  client_note text default '',
  payment_method text not null,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create index if not exists idx_bookings_date on public.bookings(booking_date);
create index if not exists idx_bookings_user on public.bookings(user_id);
create index if not exists idx_bookings_status on public.bookings(status);

-- 3. Precios editables por el admin
create table if not exists public.service_prices (
  service_id text primary key,
  price integer not null check (price > 0),
  updated_at timestamptz not null default now()
);

-- 4. Configuración general de agenda y Mercado Pago (fila única id = 1)
create table if not exists public.shop_settings (
  id integer primary key default 1 check (id = 1),
  open_hour integer not null default 8,
  close_hour integer not null default 22,
  slot_minutes integer not null default 30,
  closed_weekdays integer[] not null default '{}',
  mp_link text not null default '',
  mp_alias text not null default '',
  mp_holder text not null default 'Barber Shast',
  updated_at timestamptz not null default now()
);

insert into public.shop_settings (id) values (1) on conflict (id) do nothing;

-- 5. Días completos bloqueados (feriados / imprevistos)
create table if not exists public.blocked_dates (
  blocked_date date primary key,
  reason text not null default 'Cerrado / Feriado',
  created_at timestamptz not null default now()
);

-- 6. Horarios puntuales bloqueados por fecha
create table if not exists public.blocked_slots (
  id uuid primary key default gen_random_uuid(),
  slot_date date not null,
  slot_time text not null,
  unique (slot_date, slot_time)
);

-- 7. Registro de notificaciones enviadas
create table if not exists public.email_notifications (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid references public.bookings(id) on delete cascade,
  recipient_role text not null check (recipient_role in ('admin', 'client')),
  event_type text not null,
  recipient_email text not null,
  subject text not null,
  reason text default '',
  delivery_status text not null default 'pending',
  created_at timestamptz not null default now()
);

-- Nota: Al activar en Supabase, habilitar Row Level Security (RLS)
-- para que los clientes solo vean/cancelen sus propios turnos (>= 48 hs)
-- y únicamente role = 'admin' pueda aprobar, rechazar y editar agenda/precios.
