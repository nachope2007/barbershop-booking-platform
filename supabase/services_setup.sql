-- =========================================================
-- BARBER SHAST — Tabla de Servicios Editables desde Panel del Dueño
-- Ejecutar en Supabase -> SQL Editor -> New query -> Run
-- =========================================================

create table if not exists public.services (
  id text primary key,
  name text not null,
  emoji text not null default '✂️',
  badge text,
  description text not null default '',
  includes jsonb not null default '[]'::jsonb,
  price integer,
  base_price integer,
  price_note text,
  duration_minutes integer not null default 30,
  time_label text not null default '30 min',
  is_mensual boolean not null default false,
  variants jsonb not null default '[]'::jsonb,
  sort_order integer not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_services_sort on public.services(sort_order, created_at);

-- Seguridad (RLS): cualquiera puede leer el catálogo; solo el admin puede crear, editar o borrar
alter table public.services enable row level security;

drop policy if exists "services_select_all" on public.services;
create policy "services_select_all" on public.services
  for select to anon, authenticated using (true);

drop policy if exists "services_write_admin" on public.services;
create policy "services_write_admin" on public.services
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Carga inicial de los 8 servicios actuales (si ya existen, no los pisa)
insert into public.services (
  id, name, emoji, badge, description, includes,
  price, base_price, price_note, duration_minutes, time_label,
  is_mensual, variants, sort_order
) values
(
  'corte',
  'Corte de pelo',
  '✂️',
  null,
  'El clásico que nunca falla. Cada corte es un trabajo de precisión adaptado a tu estilo.',
  '["Corte clásico o moderno a elección","Perfilamiento de cejas","Bebida de cortesía"]'::jsonb,
  6000, 6000, null, 30, '30 min', false, '[]'::jsonb, 10
),
(
  'corte-barba',
  'Corte + barba',
  '💈',
  null,
  'El combo perfecto. Salís renovado de pies a cabeza con un look que dice todo.',
  '["Corte clásico o moderno","Perfilamiento de cejas","Diseño y perfilamiento de barba personalizado","Asesoría de estilo incluida","Bebida de cortesía"]'::jsonb,
  7000, 7000, null, 50, '50 min', false, '[]'::jsonb, 20
),
(
  'mensual',
  'Corte x todo el mes',
  '📅',
  '🗓️ Promoción Mensual',
  'Membresía de 30 días para venir a cortarte y mantener tu estilo impecable todas las veces que quieras.',
  '["Corte + cejas + barba ilimitados","Bebida de cortesía en cada visita","Vigencia de 30 días corridos desde el inicio"]'::jsonb,
  20000, 20000, null, 0, 'Sin límite', true, '[]'::jsonb, 30
),
(
  'vip',
  'Experiencia V.I.P',
  '👑',
  '★ Servicio Premium',
  'El tratamiento más completo de la barbería. Una experiencia única de principio a fin.',
  '["Corte de pelo + barba completa","Perfilamiento de cejas","Mascarilla para puntos negros e hidratante facial","Crema exfoliante","Bebida + refrigerio + chicle","Aplicación de fragancia y styling profesional","🎁 Sticker de la barbería + descuento en tu próximo V.I.P"]'::jsonb,
  10000, 10000, null, 90, '1h 30 min', false, '[]'::jsonb, 40
),
(
  'bano-crema',
  'Baño de crema',
  '🧴',
  '🎁 Corte de regalo',
  'Tratamiento nutritivo ideal para devolverle vida, suavidad y fuerza a tu cabello.',
  '["Hidratación y nutrición profunda","Control del frizz y suavidad","Más brillo y elasticidad","Reparación y fuerza del cabello","🎁 Corte de regalo incluido"]'::jsonb,
  null, null, null, 60, '1h', false,
  '[{"id":"bano-crema-flequillo","label":"Flequillo","name":"Baño de crema (Flequillo)","basePrice":12000,"price":12000,"duration":60,"timeLabel":"1h","isMensual":false},{"id":"bano-crema-completa","label":"Cabeza completa","name":"Baño de crema (Cabeza completa)","basePrice":24000,"price":24000,"duration":90,"timeLabel":"1h 30 min","isMensual":false}]'::jsonb,
  50
),
(
  'botox-capilar',
  'Botox capilar',
  '✨',
  '🎁 Corte de regalo',
  'Reconstrucción intensiva para controlar el volumen y dejar el cabello suave y brillante.',
  '["Reconstrucción del cabello","Control de volumen y frizz","Brillo y suavidad duradera","🎁 Corte de regalo incluido"]'::jsonb,
  null, null, null, 60, '1h', false,
  '[{"id":"botox-capilar-flequillo","label":"Flequillo","name":"Botox capilar (Flequillo)","basePrice":12000,"price":12000,"duration":60,"timeLabel":"1h","isMensual":false},{"id":"botox-capilar-completa","label":"Cabeza completa","name":"Botox capilar (Cabeza completa)","basePrice":24000,"price":24000,"duration":90,"timeLabel":"1h 30 min","isMensual":false}]'::jsonb,
  60
),
(
  'alisado',
  'Alisado',
  '💎',
  '🎁 Corte de regalo',
  'Efecto lacio prolongado con acabado profesional y eliminación total del frizz.',
  '["Efecto lacio duradero (4 meses)","Brillo y suavidad","Eliminación de frizz y volumen","🎁 Corte de regalo incluido"]'::jsonb,
  null, null, null, 90, '1h 30 min', false,
  '[{"id":"alisado-flequillo","label":"Flequillo","name":"Alisado (Flequillo)","basePrice":15000,"price":15000,"duration":90,"timeLabel":"1h 30 min","isMensual":false},{"id":"alisado-completa","label":"Cabeza completa","name":"Alisado (Cabeza completa)","basePrice":30000,"price":30000,"duration":120,"timeLabel":"2h","isMensual":false}]'::jsonb,
  70
),
(
  'domicilio',
  'Servicio a domicilio',
  '🏠',
  '🏠 Vamos a tu casa',
  'Llevamos la experiencia Barber Shast hasta la comodidad de tu domicilio.',
  '["Atención personalizada en tu casa","Precio base (puede variar según distancia)","Aclarar dirección exacta en comentarios al reservar"]'::jsonb,
  15000, 15000, 'Precio base', 60, '1h', false, '[]'::jsonb, 80
)
on conflict (id) do nothing;
