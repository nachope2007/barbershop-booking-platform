const nodemailer = require('nodemailer');

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://tu-proyecto.supabase.co';
const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY ||
  'tu-supabase-anon-key';
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'tu-email-admin@ejemplo.com').trim();
const MAPS_URL = 'https://maps.google.com/?q=tu-direccion';
const WA_URL = 'https://wa.me/tu-whatsapp';

const WEEKDAYS_ES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const MONTHS_ES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatARS(amount) {
  return `$${Number(amount || 0).toLocaleString('es-AR')}`;
}

function formatDateLabel(iso) {
  const parts = String(iso || '').split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return String(iso || '');
  const [, m, d] = parts;
  return `${d} de ${MONTHS_ES[m - 1] || ''}`.trim();
}

function formatReadableDate(iso) {
  const parts = String(iso || '').split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return String(iso || '');
  const [y, m, d] = parts;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${WEEKDAYS_ES[dt.getUTCDay()]} ${d} de ${MONTHS_ES[m - 1]}`;
}

function getArgentinaISODaysOffset(daysOffset = 0) {
  const targetMs = Date.now() + daysOffset * 24 * 60 * 60 * 1000;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(targetMs));
}

function getTomorrowArgentinaISO() {
  return getArgentinaISODaysOffset(1);
}

function getSafeSiteOrigin(req) {
  const configured = String(process.env.SITE_URL || '').trim().replace(/\/+$/, '');
  if (configured && /^https?:\/\/[^/\s]+/i.test(configured)) {
    return configured;
  }
  const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  const safeHost = /^[a-z0-9.-]+(?::\d+)?$/i.test(rawHost) ? rawHost : '';
  const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim() === 'http' ? 'http' : 'https';
  return safeHost ? `${proto}://${safeHost}` : '';
}

function buildGoogleCalendarUrl(row) {
  const iso = String(row.booking_date || '').trim();
  const parts = iso.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return '';
  const [y, m, d] = parts;
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = `${y}${pad(m)}${pad(d)}`;

  let datesParam = '';
  if (row.is_mensual || !row.booking_time || !String(row.booking_time).includes(':')) {
    const nextDay = new Date(Date.UTC(y, m - 1, d + 1));
    const endYmd = `${nextDay.getUTCFullYear()}${pad(nextDay.getUTCMonth() + 1)}${pad(nextDay.getUTCDate())}`;
    datesParam = `${ymd}/${endYmd}`;
  } else {
    const [hh, mm] = String(row.booking_time).split(':').map(Number);
    const dur = Math.max(30, Number(row.duration_minutes || 30));
    const endDt = new Date(Date.UTC(y, m - 1, d, hh, mm + dur, 0));
    const startStr = `${ymd}T${pad(hh)}${pad(mm)}00`;
    const endStr = `${endDt.getUTCFullYear()}${pad(endDt.getUTCMonth() + 1)}${pad(endDt.getUTCDate())}T${pad(endDt.getUTCHours())}${pad(endDt.getUTCMinutes())}00`;
    datesParam = `${startStr}/${endStr}`;
  }

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `Barber Shast — ${row.service_name || 'Turno'}`,
    dates: datesParam,
    ctz: 'America/Argentina/Buenos_Aires',
    location: 'Tu Dirección 123, Tu Ciudad',
    details: `Turno confirmado en Barber Shast (${row.service_name || ''}, ${formatARS(row.price)}). Cómo llegar: ${MAPS_URL}`,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function buildServiceHeaders(serviceRoleKey, extra = {}) {
  const headers = { apikey: serviceRoleKey, ...extra };
  // Las claves JWT (eyJ...) van también en Authorization; las nuevas sb_secret_... solo en apikey
  if (serviceRoleKey.startsWith('eyJ')) {
    headers.Authorization = `Bearer ${serviceRoleKey}`;
  }
  return headers;
}

function createTransporter() {
  const user = String(process.env.GMAIL_USER || '').trim();
  const pass = String(process.env.GMAIL_APP_PASSWORD || '').trim();
  if (!user || !pass) return null;

  return nodemailer.createTransport({
    service: 'gmail',
    auth: { user, pass },
  });
}

async function verifyAdminBearerToken(req, serviceRoleKey) {
  const authHeader = String(req.headers.authorization || '').trim();
  if (!authHeader.startsWith('Bearer ')) {
    return { ok: false, reason: 'Falta token de autorización.' };
  }

  const token = authHeader.slice(7).trim();
  const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token}`,
    },
  });
  if (!userRes.ok) {
    return { ok: false, reason: 'Sesión vencida o inválida. Cerrá sesión y volvé a ingresar como admin.' };
  }

  const user = await userRes.json();
  if (!user?.id) {
    return { ok: false, reason: 'No se pudo identificar al usuario autenticado.' };
  }

  if (String(user.email || '').trim().toLowerCase() === ADMIN_EMAIL.toLowerCase()) {
    return { ok: true, user };
  }

  if (serviceRoleKey) {
    const profRes = await fetch(
      `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(user.id)}&select=role`,
      { headers: buildServiceHeaders(serviceRoleKey) }
    );
    if (profRes.ok) {
      const rows = await profRes.json();
      if (Array.isArray(rows) && rows[0]?.role === 'admin') {
        return { ok: true, user };
      }
    }
  }

  return { ok: false, reason: 'Solo la cuenta de administrador puede realizar esta acción.' };
}

function wrapEmailLayout({
  eyebrow = 'Tu Ciudad · Tu Provincia',
  title,
  subtitle,
  rows,
  highlightBox,
  ctaLabel,
  ctaUrl,
  footerNote,
}) {
  const rowsHtml = rows
    .map(
      ([k, v]) => `
        <tr>
          <td style="padding:8px 0;color:#555555;font-size:14px;border-bottom:1px solid #ece8e0;width:38%;">${escapeHtml(k)}</td>
          <td style="padding:8px 0;color:#111111;font-size:14px;font-weight:700;border-bottom:1px solid #ece8e0;text-align:right;">${escapeHtml(v)}</td>
        </tr>
      `
    )
    .join('');

  const highlightHtml = highlightBox
    ? `<div style="margin:18px 0;padding:12px 14px;background:${highlightBox.bg};border-left:4px solid ${highlightBox.border};color:${highlightBox.color};font-size:14px;line-height:1.5;">${highlightBox.html}</div>`
    : '';

  const ctaHtml =
    ctaLabel && ctaUrl
      ? `<div style="text-align:center;margin:24px 0 10px;">
           <a href="${escapeHtml(ctaUrl)}" style="display:inline-block;background:#0a0a0a;color:#e2c675;border:1.5px solid #c9a84c;padding:13px 26px;text-decoration:none;font-size:14px;font-weight:700;letter-spacing:1px;text-transform:uppercase;">${escapeHtml(ctaLabel)}</a>
         </div>`
      : '';

  return `<!DOCTYPE html>
