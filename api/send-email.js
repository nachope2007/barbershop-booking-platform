const {
  SUPABASE_URL,
  ADMIN_EMAIL,
  MAPS_URL,
  WA_URL,
  escapeHtml,
  formatARS,
  formatDateLabel,
  formatReadableDate,
  buildGoogleCalendarUrl,
  getSafeSiteOrigin,
  buildServiceHeaders,
  createTransporter,
  verifyAdminBearerToken,
  wrapEmailLayout,
} = require('./_lib/mail');

const ALLOWED_TYPES = new Set([
  'admin_new_booking',
  'client_pending',
  'client_approved',
  'client_rejected',
]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PUBLIC_SEND_WINDOW_MS = 15 * 60 * 1000;

function buildSafeReviewUrl(req, bookingId) {
  const origin = getSafeSiteOrigin(req);
  if (!origin) return '';
  return `${origin}/?adminReview=${encodeURIComponent(bookingId)}`;
}

function buildMessageFromRow(type, row, reviewUrl) {
  const adminTarget = process.env.ADMIN_EMAIL || process.env.GMAIL_USER || ADMIN_EMAIL;
  const dateFull = formatReadableDate(row.booking_date);
  const startLabel = formatDateLabel(row.booking_date);
  const endLabel = row.end_date ? formatDateLabel(row.end_date) : '';
  const timeText = row.is_mensual
    ? `Membresía 30 días (${startLabel}${endLabel ? ` al ${endLabel}` : ''})`
    : row.booking_time || '—';
  const loyaltyPct = Number(row.loyalty_discount_pct || 0);
  const discountSource = String(row.discount_source || '');
  const couponCode = String(row.coupon_code || '').trim();
  const origPrice = row.original_price != null ? Number(row.original_price) : Number(row.price || 0);
  const discountTag =
    discountSource === 'coupon' || couponCode
      ? `Cupón ${couponCode}`
      : discountSource === 'winback'
        ? `${loyaltyPct}% OFF Volvé a cortarte`
        : `${loyaltyPct}% OFF Fidelidad`;
  const priceText =
    Number(row.price || 0) === 0 && (loyaltyPct === 100 || discountSource === 'coupon' || couponCode)
      ? `GRATIS — ${discountTag} (era ${formatARS(origPrice)})`
      : loyaltyPct > 0 || couponCode
        ? `${formatARS(row.price)} — ${discountTag} (era ${formatARS(origPrice)})`
        : `${formatARS(row.price)}${row.is_mensual ? ' / mes' : ''}`;

  if (type === 'admin_new_booking') {
    const rows = [
      ['Cliente', row.client_name],
      ['Teléfono / WhatsApp', row.client_phone],
      ['Email', row.client_email || '—'],
      ['Día y fecha', `${dateFull} (${row.booking_date || ''})`],
      ['Horario', timeText],
      ['Servicio', `${row.service_name} (${priceText})`],
      ['Medio de pago', row.payment_method || '—'],
    ];
    if (row.client_note) rows.push(['Comentarios', row.client_note]);

    const subject = `Nuevo turno pedido — ${row.client_name} (${dateFull})`;
    const html = wrapEmailLayout({
      title: '¡Nuevo turno pendiente de aprobación!',
      subtitle: 'Un cliente solicitó un turno desde la página web. Entrá al botón de abajo para aceptarlo o rechazarlo.',
      rows,
      ctaLabel: reviewUrl ? 'Aceptar o Rechazar turno' : '',
      ctaUrl: reviewUrl,
      footerNote: reviewUrl
        ? `Link directo: <a href="${escapeHtml(reviewUrl)}" style="color:#111111;">${escapeHtml(reviewUrl)}</a>`
        : 'Ingresá al Panel del Dueño en la web para aceptar o rechazar este turno.',
    });
    const text =
      `Nuevo turno en Barber Shast\nCliente: ${row.client_name}\nTeléfono: ${row.client_phone}\n` +
      `Día y fecha: ${dateFull} (${row.booking_date})\nHorario: ${timeText}\n` +
      `Servicio: ${row.service_name} (${priceText})\n` +
      (reviewUrl ? `Aceptar o rechazar: ${reviewUrl}` : '');
    return { to: adminTarget, subject, html, text };
  }

  if (type === 'client_approved') {
    const gcalUrl = buildGoogleCalendarUrl(row);
    const rows = [
      ['Servicio', `${row.service_name} (${priceText})`],
      ['Día y fecha', dateFull],
      ['Horario', timeText],
      ['Medio de pago', row.payment_method || '—'],
      ['Dirección', 'Tu Dirección 123, Tu Ciudad'],
    ];
    const subject = `¡Turno CONFIRMADO en Barber Shast! — ${dateFull}`;
    const calLinkHtml = gcalUrl
      ? `<a href="${escapeHtml(gcalUrl)}" style="color:#111111;font-weight:700;">📅 Agregar a Google Calendar</a> · `
      : '';
    const html = wrapEmailLayout({
      title: `¡Hola ${row.client_name}, tu turno está confirmado!`,
      subtitle: 'El barbero aceptó tu solicitud. Te esperamos en Barber Shast.',
      rows,
      highlightBox: {
        bg: '#edf7f0',
        border: '#146c3a',
        color: '#0f542d',
        html: '<strong>Estado: CONFIRMADO ✓</strong> — Recordá que podés cancelar desde "Mis turnos" con al menos 48 horas de antelación.',
      },
      ctaLabel: 'Cómo llegar (Google Maps)',
      ctaUrl: MAPS_URL,
      footerNote: `${calLinkHtml}¿Necesitás avisarnos algo? Escribinos por <a href="${WA_URL}" style="color:#146c3a;font-weight:700;">WhatsApp (tu-whatsapp)</a>.`,
    });
    const text =
      `¡Hola ${row.client_name}! Tu turno en Barber Shast fue CONFIRMADO.\n` +
      `Servicio: ${row.service_name} (${priceText})\nFecha: ${dateFull}\nHorario: ${timeText}\n` +
      `Dirección: Tu Dirección 123, Tu Ciudad (${MAPS_URL})` +
      (gcalUrl ? `\nAgregar a Google Calendar: ${gcalUrl}` : '');
    return { to: row.client_email, subject, html, text };
  }

  if (type === 'client_rejected') {
    const reason = String(row.admin_note || '').trim() || 'Sin disponibilidad en ese horario';
    const rows = [
      ['Servicio solicitado', row.service_name],
      ['Día y fecha', dateFull],
      ['Horario', timeText],
    ];
    const subject = `Tu solicitud de turno en Barber Shast — ${dateFull}`;
    const html = wrapEmailLayout({
      title: `Hola ${row.client_name}, no pudimos confirmar tu turno`,
      subtitle: 'Lamentablemente tu solicitud fue rechazada. Podés elegir otro horario desde la web o escribirnos.',
      rows,
      highlightBox: {
        bg: '#fdf0f1',
        border: '#c0151f',
        color: '#8b0d14',
        html: `<strong>Motivo del rechazo:</strong> ${escapeHtml(reason)}`,
      },
      ctaLabel: 'Reprogramar por WhatsApp',
      ctaUrl: WA_URL,
      footerNote: 'Disculpá las molestias. ¡Te esperamos en otro horario disponible!',
    });
    const text =
      `Hola ${row.client_name}, tu solicitud de turno en Barber Shast (${dateFull} - ${timeText}) fue rechazada.\n` +
      `Motivo: ${reason}\nEscribinos por WhatsApp para reprogramar: ${WA_URL}`;
    return { to: row.client_email, subject, html, text };
  }

  // client_pending
  const rows = [
    ['Servicio', `${row.service_name} (${priceText})`],
    ['Día y fecha', dateFull],
    ['Horario', timeText],
    ['Medio de pago', row.payment_method || '—'],
  ];
  const subject = `Turno PENDIENTE de confirmación — Barber Shast (${dateFull})`;
  const html = wrapEmailLayout({
    title: `¡Gracias ${row.client_name}! Recibimos tu solicitud`,
    subtitle: 'Tu turno quedó pendiente de confirmación por el barbero. Apenas lo apruebe te llegará otro correo.',
    rows,
    highlightBox: {
      bg: '#faf4e3',
      border: '#c9a84c',
      color: '#6b5000',
      html: '<strong>Estado: PENDIENTE DE CONFIRMACIÓN</strong> — Te avisaremos por email apenas se confirme.',
    },
    footerNote: `Ubicación: Tu Dirección 123, Tu Ciudad · <a href="${WA_URL}" style="color:#146c3a;font-weight:700;">WhatsApp</a>`,
  });
  const text =
    `¡Hola ${row.client_name}! Recibimos tu solicitud en Barber Shast ` +
    `(${row.service_name}, ${dateFull}, ${timeText}). Estado: PENDIENTE DE CONFIRMACIÓN.`;
  return { to: row.client_email, subject, html, text };
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  const serviceRoleKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const transporter = createTransporter();
  if (!transporter || !serviceRoleKey) {
    return res.status(503).json({
      ok: false,
      notConfigured: true,
      error: 'Faltan variables de entorno en Vercel (GMAIL_USER, GMAIL_APP_PASSWORD, SUPABASE_SERVICE_ROLE_KEY).',
    });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const type = String(body.type || '').trim();
    const bookingId = String(body.bookingId || body.booking?.id || '').trim();

    if (!ALLOWED_TYPES.has(type)) {
      return res.status(400).json({ ok: false, error: 'Tipo de notificación inválido.' });
    }
    if (!UUID_RE.test(bookingId)) {
      return res.status(400).json({ ok: false, error: 'ID de turno inválido.' });
    }

    // Verificar si la petición trae un token válido de administrador
    const hasBearer = String(req.headers.authorization || '').trim().startsWith('Bearer ');
    const adminCheck = hasBearer ? await verifyAdminBearerToken(req, serviceRoleKey) : { ok: false };
    const isAdmin = Boolean(adminCheck.ok);

    // Aprobaciones y rechazos solo pueden dispararse con sesión de administrador verificada
    if ((type === 'client_approved' || type === 'client_rejected') && !isAdmin) {
      return res.status(401).json({
        ok: false,
        error: adminCheck.reason || 'Solo el administrador puede enviar confirmaciones o rechazos.',
      });
    }

    // Obtener el turno REAL desde Supabase (nunca confiar en los datos enviados por el cliente)
    const bookingRes = await fetch(
      `${SUPABASE_URL}/rest/v1/bookings?id=eq.${encodeURIComponent(bookingId)}&select=*`,
      { headers: buildServiceHeaders(serviceRoleKey) }
    );
    if (!bookingRes.ok) {
      return res.status(500).json({ ok: false, error: 'No se pudo verificar el turno en Supabase.' });
    }
    const rows = await bookingRes.json();
    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row) {
      return res.status(404).json({ ok: false, error: 'Turno no encontrado.' });
    }

    // Validar coherencia de estado y ventana anti-spam para envíos públicos
    if (type === 'client_approved' && row.status !== 'approved') {
      return res.status(409).json({ ok: false, error: 'El turno no está en estado aprobado.' });
    }
    if (type === 'client_rejected' && row.status !== 'rejected') {
      return res.status(409).json({ ok: false, error: 'El turno no está en estado rechazado.' });
    }
    if ((type === 'admin_new_booking' || type === 'client_pending') && !isAdmin) {
      if (row.status !== 'pending') {
        return res.status(409).json({ ok: false, error: 'El turno ya no está pendiente.' });
      }
      const createdMs = new Date(row.created_at).getTime();
      if (!Number.isFinite(createdMs) || Date.now() - createdMs > PUBLIC_SEND_WINDOW_MS) {
        return res.status(403).json({ ok: false, error: 'Ventana de envío inicial expirada.' });
      }

      // Evitar replay/spam: si este evento inicial ya se envió con éxito, no volver a disparar SMTP
      const dupRes = await fetch(
        `${SUPABASE_URL}/rest/v1/email_notifications` +
          `?booking_id=eq.${encodeURIComponent(row.id)}` +
          `&event_type=eq.${encodeURIComponent(type)}` +
          `&delivery_status=eq.sent` +
          `&select=id&limit=1`,
        { headers: buildServiceHeaders(serviceRoleKey) }
      );
      if (dupRes.ok) {
        const dupRows = await dupRes.json();
        if (Array.isArray(dupRows) && dupRows.length > 0) {
          return res.status(200).json({ ok: true, alreadySent: true });
        }
      }
    }

    const reviewUrl = type === 'admin_new_booking' ? buildSafeReviewUrl(req, row.id) : '';
    const msg = buildMessageFromRow(type, row, reviewUrl);
    if (!msg.to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(msg.to)) {
      return res.status(400).json({ ok: false, error: 'Email de destino inválido.' });
    }

    const recipientRole = type === 'admin_new_booking' ? 'admin' : 'client';
    const reason = type === 'client_rejected' ? String(row.admin_note || '').trim() : '';

    await transporter.sendMail({
      from: `"Barber Shast" <${process.env.GMAIL_USER}>`,
      to: msg.to,
      subject: msg.subject,
      text: msg.text,
      html: msg.html,
    });

    // Registrar envío desde el servidor (evita abrir INSERT público en email_notifications)
    try {
      await fetch(`${SUPABASE_URL}/rest/v1/email_notifications`, {
        method: 'POST',
        headers: buildServiceHeaders(serviceRoleKey, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          booking_id: row.id,
          recipient_role: recipientRole,
          event_type: type,
          recipient_email: msg.to,
          subject: msg.subject,
          reason,
          delivery_status: 'sent',
        }),
      });
    } catch {
      // Best-effort log; el correo ya fue enviado
    }

    return res.status(200).json({ ok: true, to: msg.to });
  } catch (err) {
    console.error('[api/send-email] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Error al enviar correo.' });
  }
};
