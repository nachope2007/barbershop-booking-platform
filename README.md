# 💈 Barber Shast — Barbershop Booking Platform

Plataforma web full-stack de reservas online y gestión integral para barbería, desarrollada con arquitectura serverless sobre **Vanilla JavaScript**, **Supabase (PostgreSQL + Auth + RLS)** y **Vercel Functions & Cron**.

> **Nota de portfolio:** Esta es la versión pública sanitizada del proyecto. Las credenciales, hashes, correos, teléfonos, redes sociales y direcciones reales fueron reemplazados por placeholders (`tu-proyecto`, `tu-whatsapp`, `tu-instagram`, `tu-direccion`, etc.).

---

## ✨ Funcionalidades principales

### Para clientes
- **Flujo de reserva guiado en 5 pasos:** selección de servicio (precio único o variantes), calendario con disponibilidad en vivo, formulario validado con autocompletado si hay sesión iniciada, pago (Efectivo / Mercado Pago / beneficios gratis) y confirmación.
- **Cuentas de usuario (`Supabase Auth`):** registro con validación de duplicados (email y teléfono argentino normalizado), inicio de sesión, recuperación de contraseña por enlace y panel **"Mis turnos"** con cancelación autónoma validada en servidor (mínimo **48 horas** de antelación).
- **Tarjeta de Fidelidad en la nube:** acumula sellos automáticamente por cada turno aprobado (`20% OFF` en la 3ª visita, `10% OFF` en la 5ª y **Corte Gratis** en la 6ª, reiniciando la tarjeta). Los descuentos aplican automáticamente sobre servicios elegibles.
- **Cupones promocionales:** canje de códigos antes de pagar (`%`, monto fijo `$` o `100% gratis`), con control de cupos, vencimiento, servicios elegibles y 1 uso por cliente. Regla **no acumulable** (el sistema conserva automáticamente el mayor ahorro sin quemar el cupón).
- **Notificaciones e integraciones:** emails automáticos en cada estado del turno (pendiente, confirmado, rechazado con motivo y recordatorio 24 hs antes), exportación a **Google Calendar** y acceso rápido a **WhatsApp**.

### Para el dueño (Panel del Administrador)
Acceso protegido por email + contraseña + **PIN verificado por SHA-256 en servidor** (`SECURITY DEFINER` RPC). Organizado en 6 pestañas:
1. **Turnos:** resumen diario (`Hoy / Pendientes / Próximos`), filtros, buscador, aprobación o rechazo con motivo, deep-link desde el email (`?adminReview=ID`) y eliminación en 2 pasos.
2. **Agenda:** edición de horario de apertura/cierre, días cerrados semanales, feriados/fechas bloqueadas y bloqueo puntual de franjas horarias.
3. **Servicios:** CRUD completo de servicios (precio único o variantes como *Flequillo / Cabeza completa*) sincronizado en vivo con el catálogo público.
4. **Precios y Cobro:** actualización rápida de tarifas, restauración a precios base y configuración de link/alias de Mercado Pago.
5. **Cupones:** creación, edición, pausa/activación, límite de cupos, vencimiento y elegibilidad por servicio.
6. **Emails y Automatizaciones:** historial de envíos, reenvío manual y disparadores manuales para recordatorios 24 hs y campañas de reactivación de 15 días.

---

## 🔒 Arquitectura y Seguridad

- **Row Level Security (RLS)** habilitado en todas las tablas de PostgreSQL (`profiles`, `bookings`, `services`, `service_prices`, `shop_settings`, `blocked_dates`, `blocked_slots`, `coupons`, `email_notifications`, `admin_secrets`).
- **Validación server-side en triggers de PostgreSQL:** al insertar un turno (`BEFORE INSERT`), el servidor rechaza fechas pasadas (hora Argentina `UTC-3`), resuelve el precio real directamente desde la base de datos (anti-manipulación del frontend), verifica elegibilidad real de fidelidad/promo 15 días y reserva cupos de cupones atómicamente con bloqueo `FOR UPDATE`.
- **Devolución automática de cupos y sellos:** si un turno es rechazado o cancelado antes de la fecha, los triggers revierten el sello de fidelidad o devuelven el cupo del cupón de forma consistente.
- **Backend seguro en Vercel:**
  - `/api/send-email` reconstruye el correo únicamente desde la fila real en Supabase, exige JWT verificado de administrador para aprobaciones/rechazos y aplica control **anti-replay** para evitar spam.
  - `/api/send-reminders` corre vía **Vercel Cron** diario (`0 12 * * *`) enviando recordatorios 24 hs antes y promos de reactivación (+15 días sin venir, respetando membresías mensuales activas) con enlace de baja firmado por **HMAC-SHA256**.
