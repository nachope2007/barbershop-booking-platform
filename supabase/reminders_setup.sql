-- =========================================================
-- BARBER SHAST — Soporte para recordatorios automáticos (24 hs antes)
-- Ejecutar en Supabase -> SQL Editor -> New query -> Run
-- =========================================================

alter table public.bookings
  add column if not exists reminder_sent_at timestamptz;

create index if not exists idx_bookings_reminder
  on public.bookings (booking_date, status, reminder_sent_at);