<html lang="es">
<body style="margin:0;padding:24px 12px;background:#0b0b0b;font-family:Georgia,serif;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:560px;margin:0 auto;background:#f7f5f0;border:2px solid #c9a84c;">
    <tr>
      <td style="background:#080808;padding:22px 24px;text-align:center;border-bottom:2px solid #c9a84c;">
        <div style="font-size:11px;letter-spacing:3px;color:#c9a84c;text-transform:uppercase;margin-bottom:4px;">${escapeHtml(eyebrow)}</div>
        <div style="font-size:24px;letter-spacing:3px;color:#ffffff;font-weight:700;">BARBER <span style="color:#c9a84c;">SHAST</span></div>
      </td>
    </tr>
    <tr>
      <td style="padding:26px 24px;color:#141414;">
        <h1 style="margin:0 0 8px;font-size:20px;color:#111111;">${escapeHtml(title)}</h1>
        <p style="margin:0 0 18px;font-size:15px;color:#4a4a4a;line-height:1.55;">${escapeHtml(subtitle)}</p>
        ${highlightHtml}
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:12px 0;">
          ${rowsHtml}
        </table>
        ${ctaHtml}
        <p style="margin:20px 0 0;font-size:12px;color:#666666;line-height:1.6;">${footerNote}</p>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

module.exports = {
  SUPABASE_URL,
  SUPABASE_ANON_KEY,
  ADMIN_EMAIL,
  MAPS_URL,
  WA_URL,
  escapeHtml,
  formatARS,
  formatDateLabel,
  formatReadableDate,
  getArgentinaISODaysOffset,
  getTomorrowArgentinaISO,
  getSafeSiteOrigin,
  buildGoogleCalendarUrl,
  buildServiceHeaders,
  createTransporter,
  verifyAdminBearerToken,
  wrapEmailLayout,
};