- **HTTP Security Headers** configurados en `vercel.json` (`X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`).

---

## 🛠️ Stack tecnológico

| Capa | Tecnologías |
| :--- | :--- |
| **Frontend** | HTML5 semántico, CSS3 responsive (mobile-first), Vanilla JavaScript (ES6+), Schema.org JSON-LD |
| **Base de datos y Auth** | Supabase (PostgreSQL, Auth, RLS, Triggers PL/pgSQL, RPCs `SECURITY DEFINER`) |
| **Backend & Automatización** | Vercel Serverless Functions (Node.js), Vercel Cron Jobs, Nodemailer (SMTP) |

---

## 📂 Estructura del proyecto

```text
barbershop-booking-platform/
├── index.html                   # SPA principal, wizard de reserva, modales y Panel del Dueño
├── css/
│   └── styles.css               # Diseño responsive y tema visual
├── js/
│   ├── db.js                    # Capa de acceso a Supabase, caché, validadores y cliente API
│   └── app.js                   # Lógica de UI, calendario, fidelidad, cupones y panel admin
├── api/
│   ├── _lib/mail.js             # Layout HTML de correos, auth JWT admin y helpers de fechas AR
│   ├── send-email.js            # Endpoint transaccional de avisos al admin y clientes
│   └── send-reminders.js        # Cron diario: recordatorios 24 hs + reactivación 15 días + baja HMAC
├── supabase/
│   ├── schema.sql               # Tablas e índices base
│   ├── rls_and_setup.sql        # Políticas RLS, triggers de Auth y RPCs públicas/cliente
│   ├── reminders_setup.sql      # Soporte de recordatorios 24 hs
│   ├── services_setup.sql       # Catálogo dinámico de servicios y semillas iniciales
│   ├── loyalty_setup.sql        # Tarjeta de fidelidad y triggers de sellos
│   ├── winback_setup.sql        # Promo automática cada 15 días y protección de columnas
│   ├── coupons_setup.sql        # Cupones, validación RPC y trigger atómico de precios/cupos
│   └── security_hardening.sql   # Parche consolidado de seguridad y zona horaria Argentina
├── assets/img/                  # Identidad visual y tarjeta de fidelidad
├── vercel.json                  # Cron diario y headers de seguridad HTTP
├── package.json                 # Dependencias del backend (nodemailer)
└── .env.example                 # Plantilla de variables de entorno
```

---

## 🚀 Cómo levantar tu propia instancia

1. **Crear proyecto en Supabase** y ejecutar los scripts de `supabase/` en el SQL Editor en este orden:
   1. `schema.sql`
   2. `rls_and_setup.sql`
   3. `reminders_setup.sql`
   4. `services_setup.sql`
   5. `loyalty_setup.sql`
   6. `winback_setup.sql`
   7. `coupons_setup.sql`
   *(Si actualizás una base ya existente, ejecutá `security_hardening.sql` seguido de `coupons_setup.sql`.)*
2. **Configurar placeholders:** reemplazá `https://tu-proyecto.supabase.co`, `tu-supabase-anon-key`, `tu-email-admin@ejemplo.com`, `tu-pin-sha256-hash` y tus datos de contacto/redes (`tu-whatsapp`, `tu-instagram`, `tu-tiktok`, `tu-direccion`).
3. **Desplegar en Vercel:** conectá el repositorio y configurá las variables listadas en `.env.example`.
