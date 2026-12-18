const crypto = require('crypto');
const {
  SUPABASE_URL,
  MAPS_URL,
  WA_URL,
  escapeHtml,
  formatARS,
  formatDateLabel,
  formatReadableDate,
  getArgentinaISODaysOffset,
  getTomorrowArgentinaISO,
  getSafeSiteOrigin,
  buildServiceHeaders,
  createTransporter,
  verifyAdminBearerToken,
  wrapEmailLayout,
} = require('./_lib/mail');

const WINBACK_DAYS = 15;
const WINBACK_DISCOUNT_PCT = 10;
const WINBACK_VALID_DAYS = 7;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function signUnsubscribe(userId, secret) {
  return crypto
    .createHmac('sha256', secret)
    .update(`unsub::${userId}`)
    .digest('hex')
    .slice(0, 32);
}

function verifyUnsubscribeSig(userId, sig, secret) {
  const expected = signUnsubscribe(userId, secret);
  if (!sig || sig.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

async function handleUnsubscribe(req, res, serviceRoleKey) {
  const userId = String(req.query?.unsubscribe || '').trim();
  const sig = String(req.query?.sig || '').trim();

  if (!UUID_RE.test(userId) || !verifyUnsubscribeSig(userId, sig, serviceRoleKey)) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(400).send('<!DOCTYPE html><html lang="es"><body style="background:#080808;color:#fff;font-family:Georgia,serif;padding:40px;text-align:center;"><h2>Link de baja inválido</h2><p>Si necesitás ayuda escribinos por WhatsApp.</p></body></html>');
  }

  await fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    headers: buildServiceHeaders(serviceRoleKey, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ marketing_opt_out: true }),
  }).catch(() => {});

  const origin = getSafeSiteOrigin(req) || '/';
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.status(200).send(`<!DOCTYPE html><html lang="es"><body style="background:#080808;color:#f5f2eb;font-family:Georgia,serif;padding:48px 20px;text-align:center;"><div style="max-width:460px;margin:0 auto;border:1.5px solid #c9a84c;padding:28px;background:#111;"><h2 style="color:#c9a84c;margin-top:0;">BARBER SHAST</h2><p>¡Listo! Ya te dimos de baja de los recordatorios promocionales cada 15 días.</p><p style="font-size:13px;color:#b8b2a6;">Seguís recibiendo los avisos de tus turnos reservados.</p><a href="${escapeHtml(origin)}" style="display:inline-block;margin-top:16px;padding:10px 20px;background:#c9a84c;color:#111;text-decoration:none;font-weight:700;">Volver a Barber Shast</a></div></body></html>`);
}

async function isAuthorizedRequest(req, serviceRoleKey) {
  const authHeader = String(req.headers.authorization || '').trim();
  const cronSecret = String(process.env.CRON_SECRET || '').trim();

  // 1. Autorización automática de Vercel Cron via CRON_SECRET
  if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
    return { ok: true };
  }

  // 2. Cabecera interna de Vercel Cron si no se configuró CRON_SECRET
  if (!cronSecret && req.headers['x-vercel-cron']) {
    return { ok: true };
  }

  // 3. Disparo manual desde el Panel del Dueño (JWT verificado de admin)
  return verifyAdminBearerToken(req, serviceRoleKey);
}

function buildReminderHtml(booking, readableDate) {
  const timeText = booking.is_mensual ? 'Inicio de membresía mensual' : booking.booking_time || '—';
  const loyaltyPct = Number(booking.loyalty_discount_pct || 0);
  const discountSource = String(booking.discount_source || '');
  const couponCode = String(booking.coupon_code || '').trim();
  const discountTag =
    discountSource === 'coupon' || couponCode
      ? `Cupón ${couponCode}`
      : discountSource === 'winback'
        ? `${loyaltyPct}% OFF Volvé a cortarte`
        : `${loyaltyPct}% OFF Fidelidad`;
  const priceText =
    Number(booking.price || 0) === 0 && (loyaltyPct === 100 || discountSource === 'coupon' || couponCode)
      ? `GRATIS — ${discountTag}`
      : loyaltyPct > 0 || couponCode
        ? `${formatARS(booking.price)} (${discountTag})`
        : formatARS(booking.price);

  return wrapEmailLayout({
    eyebrow: 'Recordatorio de turno',
    title: `¡Hola ${booking.client_name}, mañana es tu turno!`,
    subtitle: 'Te recordamos los datos de tu reserva confirmada en Barber Shast:',
    rows: [
      ['Servicio', `${booking.service_name} (${priceText})`],
      ['Día y fecha', readableDate],
      ['Horario', timeText],
      ['Dirección', 'Tu Dirección 123, Tu Ciudad'],
    ],
    ctaLabel: 'Cómo llegar (Google Maps)',
    ctaUrl: MAPS_URL,
    footerNote: `Si tenés algún imprevisto de último momento, avisanos cuanto antes por <a href="${WA_URL}" style="color:#146c3a;font-weight:700;">WhatsApp (tu-whatsapp)</a>. ¡Te esperamos!`,
  });
}

