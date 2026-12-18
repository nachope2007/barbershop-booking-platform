/* =========================================================
   BARBER SHAST — Capa de Base de Datos (Supabase)
   ========================================================= */

(() => {
  'use strict';

  /* ---------- Configuración de Supabase ---------- */
  const SUPABASE_CONFIG = {
    enabled: true,
    url: 'https://tu-proyecto.supabase.co',
    anonKey:
      'tu-supabase-anon-key',
  };

  const ADMIN_EMAIL = 'tu-email-admin@ejemplo.com';
  const CANCEL_MIN_HOURS = 48;

  const NO_CLOUD_ERR = 'Sin conexión con el servidor. Recargá la página e intentá nuevamente.';
  const LOYALTY_ELIGIBLE_SERVICE_IDS = new Set(['corte', 'corte-barba']);

  const WEEKDAY_NAMES = [
    'Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado',
  ];

  const MONTHS_ES = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
  ];

  const DEFAULT_SCHEDULE = {
    openHour: 8,
    closeHour: 22,
    slotMinutes: 30,
    closedWeekdays: [],
    blockedDates: [],
    blockedSlots: {},
  };

  const DEFAULT_PAYMENT = {
    mpLink: '',
    mpAlias: '',
    mpHolder: 'Barber Shast',
  };

  const DEFAULT_SERVICES = [
    {
      id: 'corte',
      name: 'Corte de pelo',
      emoji: '✂️',
      badge: null,
      basePrice: 6000,
      price: 6000,
      priceNote: null,
      duration: 30,
      timeLabel: '30 min',
      isMensual: false,
      desc: 'El clásico que nunca falla. Cada corte es un trabajo de precisión adaptado a tu estilo.',
      includes: [
        'Corte clásico o moderno a elección',
        'Perfilamiento de cejas',
        'Bebida de cortesía',
      ],
      variants: [],
      sortOrder: 10,
    },
    {
      id: 'corte-barba',
      name: 'Corte + barba',
      emoji: '💈',
      badge: null,
      basePrice: 7000,
      price: 7000,
      priceNote: null,
      duration: 50,
      timeLabel: '50 min',
      isMensual: false,
      desc: 'El combo perfecto. Salís renovado de pies a cabeza con un look que dice todo.',
      includes: [
        'Corte clásico o moderno',
        'Perfilamiento de cejas',
        'Diseño y perfilamiento de barba personalizado',
        'Asesoría de estilo incluida',
        'Bebida de cortesía',
      ],
      variants: [],
      sortOrder: 20,
    },
    {
      id: 'mensual',
      name: 'Corte x todo el mes',
      emoji: '📅',
      badge: '🗓️ Promoción Mensual',
      basePrice: 20000,
      price: 20000,
      priceNote: null,
      duration: 0,
      timeLabel: 'Sin límite',
      isMensual: true,
      desc: 'Membresía de 30 días para venir a cortarte y mantener tu estilo impecable todas las veces que quieras.',
      includes: [
        'Corte + cejas + barba ilimitados',
        'Bebida de cortesía en cada visita',
        'Vigencia de 30 días corridos desde el inicio',
      ],
      variants: [],
      sortOrder: 30,
    },
    {
      id: 'vip',
      name: 'Experiencia V.I.P',
      emoji: '👑',
      badge: '★ Servicio Premium',
      basePrice: 10000,
      price: 10000,
      priceNote: null,
      duration: 90,
      timeLabel: '1h 30 min',
      isMensual: false,
      desc: 'El tratamiento más completo de la barbería. Una experiencia única de principio a fin.',
      includes: [
        'Corte de pelo + barba completa',
        'Perfilamiento de cejas',
        'Mascarilla para puntos negros e hidratante facial',
        'Crema exfoliante',
        'Bebida + refrigerio + chicle',
        'Aplicación de fragancia y styling profesional',
        '🎁 Sticker de la barbería + descuento en tu próximo V.I.P',
      ],
      variants: [],
      sortOrder: 40,
    },
    {
      id: 'bano-crema',
      name: 'Baño de crema',
      emoji: '🧴',
      badge: '🎁 Corte de regalo',
      basePrice: null,
      price: null,
      priceNote: null,
      duration: 60,
      timeLabel: '1h',
      isMensual: false,
      desc: 'Tratamiento nutritivo ideal para devolverle vida, suavidad y fuerza a tu cabello.',
      includes: [
        'Hidratación y nutrición profunda',
        'Control del frizz y suavidad',
        'Más brillo y elasticidad',
        'Reparación y fuerza del cabello',
        '🎁 Corte de regalo incluido',
      ],
      variants: [
        {
          id: 'bano-crema-flequillo',
          label: 'Flequillo',
          name: 'Baño de crema (Flequillo)',
          basePrice: 12000,
          price: 12000,
          duration: 60,
          timeLabel: '1h',
          isMensual: false,
        },
        {
          id: 'bano-crema-completa',
          label: 'Cabeza completa',
          name: 'Baño de crema (Cabeza completa)',
          basePrice: 24000,
          price: 24000,
          duration: 90,
          timeLabel: '1h 30 min',
          isMensual: false,
        },
      ],
      sortOrder: 50,
    },
    {
      id: 'botox-capilar',
      name: 'Botox capilar',
      emoji: '✨',
      badge: '🎁 Corte de regalo',
      basePrice: null,
      price: null,
      priceNote: null,
      duration: 60,
      timeLabel: '1h',
      isMensual: false,
      desc: 'Reconstrucción intensiva para controlar el volumen y dejar el cabello suave y brillante.',
      includes: [
        'Reconstrucción del cabello',
        'Control de volumen y frizz',
        'Brillo y suavidad duradera',
        '🎁 Corte de regalo incluido',
      ],
      variants: [
        {
          id: 'botox-capilar-flequillo',
          label: 'Flequillo',
          name: 'Botox capilar (Flequillo)',
          basePrice: 12000,
          price: 12000,
          duration: 60,
          timeLabel: '1h',
          isMensual: false,
        },
        {
          id: 'botox-capilar-completa',
          label: 'Cabeza completa',
          name: 'Botox capilar (Cabeza completa)',
          basePrice: 24000,
          price: 24000,
          duration: 90,
          timeLabel: '1h 30 min',
          isMensual: false,
        },
      ],
      sortOrder: 60,
    },
    {
      id: 'alisado',
      name: 'Alisado',
      emoji: '💎',
      badge: '🎁 Corte de regalo',
      basePrice: null,
      price: null,
      priceNote: null,
      duration: 90,
      timeLabel: '1h 30 min',
      isMensual: false,
      desc: 'Efecto lacio prolongado con acabado profesional y eliminación total del frizz.',
      includes: [
        'Efecto lacio duradero (4 meses)',
        'Brillo y suavidad',
        'Eliminación de frizz y volumen',
        '🎁 Corte de regalo incluido',
      ],
      variants: [
        {
          id: 'alisado-flequillo',
          label: 'Flequillo',
          name: 'Alisado (Flequillo)',
          basePrice: 15000,
          price: 15000,
          duration: 90,
          timeLabel: '1h 30 min',
          isMensual: false,
        },
        {
          id: 'alisado-completa',
          label: 'Cabeza completa',
          name: 'Alisado (Cabeza completa)',
          basePrice: 30000,
          price: 30000,
          duration: 120,
          timeLabel: '2h',
          isMensual: false,
        },
      ],
      sortOrder: 70,
    },
    {
      id: 'domicilio',
      name: 'Servicio a domicilio',
      emoji: '🏠',
      badge: '🏠 Vamos a tu casa',
      basePrice: 15000,
      price: 15000,
      priceNote: 'Precio base',
      duration: 60,
      timeLabel: '1h',
      isMensual: false,
      desc: 'Llevamos la experiencia Barber Shast hasta la comodidad de tu domicilio.',
      includes: [
        'Atención personalizada en tu casa',
        'Precio base (puede variar según distancia)',
        'Aclarar dirección exacta en comentarios al reservar',
      ],
      variants: [],
      sortOrder: 80,
    },
  ];

  function cloneServices(list) {
    return (Array.isArray(list) ? list : []).map((svc) => ({
      ...svc,
      includes: Array.isArray(svc.includes) ? [...svc.includes] : [],
      variants: Array.isArray(svc.variants) ? svc.variants.map((v) => ({ ...v })) : [],
    }));
  }

  /* ---------- Cliente Supabase ---------- */
  const sb =
    SUPABASE_CONFIG.enabled &&
    typeof window !== 'undefined' &&
    window.supabase &&
    typeof window.supabase.createClient === 'function'
      ? window.supabase.createClient(SUPABASE_CONFIG.url, SUPABASE_CONFIG.anonKey)
      : null;

  /* ---------- Cache en memoria sincronizada con Supabase ---------- */
  const cache = {
    ready: false,
    cloudActive: false,
    servicesCloudAvailable: false,
    couponsCloudAvailable: false,
    session: null,
    busySlots: [],
    bookings: [],
    services: cloneServices(DEFAULT_SERVICES),
    coupons: [],
    schedule: { ...DEFAULT_SCHEDULE, closedWeekdays: [], blockedDates: [], blockedSlots: {} },
    prices: {},
    payment: { ...DEFAULT_PAYMENT },
    notifications: [],
  };

  let recoveryCallback = null;

  /* ---------- Utilidades ---------- */
  function generateUUID() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function normalizeEmail(email) {
    return String(email || '').trim().toLowerCase();
  }

  function normalizePhone(phone) {
    return String(phone || '').replace(/\D/g, '');
  }

  /**
   * Normaliza teléfonos argentinos (ej. "11 0000-0000", "011 15 0000-0000", "+54 11...")
   * al formato internacional de WhatsApp (549...) preservando números extranjeros con "+".
   */
  function formatArgentinaWhatsApp(phone) {
    const raw = String(phone || '').trim();
    const digits = normalizePhone(raw);
    if (!digits) return '';
    if (raw.startsWith('+') && !digits.startsWith('54')) return digits;

    let d = digits;
    if (d.startsWith('549') && d.length >= 12) return d;
    if (d.startsWith('54')) d = d.slice(2);
    if (d.startsWith('0')) d = d.slice(1);
    if (d.startsWith('1115') && d.length === 12) {
      d = `11${d.slice(4)}`;
    } else if (d.startsWith('15') && d.length === 10) {
      d = `11${d.slice(2)}`;
    } else if (/^\d{2,4}15\d{6,8}$/.test(d) && d.length === 12) {
      const splitIdx = d.indexOf('15');
      if (splitIdx >= 2 && splitIdx <= 4) d = d.slice(0, splitIdx) + d.slice(splitIdx + 2);
    }
    return d.length === 10 ? `549${d}` : digits;
  }

  function normalizeISODate(isoStr) {
    const str = String(isoStr || '').trim();
    if (!str) return '';
    const parts = str.split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return '';
    const [y, m, d] = parts;
    if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return '';
    const check = new Date(y, m - 1, d);
    if (check.getFullYear() !== y || check.getMonth() !== m - 1 || check.getDate() !== d) return '';
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  function getTodayLocalISO() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }

  function isPastISODate(isoStr) {
    const iso = normalizeISODate(isoStr);
    if (!iso) return true;
    return iso < getTodayLocalISO();
  }

  function parseDateParts(isoStr) {
    const iso = normalizeISODate(isoStr);
    if (!iso) return null;
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d, 0, 0, 0, 0);
  }

  function formatDateLabel(isoStr) {
    const dt = parseDateParts(isoStr);
    if (!dt) return String(isoStr || '');
    return `${dt.getDate()} de ${MONTHS_ES[dt.getMonth()]}`;
  }

  function formatFullDateLabel(isoStr) {
    const dt = parseDateParts(isoStr);
    if (!dt) return String(isoStr || '');
    return `${dt.getDate()} de ${MONTHS_ES[dt.getMonth()]} de ${dt.getFullYear()}`;
  }

  function getWeekdayName(isoStr) {
    const dt = parseDateParts(isoStr);
    return dt ? WEEKDAY_NAMES[dt.getDay()] : '';
  }

  async function hashSecret(text) {
    const bytes = new TextEncoder().encode(`barberShast::${String(text || '')}`);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  /* ---------- Validadores ---------- */
  const Validators = {
    isValidName(value) {
      const v = String(value || '').trim();
      return v.length >= 2 && /^[A-Za-zÁÉÍÓÚáéíóúÑñÜü\s'-]+$/.test(v);
    },
    isValidEmail(value) {
      const v = normalizeEmail(value);
      return /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(v);
    },
    isValidPhone(value) {
      const digits = normalizePhone(value);
      return digits.length >= 8 && digits.length <= 15;
    },
    isValidPassword(value) {
      const v = String(value || '');
      return v.length >= 6 && /[A-Za-z]/.test(v) && /\d/.test(v);
    },
  };

  /* ---------- Mapeadores Supabase <-> App ---------- */
  function mapBookingRow(row) {
    const iso = normalizeISODate(row.booking_date);
    return {
      id: row.id,
      userId: row.user_id || null,
      status: row.status || 'pending',
      adminNote: row.admin_note || '',
      dayOfWeek: getWeekdayName(iso),
      createdAt: row.created_at,
      reviewedAt: row.reviewed_at || null,
      serviceId: row.service_id,
      service: row.service_name,
      price: Number(row.price ?? 0),
      originalPrice: row.original_price != null ? Number(row.original_price) : Number(row.price ?? 0),
      loyaltyDiscountPct: Number(row.loyalty_discount_pct || 0),
      discountSource: row.discount_source || (Number(row.loyalty_discount_pct || 0) > 0 ? 'loyalty' : ''),
      couponCode: String(row.coupon_code || ''),
      couponDiscountAmount: Number(row.coupon_discount_amount || 0),
      loyaltyStampApplied: Boolean(row.loyalty_stamp_applied),
      duration: Number(row.duration_minutes || 0),
      isMensual: Boolean(row.is_mensual),
      date: iso,
      dateFormat: 'iso',
      dateLabel: formatDateLabel(iso),
      endDate: row.end_date ? normalizeISODate(row.end_date) : null,
      endDateLabel: row.end_date ? formatFullDateLabel(row.end_date) : null,
      time: row.booking_time || '—',
      name: row.client_name,
      phone: row.client_phone,
      email: row.client_email,
      note: row.client_note || '',
      payment: row.payment_method,
    };
  }

  function mapProfileRow(row, authUser) {
    if (!row && !authUser) return null;
    const email = normalizeEmail(row?.email || authUser?.email || '');
    const meta = authUser?.user_metadata || {};
    return {
      id: row?.id || authUser?.id,
      role: row?.role || (email === normalizeEmail(ADMIN_EMAIL) ? 'admin' : 'client'),
      firstName: row?.first_name || meta.first_name || (email === normalizeEmail(ADMIN_EMAIL) ? 'Admin' : 'Cliente'),
      lastName: row?.last_name || meta.last_name || '',
      email,
      phone: row?.phone || meta.phone || '',
      loyaltyStamps: Math.max(0, Math.min(5, Number(row?.loyalty_stamps || 0))),
      loyaltyCompletedCards: Math.max(0, Number(row?.loyalty_completed_cards || 0)),
      winbackDiscountPct: Number(row?.winback_discount_pct || 0),
      winbackExpiresAt: row?.winback_expires_at || null,
      createdAt: row?.created_at || authUser?.created_at || '',
    };
  }

  function mapNotificationRow(row, bookingsById) {
    const linked = bookingsById ? bookingsById.get(row.booking_id) : null;
    const statusLabel =
      row.event_type === 'client_approved'
        ? 'Confirmado'
        : row.event_type === 'client_rejected'
          ? 'Rechazado'
          : row.event_type === 'client_reminder'
            ? 'Recordatorio 24 hs'
            : row.event_type === 'client_winback'
              ? 'Promo 15 días (10% OFF)'
              : row.event_type === 'client_pending'
                ? 'Pendiente'
                : 'Nueva solicitud';
    const timeText = linked
      ? linked.isMensual
        ? 'Membresía 30 días'
        : linked.time || '—'
      : '';
    const bodyText = linked
      ? [
          `${statusLabel} — Barber Shast`,
          `Cliente: ${linked.name} (${linked.phone})`,
          `Servicio: ${linked.service}`,
          `Fecha: ${linked.dayOfWeek} ${linked.dateLabel} · ${timeText}`,
          row.reason ? `Motivo: ${row.reason}` : null,
        ]
          .filter(Boolean)
          .join('\n')
      : row.subject;

    return {
      id: row.id,
      bookingId: row.booking_id,
      recipientRole: row.recipient_role,
      eventType: row.event_type,
      statusLabel,
      createdAt: row.created_at,
      to: row.recipient_email,
      subject: row.subject,
      body: bodyText,
      clientName: linked ? linked.name : row.recipient_email,
      clientPhone: linked ? linked.phone : '',
      dayName: linked ? linked.dayOfWeek : '',
      dateLabel: linked ? linked.dateLabel : '',
      isoDate: linked ? linked.date : '',
      time: timeText,
      service: linked ? linked.service : '',
      reason: row.reason || '',
      deliveryStatus: row.delivery_status || 'pending_manual',
      deliveryDetail:
        row.delivery_status === 'sent' ? `Enviado a ${row.recipient_email}` : 'Pendiente / Manual',
    };
  }

  function formatDurationLabel(minutes, isMensual) {
    if (isMensual || !minutes || Number(minutes) <= 0) return 'Sin límite';
    const mins = Math.round(Number(minutes));
    if (mins < 60) return `${mins} min`;
    const h = Math.floor(mins / 60);
    const rem = mins % 60;
    return rem === 0 ? `${h}h` : `${h}h ${rem} min`;
  }

  function slugifyServiceId(text) {
    const base = String(text || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 36);
    return base || `servicio-${Date.now().toString(36)}`;
  }

  function mapServiceRow(row) {
    const rawVariants = Array.isArray(row.variants) ? row.variants : [];
    const variants = rawVariants.map((v, idx) => {
      const dur = Number(v.duration ?? v.duration_minutes ?? 30);
      const isM = Boolean(v.isMensual);
      const p = Math.round(Number(v.price || v.basePrice || 0));
      const bp = Math.round(Number(v.basePrice || p));
      const label = String(v.label || `Opción ${idx + 1}`).trim();
      return {
        id: String(v.id || `${row.id}-${slugifyServiceId(label)}`),
        label,
        name: String(v.name || `${row.name} (${label})`),
        basePrice: bp,
        price: p,
        duration: isM ? 0 : dur,
        timeLabel: v.timeLabel || formatDurationLabel(dur, isM),
        isMensual: isM,
      };
    });
    const isMensual = Boolean(row.is_mensual);
    const duration = isMensual ? 0 : Number(row.duration_minutes ?? 30);
    const price = row.price != null ? Math.round(Number(row.price)) : null;
    const basePrice = row.base_price != null ? Math.round(Number(row.base_price)) : price;
    return {
      id: String(row.id),
      name: String(row.name || '').trim(),
      emoji: String(row.emoji || '✂️').trim() || '✂️',
      badge: row.badge ? String(row.badge).trim() : null,
      desc: String(row.description || '').trim(),
      includes: Array.isArray(row.includes)
        ? row.includes.map((i) => String(i || '').trim()).filter(Boolean)
        : [],
      price,
      basePrice,
      priceNote: row.price_note ? String(row.price_note).trim() : null,
      duration,
      timeLabel: row.time_label || formatDurationLabel(duration, isMensual),
      isMensual,
      variants,
      sortOrder: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : 100,
    };
  }

  function toServiceDbRow(svc) {
    return {
      id: svc.id,
      name: svc.name,
      emoji: svc.emoji || '✂️',
      badge: svc.badge || null,
      description: svc.desc || '',
      includes: Array.isArray(svc.includes) ? svc.includes : [],
      price: Array.isArray(svc.variants) && svc.variants.length ? null : svc.price,
      base_price: Array.isArray(svc.variants) && svc.variants.length ? null : svc.basePrice,
      price_note: svc.priceNote || null,
      duration_minutes: svc.isMensual ? 0 : Number(svc.duration || 30),
      time_label: svc.timeLabel || formatDurationLabel(svc.duration, svc.isMensual),
      is_mensual: Boolean(svc.isMensual),
      variants: Array.isArray(svc.variants) ? svc.variants : [],
      sort_order: Number.isFinite(Number(svc.sortOrder)) ? Number(svc.sortOrder) : 100,
      updated_at: new Date().toISOString(),
    };
  }

  function mapCouponRow(row) {
    return {
      id: row.id,
      code: String(row.code || '').toUpperCase(),
      description: String(row.description || ''),
      discountType: row.discount_type || 'percent',
      discountValue: Number(row.discount_value || 0),
      eligibleServiceIds: Array.isArray(row.eligible_service_ids) ? row.eligible_service_ids : [],
      maxUses: row.max_uses != null ? Number(row.max_uses) : null,
      usedCount: Number(row.used_count || 0),
      singleUsePerClient: Boolean(row.single_use_per_client),
      expiresAt: row.expires_at || null,
      active: Boolean(row.active),
      createdAt: row.created_at || '',
    };
  }

  /* ---------- Sincronización principal con Supabase ---------- */
  async function syncBusySlots() {
    if (!sb) return;
    const { data, error } = await sb.rpc('get_busy_slots');
    if (!error && Array.isArray(data)) {
      cache.busySlots = data.map((r) => ({
        date: normalizeISODate(r.booking_date),
        time: r.booking_time,
        duration: Number(r.duration_minutes || 30),
        isMensual: Boolean(r.is_mensual),
        status: r.status || 'pending',
      }));
    }
  }

  async function syncFromCloud() {
    if (!sb) {
      cache.cloudActive = false;
      cache.servicesCloudAvailable = false;
      cache.ready = true;
      return { ok: false, mode: 'offline', error: NO_CLOUD_ERR };
    }

    try {
      const [sessionRes, settingsRes, pricesRes, blockedDatesRes, blockedSlotsRes, servicesRes] = await Promise.all([
        sb.auth.getSession(),
        sb.from('shop_settings').select('open_hour, close_hour, slot_minutes, closed_weekdays, mp_link, mp_alias, mp_holder').eq('id', 1).maybeSingle(),
        sb.from('service_prices').select('service_id, price'),
        sb.from('blocked_dates').select('blocked_date, reason').order('blocked_date', { ascending: true }),
        sb.from('blocked_slots').select('slot_date, slot_time'),
        sb.from('services').select('*').order('sort_order', { ascending: true }).order('created_at', { ascending: true }),
      ]);

      // 0. Catálogo de servicios (si la tabla public.services ya existe en Supabase)
      if (!servicesRes.error && Array.isArray(servicesRes.data)) {
        cache.servicesCloudAvailable = true;
        cache.services = servicesRes.data.map(mapServiceRow);
      } else {
        cache.servicesCloudAvailable = false;
        cache.services = cloneServices(DEFAULT_SERVICES);
      }

      // 1. Settings + agenda + Mercado Pago
      if (!settingsRes.error && settingsRes.data) {
        const s = settingsRes.data;
        cache.schedule.openHour = Number.isInteger(s.open_hour) ? s.open_hour : DEFAULT_SCHEDULE.openHour;
        cache.schedule.closeHour = Number.isInteger(s.close_hour) ? s.close_hour : DEFAULT_SCHEDULE.closeHour;
        cache.schedule.slotMinutes = Number.isInteger(s.slot_minutes) ? s.slot_minutes : DEFAULT_SCHEDULE.slotMinutes;
        cache.schedule.closedWeekdays = Array.isArray(s.closed_weekdays) ? s.closed_weekdays : [];
        cache.payment = {
          mpLink: s.mp_link || '',
          mpAlias: s.mp_alias || '',
          mpHolder: s.mp_holder || 'Barber Shast',
        };
      }

      // 2. Días bloqueados
      if (!blockedDatesRes.error && Array.isArray(blockedDatesRes.data)) {
        cache.schedule.blockedDates = blockedDatesRes.data.map((d) => ({
          iso: normalizeISODate(d.blocked_date),
          reason: d.reason || 'Cerrado / Feriado',
        }));
      }

      // 3. Horarios puntuales bloqueados
      if (!blockedSlotsRes.error && Array.isArray(blockedSlotsRes.data)) {
        const map = {};
        blockedSlotsRes.data.forEach((row) => {
          const iso = normalizeISODate(row.slot_date);
          if (!iso) return;
          if (!map[iso]) map[iso] = [];
          map[iso].push(row.slot_time);
        });
        Object.keys(map).forEach((k) => map[k].sort());
        cache.schedule.blockedSlots = map;
      }

      // 4. Precios personalizados
      if (!pricesRes.error && Array.isArray(pricesRes.data)) {
        const pMap = {};
        pricesRes.data.forEach((row) => {
          pMap[row.service_id] = Number(row.price);
        });
        cache.prices = pMap;
      }

      // 5. Franjas ocupadas públicas (para el calendario)
      await syncBusySlots();

      // 6. Sesión activa y perfil
      const authUser = sessionRes.data?.session?.user || null;
      if (authUser) {
        const { data: profileRow } = await sb
          .from('profiles')
          .select('*')
          .eq('id', authUser.id)
          .maybeSingle();
        cache.session = mapProfileRow(profileRow, authUser);

        // Cargar turnos visibles según RLS (todos si admin, propios si cliente)
        const { data: bRows, error: bErr } = await sb
          .from('bookings')
          .select('*')
          .order('created_at', { ascending: true });
        if (!bErr && Array.isArray(bRows)) {
          cache.bookings = bRows.map(mapBookingRow);
        }

        // Si es admin, cargar también el historial de notificaciones y cupones
        if (cache.session?.role === 'admin') {
          const [notifRes, couponsRes] = await Promise.all([
            sb
              .from('email_notifications')
              .select('*')
              .order('created_at', { ascending: false })
              .limit(80),
            sb
              .from('coupons')
              .select('*')
              .order('created_at', { ascending: false }),
          ]);
          if (!notifRes.error && Array.isArray(notifRes.data)) {
            const bookingsById = new Map(cache.bookings.map((b) => [b.id, b]));
            cache.notifications = notifRes.data.map((row) => mapNotificationRow(row, bookingsById));
          }
          if (!couponsRes.error && Array.isArray(couponsRes.data)) {
            cache.couponsCloudAvailable = true;
            cache.coupons = couponsRes.data.map(mapCouponRow);
          } else {
            cache.couponsCloudAvailable = false;
            cache.coupons = [];
          }
        } else {
          cache.notifications = [];
          cache.coupons = [];
          cache.couponsCloudAvailable = false;
        }
      } else {
        cache.session = null;
        cache.bookings = [];
        cache.notifications = [];
        cache.coupons = [];
        cache.couponsCloudAvailable = false;
      }

      cache.cloudActive = true;
      cache.ready = true;
      return { ok: true, mode: 'supabase', session: cache.session };
    } catch (err) {
      console.warn('[BarberDB] Error al sincronizar con Supabase:', err);
      cache.cloudActive = false;
      cache.ready = true;
      return { ok: false, mode: 'fallback', error: err?.message || 'Error de conexión' };
    }
  }

  /* ---------- Escuchar evento de recuperación de contraseña de Supabase ---------- */
  if (sb) {
    sb.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY' && typeof recoveryCallback === 'function') {
        recoveryCallback();
      }
    });
  }

  function onPasswordRecoveryLink(cb) {
    recoveryCallback = cb;
  }

  /* ---------- Auth: Registro, Login, PIN Admin, Recuperación ---------- */
  function getAdminEmail() {
    return ADMIN_EMAIL;
  }

  function isAdminEmail(email) {
    return normalizeEmail(email) === normalizeEmail(ADMIN_EMAIL);
  }

  function getSession() {
    return cache.session;
  }

  async function registerUser({ firstName, lastName, phone, email, password }) {
    const fName = String(firstName || '').trim();
    const lName = String(lastName || '').trim();
    const rawPhone = String(phone || '').trim();
    const normEmail = normalizeEmail(email);
    const phoneDigits = normalizePhone(rawPhone);

    if (!Validators.isValidName(fName)) {
      return { ok: false, field: 'firstName', error: 'Ingresá un nombre válido (mínimo 2 letras, sin números).' };
    }
    if (!Validators.isValidName(lName)) {
      return { ok: false, field: 'lastName', error: 'Ingresá un apellido válido (mínimo 2 letras, sin números).' };
    }
    if (!Validators.isValidPhone(rawPhone)) {
      return { ok: false, field: 'phone', error: 'Ingresá un teléfono válido (entre 8 y 15 números).' };
    }
    if (!Validators.isValidEmail(normEmail)) {
      return { ok: false, field: 'email', error: 'Ingresá un email válido (ej. nombre@dominio.com).' };
    }
    if (!Validators.isValidPassword(password)) {
      return { ok: false, field: 'password', error: 'La contraseña debe tener al menos 6 caracteres, una letra y un número.' };
    }

    if (!sb) {
      return { ok: false, field: 'general', error: 'No hay conexión con el servidor de cuentas.' };
    }

    // 1. Verificar duplicados en el servidor (email y teléfono)
    const { data: dupCheck } = await sb.rpc('check_registration_duplicates', {
      p_email: normEmail,
      p_phone_digits: phoneDigits,
    });
    if (dupCheck?.emailExists) {
      return { ok: false, field: 'email', error: 'Ya existe una cuenta registrada con este email.' };
    }
    if (dupCheck?.phoneExists) {
      return { ok: false, field: 'phone', error: 'Ya existe una cuenta registrada con este número de teléfono.' };
    }

    // 2. Registrar en Supabase Auth (el trigger crea la fila en public.profiles)
    const { data, error } = await sb.auth.signUp({
      email: normEmail,
      password,
      options: {
        data: {
          first_name: fName,
          last_name: lName,
          phone: rawPhone,
        },
      },
    });

    if (error) {
      const msg = String(error.message || '').toLowerCase();
      if (msg.includes('already registered') || msg.includes('already exists')) {
        return { ok: false, field: 'email', error: 'Ya existe una cuenta registrada con este email.' };
      }
      return { ok: false, field: 'general', error: error.message || 'No se pudo crear la cuenta.' };
    }

    if (data.session) {
      await syncFromCloud();
      return { ok: true, user: cache.session };
    }

    return {
      ok: true,
      requiresEmailConfirm: true,
      message:
        '¡Cuenta creada! Revisá tu correo para confirmar tu email y luego iniciá sesión.',
    };
  }

  async function loginUser({ email, password, pin }) {
    const normEmail = normalizeEmail(email);
    if (!Validators.isValidEmail(normEmail)) {
      return { ok: false, field: 'email', error: 'El formato del email no es válido.' };
    }
    if (!password) {
      return { ok: false, field: 'password', error: 'Ingresá tu contraseña.' };
    }
    if (!sb) {
      return { ok: false, field: 'general', error: 'No hay conexión con Supabase.' };
    }

    // Verificar si es la cuenta de administrador
    let accountIsAdmin = isAdminEmail(normEmail);
    if (!accountIsAdmin) {
      const { data: rpcAdmin } = await sb.rpc('is_admin_email', { p_email: normEmail });
      accountIsAdmin = Boolean(rpcAdmin);
    }

    // Validador exclusivo por PIN para el administrador (verificado en servidor)
    if (accountIsAdmin) {
      const providedPin = String(pin || '').trim();
      if (!providedPin) {
        return {
          ok: false,
          requirePin: true,
          field: 'pin',
          error: 'Cuenta de administrador detectada. Ingresá el PIN de seguridad para continuar.',
        };
      }
      const { data: pinOk, error: pinErr } = await sb.rpc('verify_admin_pin', {
        p_pin_hash: await hashSecret(providedPin),
      });
      if (pinErr || !pinOk) {
        return {
          ok: false,
          requirePin: true,
          field: 'pin',
          error: 'PIN de administrador incorrecto.',
        };
      }
    }

    const { error } = await sb.auth.signInWithPassword({
      email: normEmail,
      password,
    });

    if (error) {
      const msg = String(error.message || '').toLowerCase();
      if (msg.includes('email not confirmed')) {
        return {
          ok: false,
          field: 'general',
          error: 'Tu email todavía no fue confirmado. Revisá tu casilla de correo.',
        };
      }
      return { ok: false, field: 'general', error: 'Email o contraseña incorrectos.' };
    }

    await syncFromCloud();
    return { ok: true, user: cache.session };
  }

  async function requestPasswordReset({ email, pin }) {
    const normEmail = normalizeEmail(email);
    if (!Validators.isValidEmail(normEmail)) {
      return { ok: false, field: 'email', error: 'Ingresá un email válido.' };
    }
    if (!sb) {
      return { ok: false, field: 'general', error: 'No hay conexión con Supabase.' };
    }

    if (isAdminEmail(normEmail)) {
      const providedPin = String(pin || '').trim();
      if (!providedPin) {
        return {
          ok: false,
          requirePin: true,
          field: 'pin',
          error: 'Para restablecer la cuenta de administrador necesitás ingresar el PIN.',
        };
      }
      const { data: pinOk } = await sb.rpc('verify_admin_pin', {
        p_pin_hash: await hashSecret(providedPin),
      });
      if (!pinOk) {
        return { ok: false, requirePin: true, field: 'pin', error: 'PIN de administrador incorrecto.' };
      }
    }

    const redirectTo =
      typeof window !== 'undefined' && window.location.protocol.startsWith('http')
        ? window.location.href.split('?')[0].split('#')[0]
        : undefined;

    const { error } = await sb.auth.resetPasswordForEmail(
      normEmail,
      redirectTo ? { redirectTo } : undefined
    );

    if (error) {
      return { ok: false, field: 'general', error: error.message || 'No se pudo enviar el correo de recuperación.' };
    }

    return {
      ok: true,
      message: `Si ${normEmail} tiene cuenta, te enviamos un correo con el link para crear una nueva contraseña.`,
    };
  }

  async function completePasswordReset(newPassword) {
    if (!Validators.isValidPassword(newPassword)) {
      return {
        ok: false,
        field: 'newPassword',
        error: 'La nueva contraseña debe tener al menos 6 caracteres, una letra y un número.',
      };
    }
    if (!sb) return { ok: false, field: 'general', error: 'Sin conexión.' };

    const { error } = await sb.auth.updateUser({ password: newPassword });
    if (error) {
      return { ok: false, field: 'general', error: error.message || 'No se pudo actualizar la contraseña.' };
    }
    await syncFromCloud();
    return { ok: true };
  }

  async function clearSession() {
    if (sb) {
      await sb.auth.signOut().catch(() => {});
    }
    cache.session = null;
    cache.bookings = [];
    cache.notifications = [];
    cache.coupons = [];
    cache.couponsCloudAvailable = false;
    await syncBusySlots();
  }

  /* ---------- Turnos (Lectura, Creación, Estados y Cancelación 48 hs) ---------- */
  function getBookings() {
    return cache.bookings;
  }

  function getBusyBookings() {
    return cache.cloudActive ? cache.busySlots : cache.bookings;
  }

  function getBookingStartDate(booking) {
    if (!booking || !booking.date) return null;
    const iso = normalizeISODate(booking.date);
    if (!iso) return null;
    const [y, m, d] = iso.split('-').map(Number);
    let hh = 0;
    let mm = 0;
    if (!booking.isMensual && booking.time && String(booking.time).includes(':')) {
      const tParts = String(booking.time).split(':').map(Number);
      if (tParts.length === 2 && !tParts.some(Number.isNaN)) [hh, mm] = tParts;
    }
    return new Date(y, m - 1, d, hh, mm, 0, 0);
  }

  function getCancellationStatus(booking) {
    if (booking && booking.status === 'rejected') {
      return { canCancel: false, hoursRemaining: 0, isPast: false, minHours: CANCEL_MIN_HOURS };
    }
    const startDate = getBookingStartDate(booking);
    if (!startDate) {
      return { canCancel: false, hoursRemaining: 0, isPast: true, minHours: CANCEL_MIN_HOURS };
    }
    const diffMs = startDate.getTime() - Date.now();
    const hoursRemaining = diffMs / (1000 * 60 * 60);
    return {
      canCancel: hoursRemaining >= CANCEL_MIN_HOURS,
      hoursRemaining,
      isPast: diffMs <= 0,
      minHours: CANCEL_MIN_HOURS,
    };
  }

  function getClientBookings(user) {
    if (!user || user.role !== 'client') return [];
    const userEmail = normalizeEmail(user.email);
    return cache.bookings
      .filter((b) => b.userId === user.id || (userEmail && normalizeEmail(b.email) === userEmail))
      .sort((a, b) => (getBookingStartDate(b)?.getTime() || 0) - (getBookingStartDate(a)?.getTime() || 0));
  }

  async function createBooking(input) {
    const id = generateUUID();
    const isoDate = normalizeISODate(input.date);
    if (!isoDate || isPastISODate(isoDate)) {
      return { ok: false, error: 'No se puede reservar un turno en una fecha pasada.' };
    }
    let endDateISO = null;
    if (input.isMensual && isoDate) {
      const startDt = parseDateParts(isoDate);
      if (startDt) {
        startDt.setDate(startDt.getDate() + 30);
        endDateISO = `${startDt.getFullYear()}-${String(startDt.getMonth() + 1).padStart(2, '0')}-${String(startDt.getDate()).padStart(2, '0')}`;
      }
    }

    const booking = {
      id,
      userId: input.userId || null,
      status: 'pending',
      adminNote: '',
      dayOfWeek: getWeekdayName(isoDate),
      createdAt: new Date().toISOString(),
      serviceId: input.serviceId,
      service: input.service,
      price: Number(input.price ?? 0),
      originalPrice: Number(input.originalPrice ?? input.price ?? 0),
      loyaltyDiscountPct: Number(input.loyaltyDiscountPct || 0),
      discountSource: String(input.discountSource || ''),
      couponCode: String(input.couponCode || '').trim().toUpperCase(),
      couponDiscountAmount: Math.max(0, Math.round(Number(input.couponDiscountAmount || 0))),
      loyaltyStampApplied: false,
      duration: Number(input.duration || 0),
      isMensual: Boolean(input.isMensual),
      date: isoDate,
      dateFormat: 'iso',
      dateLabel: input.dateLabel || formatDateLabel(isoDate),
      endDate: endDateISO,
      endDateLabel: endDateISO ? formatFullDateLabel(endDateISO) : input.endDateLabel || null,
      time: input.time || '—',
      name: input.name,
      phone: input.phone,
      email: normalizeEmail(input.email),
      note: input.note || '',
      payment: input.payment,
    };

    if (!sb) return { ok: false, error: NO_CLOUD_ERR };

    const insertPayload = {
      id: booking.id,
      user_id: booking.userId,
      status: 'pending',
      admin_note: '',
      service_id: booking.serviceId,
      service_name: booking.service,
      price: booking.price,
      original_price: booking.originalPrice,
      loyalty_discount_pct: booking.loyaltyDiscountPct,
      discount_source: booking.discountSource,
      coupon_code: booking.couponCode,
      coupon_discount_amount: booking.couponDiscountAmount,
      duration_minutes: booking.duration,
      is_mensual: booking.isMensual,
      booking_date: booking.date,
      end_date: booking.endDate,
      booking_time: booking.time,
      client_name: booking.name,
      client_phone: booking.phone,
      client_email: booking.email,
      client_note: booking.note,
      payment_method: booking.payment,
    };

    let { error } = await sb.from('bookings').insert(insertPayload);

    // Respaldo transitorio si todavía no se ejecutó loyalty_setup.sql / winback_setup.sql / coupons_setup.sql
    if (error && /column .* does not exist/i.test(error.message || '') && !booking.couponCode) {
      const legacyPayload = { ...insertPayload };
      if (/coupon_code|coupon_discount_amount/i.test(error.message || '')) {
        delete legacyPayload.coupon_code;
        delete legacyPayload.coupon_discount_amount;
      } else if (/discount_source/i.test(error.message || '')) {
        delete legacyPayload.discount_source;
        delete legacyPayload.coupon_code;
        delete legacyPayload.coupon_discount_amount;
      } else if (booking.loyaltyDiscountPct === 0) {
        delete legacyPayload.original_price;
        delete legacyPayload.loyalty_discount_pct;
        delete legacyPayload.discount_source;
        delete legacyPayload.coupon_code;
        delete legacyPayload.coupon_discount_amount;
      }
      const retry = await sb.from('bookings').insert(legacyPayload);
      error = retry.error;
    }

    if (error) {
      return { ok: false, error: `No se pudo guardar el turno en la nube: ${error.message}` };
    }

    if (cache.session) {
      cache.bookings.push(booking);
    }
    await syncBusySlots();
    return { ok: true, booking };
  }

  async function updateBookingStatus(bookingId, newStatus, adminNote, user) {
    if (!user || user.role !== 'admin') {
      return { ok: false, error: 'Solo el administrador puede aprobar o rechazar turnos.' };
    }
    if (!sb) return { ok: false, error: NO_CLOUD_ERR };
    if (!['pending', 'approved', 'rejected'].includes(newStatus)) {
      return { ok: false, error: 'Estado de turno inválido.' };
    }
    const cleanNote = String(adminNote ?? '').trim();
    if (newStatus === 'rejected' && cleanNote.length < 3) {
      return { ok: false, error: 'Indicá el motivo del rechazo (mínimo 3 caracteres).' };
    }

    const reviewedAt = new Date().toISOString();
    const finalNote = newStatus === 'rejected' ? cleanNote : '';
    const idx = cache.bookings.findIndex((b) => b.id === bookingId);
    const hadCoupon = Boolean(idx !== -1 && cache.bookings[idx]?.couponCode);

    const { error } = await sb
      .from('bookings')
      .update({ status: newStatus, admin_note: finalNote, reviewed_at: reviewedAt })
      .eq('id', bookingId);
    if (error) {
      return { ok: false, error: error.message || 'No se pudo actualizar el turno.' };
    }
    await syncBusySlots();

    if (idx !== -1) {
      cache.bookings[idx] = {
        ...cache.bookings[idx],
        status: newStatus,
        adminNote: finalNote,
        reviewedAt,
      };
    }

    if (hadCoupon) {
      await syncCoupons();
    }

    return { ok: true, booking: cache.bookings[idx], bookings: cache.bookings };
  }

  async function deleteBooking(bookingId, user) {
    if (!user || user.role !== 'admin') {
      return { ok: false, error: 'Solo el administrador puede eliminar turnos.' };
    }
    if (!sb) return { ok: false, error: NO_CLOUD_ERR };
    const targetBooking = cache.bookings.find((b) => b.id === bookingId);
    const { error } = await sb.from('bookings').delete().eq('id', bookingId);
    if (error) return { ok: false, error: error.message || 'No se pudo eliminar el turno.' };
    await syncBusySlots();
    cache.bookings = cache.bookings.filter((b) => b.id !== bookingId);
    if (targetBooking?.couponCode) {
      await syncCoupons();
    }
    return { ok: true, bookings: cache.bookings };
  }

  async function cancelClientBooking(bookingId, user) {
    if (!user || user.role !== 'client') {
      return { ok: false, error: 'Tenés que iniciar sesión como cliente para cancelar tus turnos.' };
    }
    if (!sb) return { ok: false, error: NO_CLOUD_ERR };

    const { data, error } = await sb.rpc('cancel_my_booking', { p_booking_id: bookingId });
    if (error) return { ok: false, error: error.message || 'No se pudo cancelar el turno.' };
    if (!data?.ok) return { ok: false, error: data?.error || 'No se pudo cancelar el turno.' };

    cache.bookings = cache.bookings.filter((b) => b.id !== bookingId);
    await syncBusySlots();
    return { ok: true, bookings: cache.bookings };
  }

  /* ---------- Agenda / Disponibilidad ---------- */
  function getSchedule() {
    return cache.schedule;
  }

  async function updateWorkingHours(openHour, closeHour, user) {
    if (!user || user.role !== 'admin') {
      return { ok: false, error: 'Solo el administrador puede cambiar los horarios.' };
    }
    if (!sb) return { ok: false, error: NO_CLOUD_ERR };
    const open = Number(openHour);
    const close = Number(closeHour);
    if (!Number.isInteger(open) || !Number.isInteger(close) || open < 5 || close > 23 || open >= close) {
      return { ok: false, error: 'La hora de apertura debe ser menor a la de cierre.' };
    }
    const { error } = await sb
      .from('shop_settings')
      .update({ open_hour: open, close_hour: close, updated_at: new Date().toISOString() })
      .eq('id', 1);
    if (error) return { ok: false, error: error.message };
    cache.schedule.openHour = open;
    cache.schedule.closeHour = close;
    return { ok: true, schedule: cache.schedule };
  }

  async function toggleClosedWeekday(weekday, user) {
    if (!user || user.role !== 'admin') {
      return { ok: false, error: 'Solo el administrador puede editar días de atención.' };
    }
    if (!sb) return { ok: false, error: NO_CLOUD_ERR };
    const day = Number(weekday);
    if (!Number.isInteger(day) || day < 0 || day > 6) {
      return { ok: false, error: 'Día inválido.' };
    }
    const next = cache.schedule.closedWeekdays.includes(day)
      ? cache.schedule.closedWeekdays.filter((d) => d !== day)
      : [...cache.schedule.closedWeekdays, day].sort((a, b) => a - b);

    const { error } = await sb
      .from('shop_settings')
      .update({ closed_weekdays: next, updated_at: new Date().toISOString() })
      .eq('id', 1);
    if (error) return { ok: false, error: error.message };
    cache.schedule.closedWeekdays = next;
    return { ok: true, schedule: cache.schedule };
  }

  async function addBlockedDate(isoDate, reason, user) {
    if (!user || user.role !== 'admin') {
      return { ok: false, error: 'Solo el administrador puede bloquear días.' };
    }
    if (!sb) return { ok: false, error: NO_CLOUD_ERR };
    const iso = normalizeISODate(isoDate);
    if (!iso) return { ok: false, error: 'Seleccioná una fecha válida.' };
    if (isPastISODate(iso)) return { ok: false, error: 'No podés bloquear una fecha del pasado.' };
    const cleanReason = String(reason || '').trim() || 'Cerrado / Feriado';

    const { error } = await sb
      .from('blocked_dates')
      .upsert({ blocked_date: iso, reason: cleanReason }, { onConflict: 'blocked_date' });
    if (error) return { ok: false, error: error.message };

    const idx = cache.schedule.blockedDates.findIndex((d) => d.iso === iso);
    if (idx !== -1) cache.schedule.blockedDates[idx].reason = cleanReason;
    else {
      cache.schedule.blockedDates.push({ iso, reason: cleanReason });
      cache.schedule.blockedDates.sort((a, b) => a.iso.localeCompare(b.iso));
    }
    return { ok: true, schedule: cache.schedule };
  }

  async function removeBlockedDate(isoDate, user) {
    if (!user || user.role !== 'admin') {
      return { ok: false, error: 'Solo el administrador puede desbloquear días.' };
    }
    if (!sb) return { ok: false, error: NO_CLOUD_ERR };
    const iso = normalizeISODate(isoDate);
    const { error } = await sb.from('blocked_dates').delete().eq('blocked_date', iso);
    if (error) return { ok: false, error: error.message };
    cache.schedule.blockedDates = cache.schedule.blockedDates.filter((d) => d.iso !== iso);
    return { ok: true, schedule: cache.schedule };
  }

  async function toggleBlockedSlot(isoDate, slotStr, user) {
    if (!user || user.role !== 'admin') {
      return { ok: false, error: 'Solo el administrador puede bloquear horarios.' };
    }
    if (!sb) return { ok: false, error: NO_CLOUD_ERR };
    const iso = normalizeISODate(isoDate);
    if (!iso || !slotStr) return { ok: false, error: 'Fecha u horario inválido.' };
    if (isPastISODate(iso)) return { ok: false, error: 'No podés editar horarios de una fecha pasada.' };

    const current = Array.isArray(cache.schedule.blockedSlots[iso]) ? cache.schedule.blockedSlots[iso] : [];
    const exists = current.includes(slotStr);

    if (exists) {
      const { error } = await sb
        .from('blocked_slots')
        .delete()
        .eq('slot_date', iso)
        .eq('slot_time', slotStr);
      if (error) return { ok: false, error: error.message };
      const next = current.filter((s) => s !== slotStr);
      if (next.length) cache.schedule.blockedSlots[iso] = next;
      else delete cache.schedule.blockedSlots[iso];
    } else {
      const { error } = await sb.from('blocked_slots').insert({ slot_date: iso, slot_time: slotStr });
      if (error) return { ok: false, error: error.message };
      cache.schedule.blockedSlots[iso] = [...current, slotStr].sort();
    }
    return { ok: true, schedule: cache.schedule };
  }

  function getBlockedSlotsForDate(isoStr) {
    const iso = normalizeISODate(isoStr);
    if (!iso) return [];
    return Array.isArray(cache.schedule.blockedSlots[iso]) ? cache.schedule.blockedSlots[iso] : [];
  }

  function getDateClosureReason(isoStr) {
    const iso = normalizeISODate(isoStr);
    if (!iso) return { closed: false, reason: '' };
    const blocked = cache.schedule.blockedDates.find((d) => d.iso === iso);
    if (blocked) return { closed: true, reason: blocked.reason || 'Día cerrado' };
    const dt = parseDateParts(iso);
    if (dt && cache.schedule.closedWeekdays.includes(dt.getDay())) {
      return { closed: true, reason: `Cerrado los ${WEEKDAY_NAMES[dt.getDay()]}s` };
    }
    return { closed: false, reason: '' };
  }

  /* ---------- Servicios (Catálogo dinámico: Crear / Editar / Borrar) ---------- */
  function getServices() {
    return cache.services;
  }

  function isServicesCloudReady() {
    return !sb || cache.servicesCloudAvailable;
  }

  async function saveService(input, user) {
    if (!user || user.role !== 'admin') {
      return { ok: false, error: 'Solo el administrador puede crear o editar servicios.' };
    }
    if (sb && !cache.servicesCloudAvailable) {
      return {
        ok: false,
        error: 'Primero ejecutá el archivo supabase/services_setup.sql en Supabase (SQL Editor) para habilitar la edición de servicios.',
      };
    }

    const name = String(input?.name || '').trim();
    if (name.length < 2) {
      return { ok: false, error: 'Ingresá un nombre para el servicio (mínimo 2 caracteres).' };
    }

    const emoji = String(input?.emoji || '✂️').trim().slice(0, 8) || '✂️';
    const badge = String(input?.badge || '').trim() || null;
    const desc = String(input?.desc || '').trim();
    const priceNote = String(input?.priceNote || '').trim() || null;
    const includes = Array.isArray(input?.includes)
      ? input.includes.map((l) => String(l || '').trim()).filter(Boolean)
      : String(input?.includesText || '')
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);

    const existingIdx = input?.id ? cache.services.findIndex((s) => s.id === input.id) : -1;
    const existing = existingIdx !== -1 ? cache.services[existingIdx] : null;

    let serviceId = existing ? existing.id : slugifyServiceId(name);
    if (!existing) {
      const usedIds = new Set(cache.services.map((s) => s.id));
      let suffix = 2;
      const baseSlug = serviceId;
      while (usedIds.has(serviceId)) {
        serviceId = `${baseSlug}-${suffix}`;
        suffix += 1;
      }
    }

    const hasVariants = Boolean(input?.hasVariants);
    let serviceObj;
    const clearedPriceIds = [];

    if (hasVariants) {
      const rawVars = Array.isArray(input?.variants) ? input.variants : [];
      if (!rawVars.length) {
        return { ok: false, error: 'Agregá al menos una opción / variante con precio.' };
      }

      const usedVarIds = new Set();
      const variants = [];
      for (let i = 0; i < rawVars.length; i += 1) {
        const v = rawVars[i];
        const vLabel = String(v?.label || '').trim();
        const vPrice = Math.round(Number(v?.price));
        const vDur = Math.round(Number(v?.duration || 60));
        if (!vLabel) {
          return { ok: false, error: `Completá el nombre de la opción #${i + 1}.` };
        }
        if (!Number.isFinite(vPrice) || vPrice <= 0) {
          return { ok: false, error: `Ingresá un precio válido para "${vLabel}".` };
        }
        if (!Number.isFinite(vDur) || vDur < 15) {
          return { ok: false, error: `La duración de "${vLabel}" debe ser de al menos 15 min.` };
        }

        let vId = String(v?.id || '').trim() || `${serviceId}-${slugifyServiceId(vLabel)}`;
        const baseVId = vId;
        let vSuffix = 2;
        while (usedVarIds.has(vId)) {
          vId = `${baseVId}-${vSuffix}`;
          vSuffix += 1;
        }
        usedVarIds.add(vId);
        clearedPriceIds.push(vId);

        variants.push({
          id: vId,
          label: vLabel,
          name: `${name} (${vLabel})`,
          basePrice: vPrice,
          price: vPrice,
          duration: vDur,
          timeLabel: formatDurationLabel(vDur, false),
          isMensual: false,
        });
      }

      if (existing) {
        clearedPriceIds.push(existing.id);
        (existing.variants || []).forEach((ov) => clearedPriceIds.push(ov.id));
      }

      serviceObj = {
        id: serviceId,
        name,
        emoji,
        badge,
        desc,
        includes,
        price: null,
        basePrice: null,
        priceNote: null,
        duration: variants[0].duration,
        timeLabel: variants[0].timeLabel,
        isMensual: false,
        variants,
        sortOrder: existing
          ? existing.sortOrder
          : (cache.services.reduce((m, s) => Math.max(m, Number(s.sortOrder || 0)), 0) || 80) + 10,
      };
    } else {
      const price = Math.round(Number(input?.price));
      if (!Number.isFinite(price) || price <= 0) {
        return { ok: false, error: 'Ingresá un precio válido mayor a 0.' };
      }
      const isMensual = Boolean(input?.isMensual);
      const duration = isMensual ? 0 : Math.round(Number(input?.duration || 30));
      if (!isMensual && (!Number.isFinite(duration) || duration < 15)) {
        return { ok: false, error: 'La duración debe ser de al menos 15 minutos.' };
      }

      clearedPriceIds.push(serviceId);
      if (existing) {
        (existing.variants || []).forEach((ov) => clearedPriceIds.push(ov.id));
      }

      serviceObj = {
        id: serviceId,
        name,
        emoji,
        badge,
        desc,
        includes,
        price,
        basePrice: price,
        priceNote,
        duration,
        timeLabel: formatDurationLabel(duration, isMensual),
        isMensual,
        variants: [],
        sortOrder: existing
          ? existing.sortOrder
          : (cache.services.reduce((m, s) => Math.max(m, Number(s.sortOrder || 0)), 0) || 80) + 10,
      };
    }

    if (!sb) return { ok: false, error: NO_CLOUD_ERR };
    const { error } = await sb
      .from('services')
      .upsert(toServiceDbRow(serviceObj), { onConflict: 'id' });
    if (error) return { ok: false, error: error.message };

    // Limpiar overrides viejos en service_prices para que prevalezca el nuevo precio guardado
    const uniqueIds = [...new Set(clearedPriceIds)].filter(Boolean);
    if (uniqueIds.length) {
      try {
        await sb.from('service_prices').delete().in('service_id', uniqueIds);
      } catch {
        // Best-effort cleanup
      }
    }

    clearedPriceIds.forEach((cid) => {
      delete cache.prices[cid];
    });

    if (existingIdx !== -1) {
      cache.services[existingIdx] = serviceObj;
    } else {
      cache.services.push(serviceObj);
    }

    return { ok: true, isNew: existingIdx === -1, service: serviceObj, services: cache.services };
  }

  async function deleteService(serviceId, user) {
    if (!user || user.role !== 'admin') {
      return { ok: false, error: 'Solo el administrador puede eliminar servicios.' };
    }
    if (!sb) return { ok: false, error: NO_CLOUD_ERR };
    if (!cache.servicesCloudAvailable) {
      return {
        ok: false,
        error: 'Primero ejecutá el archivo supabase/services_setup.sql en Supabase (SQL Editor).',
      };
    }
    const target = cache.services.find((s) => s.id === serviceId);
    if (!target) return { ok: false, error: 'No se encontró el servicio.' };

    const idsToClear = [target.id, ...(target.variants || []).map((v) => v.id)];

    const { error } = await sb.from('services').delete().eq('id', serviceId);
    if (error) return { ok: false, error: error.message };
    try {
      await sb.from('service_prices').delete().in('service_id', idsToClear);
    } catch {
      // Best-effort cleanup
    }

    cache.services = cache.services.filter((s) => s.id !== serviceId);
    idsToClear.forEach((cid) => {
      delete cache.prices[cid];
    });

    return { ok: true, deleted: target, services: cache.services };
  }

  /* ---------- Precios y Mercado Pago ---------- */
  function getServicePrices() {
    return cache.prices;
  }

  async function updateServicePrice(serviceId, newPrice, user) {
    if (!user || user.role !== 'admin') {
      return { ok: false, error: 'Solo el administrador puede modificar los precios.' };
    }
    if (!sb) return { ok: false, error: NO_CLOUD_ERR };
    const cleanId = String(serviceId || '').trim();
    const numericPrice = Math.round(Number(newPrice));
    if (!cleanId || !Number.isFinite(numericPrice) || numericPrice <= 0) {
      return { ok: false, error: 'Ingresá un precio válido mayor a 0.' };
    }
    const { error } = await sb
      .from('service_prices')
      .upsert({ service_id: cleanId, price: numericPrice, updated_at: new Date().toISOString() }, { onConflict: 'service_id' });
    if (error) return { ok: false, error: error.message };
    cache.prices[cleanId] = numericPrice;

    // Sincronizar también la fila del catálogo en public.services (si está activa)
    let matchedParent = null;
    for (let i = 0; i < cache.services.length; i += 1) {
      const svc = cache.services[i];
      if (svc.id === cleanId) {
        svc.price = numericPrice;
        matchedParent = svc;
        break;
      }
      if (Array.isArray(svc.variants)) {
        const vMatch = svc.variants.find((v) => v.id === cleanId);
        if (vMatch) {
          vMatch.price = numericPrice;
          matchedParent = svc;
          break;
        }
      }
    }
    if (cache.servicesCloudAvailable && matchedParent) {
      try {
        await sb
          .from('services')
          .update({
            price: matchedParent.variants?.length ? null : matchedParent.price,
            variants: matchedParent.variants || [],
            updated_at: new Date().toISOString(),
          })
          .eq('id', matchedParent.id);
      } catch {
        // Best-effort sync
      }
    }

    return { ok: true, prices: cache.prices, price: numericPrice };
  }

  async function resetServicePrices(user) {
    if (!user || user.role !== 'admin') {
      return { ok: false, error: 'Solo el administrador puede restaurar los precios.' };
    }
    if (!sb) return { ok: false, error: NO_CLOUD_ERR };
    const { error } = await sb.from('service_prices').delete().neq('service_id', '');
    if (error) return { ok: false, error: error.message };
    cache.prices = {};
    cache.services.forEach((svc) => {
      if (Array.isArray(svc.variants) && svc.variants.length) {
        svc.variants.forEach((v) => {
          v.price = v.basePrice;
        });
      } else {
        svc.price = svc.basePrice;
      }
    });

    if (cache.servicesCloudAvailable) {
      await Promise.all(
        cache.services.map(async (svc) => {
          try {
            await sb
              .from('services')
              .update({
                price: svc.variants?.length ? null : svc.price,
                variants: svc.variants || [],
                updated_at: new Date().toISOString(),
              })
              .eq('id', svc.id);
          } catch {
            // Best-effort sync
          }
        })
      );
    }

    return { ok: true, prices: {} };
  }

  function getPaymentSettings() {
    return cache.payment;
  }

  async function updatePaymentSettings({ mpLink, mpAlias, mpHolder }, user) {
    if (!user || user.role !== 'admin') {
      return { ok: false, error: 'Solo el administrador puede editar los datos de cobro.' };
    }
    if (!sb) return { ok: false, error: NO_CLOUD_ERR };
    const cleanLink = String(mpLink || '').trim();
    const cleanAlias = String(mpAlias || '').trim();
    const cleanHolder = String(mpHolder || '').trim() || 'Barber Shast';

    if (cleanLink && !/^https?:\/\/.+/i.test(cleanLink)) {
      return { ok: false, error: 'El link de Mercado Pago debe comenzar con https:// o http://' };
    }

    const { error } = await sb
      .from('shop_settings')
      .update({
        mp_link: cleanLink,
        mp_alias: cleanAlias,
        mp_holder: cleanHolder,
        updated_at: new Date().toISOString(),
      })
      .eq('id', 1);
    if (error) return { ok: false, error: error.message };

    cache.payment = { mpLink: cleanLink, mpAlias: cleanAlias, mpHolder: cleanHolder };
    return { ok: true, payment: cache.payment };
  }

  /* ---------- Notificaciones por Email (Admin + Clientes vía Vercel + Gmail SMTP) ---------- */
  function getNotifications() {
    return cache.notifications;
  }

  function buildMailtoFallback(booking, eventType, reviewUrl) {
    const dayName = booking.dayOfWeek || getWeekdayName(booking.date) || '—';
    const isoDate = normalizeISODate(booking.date);
    const timeText = booking.isMensual
      ? `Membresía 30 días (${booking.dateLabel} al ${booking.endDateLabel || ''})`
      : booking.time;
    const finalPriceNum = Number(booking.price || 0);
    const originalPriceNum = Number(booking.originalPrice || finalPriceNum);
    const loyaltyPct = Number(booking.loyaltyDiscountPct || 0);
    const couponCode = String(booking.couponCode || '').trim();
    const couponAmt = Number(booking.couponDiscountAmount || 0);
    const discountSource = String(booking.discountSource || '').trim();

    let priceText = `$${finalPriceNum.toLocaleString('es-AR')}${booking.isMensual ? ' / mes' : ''}`;
    if (discountSource === 'coupon' && couponCode && couponAmt > 0) {
      priceText =
        finalPriceNum === 0
          ? `GRATIS — Cupón ${couponCode} (era $${originalPriceNum.toLocaleString('es-AR')})`
          : `$${finalPriceNum.toLocaleString('es-AR')} — Cupón ${couponCode} (era $${originalPriceNum.toLocaleString('es-AR')})`;
    } else if (loyaltyPct > 0 && originalPriceNum > finalPriceNum) {
      if (discountSource === 'winback') {
        priceText = `$${finalPriceNum.toLocaleString('es-AR')} — ${loyaltyPct}% OFF Volvé a cortarte (era $${originalPriceNum.toLocaleString('es-AR')})`;
      } else {
        priceText =
          finalPriceNum === 0
            ? `GRATIS — Fidelidad (era $${originalPriceNum.toLocaleString('es-AR')})`
            : `$${finalPriceNum.toLocaleString('es-AR')} — ${loyaltyPct}% OFF Fidelidad (era $${originalPriceNum.toLocaleString('es-AR')})`;
      }
    }
    const reason = String(booking.adminNote || '').trim();

    if (eventType === 'admin_new_booking') {
      return {
        to: ADMIN_EMAIL,
        statusLabel: 'Nueva solicitud',
        dayName,
        isoDate,
        timeText,
        reason: '',
        subject: `Nuevo turno en Barber Shast — ${booking.name} (${dayName} ${booking.dateLabel})`,
        body: [
          `Nuevo turno: ${booking.name} (${booking.phone})`,
          `Fecha: ${dayName} ${booking.dateLabel} (${isoDate}) · ${timeText}`,
          `Servicio: ${booking.service} (${priceText}) · Pago: ${booking.payment}`,
          booking.note ? `Nota: ${booking.note}` : null,
          reviewUrl ? `Revisar: ${reviewUrl}` : null,
        ].filter(Boolean).join('\n'),
      };
    }

    const labels = {
      approved: {
        statusLabel: 'Confirmado',
        subject: `¡Turno CONFIRMADO en Barber Shast! — ${dayName} ${booking.dateLabel}`,
        intro: 'Tu turno en Barber Shast fue CONFIRMADO. Ubicación: Tu Dirección 123, Tu Ciudad.',
      },
      rejected: {
        statusLabel: 'Rechazado',
        subject: `Turno rechazado en Barber Shast — ${dayName} ${booking.dateLabel}`,
        intro: `Tu solicitud fue rechazada. Motivo: ${reason || 'Sin disponibilidad en ese horario'}.`,
      },
      pending: {
        statusLabel: 'Pendiente de confirmación',
        subject: `Tu turno en Barber Shast está PENDIENTE — ${dayName} ${booking.dateLabel}`,
        intro: 'Recibimos tu solicitud. Quedó pendiente de confirmación del barbero.',
      },
    };
    const meta = labels[eventType] || labels.pending;
    return {
      to: booking.email,
      statusLabel: meta.statusLabel,
      dayName,
      isoDate,
      timeText,
      reason: eventType === 'rejected' ? reason : '',
      subject: meta.subject,
      body: [
        `Hola ${booking.name},`,
        meta.intro,
        `Servicio: ${booking.service} (${priceText})`,
        `Fecha: ${dayName} ${booking.dateLabel} · ${timeText}`,
      ].join('\n'),
    };
  }

  async function dispatchViaVercelAPI(type, booking) {
    if (typeof window === 'undefined' || !window.location.protocol.startsWith('http')) {
      throw new Error('LOCAL_FILE');
    }
    const headers = { 'Content-Type': 'application/json' };
    if (sb) {
      try {
        const { data: sessionData } = await sb.auth.getSession();
        const token = sessionData?.session?.access_token;
        if (token) headers.Authorization = `Bearer ${token}`;
      } catch {
        // Sin sesión activa (reserva como invitado)
      }
    }
    const res = await fetch('/api/send-email', {
      method: 'POST',
      headers,
      body: JSON.stringify({ type, bookingId: booking.id }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      const err = new Error(data.error || `HTTP ${res.status}`);
      err.notConfigured = Boolean(data.notConfigured);
      throw err;
    }
    return data;
  }

  function cacheNotifRow(notif) {
    cache.notifications.unshift(notif);
    cache.notifications = cache.notifications.slice(0, 80);
  }

  function updateLocalNotifStatus(notifId, deliveryStatus, deliveryDetail) {
    const idx = cache.notifications.findIndex((n) => n.id === notifId);
    if (idx !== -1) {
      cache.notifications[idx].deliveryStatus = deliveryStatus;
      cache.notifications[idx].deliveryDetail = deliveryDetail;
    }
  }

  async function sendAdminBookingEmail(booking, reviewUrl) {
    const payload = buildMailtoFallback(booking, 'admin_new_booking', reviewUrl);
    const notif = {
      id: generateUUID(),
      bookingId: booking.id,
      recipientRole: 'admin',
      eventType: 'admin_new_booking',
      statusLabel: payload.statusLabel,
      createdAt: new Date().toISOString(),
      to: payload.to,
      subject: payload.subject,
      body: payload.body,
      clientName: booking.name,
      clientPhone: booking.phone,
      dayName: payload.dayName,
      dateLabel: booking.dateLabel,
      isoDate: payload.isoDate,
      time: payload.timeText,
      service: booking.service,
      reason: '',
      deliveryStatus: 'sending',
      deliveryDetail: 'Enviando aviso al correo del admin...',
    };

    cacheNotifRow(notif);

    try {
      await dispatchViaVercelAPI('admin_new_booking', booking);
      updateLocalNotifStatus(notif.id, 'sent', `Enviado a ${notif.to}`);
      return { ok: true, notif };
    } catch (err) {
      const detail =
        window.location.protocol === 'file:'
          ? 'Abrí la web desde Vercel para envío automático por correo.'
          : `No se pudo enviar automáticamente (${err?.message || 'sin conexión'}).`;
      updateLocalNotifStatus(notif.id, 'pending_manual', detail);
      return { ok: false, notif, error: detail };
    }
  }

  async function sendClientBookingEmail(booking, eventType) {
    if (!booking || !Validators.isValidEmail(booking.email)) {
      return { ok: false, error: 'El cliente no tiene un email válido.' };
    }
    const payload = buildMailtoFallback(booking, eventType, '');
    const notif = {
      id: generateUUID(),
      bookingId: booking.id,
      recipientRole: 'client',
      eventType: `client_${eventType}`,
      statusLabel: payload.statusLabel,
      createdAt: new Date().toISOString(),
      to: payload.to,
      subject: payload.subject,
      body: payload.body,
      clientName: booking.name,
      clientPhone: booking.phone,
      dayName: payload.dayName,
      dateLabel: booking.dateLabel,
      isoDate: payload.isoDate,
      time: payload.timeText,
      service: booking.service,
      reason: payload.reason,
      deliveryStatus: 'sending',
      deliveryDetail: `Enviando correo a ${payload.to}...`,
    };

    cacheNotifRow(notif);

    try {
      await dispatchViaVercelAPI(`client_${eventType}`, booking);
      updateLocalNotifStatus(notif.id, 'sent', `Enviado al cliente (${notif.to})`);
      return { ok: true, notif };
    } catch (err) {
      const detail = err?.notConfigured
        ? 'Faltan las variables de Gmail/Supabase en Vercel (o usá "Abrir en app de mail").'
        : `No se pudo enviar automáticamente (${err?.message || 'sin conexión'}).`;
      updateLocalNotifStatus(notif.id, 'pending_manual', detail);
      return { ok: false, notif, error: detail };
    }
  }

  async function resendNotification(notifId) {
    const target = cache.notifications.find((n) => n.id === notifId);
    if (!target) return { ok: false, error: 'Notificación no encontrada.' };
    const linkedBooking = cache.bookings.find((b) => b.id === target.bookingId);
    if (!linkedBooking) {
      return { ok: false, error: 'El turno asociado ya no existe en la base de datos.' };
    }
    if (target.eventType === 'client_reminder') {
      return { ok: false, error: 'Usá "Enviar recordatorios de mañana ahora" o "Abrir en app de mail".' };
    }
    try {
      await dispatchViaVercelAPI(target.eventType, linkedBooking);
      updateLocalNotifStatus(notifId, 'sent', `Reenviado a ${target.to}`);
      return { ok: true };
    } catch (err) {
      const msg = err?.notConfigured
        ? 'Faltan las variables de Gmail/Supabase en Vercel (o usá "Abrir en app de mail").'
        : `Error al reenviar (${err?.message || 'sin red'}).`;
      updateLocalNotifStatus(notifId, 'pending_manual', msg);
      return { ok: false, error: msg };
    }
  }

  async function triggerRemindersEndpoint(mode) {
    if (!sb) return { ok: false, error: NO_CLOUD_ERR };
    const { data: sessionData } = await sb.auth.getSession();
    const token = sessionData?.session?.access_token;
    if (!token) return { ok: false, error: 'Tenés que iniciar sesión como admin.' };

    try {
      const res = await fetch('/api/send-reminders', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ mode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        return { ok: false, error: data.error || `Error HTTP ${res.status}` };
      }
      await syncFromCloud();
      return data;
    } catch (err) {
      return { ok: false, error: err?.message || 'No se pudo conectar con /api/send-reminders.' };
    }
  }

  async function triggerTomorrowReminders() {
    return triggerRemindersEndpoint('reminders');
  }

  async function triggerWinbackReminders() {
    return triggerRemindersEndpoint('winback');
  }

  /* ---------- Tarjeta de fidelidad + Promo 15 días (no acumulables) ---------- */
  function isLoyaltyEligibleService(serviceId) {
    return LOYALTY_ELIGIBLE_SERVICE_IDS.has(String(serviceId || '').trim());
  }

  function getLoyaltyStatus(user) {
    if (!user || user.role !== 'client') {
      return {
        loggedIn: false,
        stamps: 0,
        completedCards: 0,
        nextVisit: 1,
        discountPct: 0,
        discountSource: '',
        rawDiscountPct: 0,
        benefitLabel: '',
        benefitReservedInPending: false,
        winbackActive: false,
        winbackExpiresLabel: '',
      };
    }

    const stamps = Math.max(0, Math.min(5, Number(user.loyaltyStamps || 0)));
    const completedCards = Math.max(0, Number(user.loyaltyCompletedCards || 0));
    const nextVisit = stamps + 1;

    let rawLoyaltyPct = 0;
    let loyaltyLabel = '';
    if (nextVisit === 3) {
      rawLoyaltyPct = 20;
      loyaltyLabel = '20% OFF Fidelidad';
    } else if (nextVisit === 5) {
      rawLoyaltyPct = 10;
      loyaltyLabel = '10% OFF Fidelidad';
    } else if (nextVisit === 6) {
      rawLoyaltyPct = 100;
      loyaltyLabel = 'CORTE GRATIS';
    }

    const winbackExpMs = user.winbackExpiresAt ? Date.parse(user.winbackExpiresAt) : NaN;
    const winbackValid =
      Number(user.winbackDiscountPct || 0) === 10 &&
      Number.isFinite(winbackExpMs) &&
      winbackExpMs > Date.now();
    const rawWinbackPct = winbackValid ? 10 : 0;
    const winbackExpiresLabel = winbackValid
      ? formatDateLabel(
          `${new Date(winbackExpMs).getFullYear()}-${String(new Date(winbackExpMs).getMonth() + 1).padStart(2, '0')}-${String(new Date(winbackExpMs).getDate()).padStart(2, '0')}`
        )
      : '';

    const userEmail = normalizeEmail(user.email);
    const pendingDiscountBookings = cache.bookings.filter(
      (b) =>
        (b.status || 'pending') === 'pending' &&
        Number(b.loyaltyDiscountPct || 0) > 0 &&
        (b.userId === user.id || normalizeEmail(b.email) === userEmail)
    );

    const loyaltyReserved =
      rawLoyaltyPct > 0 &&
      pendingDiscountBookings.some(
        (b) => b.discountSource === 'loyalty' || !b.discountSource
      );
    const winbackReserved =
      rawWinbackPct > 0 &&
      pendingDiscountBookings.some((b) => b.discountSource === 'winback');

    const availLoyaltyPct = loyaltyReserved ? 0 : rawLoyaltyPct;
    const availWinbackPct = winbackReserved ? 0 : rawWinbackPct;

    // No acumulable: siempre gana el mayor descuento disponible
    let discountPct = 0;
    let discountSource = '';
    let benefitLabel = '';

    if (availLoyaltyPct > 0 || availWinbackPct > 0) {
      if (availLoyaltyPct >= availWinbackPct) {
        discountPct = availLoyaltyPct;
        discountSource = 'loyalty';
        benefitLabel = loyaltyLabel;
      } else {
        discountPct = availWinbackPct;
        discountSource = 'winback';
        benefitLabel = '10% OFF Volvé a cortarte';
      }
    }

    const rawDiscountPct = Math.max(rawLoyaltyPct, rawWinbackPct);
    const benefitReservedInPending = discountPct === 0 && rawDiscountPct > 0;

    return {
      loggedIn: true,
      stamps,
      completedCards,
      nextVisit,
      discountPct,
      discountSource,
      rawDiscountPct,
      benefitLabel,
      benefitReservedInPending,
      winbackActive: availWinbackPct > 0,
      winbackExpiresLabel,
    };
  }

  function computeLoyaltyPricing(serviceId, basePrice, user) {
    const originalPrice = Math.max(0, Math.round(Number(basePrice || 0)));
    const loyalty = getLoyaltyStatus(user);
    if (!loyalty.loggedIn || loyalty.discountPct <= 0 || !isLoyaltyEligibleService(serviceId)) {
      return {
        originalPrice,
        finalPrice: originalPrice,
        discountPct: 0,
        discountSource: '',
        discountAmount: 0,
        isFree: false,
        benefitLabel: '',
      };
    }

    const discountPct = loyalty.discountPct;
    const discountAmount =
      discountPct === 100 ? originalPrice : Math.round(originalPrice * (discountPct / 100));
    const finalPrice = Math.max(0, originalPrice - discountAmount);
    return {
      originalPrice,
      finalPrice,
      discountPct,
      discountSource: loyalty.discountSource,
      discountAmount,
      isFree: finalPrice === 0,
      benefitLabel: loyalty.benefitLabel,
    };
  }

  /* ---------- Sistema de Cupones (Validación RPC + CRUD Admin) ---------- */
  function getCoupons() {
    return cache.coupons;
  }

  function isCouponsCloudReady() {
    return cache.couponsCloudAvailable;
  }

  async function syncCoupons() {
    if (!sb || cache.session?.role !== 'admin') return cache.coupons;
    try {
      const { data, error } = await sb
        .from('coupons')
        .select('*')
        .order('created_at', { ascending: false });
      if (!error && Array.isArray(data)) {
        cache.coupons = data.map(mapCouponRow);
        cache.couponsCloudAvailable = true;
      }
    } catch {
      // Best-effort refresh
    }
    return cache.coupons;
  }

  async function validateCoupon({ code, serviceId, price, email, phone }) {
    const cleanCode = String(code || '').trim().toUpperCase();
    if (!cleanCode) return { ok: false, error: 'Ingresá un código de cupón.' };
    if (!sb) return { ok: false, error: NO_CLOUD_ERR };

    const { data, error } = await sb.rpc('validate_coupon', {
      p_code: cleanCode,
      p_service_id: String(serviceId || ''),
      p_price: Math.max(0, Math.round(Number(price || 0))),
      p_email: normalizeEmail(email),
      p_phone_digits: normalizePhone(phone),
    });

    if (error) {
      if (/function .*validate_coupon.* does not exist/i.test(error.message || '')) {
        return { ok: false, error: 'El sistema de cupones todavía no fue activado en Supabase.' };
      }
      return { ok: false, error: error.message || 'No se pudo validar el cupón.' };
    }
    if (!data?.ok) {
      return { ok: false, error: data?.error || 'Cupón inválido.' };
    }
    return { ok: true, coupon: data.coupon };
  }

  async function saveCoupon(input, user) {
    if (!user || user.role !== 'admin') {
      return { ok: false, error: 'Solo el administrador puede gestionar cupones.' };
    }
    if (!sb) return { ok: false, error: NO_CLOUD_ERR };
    if (!cache.couponsCloudAvailable) {
      return {
        ok: false,
        error: 'Primero ejecutá supabase/coupons_setup.sql en Supabase (SQL Editor) y recargá la página.',
      };
    }

    const code = String(input?.code || '')
      .trim()
      .toUpperCase()
      .replace(/\s+/g, '');
    if (!/^[A-Z0-9_-]{3,24}$/.test(code)) {
      return {
        ok: false,
        error: 'El código debe tener entre 3 y 24 caracteres (solo letras, números, guion o guion bajo).',
      };
    }

    const discountType = ['percent', 'fixed', 'free'].includes(input?.discountType)
      ? input.discountType
      : 'percent';
    let discountValue = Math.round(Number(input?.discountValue || 0));
    if (discountType === 'free') {
      discountValue = 100;
    } else if (discountType === 'percent') {
      if (!Number.isFinite(discountValue) || discountValue < 1 || discountValue > 99) {
        return { ok: false, error: 'El porcentaje debe estar entre 1% y 99% (para 100% usá "Servicio gratis").' };
      }
    } else if (!Number.isFinite(discountValue) || discountValue < 100) {
      return { ok: false, error: 'Ingresá un monto fijo de descuento válido (mínimo $100).' };
    }

    const maxUsesRaw = String(input?.maxUses ?? '').trim();
    let maxUses = null;
    if (maxUsesRaw !== '') {
      const parsed = Math.round(Number(maxUsesRaw));
      if (!Number.isFinite(parsed) || parsed < 1) {
        return { ok: false, error: 'Los cupos totales deben ser un número mayor o igual a 1 (o vacío para ilimitado).' };
      }
      maxUses = parsed;
    }

    const expiresDateRaw = String(input?.expiresDate || '').trim();
    let expiresAt = null;
    if (expiresDateRaw) {
      const iso = normalizeISODate(expiresDateRaw);
      if (!iso) return { ok: false, error: 'La fecha de vencimiento no es válida.' };
      if (isPastISODate(iso)) {
        return { ok: false, error: 'La fecha de vencimiento no puede ser anterior a hoy.' };
      }
      expiresAt = `${iso}T23:59:59-03:00`;
    }

    const eligibleServiceIds = Array.isArray(input?.eligibleServiceIds)
      ? input.eligibleServiceIds.map((s) => String(s || '').trim()).filter(Boolean)
      : [];

    const payload = {
      code,
      description: String(input?.description || '').trim().slice(0, 100),
      discount_type: discountType,
      discount_value: discountValue,
      eligible_service_ids: eligibleServiceIds,
      max_uses: maxUses,
      single_use_per_client: Boolean(input?.singleUsePerClient),
      expires_at: expiresAt,
      active: input?.active !== false,
      updated_at: new Date().toISOString(),
    };

    const editingId = String(input?.id || '').trim();
    if (editingId && maxUses !== null) {
      const existing = cache.coupons.find((c) => c.id === editingId);
      if (existing && maxUses < Number(existing.usedCount || 0)) {
        return {
          ok: false,
          error: `Los cupos totales (${maxUses}) no pueden ser menores a los usos actuales (${existing.usedCount}).`,
        };
      }
    }
    let savedRow = null;

    if (editingId) {
      const { data, error } = await sb
        .from('coupons')
        .update(payload)
        .eq('id', editingId)
        .select('*')
        .single();
      if (error) {
        if (/duplicate key|unique/i.test(error.message || '')) {
          return { ok: false, error: `Ya existe otro cupón con el código "${code}".` };
        }
        return { ok: false, error: error.message };
      }
      savedRow = data;
    } else {
      const { data, error } = await sb
        .from('coupons')
        .insert(payload)
        .select('*')
        .single();
      if (error) {
        if (/duplicate key|unique/i.test(error.message || '')) {
          return { ok: false, error: `Ya existe un cupón con el código "${code}".` };
        }
        return { ok: false, error: error.message };
      }
      savedRow = data;
    }

    const mapped = mapCouponRow(savedRow);
    const idx = cache.coupons.findIndex((c) => c.id === mapped.id);
    if (idx !== -1) cache.coupons[idx] = mapped;
    else cache.coupons.unshift(mapped);

    return { ok: true, isNew: !editingId, coupon: mapped, coupons: cache.coupons };
  }

  async function toggleCouponActive(couponId, user) {
    if (!user || user.role !== 'admin') {
      return { ok: false, error: 'Solo el administrador puede activar o pausar cupones.' };
    }
    if (!sb) return { ok: false, error: NO_CLOUD_ERR };
    const target = cache.coupons.find((c) => c.id === couponId);
    if (!target) return { ok: false, error: 'Cupón no encontrado.' };
    const nextActive = !target.active;

    const { error } = await sb
      .from('coupons')
      .update({ active: nextActive, updated_at: new Date().toISOString() })
      .eq('id', couponId);
    if (error) return { ok: false, error: error.message };

    target.active = nextActive;
    return { ok: true, coupon: target, coupons: cache.coupons };
  }

  async function deleteCoupon(couponId, user) {
    if (!user || user.role !== 'admin') {
      return { ok: false, error: 'Solo el administrador puede eliminar cupones.' };
    }
    if (!sb) return { ok: false, error: NO_CLOUD_ERR };
    const target = cache.coupons.find((c) => c.id === couponId);
    if (!target) return { ok: false, error: 'Cupón no encontrado.' };

    const { error } = await sb.from('coupons').delete().eq('id', couponId);
    if (error) return { ok: false, error: error.message };

    cache.coupons = cache.coupons.filter((c) => c.id !== couponId);
    return { ok: true, deleted: target, coupons: cache.coupons };
  }

  /* ---------- Exposición global ---------- */
  window.BarberDB = {
    syncFromCloud,
    syncBusySlots,
    onPasswordRecoveryLink,
    Validators,
    getAdminEmail,
    isAdminEmail,
    normalizeEmail,
    normalizePhone,
    formatArgentinaWhatsApp,
    getWeekdayName,
    registerUser,
    loginUser,
    requestPasswordReset,
    completePasswordReset,
    getSession,
    clearSession,
    getBookings,
    getBusyBookings,
    createBooking,
    updateBookingStatus,
    deleteBooking,
    getCancellationStatus,
    getClientBookings,
    cancelClientBooking,
    getSchedule,
    updateWorkingHours,
    toggleClosedWeekday,
    addBlockedDate,
    removeBlockedDate,
    toggleBlockedSlot,
    getBlockedSlotsForDate,
    getDateClosureReason,
    getNotifications,
    sendAdminBookingEmail,
    sendClientBookingEmail,
    resendNotification,
    triggerTomorrowReminders,
    triggerWinbackReminders,
    getServices,
    isServicesCloudReady,
    saveService,
    deleteService,
    formatDurationLabel,
    getServicePrices,
    updateServicePrice,
    resetServicePrices,
    getPaymentSettings,
    updatePaymentSettings,
    isLoyaltyEligibleService,
    getLoyaltyStatus,
    computeLoyaltyPricing,
    getCoupons,
    isCouponsCloudReady,
    syncCoupons,
    validateCoupon,
    saveCoupon,
    toggleCouponActive,
    deleteCoupon,
  };
})();