function buildWinbackHtml({ firstName, expiresLabel, bookUrl, unsubUrl }) {
  return wrapEmailLayout({
    eyebrow: 'Te extrañamos en la barbería',
    title: `¡Hola ${firstName}! Ya debe estar largo ese pelo 😅`,
    subtitle:
      `Hace tiempo no te venís a cortar, ya debe estar largo ese pelo. ¿Qué estás esperando para sacar turno? Si lo sacás ahora tenés ${WINBACK_DISCOUNT_PCT}% de descuento automático en tu cuenta.`,
    highlightBox: {
      bg: '#faf4e3',
      border: '#c9a84c',
      color: '#5a4200',
      html: `<strong>🏷️ ${WINBACK_DISCOUNT_PCT}% OFF automático activado en tu cuenta</strong><br>Aplica en <strong>Corte de pelo</strong> y <strong>Corte + barba</strong> · Válido hasta el <strong>${escapeHtml(expiresLabel)}</strong> (no acumulable con descuentos de fidelidad).`,
    },
    rows: [
      ['Beneficio', `${WINBACK_DISCOUNT_PCT}% OFF automático al iniciar sesión`],
      ['Servicios válidos', 'Corte de pelo y Corte + barba'],
      ['Vigencia', `Hasta el ${expiresLabel} (${WINBACK_VALID_DAYS} días)`],
      ['Dirección', 'Tu Dirección 123, Tu Ciudad'],
    ],
    ctaLabel: `Sacar turno con ${WINBACK_DISCOUNT_PCT}% OFF`,
    ctaUrl: bookUrl,
    footerNote:
      `¿Preferís coordinar por mensaje? <a href="${WA_URL}" style="color:#146c3a;font-weight:700;">WhatsApp (tu-whatsapp)</a>` +
      (unsubUrl ? ` · <a href="${escapeHtml(unsubUrl)}" style="color:#777777;">Dejar de recibir promos</a>` : ''),
  });
}

async function runTomorrowReminders({ serviceRoleKey, gmailUser, transporter }) {
  const tomorrowISO = getTomorrowArgentinaISO();
  const readableDate = formatReadableDate(tomorrowISO);

  const queryUrl =
    `${SUPABASE_URL}/rest/v1/bookings` +
    `?booking_date=eq.${encodeURIComponent(tomorrowISO)}` +
    `&status=eq.approved` +
    `&reminder_sent_at=is.null` +
    `&select=*`;

  const fetchRes = await fetch(queryUrl, {
    headers: buildServiceHeaders(serviceRoleKey),
  });
  if (!fetchRes.ok) {
    const errText = await fetchRes.text();
    throw new Error(`Error al consultar turnos de mañana: ${errText}`);
  }

  const bookings = await fetchRes.json();
  if (!Array.isArray(bookings) || bookings.length === 0) {
    return {
      targetDate: tomorrowISO,
      readableDate,
      found: 0,
      sent: 0,
      errors: [],
    };
  }

  let sent = 0;
  const errors = [];

  for (const b of bookings) {
    if (!b.client_email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.client_email)) continue;

    const subject = `Recordatorio: mañana tenés tu turno en Barber Shast (${readableDate})`;
    const timeText = b.is_mensual ? 'Membresía mensual' : b.booking_time || '—';

    try {
      await transporter.sendMail({
        from: `"Barber Shast" <${gmailUser}>`,
        to: b.client_email,
        subject,
        text: `¡Hola ${b.client_name}! Te recordamos tu turno mañana ${readableDate} a las ${timeText} (${b.service_name}) en Barber Shast (Tu Dirección 123, Tu Ciudad: ${MAPS_URL}).`,
        html: buildReminderHtml(b, readableDate),
      });

      await fetch(`${SUPABASE_URL}/rest/v1/bookings?id=eq.${encodeURIComponent(b.id)}`, {
        method: 'PATCH',
        headers: buildServiceHeaders(serviceRoleKey, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ reminder_sent_at: new Date().toISOString() }),
      });

      await fetch(`${SUPABASE_URL}/rest/v1/email_notifications`, {
        method: 'POST',
        headers: buildServiceHeaders(serviceRoleKey, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          booking_id: b.id,
          recipient_role: 'client',
          event_type: 'client_reminder',
          recipient_email: b.client_email,
          subject,
          reason: '',
          delivery_status: 'sent',
        }),
      });

      sent++;
    } catch (mailErr) {
      errors.push({ id: b.id, email: b.client_email, error: mailErr?.message || 'Error SMTP' });
    }
  }

  return { targetDate: tomorrowISO, readableDate, found: bookings.length, sent, errors };
}

async function runWinback15Days({ req, serviceRoleKey, gmailUser, transporter }) {
  const todayISO = getArgentinaISODaysOffset(0);
  const cutoff15ISO = getArgentinaISODaysOffset(-WINBACK_DAYS);
  const nowMs = Date.now();
  const minCooldownMs = WINBACK_DAYS * 24 * 60 * 60 * 1000;

  const profilesRes = await fetch(
    `${SUPABASE_URL}/rest/v1/profiles` +
      `?role=eq.client` +
      `&marketing_opt_out=eq.false` +
      `&select=id,first_name,last_name,email,winback_last_sent_at`,
    { headers: buildServiceHeaders(serviceRoleKey) }
  );

  // Si todavía no se ejecutó supabase/winback_setup.sql, no romper el cron diario de recordatorios
  if (!profilesRes.ok) {
    const errText = await profilesRes.text();
    if (/column .* does not exist/i.test(errText)) {
      return {
        setupRequired: true,
        found: 0,
        sent: 0,
        errors: [],
        message: 'Ejecutá supabase/winback_setup.sql en Supabase para activar los recordatorios cada 15 días.',
      };
    }
    throw new Error(`Error al consultar clientes para promo 15 días: ${errText}`);
  }

  const profiles = await profilesRes.json();
  if (!Array.isArray(profiles) || profiles.length === 0) {
    return { found: 0, sent: 0, errors: [] };
  }

  const bookingsRes = await fetch(
    `${SUPABASE_URL}/rest/v1/bookings` +
      `?user_id=not.is.null` +
      `&status=in.(pending,approved)` +
      `&select=user_id,status,booking_date,end_date`,
    { headers: buildServiceHeaders(serviceRoleKey) }
  );
  if (!bookingsRes.ok) {
    const errText = await bookingsRes.text();
    throw new Error(`Error al consultar historial de turnos: ${errText}`);
  }
  const allBookings = await bookingsRes.json();

  const statsByUser = new Map();
  (Array.isArray(allBookings) ? allBookings : []).forEach((b) => {
    const uid = b.user_id;
    if (!uid) return;
    if (!statsByUser.has(uid)) {
      statsByUser.set(uid, { hasUpcoming: false, lastApprovedDate: '' });
    }
    const st = statsByUser.get(uid);
    const d = String(b.booking_date || '');
    const endD = String(b.end_date || '');
    const effectiveDate = endD && endD > d ? endD : d;
    if (d >= todayISO || (endD && endD >= todayISO)) {
      st.hasUpcoming = true;
    }
    if (b.status === 'approved' && effectiveDate > st.lastApprovedDate) {
      st.lastApprovedDate = effectiveDate;
    }
  });

  const eligible = profiles.filter((p) => {
    if (!p.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)) return false;
    const st = statsByUser.get(p.id);
    if (!st || st.hasUpcoming || !st.lastApprovedDate) return false;
    if (st.lastApprovedDate > cutoff15ISO) return false;
    if (p.winback_last_sent_at) {
      const lastSentMs = new Date(p.winback_last_sent_at).getTime();
      if (Number.isFinite(lastSentMs) && nowMs - lastSentMs < minCooldownMs) return false;
    }
    return true;
  });

  if (!eligible.length) {
    return { found: 0, sent: 0, errors: [] };
  }

  const origin = getSafeSiteOrigin(req);
  const bookUrl = origin ? `${origin}/#reservar` : MAPS_URL;
  const expiresAtISO = new Date(nowMs + WINBACK_VALID_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const expiresDateISO = getArgentinaISODaysOffset(WINBACK_VALID_DAYS);
  const expiresLabel = formatDateLabel(expiresDateISO);

  let sent = 0;
  const errors = [];

  for (const p of eligible) {
    const firstName = String(p.first_name || 'amigo').trim() || 'amigo';
    const subject = `✂️ ¡Hace tiempo no te venís a cortar! Tenés ${WINBACK_DISCOUNT_PCT}% OFF en Barber Shast`;
    const unsubUrl = origin
      ? `${origin}/api/send-reminders?unsubscribe=${encodeURIComponent(p.id)}&sig=${encodeURIComponent(signUnsubscribe(p.id, serviceRoleKey))}`
      : '';

    try {
      await transporter.sendMail({
        from: `"Barber Shast" <${gmailUser}>`,
        to: p.email,
        subject,
        text:
          `¡Hola ${firstName}! Hace tiempo no te venís a cortar, ya debe estar largo ese pelo. ` +
          `¿Qué estás esperando para sacar turno? Si lo sacás ahora tenés ${WINBACK_DISCOUNT_PCT}% OFF automático ` +
          `en Corte de pelo o Corte + barba (válido hasta el ${expiresLabel}, iniciando sesión en ${bookUrl}).`,
        html: buildWinbackHtml({ firstName, expiresLabel, bookUrl, unsubUrl }),
      });

      await fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(p.id)}`, {
        method: 'PATCH',
        headers: buildServiceHeaders(serviceRoleKey, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          winback_discount_pct: WINBACK_DISCOUNT_PCT,
          winback_expires_at: expiresAtISO,
          winback_last_sent_at: new Date().toISOString(),
        }),
      });

      await fetch(`${SUPABASE_URL}/rest/v1/email_notifications`, {
        method: 'POST',
        headers: buildServiceHeaders(serviceRoleKey, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          booking_id: null,
          recipient_role: 'client',
          event_type: 'client_winback',
          recipient_email: p.email,
          subject,
          reason: `${WINBACK_DISCOUNT_PCT}% OFF válido hasta ${expiresLabel}`,
          delivery_status: 'sent',
        }),
      });

      sent++;
    } catch (mailErr) {
      errors.push({ id: p.id, email: p.email, error: mailErr?.message || 'Error SMTP' });
    }
  }

  return { found: eligible.length, sent, errors };
}

module.exports = async function handler(req, res) {
  const serviceRoleKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

  // Baja directa de correos promocionales (link firmado en el pie del mail)
  if (req.method === 'GET' && req.query?.unsubscribe) {
    if (!serviceRoleKey) {
      return res.status(503).send('Servicio no configurado.');
    }
    return handleUnsubscribe(req, res, serviceRoleKey);
  }

  const gmailUser = String(process.env.GMAIL_USER || '').trim();
  const transporter = createTransporter();

  if (!serviceRoleKey || !transporter) {
    return res.status(503).json({
      ok: false,
      notConfigured: true,
      error: 'Faltan variables de entorno en Vercel (SUPABASE_SERVICE_ROLE_KEY, GMAIL_USER, GMAIL_APP_PASSWORD).',
    });
  }

  const authCheck = await isAuthorizedRequest(req, serviceRoleKey);
  if (!authCheck.ok) {
    return res.status(401).json({ ok: false, error: authCheck.reason || 'No autorizado.' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const rawMode = String(body.mode || req.query?.mode || 'all').trim().toLowerCase();
    const mode = ['reminders', 'winback', 'all'].includes(rawMode) ? rawMode : 'all';

    const remRes =
      mode === 'all' || mode === 'reminders'
        ? await runTomorrowReminders({ serviceRoleKey, gmailUser, transporter })
        : null;

    const winRes =
      mode === 'all' || mode === 'winback'
        ? await runWinback15Days({ req, serviceRoleKey, gmailUser, transporter })
        : null;

    if (mode === 'winback' && winRes?.setupRequired) {
      return res.status(400).json({ ok: false, error: winRes.message });
    }

    let message = '';
    if (mode === 'reminders') {
      message =
        remRes.sent > 0
          ? `Se enviaron ${remRes.sent} recordatorio${remRes.sent > 1 ? 's' : ''} para mañana (${remRes.readableDate}).`
          : `No hay turnos confirmados pendientes de recordatorio para mañana (${remRes.readableDate}).`;
    } else if (mode === 'winback') {
      message =
        winRes.sent > 0
          ? `Se enviaron ${winRes.sent} promo${winRes.sent > 1 ? 's' : ''} de ${WINBACK_DISCOUNT_PCT}% OFF a clientes que no vienen hace +${WINBACK_DAYS} días.`
          : `No había clientes con más de ${WINBACK_DAYS} días sin venir pendientes de aviso.`;
    } else {
      message = `Recordatorios 24 hs: ${remRes?.sent || 0} enviados · Promos 15 días: ${winRes?.sent || 0} enviadas.`;
    }

    return res.status(200).json({
      ok: true,
      mode,
      targetDate: remRes?.targetDate || getTomorrowArgentinaISO(),
      found: remRes?.found || 0,
      sent: remRes?.sent || 0,
      winbackFound: winRes?.found || 0,
      winbackSent: winRes?.sent || 0,
      message,
      errors: [...(remRes?.errors || []), ...(winRes?.errors || [])],
    });
  } catch (err) {
    console.error('[api/send-reminders] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Error interno en recordatorios.' });
  }
};
