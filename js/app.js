/* =========================================================
   BARBER SHAST — Lógica de aplicación (js/app.js)
   Depende de window.BarberDB (js/db.js)
   ========================================================= */

(() => {
  'use strict';

  const DB = window.BarberDB;

  /* ---------- Configuración ---------- */
  const CONFIG = {
    whatsappNumber: 'tu-whatsapp',
    slotMinutes: 30,
  };

  /* ---------- Catálogo dinámico de servicios (fuente única en BarberDB / Supabase) ---------- */
  function getServicesCatalog() {
    return DB.getServices();
  }

  const MONTHS = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
  ];
  const DAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const STEP_NAMES = ['Servicio', 'Fecha y hora', 'Tus datos', 'Pago', 'Confirmar'];

  /* ---------- Generación dinámica de franjas horarias desde la agenda ---------- */
  function getAllSlots() {
    const sch = DB.getSchedule();
    const slots = [];
    for (let h = sch.openHour; h < sch.closeHour; h++) {
      slots.push(`${String(h).padStart(2, '0')}:00`);
      slots.push(`${String(h).padStart(2, '0')}:30`);
    }
    return slots;
  }

  /* ---------- Estado ---------- */
  const state = {
    serviceId: null,
    service: null,
    originalPrice: 0,
    price: 0,
    loyaltyDiscountPct: 0,
    discountSource: '',
    loyaltyBenefitLabel: '',
    couponCode: '',
    couponDiscountAmount: 0,
    appliedCoupon: null,
    duration: 0,
    isMensual: false,
    date: null,
    dateLabel: '',
    endDateLabel: null,
    time: null,
    firstName: '',
    lastName: '',
    name: '',
    phone: '',
    email: '',
    note: '',
    payment: null,
    step: 0,
  };

  let bookings = DB.getBookings();
  let currentUser = DB.getSession();

  let calDate = new Date();
  calDate.setDate(1);
  let notifTimer = null;
  let openAdminAfterLogin = false;
  let resetVerified = false;
  let pendingCancelBookingId = null;
  let adminActiveTab = 'bookings';
  let adminStatusFilter = 'all';
  let highlightedBookingId = null;
  let pendingRejectBookingId = null;
  let rejectDraftError = '';
  let pendingDeleteBookingId = null;
  let pendingDeleteServiceId = null;
  let pendingDeleteCouponId = null;
  let svcFormMode = 'single';
  let cpnScopeMode = 'all';
  let isSubmittingBooking = false;
  const updatingBookingIds = new Set();

  /* ---------- Helpers ---------- */
  function escapeHTML(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatARS(amount) {
    return `$${Number(amount || 0).toLocaleString('es-AR')}`;
  }

  function formatISOInArgentina(isoTimestamp) {
    if (!isoTimestamp) return '';
    const d = new Date(isoTimestamp);
    if (Number.isNaN(d.getTime())) return String(isoTimestamp).slice(0, 10);
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Argentina/Buenos_Aires',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(d);
      const y = parts.find((p) => p.type === 'year')?.value;
      const m = parts.find((p) => p.type === 'month')?.value;
      const day = parts.find((p) => p.type === 'day')?.value;
      if (y && m && day) return `${y}-${m}-${day}`;
    } catch {
      // Fallback below
    }
    return String(isoTimestamp).slice(0, 10);
  }

  function getAllBookableOptions() {
    const list = [];
    getServicesCatalog().forEach((svc) => {
      if (Array.isArray(svc.variants) && svc.variants.length) {
        svc.variants.forEach((v) => {
          list.push({
            ...v,
            emoji: svc.emoji,
            parentId: svc.id,
          });
        });
      } else {
        list.push({
          ...svc,
          parentId: svc.id,
        });
      }
    });
    return list;
  }

  function getServiceById(id) {
    return getAllBookableOptions().find((s) => s.id === id) || null;
  }

  function getSlotsNeeded(duration) {
    if (!duration || duration <= 0) return 0;
    return Math.max(1, Math.ceil(duration / CONFIG.slotMinutes));
  }

  function isAdminSession() {
    return Boolean(currentUser && currentUser.role === 'admin');
  }

  function isClientSession() {
    return Boolean(currentUser && currentUser.role === 'client');
  }

  function getBookedSlotsForDate(dateKey) {
    const allSlots = getAllSlots();
    const taken = new Set();
    DB.getBusyBookings().forEach((b) => {
      if (b.isMensual || b.date !== dateKey || !b.time) return;
      if (b.status === 'rejected') return; // Los turnos rechazados liberan el horario
      const startIdx = allSlots.indexOf(b.time);
      if (startIdx === -1) return;
      const count = getSlotsNeeded(b.duration || 30);
      for (let i = 0; i < count; i++) {
        if (allSlots[startIdx + i]) {
          taken.add(allSlots[startIdx + i]);
        }
      }
    });
    return taken;
  }

  function isSlotInPast(isoDate, slotStr) {
    const [y, m, d] = String(isoDate || '').split('-').map(Number);
    const [hh, mm] = String(slotStr || '').split(':').map(Number);
    const slotDate = new Date(y, m - 1, d, hh, mm, 0, 0);
    return slotDate.getTime() <= Date.now();
  }

  function canBookAtSlot(dateKey, startIdx, duration, takenSet, adminBlockedSet) {
    const allSlots = getAllSlots();
    const needed = getSlotsNeeded(duration);
    if (startIdx + needed > allSlots.length) return false;
    for (let i = 0; i < needed; i++) {
      const s = allSlots[startIdx + i];
      if (takenSet.has(s) || adminBlockedSet.has(s) || isSlotInPast(dateKey, s)) return false;
    }
    return true;
  }

  function getStatusMeta(status) {
    if (status === 'approved') return { cls: 'approved', label: 'Aceptado' };
    if (status === 'rejected') return { cls: 'rejected', label: 'Rechazado' };
    return { cls: 'pending', label: 'Pendiente' };
  }

  /* =========================================================
     AUTENTICACIÓN, MODAL Y AUTOCOMPLETADO
     ========================================================= */
  function closeMobileNav() {
    const nav = document.getElementById('mainNav');
    const toggle = document.getElementById('navToggle');
    if (nav) nav.classList.remove('open');
    if (toggle) {
      toggle.setAttribute('aria-expanded', 'false');
      toggle.textContent = '☰';
    }
  }

  function renderAuthUI() {
    const navSlot = document.getElementById('navAuthSlot');
    const slot = document.getElementById('bookingAuthSlot');
    const bar = document.getElementById('bookingAutofillBar');
    const msg = document.getElementById('autofillMsg');
    const btnStep2 = document.getElementById('btnOpenAuthStep2');

    if (navSlot) {
      if (currentUser) {
        const shortName = currentUser.firstName || currentUser.email;
        const roleTag = isAdminSession() ? '<span class="auth-role-tag">ADMIN</span>' : '';
        const actionShortcut = isAdminSession()
          ? '<button type="button" class="btn-auth-black btn-auth-sm" id="btnOpenAdminFromNav">📋</button>'
          : isClientSession()
            ? '<button type="button" class="btn-auth-black btn-auth-sm" id="btnMyBookingsNav">📅 Mis turnos</button>'
            : '';
        navSlot.innerHTML = `
          <span class="auth-user-pill nav-user-pill">👤 ${escapeHTML(shortName)} ${roleTag}</span>
          ${actionShortcut}
          <button type="button" class="btn-auth-logout" id="btnLogoutNav">Salir</button>
        `;
        document.getElementById('btnLogoutNav')?.addEventListener('click', () => {
          closeMobileNav();
          handleLogout();
        });
        document.getElementById('btnOpenAdminFromNav')?.addEventListener('click', () => {
          closeMobileNav();
          toggleAdminPanel(true);
        });
        document.getElementById('btnMyBookingsNav')?.addEventListener('click', () => {
          closeMobileNav();
          openClientBookingsModal();
        });
      } else {
        navSlot.innerHTML = `
          <button type="button" class="btn-auth-black btn-auth-nav" id="btnOpenAuthNav">
            <span aria-hidden="true">👤</span> Iniciar sesión
          </button>
        `;
        document.getElementById('btnOpenAuthNav')?.addEventListener('click', () => {
          closeMobileNav();
          openAuthModal('login');
        });
      }
    }

    if (slot) {
      if (currentUser) {
        const fullName = `${currentUser.firstName} ${currentUser.lastName}`.trim();
        const roleTag = isAdminSession() ? '<span class="auth-role-tag">ADMIN</span>' : '';
        const actionShortcut = isAdminSession()
          ? '<button type="button" class="btn-auth-black btn-auth-sm" id="btnOpenAdminFromSlot">📋 Turnos</button>'
          : isClientSession()
            ? '<button type="button" class="btn-auth-black btn-auth-sm" id="btnMyBookingsSlot">📅 Mis turnos</button>'
            : '';
        slot.innerHTML = `
          <span class="auth-user-pill">👤 ${escapeHTML(fullName)} ${roleTag}</span>
          ${actionShortcut}
          <button type="button" class="btn-auth-logout" id="btnLogoutSlot">Salir</button>
        `;
        document.getElementById('btnLogoutSlot')?.addEventListener('click', handleLogout);
        document.getElementById('btnOpenAdminFromSlot')?.addEventListener('click', () => toggleAdminPanel(true));
        document.getElementById('btnMyBookingsSlot')?.addEventListener('click', openClientBookingsModal);
      } else {
        slot.innerHTML = `
          <button type="button" class="btn-auth-black" id="btnOpenAuth">
            <span aria-hidden="true">👤</span> Iniciar sesión
          </button>
        `;
        document.getElementById('btnOpenAuth')?.addEventListener('click', () => openAuthModal('login'));
      }
    }

    if (bar && msg && btnStep2) {
      if (currentUser) {
        const fullName = `${currentUser.firstName} ${currentUser.lastName}`.trim();
        bar.classList.add('logged-in');
        msg.textContent = `✓ Sesión iniciada como ${fullName}. Tus datos se completaron automáticamente.`;
        btnStep2.textContent = 'Cerrar sesión';
      } else {
        bar.classList.remove('logged-in');
        msg.textContent = '¿Tenés cuenta? Iniciá sesión o registrate para completar tus datos automáticamente.';
        btnStep2.textContent = 'Iniciar sesión';
      }
    }

    renderAdminView();
    updateStampsUI();
    applyStoredPrices();
    renderServices();
  }

  function autofillBookingForm() {
    if (!currentUser) return;
    const fNombre = document.getElementById('fNombre');
    const fApellido = document.getElementById('fApellido');
    const fTel = document.getElementById('fTel');
    const fEmail = document.getElementById('fEmail');

    if (fNombre) fNombre.value = currentUser.firstName || '';
    if (fApellido) fApellido.value = currentUser.lastName || '';
    if (fTel) fTel.value = currentUser.phone || '';
    if (fEmail) fEmail.value = currentUser.email || '';

    validateForm(false);
  }

  function clearBookingUserInputs() {
    ['fNombre', 'fApellido', 'fTel', 'fEmail'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.value = '';
        el.classList.remove('invalid');
        delete el.dataset.touched;
      }
    });
    ['errNombre', 'errApellido', 'errTel', 'errEmail'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.textContent = '';
    });
    validateForm(false);
  }

  async function handleLogout() {
    await DB.clearSession();
    currentUser = null;
    bookings = DB.getBookings();
    openAdminAfterLogin = false;
    toggleAdminPanel(false);
    closeClientBookingsModal();
    clearAppliedCouponUI();
    clearBookingUserInputs();
    renderAuthUI();
    showNotif('Sesión cerrada', 'Cerraste tu sesión correctamente.');
  }

  /* ---------- Modal Mis Turnos (exclusivo cliente logueado) ---------- */
  function openClientBookingsModal() {
    if (!isClientSession()) return;
    pendingCancelBookingId = null;
    renderClientBookingsList();
    const modal = document.getElementById('clientBookingsModal');
    if (!modal) return;
    modal.hidden = false;
    document.body.style.overflow = 'hidden';

    // Refrescar estado real desde Supabase por si el barbero aprobó o rechazó algún turno
    DB.syncFromCloud().then(() => {
      currentUser = DB.getSession();
      bookings = DB.getBookings();
      updateStampsUI();
      applyStoredPrices();
      renderServices();
      if (!modal.hidden && isClientSession()) {
        renderClientBookingsList();
      }
    });
  }

  function closeClientBookingsModal() {
    const modal = document.getElementById('clientBookingsModal');
    if (!modal) return;
    modal.hidden = true;
    pendingCancelBookingId = null;
    if (document.getElementById('authModal')?.hidden) {
      document.body.style.overflow = '';
    }
  }

  function buildWhatsAppHelpLink(booking) {
    const detail = booking.isMensual
      ? `${booking.service} (inicio ${booking.dateLabel})`
      : `${booking.service} el ${booking.dateLabel} a las ${booking.time}`;
    const text = `Hola Barber Shast, soy ${booking.name}. Quería consultar por mi turno: ${detail}.`;
    return `https://wa.me/${CONFIG.whatsappNumber}?text=${encodeURIComponent(text)}`;
  }

  function renderClientBookingsList() {
    const container = document.getElementById('clientBookingsList');
    if (!container || !isClientSession()) return;

    const myBookings = DB.getClientBookings(currentUser);
    if (!myBookings.length) {
      container.innerHTML =
        '<div class="client-bookings-empty">Todavía no tenés turnos reservados con tu cuenta.</div>';
      return;
    }

    container.innerHTML = myBookings
      .map((b) => {
        const status = DB.getCancellationStatus(b);
        const dateLine = b.isMensual
          ? `📅 Vigencia: ${escapeHTML(b.dateLabel)} → ${escapeHTML(b.endDateLabel || '')}`
          : `📅 ${escapeHTML(b.dateLabel)} · ⏰ ${escapeHTML(b.time)}`;
        const noteLine = b.note
          ? `<div class="client-booking-meta">📝 ${escapeHTML(b.note)}</div>`
          : '';

        const statusMeta = getStatusMeta(b.status);
        const rejectionReasonHTML =
          b.status === 'rejected' && b.adminNote
            ? `<div class="rejection-reason-note">Motivo del rechazo: ${escapeHTML(b.adminNote)}</div>`
            : '';
        let footerHTML = '';
        if (b.status === 'rejected') {
          footerHTML = `
            <span class="client-booking-notice locked">Turno rechazado</span>
            <a class="client-wa-inline" href="${buildWhatsAppHelpLink(b)}" target="_blank" rel="noopener noreferrer">Reprogramar por WhatsApp</a>
          `;
        } else if (status.isPast) {
          footerHTML = '<span class="client-booking-notice">Turno finalizado</span>';
        } else if (status.canCancel) {
          if (pendingCancelBookingId === b.id) {
            footerHTML = `
              <span class="client-booking-notice locked">¿Confirmar cancelación?</span>
              <div class="client-booking-actions">
                <button type="button" class="btn-cancel-confirm" data-confirm-cancel="${escapeHTML(b.id)}">Sí, cancelar</button>
                <button type="button" class="btn-cancel-keep" data-keep-booking="${escapeHTML(b.id)}">No</button>
              </div>
            `;
          } else {
            const hrs = Math.floor(status.hoursRemaining);
            footerHTML = `
              <span class="client-booking-notice">Faltan ~${hrs} hs (cancelable)</span>
              <div class="client-booking-actions">
                <button type="button" class="btn-cancel-booking" data-request-cancel="${escapeHTML(b.id)}">Cancelar turno</button>
              </div>
            `;
          }
        } else {
          footerHTML = `
            <span class="client-booking-notice locked">No cancelable (menos de ${status.minHours} hs de antelación)</span>
            <a class="client-wa-inline" href="${buildWhatsAppHelpLink(b)}" target="_blank" rel="noopener noreferrer">Avisar por WhatsApp</a>
          `;
        }

        return `
          <div class="client-booking-card">
            <div class="client-booking-top">
              <div>
                <div class="client-booking-service">${escapeHTML(b.service)}</div>
                <span class="status-badge ${statusMeta.cls}">${statusMeta.label}</span>
              </div>
              <div class="client-booking-price">${
                b.loyaltyDiscountPct === 100 && b.price === 0
                  ? 'GRATIS'
                  : `${formatARS(b.price)}${b.isMensual ? ' / mes' : ''}`
              }</div>
            </div>
            ${
              b.loyaltyDiscountPct > 0 || b.couponCode
                ? `<div class="client-booking-meta">${
                    b.discountSource === 'coupon' || b.couponCode
                      ? `🎟️ Cupón ${escapeHTML(b.couponCode)}: ${
                          b.price === 0
                            ? `GRATIS (precio base ${formatARS(b.originalPrice)})`
                            : `-${formatARS(b.couponDiscountAmount || Math.max(0, b.originalPrice - b.price))} (precio base ${formatARS(b.originalPrice)})`
                        }`
                      : b.discountSource === 'winback'
                        ? `✂️ Promo 15 días aplicada: ${b.loyaltyDiscountPct}% OFF (precio base ${formatARS(b.originalPrice)})`
                        : b.loyaltyDiscountPct === 100
                          ? `⭐ Fidelidad aplicada: CORTE GRATIS (precio base ${formatARS(b.originalPrice)})`
                          : `⭐ Fidelidad aplicada: ${b.loyaltyDiscountPct}% OFF (precio base ${formatARS(b.originalPrice)})`
                  }</div>`
                : ''
            }
            <div class="client-booking-meta">${dateLine}</div>
            <div class="client-booking-meta">💰 ${escapeHTML(b.payment)}</div>
            ${noteLine}
            ${rejectionReasonHTML}
            <div class="client-booking-footer">${footerHTML}</div>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('[data-request-cancel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pendingCancelBookingId = btn.dataset.requestCancel;
        renderClientBookingsList();
      });
    });

    container.querySelectorAll('[data-keep-booking]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pendingCancelBookingId = null;
        renderClientBookingsList();
      });
    });

    container.querySelectorAll('[data-confirm-cancel]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        const res = await DB.cancelClientBooking(btn.dataset.confirmCancel, currentUser);
        if (!res.ok) {
          showNotif('No se pudo cancelar', res.error);
          pendingCancelBookingId = null;
          renderClientBookingsList();
          return;
        }
        await DB.syncFromCloud();
        currentUser = DB.getSession();
        bookings = DB.getBookings();
        pendingCancelBookingId = null;
        updateStampsUI();
        applyStoredPrices();
        renderServices();
        renderClientBookingsList();
        renderAdminList();
        if (state.step === 1 && state.date && !state.isMensual) {
          renderTimes(state.dateLabel);
        }
        showNotif('Turno cancelado', 'Tu turno fue cancelado y el horario quedó libre nuevamente.');
      });
    });
  }

  /* ---------- Modal de Autenticación ---------- */
  function clearAuthErrors() {
    document.querySelectorAll('#authModal .auth-error').forEach((el) => {
      el.textContent = '';
    });
    document.querySelectorAll('#authModal input').forEach((inp) => {
      inp.classList.remove('invalid');
    });
    const ok = document.getElementById('okResetMsg');
    if (ok) ok.textContent = '';
  }

  function resetResetView() {
    resetVerified = false;
    const emailEl = document.getElementById('resetEmail');
    const pinEl = document.getElementById('resetPin');
    const pinGroup = document.getElementById('resetPinGroup');
    const stepReq = document.getElementById('resetStepRequest');
    const stepNewPass = document.getElementById('resetStepNewPass');
    const intro = document.getElementById('resetIntroText');
    const submitBtn = document.getElementById('btnResetSubmit');

    if (emailEl) emailEl.value = '';
    if (pinEl) pinEl.value = '';
    if (pinGroup) pinGroup.hidden = true;
    if (stepReq) stepReq.hidden = false;
    if (stepNewPass) stepNewPass.hidden = true;
    if (intro) intro.textContent = 'Ingresá tu email y te enviaremos un enlace para crear una nueva contraseña.';
    document.getElementById('resetNewPass').value = '';
    document.getElementById('resetNewPass2').value = '';
    if (submitBtn) submitBtn.textContent = 'Enviar enlace de recuperación';
  }

  function switchAuthView(viewName) {
    clearAuthErrors();
    const views = {
      login: document.getElementById('authViewLogin'),
      register: document.getElementById('authViewRegister'),
      reset: document.getElementById('authViewReset'),
    };

    Object.entries(views).forEach(([key, form]) => {
      if (form) form.classList.toggle('active', key === viewName);
    });

    const tabs = document.getElementById('authTabs');
    if (tabs) {
      tabs.style.display = viewName === 'reset' ? 'none' : 'grid';
      tabs.querySelectorAll('.auth-tab').forEach((tab) => {
        const active = tab.dataset.authTab === viewName;
        tab.classList.toggle('active', active);
        tab.setAttribute('aria-selected', String(active));
      });
    }

    const title = document.getElementById('authModalTitle');
    if (title) {
      title.textContent =
        viewName === 'register'
          ? 'CREAR CUENTA'
          : viewName === 'reset'
            ? 'RESTABLECER CLAVE'
            : 'INICIAR SESIÓN';
    }

    if (viewName === 'reset') {
      resetResetView();
    }
  }

  function openAuthModal(tab = 'login', options = {}) {
    const modal = document.getElementById('authModal');
    if (!modal) return;
    openAdminAfterLogin = Boolean(options.openAdminOnSuccess);

    // Limpiar formularios
    document.getElementById('authViewLogin').reset();
    document.getElementById('authViewRegister').reset();
    document.getElementById('loginPinGroup').hidden = true;
    resetResetView();

    switchAuthView(tab);

    if (options.prefillEmail) {
      const loginEmail = document.getElementById('loginEmail');
      if (loginEmail) {
        loginEmail.value = options.prefillEmail;
        checkAdminPinVisibility('loginEmail', 'loginPinGroup');
      }
    }

    modal.hidden = false;
    document.body.style.overflow = 'hidden';

    const focusTarget =
      tab === 'register'
        ? document.getElementById('regNombre')
        : tab === 'reset'
          ? document.getElementById('resetEmail')
          : document.getElementById('loginEmail');
    if (focusTarget) focusTarget.focus();
  }

  function closeAuthModal() {
    const modal = document.getElementById('authModal');
    if (!modal) return;
    modal.hidden = true;
    document.body.style.overflow = '';
  }

  /**
   * Muestra el campo PIN automáticamente SOLO cuando el email ingresado
   * corresponde a una cuenta de administrador.
   */
  function checkAdminPinVisibility(emailInputId, pinGroupId) {
    const emailVal = document.getElementById(emailInputId)?.value || '';
    const pinGroup = document.getElementById(pinGroupId);
    if (!pinGroup) return;

    const isAdmin = DB.isAdminEmail(emailVal);
    pinGroup.hidden = !isAdmin;
    if (!isAdmin) {
      const pinInput = pinGroup.querySelector('input');
      if (pinInput) pinInput.value = '';
    }
  }

  function setAuthFieldError(inputId, errorId, message) {
    const inp = document.getElementById(inputId);
    const err = document.getElementById(errorId);
    if (inp) inp.classList.toggle('invalid', Boolean(message));
    if (err) err.textContent = message || '';
  }

  async function handleLoginSubmit(e) {
    e.preventDefault();
    clearAuthErrors();

    const email = document.getElementById('loginEmail').value.trim();
    const password = document.getElementById('loginPassword').value;
    const pin = document.getElementById('loginPin').value;

    if (!DB.Validators.isValidEmail(email)) {
      setAuthFieldError('loginEmail', 'errLoginEmail', 'Ingresá un email válido.');
      return;
    }
    if (!password) {
      setAuthFieldError('loginPassword', 'errLoginPassword', 'Ingresá tu contraseña.');
      return;
    }

    const submitBtn = e.target.querySelector('button[type="submit"]');
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Ingresando...'; }

    const res = await DB.loginUser({ email, password, pin });

    if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Iniciar sesión'; }

    if (!res.ok) {
      if (res.requirePin) {
        const pinGroup = document.getElementById('loginPinGroup');
        pinGroup.hidden = false;
        setAuthFieldError('loginPin', 'errLoginPin', res.error);
        document.getElementById('loginPin').focus();
      } else if (res.field === 'email') {
        setAuthFieldError('loginEmail', 'errLoginEmail', res.error);
      } else if (res.field === 'password') {
        setAuthFieldError('loginPassword', 'errLoginPassword', res.error);
      } else {
        document.getElementById('errLoginGeneral').textContent = res.error;
      }
      return;
    }

    currentUser = res.user;
    bookings = DB.getBookings();
    clearAppliedCouponUI();
    applyStoredPrices();
    renderServices();
    renderCalendar();
    renderLocationHours();
    closeAuthModal();
    renderAuthUI();
    autofillBookingForm();

    const fullName = `${currentUser.firstName} ${currentUser.lastName}`.trim();
    showNotif(
      isAdminSession() ? 'Sesión de Administrador' : '¡Bienvenido!',
      `Iniciaste sesión como ${fullName}. Tus datos ya están listos para reservar.`
    );

    if (openAdminAfterLogin && isAdminSession()) {
      openAdminAfterLogin = false;
      toggleAdminPanel(true);
    }
  }

  async function handleRegisterSubmit(e) {
    e.preventDefault();
    clearAuthErrors();

    const firstName = document.getElementById('regNombre').value.trim();
    const lastName = document.getElementById('regApellido').value.trim();
    const phone = document.getElementById('regTel').value.trim();
    const email = document.getElementById('regEmail').value.trim();
    const password = document.getElementById('regPassword').value;
    const password2 = document.getElementById('regPassword2').value;

    let hasError = false;

    if (!DB.Validators.isValidName(firstName)) {
      setAuthFieldError('regNombre', 'errRegNombre', 'Mínimo 2 letras, sin números.');
      hasError = true;
    }
    if (!DB.Validators.isValidName(lastName)) {
      setAuthFieldError('regApellido', 'errRegApellido', 'Mínimo 2 letras, sin números.');
      hasError = true;
    }
    if (!DB.Validators.isValidPhone(phone)) {
      setAuthFieldError('regTel', 'errRegTel', 'Ingresá un teléfono válido (8 a 15 dígitos).');
      hasError = true;
    }
    if (!DB.Validators.isValidEmail(email)) {
      setAuthFieldError('regEmail', 'errRegEmail', 'Email mal escrito (ej. nombre@dominio.com).');
      hasError = true;
    }
    if (!DB.Validators.isValidPassword(password)) {
      setAuthFieldError('regPassword', 'errRegPassword', 'Mín. 6 caracteres con letra y número.');
      hasError = true;
    }
    if (password !== password2) {
      setAuthFieldError('regPassword2', 'errRegPassword2', 'Las contraseñas no coinciden.');
      hasError = true;
    }

    if (hasError) return;

    const submitBtn = e.target.querySelector('button[type="submit"]');
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Creando cuenta...'; }

    const res = await DB.registerUser({ firstName, lastName, phone, email, password });

    if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Crear cuenta'; }

    if (!res.ok) {
      const map = {
        firstName: ['regNombre', 'errRegNombre'],
        lastName: ['regApellido', 'errRegApellido'],
        phone: ['regTel', 'errRegTel'],
        email: ['regEmail', 'errRegEmail'],
        password: ['regPassword', 'errRegPassword'],
      };
      if (map[res.field]) {
        setAuthFieldError(map[res.field][0], map[res.field][1], res.error);
      } else {
        document.getElementById('errRegGeneral').textContent = res.error;
      }
      return;
    }

    if (res.requiresEmailConfirm) {
      switchAuthView('login');
      document.getElementById('loginEmail').value = email;
      showNotif('Revisá tu email', res.message);
      return;
    }

    currentUser = res.user;
    bookings = DB.getBookings();
    clearAppliedCouponUI();
    closeAuthModal();
    renderAuthUI();
    autofillBookingForm();
    showNotif('¡Cuenta creada!', `Bienvenido ${currentUser.firstName}, tus datos ya se completaron para reservar.`);
  }

  async function handleResetSubmit(e) {
    e.preventDefault();
    clearAuthErrors();

    const submitBtn = document.getElementById('btnResetSubmit');

    if (!resetVerified) {
      const email = document.getElementById('resetEmail').value.trim();
      const pin = document.getElementById('resetPin').value.trim();

      if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Enviando...'; }
      const res = await DB.requestPasswordReset({ email, pin });
      if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Enviar enlace de recuperación'; }

      if (!res.ok) {
        if (res.requirePin) {
          document.getElementById('resetPinGroup').hidden = false;
          setAuthFieldError('resetPin', 'errResetPin', res.error);
          document.getElementById('resetPin').focus();
        } else if (res.field === 'email') {
          setAuthFieldError('resetEmail', 'errResetEmail', res.error);
        } else {
          document.getElementById('errResetGeneral').textContent = res.error;
        }
        return;
      }

      document.getElementById('okResetMsg').textContent = `✓ ${res.message}`;
      return;
    }

    const newPassword = document.getElementById('resetNewPass').value;
    const newPassword2 = document.getElementById('resetNewPass2').value;

    if (!DB.Validators.isValidPassword(newPassword)) {
      setAuthFieldError('resetNewPass', 'errResetNewPass', 'Mín. 6 caracteres con letra y número.');
      return;
    }
    if (newPassword !== newPassword2) {
      setAuthFieldError('resetNewPass2', 'errResetNewPass2', 'Las contraseñas no coinciden.');
      return;
    }

    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Guardando...'; }
    const res = await DB.completePasswordReset(newPassword);
    if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Guardar nueva contraseña'; }

    if (!res.ok) {
      document.getElementById('errResetGeneral').textContent = res.error;
      return;
    }

    currentUser = DB.getSession();
    bookings = DB.getBookings();
    closeAuthModal();
    renderAuthUI();
    autofillBookingForm();
    showNotif('Contraseña actualizada', 'Tu nueva contraseña quedó guardada correctamente.');
  }

  /* =========================================================
     RENDERIZADO DE SERVICIOS (VITRINA + PASO 1)
     ========================================================= */
  function buildServiceCardHTML(svc, isShowcase) {
    const badgeHTML = svc.badge
      ? `<span class="service-badge">${escapeHTML(svc.badge)}</span>`
      : '';
    const descHTML = isShowcase && svc.desc
      ? `<p class="service-desc">${escapeHTML(svc.desc)}</p>`
      : '';
    const includesList = Array.isArray(svc.includes) ? svc.includes.filter(Boolean) : [];
    const includesBlockHTML = includesList.length
      ? `<div class="service-includes">${includesList.map((item) => `<span>${escapeHTML(item)}</span>`).join('')}</div>`
      : '';

    if (Array.isArray(svc.variants) && svc.variants.length) {
      const variantsHTML = svc.variants
        .map(
          (v) => `
            <button type="button" class="variant-option" data-service-id="${escapeHTML(v.id)}" aria-pressed="false">
              <span class="variant-option-label">${escapeHTML(v.label)}</span>
              <span class="variant-option-right">
                <strong class="variant-option-price">${formatARS(v.price)}</strong>
                <span class="variant-option-time">⏱ ${escapeHTML(v.timeLabel)}</span>
              </span>
            </button>
          `
        )
        .join('');

      return `
        <div class="service-card service-card-variants" data-service-group="${escapeHTML(svc.id)}">
          <div class="service-emoji" aria-hidden="true">${escapeHTML(svc.emoji)}</div>
          <div class="service-name">${escapeHTML(svc.name)}</div>
          ${badgeHTML}
          ${descHTML}
          ${includesBlockHTML}
          <div class="service-variants">
            <div class="service-variants-label">${isShowcase ? 'Elegí una opción para reservar:' : 'Elegí una opción:'}</div>
            ${variantsHTML}
          </div>
        </div>
      `;
    }

    const hintHTML = isShowcase
      ? '<div class="service-cta-hint">Elegir y reservar →</div>'
      : '';
    const priceNoteHTML = svc.priceNote
      ? `<span class="service-price-note">${escapeHTML(svc.priceNote)}</span>`
      : '';
    const pricing = DB.computeLoyaltyPricing(svc.id, svc.price, currentUser);
    const priceDisplayHTML =
      pricing.discountPct > 0
        ? `
          <span class="service-price-old">${formatARS(pricing.originalPrice)}</span>
          <span class="service-price${pricing.isFree ? ' service-price-free' : ''}">${
            pricing.isFree ? 'GRATIS' : formatARS(pricing.finalPrice)
          }</span>
          <span class="service-loyalty-tag">${pricing.isFree ? '⭐' : '🏷️'} ${escapeHTML(pricing.benefitLabel)}</span>
        `
        : `
          <span class="service-price">${formatARS(svc.price)}</span>
          ${priceNoteHTML}
        `;

    return `
      <button type="button" class="service-card" data-service-id="${escapeHTML(svc.id)}" aria-pressed="false">
        <div class="service-emoji" aria-hidden="true">${escapeHTML(svc.emoji)}</div>
        <div class="service-name">${escapeHTML(svc.name)}</div>
        ${badgeHTML}
        ${descHTML}
        ${includesBlockHTML}
        <div class="service-meta">
          <span class="service-price-wrap">
            ${priceDisplayHTML}
          </span>
          <span class="service-time">⏱ ${escapeHTML(svc.timeLabel)}</span>
        </div>
        ${hintHTML}
      </button>
    `;
  }

  function syncStateLoyaltyPricing(svc) {
    const auto = DB.computeLoyaltyPricing(svc.id, svc.price, currentUser);
    if (state.appliedCoupon) {
      const cpn = state.appliedCoupon;
      let cAmt = 0;
      let cPct = 0;
      if (cpn.discountType === 'free') {
        cAmt = auto.originalPrice;
        cPct = 100;
      } else if (cpn.discountType === 'percent') {
        cPct = Math.min(100, Math.max(1, Number(cpn.discountValue || cpn.discountPct || 0)));
        cAmt = Math.round(auto.originalPrice * (cPct / 100));
      } else {
        cAmt = Math.min(auto.originalPrice, Math.max(0, Number(cpn.discountValue || cpn.discountAmount || 0)));
        cPct = auto.originalPrice > 0 ? Math.min(100, Math.round((cAmt / auto.originalPrice) * 100)) : 0;
      }

      if (cAmt > auto.discountAmount) {
        state.originalPrice = auto.originalPrice;
        state.price = Math.max(0, auto.originalPrice - cAmt);
        state.loyaltyDiscountPct = cPct;
        state.discountSource = 'coupon';
        state.loyaltyBenefitLabel = `Cupón ${cpn.code} (${cpn.label})`;
        state.couponCode = cpn.code;
        state.couponDiscountAmount = cAmt;
        return;
      }
    }

    state.originalPrice = auto.originalPrice;
    state.price = auto.finalPrice;
    state.loyaltyDiscountPct = auto.discountPct;
    state.discountSource = auto.discountSource || '';
    state.loyaltyBenefitLabel = auto.benefitLabel;
    state.couponCode = '';
    state.couponDiscountAmount = 0;
  }

  function applyStoredPrices() {
    const overrides = DB.getServicePrices();
    getServicesCatalog().forEach((svc) => {
      if (Array.isArray(svc.variants) && svc.variants.length) {
        svc.variants.forEach((v) => {
          const custom = overrides[v.id];
          v.price = Number.isFinite(custom) && custom > 0 ? custom : v.basePrice;
        });
      } else {
        const custom = overrides[svc.id];
        svc.price = Number.isFinite(custom) && custom > 0 ? custom : svc.basePrice;
      }
    });
    if (state.serviceId) {
      const currentSvc = getServiceById(state.serviceId);
      if (currentSvc) {
        state.service = currentSvc.name;
        syncStateLoyaltyPricing(currentSvc);
        state.duration = currentSvc.duration;
        state.isMensual = Boolean(currentSvc.isMensual);
        if (state.step === 3) syncPaymentStepUI();
      } else {
        state.serviceId = null;
        state.service = null;
        state.originalPrice = 0;
        state.price = 0;
        state.loyaltyDiscountPct = 0;
        state.discountSource = '';
        state.loyaltyBenefitLabel = '';
        state.couponCode = '';
        state.couponDiscountAmount = 0;
        state.appliedCoupon = null;
        state.duration = 0;
        state.isMensual = false;
        const btn0 = document.getElementById('btn0');
        if (btn0) btn0.disabled = true;
      }
    }
  }

  function syncBookingSelectionUI() {
    const selectedOpt = state.serviceId ? getServiceById(state.serviceId) : null;
    document.querySelectorAll('#bookingServices .service-card').forEach((card) => {
      const isDirect = Boolean(card.dataset.serviceId && card.dataset.serviceId === state.serviceId);
      const isGroup = Boolean(
        selectedOpt && card.dataset.serviceGroup && card.dataset.serviceGroup === selectedOpt.parentId
      );
      const active = isDirect || isGroup;
      card.classList.toggle('selected', active);
      if (card.dataset.serviceId) {
        card.setAttribute('aria-pressed', String(active));
      }
    });
    document.querySelectorAll('#bookingServices .variant-option').forEach((btn) => {
      const active = btn.dataset.serviceId === state.serviceId;
      btn.classList.toggle('selected', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  function renderServices() {
    const showcase = document.getElementById('servicesShowcase');
    const bookingGrid = document.getElementById('bookingServices');
    const servicesList = getServicesCatalog();

    if (showcase) {
      showcase.innerHTML = servicesList.map((s) => buildServiceCardHTML(s, true)).join('');
      showcase.querySelectorAll('[data-service-id]').forEach((el) => {
        el.addEventListener('click', () => {
          selectServiceById(el.dataset.serviceId);
          goStep(1);
        });
      });
    }

    if (bookingGrid) {
      bookingGrid.innerHTML = servicesList.map((s) => buildServiceCardHTML(s, false)).join('');
      bookingGrid.querySelectorAll('[data-service-id]').forEach((el) => {
        el.addEventListener('click', () => {
          selectServiceById(el.dataset.serviceId);
        });
      });
      syncBookingSelectionUI();
    }
  }

  function selectServiceById(id) {
    const svc = getServiceById(id);
    if (!svc) return;

    const changedService = state.serviceId !== svc.id;
    if (changedService) {
      clearAppliedCouponUI();
    }
    state.serviceId = svc.id;
    state.service = svc.name;
    syncStateLoyaltyPricing(svc);
    state.duration = svc.duration;
    state.isMensual = Boolean(svc.isMensual);

    if (changedService) {
      state.time = null;
      state.endDateLabel = null;
      clearMensualBanner();
      document.getElementById('timeSection').style.display = 'none';
      document.getElementById('btn1').disabled = true;
    }

    const notaEl = document.getElementById('fNota');
    if (notaEl) {
      notaEl.placeholder =
        svc.id === 'domicilio'
          ? 'Indicá tu dirección exacta, entre calles y timbre para el servicio a domicilio...'
          : '¿Alguna aclaración o pedido especial?';
    }

    syncBookingSelectionUI();
    document.getElementById('btn0').disabled = false;
  }

  /* =========================================================
     CALENDARIO Y HORARIOS
     ========================================================= */
  function clearMensualBanner() {
    const existing = document.getElementById('endDateBanner');
    if (existing) existing.remove();
  }

  function hasAnyAvailableSlotOnDate(isoDate) {
    const allSlots = getAllSlots();
    const taken = getBookedSlotsForDate(isoDate);
    const adminBlocked = new Set(DB.getBlockedSlotsForDate(isoDate));
    const dur = state.duration || 30;
    return allSlots.some((_, idx) => canBookAtSlot(isoDate, idx, dur, taken, adminBlocked));
  }

  function renderCalendar() {
    const y = calDate.getFullYear();
    const m = calDate.getMonth();
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    document.getElementById('calMonth').textContent = `${MONTHS[m]} ${y}`;

    const prevBtn = document.getElementById('calPrev');
    if (prevBtn) {
      const isCurrentOrPastMonth =
        y < today.getFullYear() || (y === today.getFullYear() && m <= today.getMonth());
      prevBtn.disabled = isCurrentOrPastMonth;
    }

    const grid = document.getElementById('calGrid');
    const firstDay = new Date(y, m, 1).getDay();
    const totalDays = new Date(y, m + 1, 0).getDate();

    const fragments = [];
    DAYS.forEach((dayName) => {
      fragments.push(`<div class="cal-day-label">${dayName}</div>`);
    });

    for (let i = 0; i < firstDay; i++) {
      fragments.push('<div class="cal-day empty" aria-hidden="true"></div>');
    }

    for (let d = 1; d <= totalDays; d++) {
      const dt = new Date(y, m, d);
      const isPast = dt < today;
      const key = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const closure = DB.getDateClosureReason(key);
      const isClosed = !isPast && closure.closed;
      const isToday = dt.getTime() === today.getTime();
      const isTodayFull = isToday && !isClosed && !state.isMensual && !hasAnyAvailableSlotOnDate(key);
      const isDisabled = isPast || isClosed || isTodayFull;
      const isSelected = !isDisabled && state.date === key;
      const label = `${d} de ${MONTHS[m]}`;

      const classes = ['cal-day'];
      if (isPast || isTodayFull) classes.push('past');
      else if (isClosed) classes.push('closed');
      else if (isSelected) classes.push('selected');
      else if (isToday) classes.push('today');

      const titleAttr = isClosed
        ? ` title="${escapeHTML(closure.reason)}"`
        : isTodayFull
          ? ' title="Sin horarios disponibles para hoy"'
          : '';
      fragments.push(
        `<button type="button" class="${classes.join(' ')}" data-date-key="${key}" data-date-label="${escapeHTML(label)}"${titleAttr} ${isDisabled ? 'disabled' : ''}>${d}</button>`
      );
    }

    grid.innerHTML = fragments.join('');

    // Si el admin cerró la fecha que el cliente tenía seleccionada, resetear selección
    if (state.date && DB.getDateClosureReason(state.date).closed) {
      state.date = null;
      state.dateLabel = '';
      state.time = null;
      document.getElementById('timeSection').style.display = 'none';
      clearMensualBanner();
      document.getElementById('btn1').disabled = true;
    }

    grid.querySelectorAll('.cal-day[data-date-key]:not(:disabled)').forEach((btn) => {
      btn.addEventListener('click', () => {
        pickDate(btn.dataset.dateKey, btn.dataset.dateLabel);
      });
    });
  }

  function pickDate(key, label) {
    state.date = key;
    state.dateLabel = label;
    state.time = null;
    document.getElementById('btn1').disabled = true;
    renderCalendar();

    if (state.isMensual) {
      const [y, m, d] = key.split('-').map(Number);
      const startD = new Date(y, m - 1, d);
      const endD = new Date(startD);
      endD.setDate(endD.getDate() + 30);

      const endLabel = `${endD.getDate()} de ${MONTHS[endD.getMonth()]} de ${endD.getFullYear()}`;
      state.endDateLabel = endLabel;
      state.time = '—';

      clearMensualBanner();
      const banner = document.createElement('div');
      banner.id = 'endDateBanner';
      banner.className = 'mensual-banner';
      banner.innerHTML = `
        <span class="mensual-banner-icon" aria-hidden="true">📅</span>
        <div>
          <div class="mensual-banner-kicker">Tu membresía mensual</div>
          <div class="mensual-banner-dates">Inicio: <span>${escapeHTML(label)}</span> → Fin: <span>${escapeHTML(endLabel)}</span></div>
          <div class="mensual-banner-sub">30 días de cortes, cejas y barba ilimitados 🔥</div>
        </div>
      `;
      document.getElementById('timeSection').after(banner);
      document.getElementById('timeSection').style.display = 'none';
      document.getElementById('btn1').disabled = false;
      return;
    }

    clearMensualBanner();
    state.endDateLabel = null;
    renderTimes(label);
  }

  function renderTimes(label) {
    const timeSection = document.getElementById('timeSection');
    const timeLabel = document.getElementById('timeLabel');
    const grid = document.getElementById('timesGrid');

    timeSection.style.display = 'block';
    timeLabel.textContent = `Horarios disponibles — ${label} (${state.duration} min)`;

    const allSlots = getAllSlots();
    const taken = getBookedSlotsForDate(state.date);
    const adminBlocked = new Set(DB.getBlockedSlotsForDate(state.date));
    let availableCount = 0;
    let selectedStillAvailable = false;

    const html = allSlots.map((slot, idx) => {
      const isPast = isSlotInPast(state.date, slot);
      const isBlockedByAdmin = adminBlocked.has(slot);
      const isTaken = taken.has(slot);
      const fits =
        !isPast &&
        !isBlockedByAdmin &&
        !isTaken &&
        canBookAtSlot(state.date, idx, state.duration, taken, adminBlocked);

      if (fits) {
        availableCount++;
        const isSel = state.time === slot;
        if (isSel) selectedStillAvailable = true;
        const selClass = isSel ? ' selected' : '';
        return `<button type="button" class="time-slot${selClass}" data-time="${slot}">${slot}</button>`;
      }

      const reason = isPast ? 'Pasado' : isBlockedByAdmin ? 'Cerrado' : isTaken ? 'Reservado' : 'No disp.';
      return `<button type="button" class="time-slot booked" disabled>${slot}<br><span>${reason}</span></button>`;
    }).join('');

    if (state.time && !selectedStillAvailable) {
      state.time = null;
      document.getElementById('btn1').disabled = true;
    }

    if (availableCount === 0) {
      grid.innerHTML =
        '<div class="time-empty">No quedan horarios disponibles para este día. Probá eligiendo otra fecha.</div>';
      return;
    }

    grid.innerHTML = html;
    grid.querySelectorAll('.time-slot[data-time]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pickTime(btn.dataset.time, btn);
      });
    });
  }

  function pickTime(timeStr, targetBtn) {
    state.time = timeStr;
    document.querySelectorAll('.time-slot').forEach((el) => el.classList.remove('selected'));
    if (targetBtn) targetBtn.classList.add('selected');
    document.getElementById('btn1').disabled = false;
  }

  function changeMonth(dir) {
    const next = new Date(calDate.getFullYear(), calDate.getMonth() + dir, 1);
    const now = new Date();
    const minMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    if (next < minMonth) return;

    calDate = next;
    state.date = null;
    state.dateLabel = '';
    state.time = null;
    state.endDateLabel = null;
    clearMensualBanner();
    document.getElementById('timeSection').style.display = 'none';
    document.getElementById('btn1').disabled = true;
    renderCalendar();
  }

  /* =========================================================
     FORMULARIO DE RESERVA Y VALIDACIÓN
     ========================================================= */
  function validateForm(showErrors) {
    const fNombre = document.getElementById('fNombre');
    const fApellido = document.getElementById('fApellido');
    const fTel = document.getElementById('fTel');
    const fEmail = document.getElementById('fEmail');
    const fNota = document.getElementById('fNota');

    const nombre = fNombre.value.trim();
    const apellido = fApellido.value.trim();
    const tel = fTel.value.trim();
    const email = fEmail.value.trim();
    const nota = fNota.value.trim();

    const checks = [
      { input: fNombre, errId: 'errNombre', ok: DB.Validators.isValidName(nombre), msg: 'Ingresá tu nombre (mín. 2 letras, sin números).' },
      { input: fApellido, errId: 'errApellido', ok: DB.Validators.isValidName(apellido), msg: 'Ingresá tu apellido (mín. 2 letras, sin números).' },
      { input: fTel, errId: 'errTel', ok: DB.Validators.isValidPhone(tel), msg: 'Ingresá un teléfono válido (8 a 15 números).' },
      { input: fEmail, errId: 'errEmail', ok: DB.Validators.isValidEmail(email), msg: 'Ingresá un email válido (ej. tu@email.com).' },
    ];

    let allValid = true;
    checks.forEach(({ input, errId, ok, msg }) => {
      if (!ok) allValid = false;
      const shouldShow = showErrors || input.dataset.touched === 'true';
      const errEl = document.getElementById(errId);
      if (shouldShow && !ok) {
        input.classList.add('invalid');
        if (errEl) errEl.textContent = msg;
      } else {
        input.classList.remove('invalid');
        if (errEl) errEl.textContent = '';
      }
    });

    state.firstName = nombre;
    state.lastName = apellido;
    state.name = `${nombre} ${apellido}`.trim();
    state.phone = tel;
    state.email = DB.normalizeEmail(email);
    state.note = nota;

    document.getElementById('btn2').disabled = !allValid;
    return allValid;
  }

  /* =========================================================
     PAGO, RESUMEN Y CONFIRMACIÓN
     ========================================================= */
  function selectPayment(method, targetCard) {
    document.querySelectorAll('.pay-card').forEach((card) => {
      const isSelected = card === targetCard;
      card.classList.toggle('selected', isSelected);
      card.setAttribute('aria-pressed', String(isSelected));
    });
    state.payment = method;
    renderSummary();
    document.getElementById('btn3').disabled = false;
  }

  function renderSummary() {
    const rows = [
      { k: 'Servicio', v: state.service || '—' },
      { k: state.isMensual ? 'Fecha de inicio' : 'Fecha', v: state.dateLabel || '—' },
    ];

    if (state.isMensual && state.endDateLabel) {
      rows.push({ k: 'Fecha de fin', v: state.endDateLabel });
    } else {
      rows.push({ k: 'Horario', v: state.time || '—' });
    }

    rows.push({ k: 'Duración', v: state.isMensual ? '30 días ilimitados' : `${state.duration} min` });
    rows.push({ k: 'Cliente', v: state.name || '—' });
    if (state.note) {
      rows.push({ k: 'Comentarios', v: state.note });
    }
    rows.push({ k: 'Medio de pago', v: state.payment || '—' });

    if (state.loyaltyDiscountPct > 0 || state.couponDiscountAmount > 0) {
      const saved =
        state.discountSource === 'coupon'
          ? state.couponDiscountAmount
          : Math.max(0, state.originalPrice - state.price);
      const discLabel =
        state.discountSource === 'coupon'
          ? `Cupón ${state.couponCode}`
          : state.discountSource === 'winback'
            ? `Promo 15 días (${state.loyaltyBenefitLabel || `${state.loyaltyDiscountPct}% OFF`})`
            : `Fidelidad (${state.loyaltyBenefitLabel || `${state.loyaltyDiscountPct}% OFF`})`;
      rows.push({ k: 'Precio base', v: formatARS(state.originalPrice) });
      rows.push({
        k: discLabel,
        v: `-${formatARS(saved)}`,
        cls: 'summary-val-discount',
      });
    }

    const isFreeFinal = state.price === 0 && (state.loyaltyDiscountPct === 100 || state.discountSource === 'coupon');
    const totalText = isFreeFinal
      ? 'GRATIS ($0)'
      : `${formatARS(state.price)}${state.isMensual ? ' / mes' : ''}`;
    rows.push({
      k: 'Total',
      v: totalText,
      cls: isFreeFinal ? 'summary-val-discount' : '',
    });

    const box = document.getElementById('summaryBox');
    box.innerHTML = rows
      .map(
        ({ k, v, cls }) =>
          `<div class="summary-row"><span class="summary-key">${escapeHTML(k)}</span><span class="summary-val${cls ? ` ${cls}` : ''}">${escapeHTML(v)}</span></div>`
      )
      .join('');
  }

  function setCouponFeedback(text, kind = '') {
    const fb = document.getElementById('couponFeedback');
    if (!fb) return;
    fb.textContent = text || '';
    fb.className = `coupon-feedback${kind ? ` ${kind}` : ''}`;
  }

  async function handleApplyCoupon() {
    const inp = document.getElementById('couponCodeInput');
    const btn = document.getElementById('btnApplyCoupon');
    if (!inp || !btn) return;
    const code = inp.value.trim().toUpperCase();
    inp.value = code;
    if (!code) {
      setCouponFeedback('Ingresá un código de cupón.', 'err');
      return;
    }
    const currentSvc = state.serviceId ? getServiceById(state.serviceId) : null;
    if (!currentSvc) {
      setCouponFeedback('Primero elegí un servicio.', 'err');
      return;
    }

    btn.disabled = true;
    btn.textContent = 'Validando...';
    const res = await DB.validateCoupon({
      code,
      serviceId: currentSvc.id,
      price: currentSvc.price,
      email: state.email,
      phone: state.phone,
    });
    btn.disabled = false;
    btn.textContent = 'Aplicar';

    if (!res.ok) {
      setCouponFeedback(res.error, 'err');
      return;
    }

    const cpn = res.coupon;
    const auto = DB.computeLoyaltyPricing(currentSvc.id, currentSvc.price, currentUser);

    // No acumulable: si el descuento automático ya es mayor o igual, conservar el mayor sin gastar el cupón
    if (auto.discountAmount > 0 && cpn.discountAmount <= auto.discountAmount) {
      state.appliedCoupon = null;
      syncPaymentStepUI();
      setCouponFeedback(
        `ℹ️ Tu beneficio actual (${auto.benefitLabel}, -${formatARS(auto.discountAmount)}) te conviene más que el cupón ${cpn.code} (-${formatARS(cpn.discountAmount)}). Mantenemos el mayor descuento (no son acumulables).`,
        'info'
      );
      return;
    }

    state.appliedCoupon = cpn;
    syncPaymentStepUI();
    setCouponFeedback(
      auto.discountAmount > 0
        ? `✓ Cupón ${cpn.code} aplicado (-${formatARS(cpn.discountAmount)}). Reemplaza tu descuento anterior (no acumulable; no suma sello de fidelidad).`
        : `✓ Cupón ${cpn.code} aplicado (${cpn.label}, -${formatARS(cpn.discountAmount)}). Los turnos con cupón no suman sello de fidelidad.`,
      'ok'
    );
  }

  function clearAppliedCouponUI(noticeMessage = '') {
    const hadCoupon = Boolean(state.appliedCoupon || state.couponCode);
    state.appliedCoupon = null;
    state.couponCode = '';
    state.couponDiscountAmount = 0;
    const inp = document.getElementById('couponCodeInput');
    if (inp && !noticeMessage) inp.value = '';
    const remBtn = document.getElementById('btnRemoveCoupon');
    if (remBtn) remBtn.hidden = true;
    setCouponFeedback(
      hadCoupon && noticeMessage ? noticeMessage : '',
      hadCoupon && noticeMessage ? 'info' : ''
    );
    if (state.serviceId) {
      const currentSvc = getServiceById(state.serviceId);
      if (currentSvc) syncStateLoyaltyPricing(currentSvc);
    }
    if (state.step === 3) {
      syncPaymentStepUI();
    }
  }

  function handleRemoveCoupon() {
    clearAppliedCouponUI();
    if (state.step !== 3) syncPaymentStepUI();
  }

  function syncPaymentStepUI() {
    const currentSvc = state.serviceId ? getServiceById(state.serviceId) : null;
    if (currentSvc) syncStateLoyaltyPricing(currentSvc);

    const freeBanner = document.getElementById('loyaltyFreeBanner');
    const payLead = document.getElementById('payLeadText');
    const payOptions = document.getElementById('payOptionsWrap');
    const btn3 = document.getElementById('btn3');
    const removeCpnBtn = document.getElementById('btnRemoveCoupon');
    if (removeCpnBtn) removeCpnBtn.hidden = !state.appliedCoupon;

    const isFreeCoupon = state.discountSource === 'coupon' && state.price === 0;
    const isFreeLoyalty = state.discountSource === 'loyalty' && state.loyaltyDiscountPct === 100 && state.price === 0;
    const isFreeCut = isFreeCoupon || isFreeLoyalty;

    if (isFreeCut) {
      if (freeBanner) {
        freeBanner.textContent = isFreeCoupon
          ? `🎁 ¡Cupón ${state.couponCode} aplicado! Este servicio es 100% GRATIS.`
          : '⭐ ¡Tu 6º sello está listo! Este turno es 100% GRATIS por tu Tarjeta de Fidelidad.';
        freeBanner.hidden = false;
      }
      if (payLead) payLead.hidden = true;
      if (payOptions) payOptions.style.display = 'none';
      state.payment = isFreeCoupon ? `Cupón regalo (${state.couponCode})` : 'Corte gratis (Fidelidad)';
      if (btn3) {
        btn3.textContent = 'Confirmar turno gratis →';
        btn3.disabled = false;
      }
    } else {
      if (freeBanner) freeBanner.hidden = true;
      if (payLead) payLead.hidden = false;
      if (payOptions) payOptions.style.display = '';
      if (
        state.payment === 'Corte gratis (Fidelidad)' ||
        String(state.payment || '').startsWith('Cupón regalo (')
      ) {
        state.payment = null;
        document.querySelectorAll('.pay-card').forEach((c) => {
          c.classList.remove('selected');
          c.setAttribute('aria-pressed', 'false');
        });
      }
      if (btn3) {
        btn3.textContent = 'Confirmar turno →';
        btn3.disabled = !state.payment;
      }
    }

    renderSummary();
  }

  function updateStepIndicators(stepIndex) {
    document.querySelectorAll('.step-item').forEach((el, i) => {
      el.classList.remove('active', 'done');
      if (i < stepIndex) el.classList.add('done');
      else if (i === stepIndex) el.classList.add('active');
    });

    const mobileStep = document.getElementById('stepsMobileCount');
    const mobileTitle = document.getElementById('stepsMobileTitle');
    if (mobileStep) mobileStep.textContent = `Paso ${stepIndex + 1} de ${STEP_NAMES.length}`;
    if (mobileTitle) mobileTitle.textContent = STEP_NAMES[stepIndex] || '';
  }

  function verifySelectedSlotStillAvailable() {
    if (!state.date) return false;
    if (DB.getDateClosureReason(state.date).closed) return false;
    if (state.isMensual) return true;
    if (!state.time) return false;

    bookings = DB.getBookings();
    const allSlots = getAllSlots();
    const idx = allSlots.indexOf(state.time);
    if (idx === -1) return false;
    const taken = getBookedSlotsForDate(state.date);
    const adminBlocked = new Set(DB.getBlockedSlotsForDate(state.date));
    return canBookAtSlot(state.date, idx, state.duration, taken, adminBlocked);
  }

  function goStep(nextStep) {
    if (nextStep === 3 && !validateForm(true)) return;
    if (nextStep === 4) {
      submitAndConfirmBooking();
      return;
    }

    const currentPanel = document.getElementById(`p${state.step}`);
    if (currentPanel) currentPanel.classList.remove('active');

    state.step = nextStep;
    const nextPanel = document.getElementById(`p${nextStep}`);
    if (nextPanel) nextPanel.classList.add('active');

    updateStepIndicators(nextStep);

    if (nextStep === 1) {
      renderCalendar();
      if (state.date) {
        if (state.isMensual) {
          pickDate(state.date, state.dateLabel);
        } else {
          renderTimes(state.dateLabel);
        }
      }
      // Refrescar horarios ocupados desde la nube para mostrar disponibilidad real
      DB.syncBusySlots().then(() => {
        if (state.step === 1) {
          renderCalendar();
          if (state.date && !state.isMensual && !DB.getDateClosureReason(state.date).closed) {
            renderTimes(state.dateLabel);
          }
        }
      });
    }
    if (nextStep === 2) {
      autofillBookingForm();
    }
    if (nextStep === 3) syncPaymentStepUI();

    document.getElementById('reservar').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function formatBookingPriceSummary(booking) {
    const finalPrice = Number(booking.price || 0);
    const originalPrice = Number(booking.originalPrice || finalPrice);
    const loyaltyPct = Number(booking.loyaltyDiscountPct || 0);
    const couponCode = String(booking.couponCode || '').trim();
    const discountSource = String(booking.discountSource || '').trim();

    if (discountSource === 'coupon' || couponCode) {
      return finalPrice === 0
        ? `GRATIS — Cupón ${couponCode} (era ${formatARS(originalPrice)})`
        : `${formatARS(finalPrice)} — Cupón ${couponCode} (era ${formatARS(originalPrice)})`;
    }
    if (loyaltyPct === 100 && finalPrice === 0) {
      return `GRATIS — Fidelidad (era ${formatARS(originalPrice)})`;
    }
    if (loyaltyPct > 0 && originalPrice > finalPrice) {
      const label = discountSource === 'winback' ? `${loyaltyPct}% OFF Promo 15 días` : `${loyaltyPct}% OFF Fidelidad`;
      return `${formatARS(finalPrice)} — ${label} (era ${formatARS(originalPrice)})`;
    }
    return `${formatARS(finalPrice)}${booking.isMensual ? ' / mes' : ''}`;
  }

  function buildWhatsAppLink(booking) {
    const lines = [
      '¡Hola Barber Shast! Acabo de reservar un turno desde la web:',
      `• Cliente: ${booking.name}`,
      `• Servicio: ${booking.service} (${formatBookingPriceSummary(booking)})`,
      booking.isMensual
        ? `• Vigencia: ${booking.dateLabel} al ${booking.endDateLabel || ''}`
        : `• Fecha y hora: ${booking.dateLabel} a las ${booking.time}`,
      `• Pago: ${booking.payment}`,
    ];
    if (booking.note) lines.push(`• Aclaración: ${booking.note}`);
    return `https://wa.me/${CONFIG.whatsappNumber}?text=${encodeURIComponent(lines.join('\n'))}`;
  }

  function buildGoogleCalendarLink(booking) {
    const iso = String(booking.date || '').trim();
    const parts = iso.split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) {
      return 'https://calendar.google.com/calendar/render?action=TEMPLATE';
    }
    const [y, m, d] = parts;
    const pad = (n) => String(n).padStart(2, '0');
    const ymd = `${y}${pad(m)}${pad(d)}`;

    let datesParam = '';
    if (booking.isMensual || !booking.time || !String(booking.time).includes(':')) {
      const nextDay = new Date(Date.UTC(y, m - 1, d + 1));
      const endYmd = `${nextDay.getUTCFullYear()}${pad(nextDay.getUTCMonth() + 1)}${pad(nextDay.getUTCDate())}`;
      datesParam = `${ymd}/${endYmd}`;
    } else {
      const [hh, mm] = String(booking.time).split(':').map(Number);
      const dur = Math.max(30, Number(booking.duration || 30));
      const endDt = new Date(Date.UTC(y, m - 1, d, hh, mm + dur, 0));
      const startStr = `${ymd}T${pad(hh)}${pad(mm)}00`;
      const endStr = `${endDt.getUTCFullYear()}${pad(endDt.getUTCMonth() + 1)}${pad(endDt.getUTCDate())}T${pad(endDt.getUTCHours())}${pad(endDt.getUTCMinutes())}00`;
      datesParam = `${startStr}/${endStr}`;
    }

    const params = new URLSearchParams({
      action: 'TEMPLATE',
      text: `Barber Shast — ${booking.service || 'Turno'}`,
      dates: datesParam,
      ctz: 'America/Argentina/Buenos_Aires',
      location: 'Tu Dirección 123, Tu Ciudad',
      details: `Turno en Barber Shast (${booking.service || ''}, ${formatBookingPriceSummary(booking)}). Pago: ${booking.payment || '—'}.`,
    });
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
  }

  function buildAdminReviewUrl(bookingId) {
    const base = window.location.href.split('?')[0].split('#')[0];
    return `${base}?adminReview=${encodeURIComponent(bookingId)}`;
  }

  async function submitAndConfirmBooking() {
    if (isSubmittingBooking) return;
    isSubmittingBooking = true;

    const btn3 = document.getElementById('btn3');
    const prevBtnText = btn3 ? btn3.textContent : 'Confirmar turno →';
    if (btn3) {
      btn3.disabled = true;
      btn3.textContent = 'Guardando turno...';
    }

    try {
      // Refrescar franjas ocupadas en vivo para evitar reservas simultáneas del mismo horario
      await DB.syncBusySlots();
      if (!verifySelectedSlotStillAvailable()) {
        showNotif('Horario no disponible', 'La fecha u horario elegido acaba de ocuparse. Elegí otro.');
        state.time = null;
        document.getElementById('btn1').disabled = true;
        goStep(1);
        return;
      }

      const currentSvc = state.serviceId ? getServiceById(state.serviceId) : null;
      if (currentSvc) syncStateLoyaltyPricing(currentSvc);

      const createRes = await DB.createBooking({
        userId: currentUser ? currentUser.id : null,
        serviceId: state.serviceId,
        service: state.service,
        originalPrice: state.originalPrice || state.price,
        price: state.price,
        loyaltyDiscountPct: state.loyaltyDiscountPct || 0,
        discountSource: state.discountSource || '',
        couponCode: state.couponCode || '',
        couponDiscountAmount: state.couponDiscountAmount || 0,
        duration: state.duration,
        isMensual: state.isMensual,
        date: state.date,
        dateLabel: state.dateLabel,
        endDateLabel: state.endDateLabel,
        time: state.time,
        name: state.name,
        phone: state.phone,
        email: state.email,
        note: state.note,
        payment: state.payment,
      });

      if (!createRes.ok) {
        showNotif('Error al guardar turno', createRes.error);
        return;
      }

      // Recién ahora avanzar visualmente al Paso 5 (Confirmación)
      const currentPanel = document.getElementById(`p${state.step}`);
      if (currentPanel) currentPanel.classList.remove('active');
      state.step = 4;
      const confirmPanel = document.getElementById('p4');
      if (confirmPanel) confirmPanel.classList.add('active');
      updateStepIndicators(4);

      const newBooking = createRes.booking;
      const dayOfWeek = newBooking.dayOfWeek;
      bookings = DB.getBookings();
      renderAdminView();
      updateStampsUI();
      renderServices();

      const confirmMsg = document.getElementById('confirmMsg');
      const priceConfirmText =
        newBooking.discountSource === 'coupon' || newBooking.couponCode
          ? newBooking.price === 0
            ? `GRATIS con cupón ${newBooking.couponCode} 🎁`
            : `${formatARS(newBooking.price)} (con cupón ${newBooking.couponCode})`
          : newBooking.loyaltyDiscountPct === 100 && newBooking.price === 0
            ? 'GRATIS por Tarjeta de Fidelidad ⭐'
            : newBooking.loyaltyDiscountPct > 0
              ? `${formatARS(newBooking.price)} (con ${newBooking.loyaltyDiscountPct}% OFF ${
                  newBooking.discountSource === 'winback' ? 'Promo 15 días' : 'Fidelidad'
                })`
              : formatARS(newBooking.price);
      if (newBooking.isMensual) {
        confirmMsg.textContent =
          `${newBooking.name}, recibimos tu solicitud de membresía mensual del ${dayOfWeek} ${newBooking.dateLabel} al ${newBooking.endDateLabel || ''}. ` +
          `Queda pendiente de confirmación del barbero. ` +
          (newBooking.payment === 'Mercado Pago'
            ? 'Podés coordinar o completar el pago por Mercado Pago.'
            : '¡Te avisamos en breve!');
      } else {
        confirmMsg.textContent =
          `${newBooking.name}, recibimos tu solicitud para el ${dayOfWeek} ${newBooking.dateLabel} a las ${newBooking.time} ` +
          `(${newBooking.service} — ${priceConfirmText}). Queda pendiente de aprobación del barbero según disponibilidad.`;
      }

      const mpBtnWrap = document.getElementById('mpBtn');
      if (mpBtnWrap) {
        const isMP = newBooking.payment === 'Mercado Pago';
        mpBtnWrap.style.display = isMP ? 'flex' : 'none';
        if (isMP) renderMercadoPagoConfirm();
      }

      const waLink = document.getElementById('waConfirmLink');
      if (waLink) {
        waLink.href = buildWhatsAppLink(newBooking);
      }

      const gcalLink = document.getElementById('gcalConfirmLink');
      if (gcalLink) {
        gcalLink.href = buildGoogleCalendarLink(newBooking);
      }

      // Enviar notificación al admin (con link de aprobación) y al cliente (turno pendiente)
      const emailNoteEl = document.getElementById('confirmEmailNote');
      const reviewUrl = buildAdminReviewUrl(newBooking.id);
      if (emailNoteEl) {
        emailNoteEl.textContent = `Enviando avisos por correo a ${DB.getAdminEmail()} y a ${newBooking.email}...`;
      }

      Promise.all([
        DB.sendAdminBookingEmail(newBooking, reviewUrl),
        DB.sendClientBookingEmail(newBooking, 'pending'),
      ]).then(([adminRes, clientRes]) => {
        if (emailNoteEl) {
          if (adminRes.ok && clientRes.ok) {
            emailNoteEl.textContent = `✓ Enviamos un mail a ${newBooking.email} (estado pendiente) y avisamos al barbero para confirmar tu turno.`;
          } else if (adminRes.ok) {
            emailNoteEl.textContent = `✓ Avisamos al barbero (${DB.getAdminEmail()}) y registramos el mail de turno pendiente para ${newBooking.email}.`;
          } else {
            emailNoteEl.textContent = `✓ Solicitud registrada como pendiente para ${newBooking.email}. Cuando el barbero la acepte o rechace te llegará el aviso.`;
          }
        }
        renderAdminNotifications();
      });

      showNotif(
        '¡Solicitud enviada!',
        `${newBooking.name} — ${newBooking.service} — ${dayOfWeek} ${newBooking.dateLabel}${newBooking.isMensual ? '' : ` · ${newBooking.time}`}`
      );
      document.getElementById('reservar').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } finally {
      isSubmittingBooking = false;
      if (btn3) {
        btn3.textContent = prevBtnText;
        btn3.disabled = !state.payment;
      }
    }
  }

  function showNotif(title, body) {
    const pop = document.getElementById('notifPopup');
    document.getElementById('notifTitle').textContent = title;
    document.getElementById('notifBody').textContent = body;
    pop.classList.add('visible');
    clearTimeout(notifTimer);
    notifTimer = setTimeout(() => {
      pop.classList.remove('visible');
    }, 5500);
  }

  function resetBookingFlow() {
    Object.assign(state, {
      serviceId: null,
      service: null,
      originalPrice: 0,
      price: 0,
      loyaltyDiscountPct: 0,
      discountSource: '',
      loyaltyBenefitLabel: '',
      couponCode: '',
      couponDiscountAmount: 0,
      appliedCoupon: null,
      duration: 0,
      isMensual: false,
      date: null,
      dateLabel: '',
      endDateLabel: null,
      time: null,
      firstName: '',
      lastName: '',
      name: '',
      phone: '',
      email: '',
      note: '',
      payment: null,
      step: 0,
    });

    document.querySelectorAll('.panel').forEach((p) => p.classList.remove('active'));
    document.getElementById('p0').classList.add('active');
    updateStepIndicators(0);

    document.querySelectorAll('#bookingServices .service-card').forEach((c) => {
      c.classList.remove('selected');
      if (c.dataset.serviceId) c.setAttribute('aria-pressed', 'false');
    });
    document.querySelectorAll('#bookingServices .variant-option').forEach((v) => {
      v.classList.remove('selected');
      v.setAttribute('aria-pressed', 'false');
    });
    document.querySelectorAll('.pay-card').forEach((c) => {
      c.classList.remove('selected');
      c.setAttribute('aria-pressed', 'false');
    });

    const notaEl = document.getElementById('fNota');
    if (notaEl) notaEl.value = '';
    const cpnInp = document.getElementById('couponCodeInput');
    if (cpnInp) cpnInp.value = '';
    setCouponFeedback('', '');
    const cpnRem = document.getElementById('btnRemoveCoupon');
    if (cpnRem) cpnRem.hidden = true;

    if (currentUser) {
      autofillBookingForm();
    } else {
      clearBookingUserInputs();
    }

    document.getElementById('btn0').disabled = true;
    document.getElementById('btn1').disabled = true;
    const freeBanner = document.getElementById('loyaltyFreeBanner');
    if (freeBanner) freeBanner.hidden = true;
    const payLead = document.getElementById('payLeadText');
    if (payLead) payLead.hidden = false;
    const payOptions = document.getElementById('payOptionsWrap');
    if (payOptions) payOptions.style.display = '';
    const btn3 = document.getElementById('btn3');
    if (btn3) {
      btn3.textContent = 'Confirmar turno →';
      btn3.disabled = true;
    }
    document.getElementById('mpBtn').style.display = 'none';
    document.getElementById('timeSection').style.display = 'none';
    clearMensualBanner();

    document.getElementById('reservar').scrollIntoView({ behavior: 'smooth' });
  }

  /* =========================================================
     TARJETA DE FIDELIDAD REAL (SINCRONIZADA CON SUPABASE)
     ========================================================= */
  function updateStampsUI() {
    const loyalty = DB.getLoyaltyStatus(currentUser);
    const els = document.querySelectorAll('#stampsRow .stamp');
    els.forEach((el, idx) => {
      const active = loyalty.loggedIn && idx < loyalty.stamps;
      const isNextReward =
        loyalty.loggedIn &&
        loyalty.discountSource === 'loyalty' &&
        loyalty.discountPct > 0 &&
        idx === loyalty.stamps;
      el.classList.toggle('stamped', active);
      el.classList.toggle('next-reward', isNextReward);
    });

    const labelEl = document.getElementById('stampProgressLabel');
    const cardsBadge = document.getElementById('stampCardsBadge');
    const statusEl = document.getElementById('stampStatus');
    const loginWrap = document.getElementById('stampLoginWrap');
    const bookingBanner = document.getElementById('loyaltyBookingBanner');

    if (labelEl) {
      labelEl.textContent = loyalty.loggedIn
        ? `Tu progreso (${loyalty.stamps}/6 sellos)`
        : 'Programa de fidelidad';
    }
    if (cardsBadge) {
      if (loyalty.loggedIn && loyalty.completedCards > 0) {
        cardsBadge.textContent = `🏆 ${loyalty.completedCards} ${loyalty.completedCards === 1 ? 'tarjeta completada' : 'tarjetas completadas'}`;
        cardsBadge.hidden = false;
      } else {
        cardsBadge.hidden = true;
      }
    }
    if (loginWrap) {
      loginWrap.hidden = Boolean(currentUser);
    }

    let status = '';
    if (!loyalty.loggedIn) {
      status = isAdminSession()
        ? 'Los sellos se suman automáticamente a cada cliente cuando aceptás su turno.'
        : 'Iniciá sesión con tu cuenta para acumular sellos en cada turno aceptado y recibir descuentos.';
    } else if (loyalty.benefitReservedInPending) {
      status = `Tenés un turno pendiente usando tu beneficio (${loyalty.rawDiscountPct === 100 ? 'CORTE GRATIS' : `${loyalty.rawDiscountPct}% OFF`}).`;
    } else if (loyalty.discountSource === 'winback') {
      status = `✂️ Llevás ${loyalty.stamps}/6 sellos y tenés ${loyalty.discountPct}% OFF por volver a cortarte (válido hasta el ${loyalty.winbackExpiresLabel}, no acumulable).`;
    } else if (loyalty.discountPct === 100) {
      status = '⭐ ¡CORTE GRATIS disponible! Elegí Corte de pelo o Corte + barba y se aplica automáticamente.';
    } else if (loyalty.discountPct === 20) {
      status = '🏷️ ¡20% OFF disponible en tu 3º turno! Aplica en Corte de pelo o Corte + barba.';
    } else if (loyalty.discountPct === 10) {
      status = '🔥 ¡10% OFF disponible en tu 5º turno! Aplica en Corte de pelo o Corte + barba.';
    } else if (loyalty.stamps === 1) {
      status = 'Llevás 1/6 sellos. Tu próximo turno aceptado desbloquea 20% OFF en Corte o Corte + barba.';
    } else if (loyalty.stamps === 3) {
      status = 'Llevás 3/6 sellos. Tu próximo turno aceptado desbloquea 10% OFF en Corte o Corte + barba.';
    } else {
      status = 'Llevás 0/6 sellos. Cada turno aceptado por el barbero suma 1 sello automáticamente.';
    }

    if (statusEl) statusEl.textContent = status;

    if (bookingBanner) {
      if (loyalty.loggedIn && loyalty.discountSource === 'winback' && loyalty.discountPct > 0) {
        bookingBanner.textContent = `✂️ ¡Tenés ${loyalty.discountPct}% OFF por volver a cortarte (válido hasta el ${loyalty.winbackExpiresLabel})! Ya está aplicado en Corte de pelo y Corte + barba.`;
        bookingBanner.hidden = false;
      } else if (loyalty.loggedIn && loyalty.discountPct > 0) {
        bookingBanner.textContent =
          loyalty.discountPct === 100
            ? '⭐ ¡Tenés tu CORTE GRATIS disponible (6º sello)! Elegí Corte de pelo o Corte + barba y te sale $0.'
            : `🏷️ ¡Tenés ${loyalty.discountPct}% OFF por Tarjeta de Fidelidad (${loyalty.nextVisit}º sello)! Ya está aplicado en Corte de pelo y Corte + barba.`;
        bookingBanner.hidden = false;
      } else if (loyalty.loggedIn && loyalty.benefitReservedInPending) {
        bookingBanner.textContent =
          '⏳ Tu beneficio de descuento ya está aplicado en un turno pendiente de confirmación.';
        bookingBanner.hidden = false;
      } else {
        bookingBanner.hidden = true;
      }
    }
  }

  /* =========================================================
     PANEL DEL DUEÑO (TURNOS + DISPONIBILIDAD + EMAILS)
     ========================================================= */
  function toggleAdminPanel(forceOpen) {
    const panel = document.getElementById('adminPanel');
    const shouldOpen = typeof forceOpen === 'boolean' ? forceOpen : !panel.classList.contains('open');
    panel.classList.toggle('open', shouldOpen);
    if (shouldOpen) {
      renderAdminView();
      // Sincronizar turnos y catálogo en vivo desde Supabase al abrir el panel
      if (isAdminSession()) {
        DB.syncFromCloud().then(() => {
          currentUser = DB.getSession();
          bookings = DB.getBookings();
          applyStoredPrices();
          renderServices();
          if (panel.classList.contains('open')) {
            renderAdminView();
          }
        });
      }
    }
  }

  function switchAdminTab(tabName) {
    adminActiveTab = tabName;
    document.querySelectorAll('#adminTabs .admin-tab').forEach((tab) => {
      const active = tab.dataset.adminTab === tabName;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
    });
    const panes = {
      bookings: document.getElementById('adminTabBookings'),
      schedule: document.getElementById('adminTabSchedule'),
      services: document.getElementById('adminTabServices'),
      prices: document.getElementById('adminTabPrices'),
      coupons: document.getElementById('adminTabCoupons'),
      emails: document.getElementById('adminTabEmails'),
    };
    Object.entries(panes).forEach(([k, el]) => {
      if (el) el.classList.toggle('active', k === tabName);
    });
    if (tabName === 'bookings') renderAdminList();
    if (tabName === 'schedule') renderAdminSchedule();
    if (tabName === 'services') renderAdminServices();
    if (tabName === 'prices') renderAdminPrices();
    if (tabName === 'coupons') {
      renderAdminCoupons();
      DB.syncCoupons().then(() => {
        if (adminActiveTab === 'coupons') renderAdminCoupons();
      });
    }
    if (tabName === 'emails') renderAdminNotifications();
  }

  function updatePendingBadge() {
    const badge = document.getElementById('adminPendingBadge');
    if (!badge) return;
    const pendingCount = bookings.filter((b) => (b.status || 'pending') === 'pending').length;
    badge.textContent = String(pendingCount);
    badge.hidden = !isAdminSession() || pendingCount === 0;
  }

  function renderAdminView() {
    const lockedBox = document.getElementById('adminLockedBox');
    const contentBox = document.getElementById('adminContent');
    if (!lockedBox || !contentBox) return;

    updatePendingBadge();

    if (isAdminSession()) {
      lockedBox.style.display = 'none';
      contentBox.style.display = 'block';
      const emailTarget = document.getElementById('adminNotifEmailTarget');
      if (emailTarget) emailTarget.textContent = DB.getAdminEmail();
      switchAdminTab(adminActiveTab);
    } else {
      lockedBox.style.display = 'flex';
      contentBox.style.display = 'none';
    }
  }

  function buildClientReplyWhatsApp(booking, decision) {
    const cleanPhone = DB.formatArgentinaWhatsApp(booking.phone);
    if (!cleanPhone) return null;
    const dayStr = booking.dayOfWeek ? `${booking.dayOfWeek} ` : '';
    const when = booking.isMensual
      ? `del ${dayStr}${booking.dateLabel} al ${booking.endDateLabel || ''}`
      : `del ${dayStr}${booking.dateLabel} a las ${booking.time}`;
    const reasonText = booking.adminNote ? ` Motivo: ${booking.adminNote}.` : '';
    const text =
      decision === 'approved'
        ? `¡Hola ${booking.name}! Desde Barber Shast te CONFIRMAMOS tu turno de ${booking.service} (${when}). ¡Te esperamos!`
        : `Hola ${booking.name}, desde Barber Shast te avisamos que tu solicitud de turno de ${booking.service} (${when}) fue rechazada.${reasonText} Escribinos y coordinamos otro horario.`;
    return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`;
  }

  async function changeBookingStatus(bookingId, newStatus, adminNote = '') {
    if (updatingBookingIds.has(bookingId)) return;
    updatingBookingIds.add(bookingId);
    try {
      const res = await DB.updateBookingStatus(bookingId, newStatus, adminNote, currentUser);
      if (!res.ok) {
        if (newStatus === 'rejected') {
          rejectDraftError = res.error;
        } else {
          showNotif('Error', res.error);
        }
        renderAdminList();
        return;
      }

      bookings = res.bookings;
      pendingRejectBookingId = null;
      rejectDraftError = '';
      updatePendingBadge();
      renderAdminList();
      refreshBookingCalendarIfNeeded();

      const label = newStatus === 'approved' ? 'aceptado' : 'rechazado';
      showNotif(
        newStatus === 'approved' ? 'Turno aceptado' : 'Turno rechazado',
        `El turno de ${res.booking.name} fue ${label}. Enviando aviso a ${res.booking.email}...`
      );

      DB.sendClientBookingEmail(res.booking, newStatus).then((mailRes) => {
        renderAdminNotifications();
        if (mailRes.ok) {
          showNotif('Email enviado al cliente', `Se envió la notificación a ${res.booking.email}.`);
        }
      });
    } finally {
      updatingBookingIds.delete(bookingId);
    }
  }

  async function deleteBooking(bookingId) {
    const res = await DB.deleteBooking(bookingId, currentUser);
    pendingDeleteBookingId = null;
    if (!res.ok) {
      showNotif('Error', res.error);
      renderAdminList();
      return;
    }
    bookings = res.bookings;
    updatePendingBadge();
    renderAdminList();
    refreshBookingCalendarIfNeeded();
    showNotif('Turno eliminado', 'El turno fue eliminado de la agenda.');
  }

  function renderMercadoPagoConfirm() {
    const pay = DB.getPaymentSettings();
    const mpBtn = document.getElementById('btnMercadoPago');
    const aliasBox = document.getElementById('mpAliasBox');
    const aliasVal = document.getElementById('mpAliasValue');
    const aliasHolder = document.getElementById('mpAliasHolder');

    if (mpBtn) {
      mpBtn.style.display = pay.mpLink || !pay.mpAlias ? 'inline-flex' : 'none';
    }
    if (aliasBox && aliasVal && aliasHolder) {
      if (pay.mpAlias) {
        aliasVal.textContent = pay.mpAlias;
        aliasHolder.textContent = `Titular: ${pay.mpHolder}`;
        aliasBox.hidden = false;
      } else {
        aliasBox.hidden = true;
      }
    }
  }

  function renderLocationHours() {
    const container = document.getElementById('locationHoursList');
    if (!container) return;
    const sch = DB.getSchedule();
    const hoursLabel = `${String(sch.openHour).padStart(2, '0')}:00 a ${String(sch.closeHour).padStart(2, '0')}:00 hs`;
    const orderedDays = [
      { idx: 1, name: 'Lunes' },
      { idx: 2, name: 'Martes' },
      { idx: 3, name: 'Miércoles' },
      { idx: 4, name: 'Jueves' },
      { idx: 5, name: 'Viernes' },
      { idx: 6, name: 'Sábado' },
      { idx: 0, name: 'Domingo' },
    ];

    container.innerHTML = orderedDays
      .map(({ idx, name }) => {
        const isClosed = sch.closedWeekdays.includes(idx);
        return `
          <div class="location-hour-row">
            <span class="location-hour-day">${name}</span>
            <span class="location-hour-val${isClosed ? ' closed' : ''}">${isClosed ? 'Cerrado' : hoursLabel}</span>
          </div>
        `;
      })
      .join('');
  }

  function refreshBookingCalendarIfNeeded() {
    renderCalendar();
    renderLocationHours();
    if (state.step === 1 && state.date && !state.isMensual) {
      if (DB.getDateClosureReason(state.date).closed) {
        document.getElementById('timeSection').style.display = 'none';
      } else {
        renderTimes(state.dateLabel);
      }
    }
  }

  function renderAdminSummaryBar() {
    const bar = document.getElementById('adminSummaryBar');
    if (!bar) return;
    const todayISO = getTodayISO();
    const todayCount = bookings.filter((b) => b.date === todayISO && (b.status || 'pending') !== 'rejected').length;
    const pendingCount = bookings.filter((b) => (b.status || 'pending') === 'pending').length;
    const upcomingCount = bookings.filter((b) => (b.date || '') >= todayISO && (b.status || 'pending') !== 'rejected').length;

    bar.innerHTML = `
      <div class="admin-stat-card">
        <span class="admin-stat-val">${todayCount}</span>
        <span class="admin-stat-label">Hoy</span>
      </div>
      <div class="admin-stat-card${pendingCount > 0 ? ' accent' : ''}">
        <span class="admin-stat-val">${pendingCount}</span>
        <span class="admin-stat-label">Pendientes</span>
      </div>
      <div class="admin-stat-card">
        <span class="admin-stat-val">${upcomingCount}</span>
        <span class="admin-stat-label">Próximos</span>
      </div>
    `;
  }

  function getBookingSortKey(b) {
    const timeKey = b.isMensual || !b.time || !String(b.time).includes(':') ? '00:00' : String(b.time);
    return `${b.date || '0000-00-00'}T${timeKey}`;
  }

  function renderAdminList() {
    renderAdminSummaryBar();
    const list = document.getElementById('adminList');
    if (!list) return;

    const todayISO = getTodayISO();
    const query = (document.getElementById('adminSearch')?.value || '').trim().toLowerCase();
    const filtered = bookings.filter((b) => {
      const st = b.status || 'pending';
      if (adminStatusFilter === 'today') {
        if (b.date !== todayISO || st === 'rejected') return false;
      } else if (adminStatusFilter === 'upcoming') {
        if ((b.date || '') < todayISO || st === 'rejected') return false;
      } else if (adminStatusFilter !== 'all' && st !== adminStatusFilter) {
        return false;
      }
      if (!query) return true;
      return (
        (b.name || '').toLowerCase().includes(query) ||
        (b.service || '').toLowerCase().includes(query) ||
        (b.phone || '').toLowerCase().includes(query) ||
        (b.dateLabel || '').toLowerCase().includes(query)
      );
    });

    // Orden cronológico inteligente: destacados primero, luego próximos más cercanos, luego pasados recientes
    filtered.sort((a, b) => {
      if (highlightedBookingId) {
        if (a.id === highlightedBookingId) return -1;
        if (b.id === highlightedBookingId) return 1;
      }
      if (adminStatusFilter === 'today' || adminStatusFilter === 'upcoming') {
        return getBookingSortKey(a).localeCompare(getBookingSortKey(b));
      }
      const aUp = (a.date || '') >= todayISO;
      const bUp = (b.date || '') >= todayISO;
      if (aUp !== bUp) return aUp ? -1 : 1;
      if (aUp) return getBookingSortKey(a).localeCompare(getBookingSortKey(b));
      return getBookingSortKey(b).localeCompare(getBookingSortKey(a));
    });

    if (!filtered.length) {
      list.innerHTML = `<p class="admin-empty">${
        bookings.length ? 'No hay turnos con ese filtro o búsqueda.' : 'Aún no hay turnos reservados.'
      }</p>`;
      return;
    }

    list.innerHTML = filtered
      .map((b) => {
        const st = b.status || 'pending';
        const meta = getStatusMeta(st);
        const dayPrefix = b.dayOfWeek ? `${escapeHTML(b.dayOfWeek)} ` : '';
        const dateInfo = b.isMensual
          ? `${dayPrefix}${escapeHTML(b.dateLabel)} → ${escapeHTML(b.endDateLabel || '')}`
          : `${dayPrefix}${escapeHTML(b.dateLabel)} · ⏰ ${escapeHTML(b.time)}`;
        const noteHTML = b.note
          ? `<div class="admin-detail">📝 ${escapeHTML(b.note)}</div>`
          : '';
        const rejectReasonHTML =
          st === 'rejected' && b.adminNote
            ? `<div class="rejection-reason-note">Motivo del rechazo: ${escapeHTML(b.adminNote)}</div>`
            : '';
        const isHighlighted = highlightedBookingId && b.id === highlightedBookingId;
        const isRejecting = pendingRejectBookingId === b.id;
        const isConfirmingDel = pendingDeleteBookingId === b.id;
        const waReply =
          st === 'approved' || st === 'rejected'
            ? buildClientReplyWhatsApp(b, st)
            : null;
        const deleteCtrlHTML = isConfirmingDel
          ? `
            <div class="admin-item-actions">
              <button type="button" class="svc-btn-del-confirm" data-confirm-del-booking="${escapeHTML(b.id)}">Sí, borrar</button>
              <button type="button" class="svc-btn-edit" data-cancel-del-booking="true">No</button>
            </div>
          `
          : `<button type="button" class="admin-delete" data-ask-del-booking="${escapeHTML(b.id)}">Eliminar</button>`;

        const rejectFormHTML = isRejecting
          ? `
            <div class="admin-reject-box" data-reject-box="${escapeHTML(b.id)}">
              <div class="admin-reject-title">Indicá el motivo del rechazo (se envía al cliente)</div>
              <div class="reject-presets">
                <button type="button" class="reject-preset-chip" data-preset="Sin disponibilidad en ese horario">Sin disponibilidad</button>
                <button type="button" class="reject-preset-chip" data-preset="Día feriado o barbería cerrada">Feriado / cerrado</button>
                <button type="button" class="reject-preset-chip" data-preset="Inconveniente personal del barbero">Imprevisto personal</button>
              </div>
              <input
                type="text"
                class="reject-reason-input"
                data-reject-input="${escapeHTML(b.id)}"
                placeholder="Escribí el motivo del rechazo..."
                maxlength="160"
                value="${escapeHTML(b.adminNote || '')}"
              >
              ${rejectDraftError ? `<div class="reject-reason-error">${escapeHTML(rejectDraftError)}</div>` : ''}
              <div class="admin-item-actions">
                <button type="button" class="btn-cancel-confirm" data-confirm-reject="${escapeHTML(b.id)}">Confirmar rechazo</button>
                <button type="button" class="btn-cancel-keep" data-cancel-reject="true">Cancelar</button>
              </div>
            </div>
          `
          : '';

        return `
          <div class="admin-item${isHighlighted ? ' highlighted' : ''}" data-booking-card="${escapeHTML(b.id)}">
            <div class="admin-item-top">
              <div>
                <div class="admin-name">${escapeHTML(b.name)}</div>
                <span class="status-badge ${meta.cls}">${meta.label}</span>
              </div>
              ${deleteCtrlHTML}
            </div>
            <div class="admin-detail">📅 ${dateInfo}</div>
            <div class="admin-detail">✂️ ${escapeHTML(b.service)} · ${
              b.discountSource === 'coupon' || b.couponCode
                ? b.price === 0
                  ? `<strong>GRATIS</strong> (era ${formatARS(b.originalPrice)} · 🎟️ Cupón ${escapeHTML(b.couponCode)})`
                  : `${formatARS(b.price)} (era ${formatARS(b.originalPrice)} · 🎟️ Cupón ${escapeHTML(b.couponCode)})`
                : b.loyaltyDiscountPct === 100 && b.price === 0
                  ? `<strong>GRATIS</strong> (era ${formatARS(b.originalPrice)} · ⭐ Fidelidad)`
                  : b.loyaltyDiscountPct > 0
                    ? `${formatARS(b.price)} (era ${formatARS(b.originalPrice)} · ${
                        b.discountSource === 'winback'
                          ? `✂️ ${b.loyaltyDiscountPct}% OFF 15 días`
                          : `🏷️ ${b.loyaltyDiscountPct}% OFF`
                      })`
                    : formatARS(b.price)
            }</div>
            <div class="admin-detail">💰 ${escapeHTML(b.payment)} · 📞 ${escapeHTML(b.phone)}</div>
            ${b.email ? `<div class="admin-detail">✉️ ${escapeHTML(b.email)}</div>` : ''}
            ${noteHTML}
            ${rejectReasonHTML}
            <div class="admin-item-actions">
              ${st !== 'approved' ? `<button type="button" class="btn-approve" data-approve-id="${escapeHTML(b.id)}">✓ Aceptar</button>` : ''}
              ${st !== 'rejected' && !isRejecting ? `<button type="button" class="btn-reject" data-open-reject="${escapeHTML(b.id)}">✕ Rechazar</button>` : ''}
              ${waReply ? `<a class="btn-admin-wa" href="${waReply}" target="_blank" rel="noopener noreferrer">💬 Avisar cliente</a>` : ''}
            </div>
            ${rejectFormHTML}
          </div>
        `;
      })
      .join('');

    list.querySelectorAll('[data-approve-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.approveId;
        if (updatingBookingIds.has(id)) return;
        btn.disabled = true;
        btn.textContent = 'Aceptando...';
        await changeBookingStatus(id, 'approved', '');
      });
    });
    list.querySelectorAll('[data-open-reject]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pendingRejectBookingId = btn.dataset.openReject;
        rejectDraftError = '';
        renderAdminList();
        const inp = list.querySelector(`[data-reject-input="${pendingRejectBookingId}"]`);
        if (inp) inp.focus();
      });
    });
    list.querySelectorAll('.reject-preset-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const box = chip.closest('[data-reject-box]');
        const inp = box?.querySelector('.reject-reason-input');
        if (inp) {
          inp.value = chip.dataset.preset || '';
          inp.focus();
        }
      });
    });
    list.querySelectorAll('[data-confirm-reject]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.confirmReject;
        if (updatingBookingIds.has(id)) return;
        const inp = list.querySelector(`[data-reject-input="${id}"]`);
        btn.disabled = true;
        btn.textContent = 'Rechazando...';
        await changeBookingStatus(id, 'rejected', inp ? inp.value : '');
      });
    });
    list.querySelectorAll('.reject-reason-input').forEach((inp) => {
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          changeBookingStatus(inp.dataset.rejectInput, 'rejected', inp.value);
        }
      });
    });
    list.querySelectorAll('[data-cancel-reject]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pendingRejectBookingId = null;
        rejectDraftError = '';
        renderAdminList();
      });
    });
    list.querySelectorAll('[data-ask-del-booking]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pendingDeleteBookingId = btn.dataset.askDelBooking;
        renderAdminList();
      });
    });
    list.querySelectorAll('[data-cancel-del-booking]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pendingDeleteBookingId = null;
        renderAdminList();
      });
    });
    list.querySelectorAll('[data-confirm-del-booking]').forEach((btn) => {
      btn.addEventListener('click', () => {
        btn.disabled = true;
        btn.textContent = 'Borrando...';
        deleteBooking(btn.dataset.confirmDelBooking);
      });
    });
  }

  /* ---------- Editor de Disponibilidad del Admin ---------- */
  function getTodayISO() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }

  function renderAdminSchedule() {
    const sch = DB.getSchedule();

    // Selects de hora apertura/cierre
    const openSel = document.getElementById('schOpenHour');
    const closeSel = document.getElementById('schCloseHour');
    if (openSel && closeSel) {
      openSel.innerHTML = Array.from({ length: 16 }, (_, i) => i + 6)
        .map((h) => `<option value="${h}" ${h === sch.openHour ? 'selected' : ''}>${String(h).padStart(2, '0')}:00</option>`)
        .join('');
      closeSel.innerHTML = Array.from({ length: 14 }, (_, i) => i + 10)
        .map((h) => `<option value="${h}" ${h === sch.closeHour ? 'selected' : ''}>${String(h).padStart(2, '0')}:00</option>`)
        .join('');
    }

    // Días semanales cerrados
    const weekdaysWrap = document.getElementById('schWeekdays');
    if (weekdaysWrap) {
      weekdaysWrap.innerHTML = DAYS.map((label, idx) => {
        const closed = sch.closedWeekdays.includes(idx);
        return `<button type="button" class="sch-weekday-btn${closed ? ' closed' : ''}" data-weekday="${idx}" aria-pressed="${closed}">${label}</button>`;
      }).join('');
      weekdaysWrap.querySelectorAll('.sch-weekday-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const res = await DB.toggleClosedWeekday(Number(btn.dataset.weekday), currentUser);
          if (res.ok) {
            renderAdminSchedule();
            refreshBookingCalendarIfNeeded();
          } else {
            showNotif('Error', res.error);
          }
        });
      });
    }

    // Días bloqueados puntuales (feriados / imprevistos)
    const blockedList = document.getElementById('schBlockedDatesList');
    if (blockedList) {
      if (!sch.blockedDates.length) {
        blockedList.innerHTML = '<p class="admin-empty">No hay feriados ni días bloqueados cargados.</p>';
      } else {
        blockedList.innerHTML = sch.blockedDates
          .map(
            (d) => `
              <div class="sch-blocked-item">
                <span>🚫 <strong>${escapeHTML(d.iso)}</strong> (${escapeHTML(DB.getWeekdayName(d.iso))}) — ${escapeHTML(d.reason)}</span>
                <button type="button" class="admin-delete" data-unblock-date="${escapeHTML(d.iso)}">Quitar</button>
              </div>
            `
          )
          .join('');
        blockedList.querySelectorAll('[data-unblock-date]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const res = await DB.removeBlockedDate(btn.dataset.unblockDate, currentUser);
            if (res.ok) {
              renderAdminSchedule();
              refreshBookingCalendarIfNeeded();
              showNotif('Día habilitado', `El día ${btn.dataset.unblockDate} volvió a quedar disponible.`);
            } else {
              showNotif('Error', res.error);
            }
          });
        });
      }
    }

    // Bloquear fechas pasadas en los inputs de fecha de Agenda
    const todayISO = getTodayISO();
    const blockDateInput = document.getElementById('schBlockDate');
    if (blockDateInput) blockDateInput.min = todayISO;

    // Horarios puntuales para la fecha elegida
    const slotDateInput = document.getElementById('schSlotDate');
    if (slotDateInput) {
      slotDateInput.min = todayISO;
      if (!slotDateInput.value || slotDateInput.value < todayISO) slotDateInput.value = todayISO;
      renderAdminDaySlots(slotDateInput.value);
    }
  }

  function renderAdminDaySlots(isoDate) {
    const grid = document.getElementById('schDaySlotsGrid');
    if (!grid) return;
    if (!isoDate) {
      grid.innerHTML = '<p class="admin-empty">Elegí una fecha para editar sus horarios.</p>';
      return;
    }
    if (isoDate < getTodayISO()) {
      grid.innerHTML = '<p class="admin-empty">No se pueden editar horarios de fechas pasadas.</p>';
      return;
    }

    const closure = DB.getDateClosureReason(isoDate);
    if (closure.closed) {
      grid.innerHTML = `<p class="admin-empty">Día completo cerrado (${escapeHTML(closure.reason)}).</p>`;
      return;
    }

    const allSlots = getAllSlots();
    const blocked = new Set(DB.getBlockedSlotsForDate(isoDate));
    grid.innerHTML = allSlots
      .map((slot) => {
        const isBlocked = blocked.has(slot);
        return `<button type="button" class="sch-slot-btn${isBlocked ? ' blocked' : ''}" data-sch-slot="${slot}" aria-pressed="${isBlocked}">${slot}</button>`;
      })
      .join('');

    grid.querySelectorAll('[data-sch-slot]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await DB.toggleBlockedSlot(isoDate, btn.dataset.schSlot, currentUser);
        if (res.ok) {
          renderAdminDaySlots(isoDate);
          refreshBookingCalendarIfNeeded();
        } else {
          showNotif('Error', res.error);
        }
      });
    });
  }

  /* ---------- Gestión de Servicios (Admin: Crear / Editar / Borrar) ---------- */
  function setServiceFormMode(mode) {
    svcFormMode = mode === 'variants' ? 'variants' : 'single';
    document.getElementById('svcModeSingle')?.classList.toggle('active', svcFormMode === 'single');
    document.getElementById('svcModeVariants')?.classList.toggle('active', svcFormMode === 'variants');
    const singleBox = document.getElementById('svcSingleFields');
    const varsBox = document.getElementById('svcVariantsFields');
    if (singleBox) singleBox.hidden = svcFormMode !== 'single';
    if (varsBox) varsBox.hidden = svcFormMode !== 'variants';

    if (svcFormMode === 'variants') {
      const container = document.getElementById('svcVariantsRows');
      if (container && container.children.length === 0) {
        addServiceVariantRow({ label: 'Flequillo', duration: 60 });
        addServiceVariantRow({ label: 'Cabeza completa', duration: 90 });
      }
    }
  }

  function addServiceVariantRow(variant = {}) {
    const container = document.getElementById('svcVariantsRows');
    if (!container) return;

    const durVal = Number(variant.duration || 60);
    const durOptions = [30, 45, 50, 60, 90, 120];
    if (!durOptions.includes(durVal) && durVal >= 15) durOptions.push(durVal);
    durOptions.sort((a, b) => a - b);

    const row = document.createElement('div');
    row.className = 'svc-variant-row';
    if (variant.id) row.dataset.varId = variant.id;
    row.innerHTML = `
      <input type="text" class="svc-var-label" placeholder="Ej. Flequillo" maxlength="40" value="${escapeHTML(variant.label || '')}" aria-label="Nombre de la opción">
      <input type="number" class="svc-var-price" min="100" step="100" placeholder="Precio $" value="${variant.price ? Number(variant.price) : ''}" aria-label="Precio de la opción">
      <select class="svc-var-duration" aria-label="Duración de la opción">
        ${durOptions
          .map(
            (m) =>
              `<option value="${m}"${m === durVal ? ' selected' : ''}>${escapeHTML(DB.formatDurationLabel(m, false))}</option>`
          )
          .join('')}
      </select>
      <button type="button" class="svc-var-remove" title="Quitar opción" aria-label="Quitar opción">✕</button>
    `;

    row.querySelector('.svc-var-remove').addEventListener('click', () => {
      if (container.children.length <= 1) {
        document.getElementById('svcFormError').textContent = 'Debe quedar al menos una opción.';
        return;
      }
      row.remove();
    });

    container.appendChild(row);
  }

  function openServiceForm(serviceToEdit = null) {
    const form = document.getElementById('adminServiceForm');
    if (!form) return;

    const errEl = document.getElementById('svcFormError');
    if (errEl) errEl.textContent = '';

    const idEl = document.getElementById('svcFormId');
    const titleEl = document.getElementById('svcFormTitle');
    const saveBtn = document.getElementById('btnSaveService');
    const nameEl = document.getElementById('svcName');
    const emojiEl = document.getElementById('svcEmoji');
    const badgeEl = document.getElementById('svcBadge');
    const descEl = document.getElementById('svcDesc');
    const incEl = document.getElementById('svcIncludes');
    const priceEl = document.getElementById('svcPrice');
    const noteEl = document.getElementById('svcPriceNote');
    const durEl = document.getElementById('svcDuration');
    const varsContainer = document.getElementById('svcVariantsRows');

    if (varsContainer) varsContainer.innerHTML = '';

    if (serviceToEdit) {
      idEl.value = serviceToEdit.id;
      titleEl.textContent = `Editar: ${serviceToEdit.name}`;
      saveBtn.textContent = 'Guardar cambios';
      nameEl.value = serviceToEdit.name || '';
      emojiEl.value = serviceToEdit.emoji || '✂️';
      badgeEl.value = serviceToEdit.badge || '';
      descEl.value = serviceToEdit.desc || '';
      incEl.value = (serviceToEdit.includes || []).join('\n');

      if (Array.isArray(serviceToEdit.variants) && serviceToEdit.variants.length) {
        setServiceFormMode('variants');
        serviceToEdit.variants.forEach((v) => addServiceVariantRow(v));
        priceEl.value = '';
        noteEl.value = '';
      } else {
        setServiceFormMode('single');
        priceEl.value = serviceToEdit.price || serviceToEdit.basePrice || '';
        noteEl.value = serviceToEdit.priceNote || '';
        const targetDur = serviceToEdit.isMensual ? 'mensual' : String(serviceToEdit.duration || 30);
        if (durEl && !Array.from(durEl.options).some((o) => o.value === targetDur)) {
          const opt = document.createElement('option');
          opt.value = targetDur;
          opt.textContent = DB.formatDurationLabel(Number(targetDur), false);
          durEl.appendChild(opt);
        }
        if (durEl) durEl.value = targetDur;
      }
    } else {
      idEl.value = '';
      titleEl.textContent = 'Nuevo servicio';
      saveBtn.textContent = 'Guardar servicio';
      nameEl.value = '';
      emojiEl.value = '✂️';
      badgeEl.value = '';
      descEl.value = '';
      incEl.value = '';
      priceEl.value = '';
      noteEl.value = '';
      if (durEl) durEl.value = '30';
      setServiceFormMode('single');
    }

    form.hidden = false;
    form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    nameEl.focus();
  }

  function closeServiceForm() {
    const form = document.getElementById('adminServiceForm');
    if (form) form.hidden = true;
    const errEl = document.getElementById('svcFormError');
    if (errEl) errEl.textContent = '';
  }

  async function handleSaveServiceSubmit(e) {
    e.preventDefault();
    const errEl = document.getElementById('svcFormError');
    const saveBtn = document.getElementById('btnSaveService');
    if (errEl) errEl.textContent = '';

    const id = document.getElementById('svcFormId').value.trim();
    const name = document.getElementById('svcName').value.trim();
    const emoji = document.getElementById('svcEmoji').value.trim() || '✂️';
    const badge = document.getElementById('svcBadge').value.trim();
    const desc = document.getElementById('svcDesc').value.trim();
    const includesText = document.getElementById('svcIncludes').value;

    const payload = {
      id: id || null,
      name,
      emoji,
      badge,
      desc,
      includesText,
      hasVariants: svcFormMode === 'variants',
    };

    if (svcFormMode === 'variants') {
      const rows = Array.from(document.querySelectorAll('#svcVariantsRows .svc-variant-row'));
      payload.variants = rows.map((row) => ({
        id: row.dataset.varId || '',
        label: row.querySelector('.svc-var-label')?.value.trim() || '',
        price: Number(row.querySelector('.svc-var-price')?.value),
        duration: Number(row.querySelector('.svc-var-duration')?.value || 60),
      }));
    } else {
      const durRaw = document.getElementById('svcDuration').value;
      payload.price = Number(document.getElementById('svcPrice').value);
      payload.priceNote = document.getElementById('svcPriceNote').value.trim();
      payload.isMensual = durRaw === 'mensual';
      payload.duration = durRaw === 'mensual' ? 0 : Number(durRaw || 30);
    }

    const originalLabel = saveBtn.textContent;
    saveBtn.disabled = true;
    saveBtn.textContent = 'Guardando...';

    const res = await DB.saveService(payload, currentUser);

    saveBtn.disabled = false;
    saveBtn.textContent = originalLabel;

    if (!res.ok) {
      if (errEl) errEl.textContent = res.error;
      return;
    }

    closeServiceForm();
    applyStoredPrices();
    renderServices();
    renderAdminServices();
    renderAdminPrices();
    showNotif(
      res.isNew ? 'Servicio agregado' : 'Servicio actualizado',
      `${res.service.emoji} ${res.service.name} ya está visible en la página y en Precios.`
    );
  }

  function renderAdminServices() {
    const list = document.getElementById('adminServicesList');
    const notice = document.getElementById('adminServicesSetupNotice');
    if (notice) notice.hidden = DB.isServicesCloudReady();
    if (!list) return;

    const servicesList = getServicesCatalog();
    if (!servicesList.length) {
      list.innerHTML = '<p class="admin-empty">Todavía no hay servicios cargados. Tocá "+ Agregar nuevo servicio".</p>';
      return;
    }

    list.innerHTML = servicesList
      .map((svc) => {
        const isConfirmingDel = pendingDeleteServiceId === svc.id;
        const summary =
          Array.isArray(svc.variants) && svc.variants.length
            ? svc.variants
                .map((v) => `${escapeHTML(v.label)}: ${formatARS(v.price)} (${escapeHTML(v.timeLabel)})`)
                .join(' · ')
            : `${formatARS(svc.price)}${svc.priceNote ? ` (${escapeHTML(svc.priceNote)})` : ''} · ⏱ ${escapeHTML(svc.timeLabel)}`;
        const badgeLine = svc.badge ? `<div class="svc-admin-card-meta">${escapeHTML(svc.badge)}</div>` : '';
        const actionsHTML = isConfirmingDel
          ? `
            <span class="svc-admin-card-meta">¿Eliminar este servicio?</span>
            <button type="button" class="svc-btn-del-confirm" data-confirm-del-svc="${escapeHTML(svc.id)}">Sí, eliminar</button>
            <button type="button" class="svc-btn-edit" data-cancel-del-svc>Cancelar</button>
          `
          : `
            <button type="button" class="svc-btn-edit" data-edit-svc="${escapeHTML(svc.id)}">✏️ Editar</button>
            <button type="button" class="svc-btn-del" data-ask-del-svc="${escapeHTML(svc.id)}">🗑️ Eliminar</button>
          `;

        return `
          <div class="svc-admin-card">
            <div class="svc-admin-card-top">
              <div class="svc-admin-card-title">${escapeHTML(svc.emoji)} ${escapeHTML(svc.name)}</div>
            </div>
            ${badgeLine}
            <div class="svc-admin-card-meta">${summary}</div>
            <div class="svc-admin-card-actions">${actionsHTML}</div>
          </div>
        `;
      })
      .join('');

    list.querySelectorAll('[data-edit-svc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const svc = getServicesCatalog().find((s) => s.id === btn.dataset.editSvc);
        if (svc) openServiceForm(svc);
      });
    });

    list.querySelectorAll('[data-ask-del-svc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pendingDeleteServiceId = btn.dataset.askDelSvc;
        renderAdminServices();
      });
    });

    list.querySelectorAll('[data-cancel-del-svc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pendingDeleteServiceId = null;
        renderAdminServices();
      });
    });

    list.querySelectorAll('[data-confirm-del-svc]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const svcId = btn.dataset.confirmDelSvc;
        btn.disabled = true;
        btn.textContent = 'Eliminando...';
        const res = await DB.deleteService(svcId, currentUser);
        pendingDeleteServiceId = null;
        if (!res.ok) {
          showNotif('No se pudo eliminar', res.error);
          renderAdminServices();
          return;
        }
        applyStoredPrices();
        renderServices();
        renderAdminServices();
        renderAdminPrices();
        showNotif('Servicio eliminado', `${res.deleted.name} fue quitado de la página y de Precios.`);
      });
    });
  }

  /* ---------- Editor de Precios (Admin) ---------- */
  function renderAdminPrices() {
    const list = document.getElementById('adminPricesList');
    if (!list) return;

    list.innerHTML = getAllBookableOptions()
      .map(
        (svc) => `
        <div class="price-editor-row">
          <div class="price-editor-top">
            <span class="price-editor-name">${escapeHTML(svc.emoji)} ${escapeHTML(svc.name)}</span>
            <span class="price-editor-current">Actual: ${formatARS(svc.price)}</span>
          </div>
          <div class="price-editor-controls">
            <span class="price-editor-prefix">$</span>
            <input
              type="number"
              class="price-editor-input"
              min="100"
              step="100"
              value="${svc.price}"
              data-price-input="${escapeHTML(svc.id)}"
              aria-label="Precio de ${escapeHTML(svc.name)}"
            >
            <button type="button" class="btn-auth-black btn-auth-sm" data-save-price="${escapeHTML(svc.id)}">Guardar</button>
          </div>
        </div>
      `
      )
      .join('');

    const saveHandler = async (serviceId) => {
      const inp = list.querySelector(`[data-price-input="${serviceId}"]`);
      const svc = getServiceById(serviceId);
      if (!inp || !svc) return;
      const res = await DB.updateServicePrice(serviceId, inp.value, currentUser);
      if (!res.ok) {
        showNotif('Precio inválido', res.error);
        return;
      }
      applyStoredPrices();
      renderServices();
      renderAdminPrices();
      showNotif('Precio actualizado', `${svc.name}: ${formatARS(res.price)}`);
    };

    list.querySelectorAll('[data-save-price]').forEach((btn) => {
      btn.addEventListener('click', () => saveHandler(btn.dataset.savePrice));
    });
    list.querySelectorAll('.price-editor-input').forEach((inp) => {
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          saveHandler(inp.dataset.priceInput);
        }
      });
    });

    // Cargar configuración actual de Mercado Pago
    const pay = DB.getPaymentSettings();
    const linkEl = document.getElementById('mpLinkInput');
    const aliasEl = document.getElementById('mpAliasInput');
    const holderEl = document.getElementById('mpHolderInput');
    if (linkEl) linkEl.value = pay.mpLink;
    if (aliasEl) aliasEl.value = pay.mpAlias;
    if (holderEl) holderEl.value = pay.mpHolder;
  }

  /* ---------- Gestión de Cupones (Admin) ---------- */
  function syncCouponTypeUI() {
    const type = document.getElementById('cpnType')?.value || 'percent';
    const valWrap = document.getElementById('cpnValueWrap');
    const valLabel = document.getElementById('cpnValueLabel');
    const valInput = document.getElementById('cpnValue');
    if (!valWrap || !valLabel || !valInput) return;

    if (type === 'free') {
      valWrap.hidden = true;
    } else if (type === 'fixed') {
      valWrap.hidden = false;
      valLabel.textContent = 'Descuento fijo ($) *';
      valInput.min = '100';
      valInput.max = '';
      valInput.step = '100';
      valInput.placeholder = '2000';
    } else {
      valWrap.hidden = false;
      valLabel.textContent = 'Porcentaje (%) *';
      valInput.min = '1';
      valInput.max = '99';
      valInput.step = '1';
      valInput.placeholder = '20';
    }
  }

  function setCouponScopeMode(mode, preselectedIds = []) {
    cpnScopeMode = mode === 'selected' ? 'selected' : 'all';
    document.getElementById('cpnScopeAll')?.classList.toggle('active', cpnScopeMode === 'all');
    document.getElementById('cpnScopeSelected')?.classList.toggle('active', cpnScopeMode === 'selected');
    const box = document.getElementById('cpnServicesBox');
    if (box) box.hidden = cpnScopeMode !== 'selected';

    const grid = document.getElementById('cpnServicesCheckboxes');
    if (grid && cpnScopeMode === 'selected') {
      const selectedSet = new Set(preselectedIds);
      grid.innerHTML = getAllBookableOptions()
        .map(
          (opt) => `
          <label class="cpn-service-opt">
            <input type="checkbox" value="${escapeHTML(opt.id)}" ${selectedSet.has(opt.id) ? 'checked' : ''}>
            <span>${escapeHTML(opt.emoji)} ${escapeHTML(opt.name)} (${formatARS(opt.price)})</span>
          </label>
        `
        )
        .join('');
    }
  }

  function openCouponForm(couponToEdit = null) {
    const form = document.getElementById('adminCouponForm');
    if (!form) return;
    const errEl = document.getElementById('cpnFormError');
    if (errEl) errEl.textContent = '';

    const idEl = document.getElementById('cpnFormId');
    const titleEl = document.getElementById('cpnFormTitle');
    const saveBtn = document.getElementById('btnSaveCoupon');
    const codeEl = document.getElementById('cpnCode');
    const descEl = document.getElementById('cpnDesc');
    const typeEl = document.getElementById('cpnType');
    const valEl = document.getElementById('cpnValue');
    const maxEl = document.getElementById('cpnMaxUses');
    const expEl = document.getElementById('cpnExpires');
    const singleEl = document.getElementById('cpnSingleUse');
    const activeEl = document.getElementById('cpnActive');
    if (expEl) expEl.min = getTodayISO();

    if (couponToEdit) {
      idEl.value = couponToEdit.id;
      titleEl.textContent = `Editar cupón: ${couponToEdit.code}`;
      saveBtn.textContent = 'Guardar cambios';
      codeEl.value = couponToEdit.code || '';
      descEl.value = couponToEdit.description || '';
      typeEl.value = couponToEdit.discountType || 'percent';
      syncCouponTypeUI();
      valEl.value = couponToEdit.discountType === 'free' ? '' : String(couponToEdit.discountValue || '');
      maxEl.value = couponToEdit.maxUses != null ? String(couponToEdit.maxUses) : '';
      expEl.value = couponToEdit.expiresAt ? formatISOInArgentina(couponToEdit.expiresAt) : '';
      singleEl.checked = Boolean(couponToEdit.singleUsePerClient);
      activeEl.checked = Boolean(couponToEdit.active);
      if (Array.isArray(couponToEdit.eligibleServiceIds) && couponToEdit.eligibleServiceIds.length) {
        setCouponScopeMode('selected', couponToEdit.eligibleServiceIds);
      } else {
        setCouponScopeMode('all');
      }
    } else {
      idEl.value = '';
      titleEl.textContent = 'Nuevo cupón';
      saveBtn.textContent = 'Guardar cupón';
      codeEl.value = '';
      descEl.value = '';
      typeEl.value = 'percent';
      syncCouponTypeUI();
      valEl.value = '';
      maxEl.value = '';
      expEl.value = '';
      singleEl.checked = true;
      activeEl.checked = true;
      setCouponScopeMode('all');
    }

    form.hidden = false;
    form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    codeEl.focus();
  }

  function closeCouponForm() {
    const form = document.getElementById('adminCouponForm');
    if (form) form.hidden = true;
    const errEl = document.getElementById('cpnFormError');
    if (errEl) errEl.textContent = '';
  }

  async function handleSaveCouponSubmit(e) {
    e.preventDefault();
    const errEl = document.getElementById('cpnFormError');
    const saveBtn = document.getElementById('btnSaveCoupon');
    if (errEl) errEl.textContent = '';

    let eligibleServiceIds = [];
    if (cpnScopeMode === 'selected') {
      eligibleServiceIds = Array.from(
        document.querySelectorAll('#cpnServicesCheckboxes input[type="checkbox"]:checked')
      ).map((cb) => cb.value);
      if (!eligibleServiceIds.length) {
        if (errEl) errEl.textContent = 'Seleccioná al menos un servicio elegible (o cambiá a "Todos los servicios").';
        return;
      }
    }

    const payload = {
      id: document.getElementById('cpnFormId').value.trim() || null,
      code: document.getElementById('cpnCode').value,
      description: document.getElementById('cpnDesc').value,
      discountType: document.getElementById('cpnType').value,
      discountValue: document.getElementById('cpnValue').value,
      maxUses: document.getElementById('cpnMaxUses').value,
      expiresDate: document.getElementById('cpnExpires').value,
      singleUsePerClient: document.getElementById('cpnSingleUse').checked,
      active: document.getElementById('cpnActive').checked,
      eligibleServiceIds,
    };

    const prevText = saveBtn.textContent;
    saveBtn.disabled = true;
    saveBtn.textContent = 'Guardando...';
    const res = await DB.saveCoupon(payload, currentUser);
    saveBtn.disabled = false;
    saveBtn.textContent = prevText;

    if (!res.ok) {
      if (errEl) errEl.textContent = res.error;
      return;
    }

    closeCouponForm();
    renderAdminCoupons();
    showNotif(
      res.isNew ? 'Cupón creado' : 'Cupón actualizado',
      `El código ${res.coupon.code} ya está listo para usar al reservar.`
    );
  }

  function renderAdminCoupons() {
    const list = document.getElementById('adminCouponsList');
    const notice = document.getElementById('adminCouponsSetupNotice');
    if (notice) notice.hidden = DB.isCouponsCloudReady();
    if (!list) return;

    const coupons = DB.getCoupons();
    if (!coupons.length) {
      list.innerHTML = '<p class="admin-empty">Todavía no creaste cupones. Tocá "🎟️ Crear nuevo cupón".</p>';
      return;
    }

    const svcNameMap = new Map(getAllBookableOptions().map((o) => [o.id, o.name]));
    list.innerHTML = coupons
      .map((c) => {
        const isConfirmingDel = pendingDeleteCouponId === c.id;
        const expired = c.expiresAt && Date.parse(c.expiresAt) < Date.now();
        const exhausted = c.maxUses != null && c.usedCount >= c.maxUses;
        const statusCls = !c.active || expired || exhausted ? 'rejected' : 'approved';
        const statusLabel = !c.active
          ? 'Pausado'
          : expired
            ? 'Vencido'
            : exhausted
              ? 'Agotado'
              : 'Activo';

        const benefitText =
          c.discountType === 'free'
            ? '🎁 Servicio GRATIS (100%)'
            : c.discountType === 'fixed'
              ? `💵 ${formatARS(c.discountValue)} OFF`
              : `🏷️ ${c.discountValue}% OFF`;

        const usageText =
          c.maxUses != null
            ? `Cupos: ${c.usedCount} / ${c.maxUses}`
            : `Usos: ${c.usedCount} (Ilimitado)`;
        const singleText = c.singleUsePerClient ? '1 uso por cliente' : 'Múltiples usos por cliente';
        const expText = c.expiresAt ? ` · Vence: ${formatISOInArgentina(c.expiresAt)}` : '';

        const scopeText =
          Array.isArray(c.eligibleServiceIds) && c.eligibleServiceIds.length
            ? `Aplica en: ${c.eligibleServiceIds.map((id) => svcNameMap.get(id) || id).join(', ')}`
            : 'Aplica en: Todos los servicios';

        const actionsHTML = isConfirmingDel
          ? `
            <span class="svc-admin-card-meta">¿Eliminar este cupón?</span>
            <button type="button" class="svc-btn-del-confirm" data-confirm-del-cpn="${escapeHTML(c.id)}">Sí, eliminar</button>
            <button type="button" class="svc-btn-edit" data-cancel-del-cpn="true">Cancelar</button>
          `
          : `
            <button type="button" class="svc-btn-edit" data-toggle-cpn="${escapeHTML(c.id)}">${c.active ? '⏸ Pausar' : '▶ Activar'}</button>
            <button type="button" class="svc-btn-edit" data-edit-cpn="${escapeHTML(c.id)}">✏️ Editar</button>
            <button type="button" class="svc-btn-del" data-ask-del-cpn="${escapeHTML(c.id)}">🗑️ Eliminar</button>
          `;

        return `
          <div class="svc-admin-card">
            <div class="svc-admin-card-top">
              <span class="cpn-code-pill">${escapeHTML(c.code)}</span>
              <span class="status-badge ${statusCls}">${statusLabel}</span>
            </div>
            <div class="svc-admin-card-meta"><strong>${benefitText}</strong>${c.description ? ` · ${escapeHTML(c.description)}` : ''}</div>
            <div class="svc-admin-card-meta">${escapeHTML(scopeText)}</div>
            <div class="svc-admin-card-meta">${escapeHTML(usageText)} · ${escapeHTML(singleText)}${escapeHTML(expText)}</div>
            <div class="svc-admin-card-actions">${actionsHTML}</div>
          </div>
        `;
      })
      .join('');

    list.querySelectorAll('[data-toggle-cpn]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await DB.toggleCouponActive(btn.dataset.toggleCpn, currentUser);
        if (!res.ok) {
          showNotif('Error', res.error);
          return;
        }
        renderAdminCoupons();
        showNotif('Cupón actualizado', `${res.coupon.code}: ${res.coupon.active ? 'Activo' : 'Pausado'}.`);
      });
    });

    list.querySelectorAll('[data-edit-cpn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cpn = DB.getCoupons().find((c) => c.id === btn.dataset.editCpn);
        if (cpn) openCouponForm(cpn);
      });
    });

    list.querySelectorAll('[data-ask-del-cpn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pendingDeleteCouponId = btn.dataset.askDelCpn;
        renderAdminCoupons();
      });
    });

    list.querySelectorAll('[data-cancel-del-cpn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pendingDeleteCouponId = null;
        renderAdminCoupons();
      });
    });

    list.querySelectorAll('[data-confirm-del-cpn]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const cpnId = btn.dataset.confirmDelCpn;
        btn.disabled = true;
        btn.textContent = 'Eliminando...';
        const res = await DB.deleteCoupon(cpnId, currentUser);
        pendingDeleteCouponId = null;
        if (!res.ok) {
          showNotif('Error', res.error);
          renderAdminCoupons();
          return;
        }
        renderAdminCoupons();
        showNotif('Cupón eliminado', `El código ${res.deleted.code} fue eliminado.`);
      });
    });
  }

  /* ---------- Registro de Emails al Admin ---------- */
  function renderAdminNotifications() {
    const list = document.getElementById('adminNotifList');
    if (!list) return;
    const notifs = DB.getNotifications();
    if (!notifs.length) {
      list.innerHTML = '<p class="admin-empty">Todavía no se enviaron notificaciones de turnos.</p>';
      return;
    }

    list.innerHTML = notifs
      .map((n) => {
        const isClient = n.recipientRole === 'client';
        const roleTag = isClient
          ? '<span class="notif-role-tag client">Cliente</span>'
          : '<span class="notif-role-tag">Admin</span>';
        const statusCls = n.deliveryStatus === 'sent' ? 'approved' : 'pending';
        const statusText = n.deliveryStatus === 'sent' ? 'Enviado' : 'Pendiente / Manual';
        const mailtoHref = `mailto:${encodeURIComponent(n.to)}?subject=${encodeURIComponent(n.subject)}&body=${encodeURIComponent(n.body)}`;
        const reasonLine = n.reason
          ? `<div class="rejection-reason-note">Motivo: ${escapeHTML(n.reason)}</div>`
          : '';
        const dateRowHTML = n.dateLabel
          ? `<div class="admin-detail">📅 ${escapeHTML(n.dayName)} ${escapeHTML(n.dateLabel)}${n.time ? ` · ⏰ ${escapeHTML(n.time)}` : ''}</div>`
          : '';
        const bookingActionsHTML = n.bookingId
          ? `
              <button type="button" class="notif-log-link" data-jump-booking="${escapeHTML(n.bookingId)}">Ir al turno</button>
              <button type="button" class="notif-log-link" data-resend-notif="${escapeHTML(n.id)}">Reenviar email</button>
            `
          : '';
        return `
          <div class="notif-log-card">
            <div class="admin-item-top">
              <div>
                ${roleTag}<strong>${escapeHTML(n.statusLabel || n.clientName)}</strong>
              </div>
              <span class="status-badge ${statusCls}">${statusText}</span>
            </div>
            <div class="admin-detail">✉️ Para: ${escapeHTML(n.to)} (${escapeHTML(n.clientName)})</div>
            ${dateRowHTML}
            ${reasonLine}
            <div class="admin-detail">${escapeHTML(n.deliveryDetail || '')}</div>
            <div class="notif-log-actions">
              ${bookingActionsHTML}
              <a class="notif-log-link" href="${mailtoHref}">Abrir en app de mail</a>
            </div>
          </div>
        `;
      })
      .join('');

    list.querySelectorAll('[data-jump-booking]').forEach((btn) => {
      btn.addEventListener('click', () => {
        highlightedBookingId = btn.dataset.jumpBooking;
        adminStatusFilter = 'all';
        document.querySelectorAll('#adminStatusFilters .admin-filter').forEach((f) => {
          f.classList.toggle('active', f.dataset.statusFilter === 'all');
        });
        switchAdminTab('bookings');
      });
    });

    list.querySelectorAll('[data-resend-notif]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        btn.textContent = 'Enviando...';
        const res = await DB.resendNotification(btn.dataset.resendNotif);
        renderAdminNotifications();
        showNotif(
          res.ok ? 'Email reenviado' : 'No se pudo reenviar',
          res.ok ? 'El correo se reenvió correctamente.' : res.error
        );
      });
    });
  }

  /* ---------- Deep-link desde el email del admin (?adminReview=ID) ---------- */
  function handleAdminReviewDeepLink() {
    const params = new URLSearchParams(window.location.search);
    const reviewId = params.get('adminReview');
    if (!reviewId) return;

    // Limpiar el parámetro de la URL para que no quede pegado ni se comparta por error
    params.delete('adminReview');
    const cleanQuery = params.toString();
    const cleanUrl = `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}${window.location.hash}`;
    if (window.history && typeof window.history.replaceState === 'function') {
      window.history.replaceState({}, document.title, cleanUrl);
    }

    highlightedBookingId = reviewId;
    adminActiveTab = 'bookings';
    adminStatusFilter = 'all';

    if (isAdminSession()) {
      toggleAdminPanel(true);
      switchAdminTab('bookings');
      showNotif('Revisión de turno', 'Elegí Aceptar o Rechazar en el turno resaltado.');
    } else {
      openAuthModal('login', {
        openAdminOnSuccess: true,
        prefillEmail: DB.getAdminEmail(),
      });
      showNotif('Acceso administrador', 'Iniciá sesión con tu clave y PIN para confirmar o denegar el turno.');
    }
  }

  /* =========================================================
     MENÚ MÓVIL Y EVENTOS
     ========================================================= */
  function setupMobileNav() {
    const toggle = document.getElementById('navToggle');
    const nav = document.getElementById('mainNav');
    if (!toggle || !nav) return;

    toggle.addEventListener('click', () => {
      const open = nav.classList.toggle('open');
      toggle.setAttribute('aria-expanded', String(open));
      toggle.textContent = open ? '✕' : '☰';
    });

    nav.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        nav.classList.remove('open');
        toggle.setAttribute('aria-expanded', 'false');
        toggle.textContent = '☰';
      });
    });
  }

  function bindAuthEvents() {
    // Acceso desde paso 3 (Datos del cliente)
    document.getElementById('btnOpenAuthStep2').addEventListener('click', () => {
      if (currentUser) {
        handleLogout();
      } else {
        openAuthModal('login');
      }
    });

    // Cerrar modales
    document.getElementById('btnCloseAuth').addEventListener('click', closeAuthModal);
    document.getElementById('authModal').addEventListener('click', (e) => {
      if (e.target.id === 'authModal') closeAuthModal();
    });
    document.getElementById('btnCloseClientBookings').addEventListener('click', closeClientBookingsModal);
    document.getElementById('clientBookingsModal').addEventListener('click', (e) => {
      if (e.target.id === 'clientBookingsModal') closeClientBookingsModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!document.getElementById('authModal').hidden) closeAuthModal();
        if (!document.getElementById('clientBookingsModal').hidden) closeClientBookingsModal();
      }
    });

    // Pestañas y enlaces internos del modal
    document.querySelectorAll('.auth-tab').forEach((tab) => {
      tab.addEventListener('click', () => switchAuthView(tab.dataset.authTab));
    });
    document.getElementById('btnGoRegister').addEventListener('click', () => switchAuthView('register'));
    document.getElementById('btnGoLoginFromReg').addEventListener('click', () => switchAuthView('login'));
    document.getElementById('btnGoReset').addEventListener('click', () => switchAuthView('reset'));
    document.getElementById('btnGoLoginFromReset').addEventListener('click', () => switchAuthView('login'));

    // Mostrar PIN automáticamente si el email ingresado es del admin
    ['input', 'blur'].forEach((evt) => {
      document.getElementById('loginEmail').addEventListener(evt, () => {
        checkAdminPinVisibility('loginEmail', 'loginPinGroup');
      });
      document.getElementById('resetEmail').addEventListener(evt, () => {
        checkAdminPinVisibility('resetEmail', 'resetPinGroup');
      });
    });

    // Envío de formularios
    document.getElementById('authViewLogin').addEventListener('submit', handleLoginSubmit);
    document.getElementById('authViewRegister').addEventListener('submit', handleRegisterSubmit);
    document.getElementById('authViewReset').addEventListener('submit', handleResetSubmit);
  }

  function bindEvents() {
    document.querySelectorAll('[data-scroll-to]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = document.getElementById(btn.dataset.scrollTo);
        if (target) target.scrollIntoView({ behavior: 'smooth' });
      });
    });

    document.getElementById('calPrev').addEventListener('click', () => changeMonth(-1));
    document.getElementById('calNext').addEventListener('click', () => changeMonth(1));

    document.getElementById('btn0').addEventListener('click', () => goStep(1));
    document.getElementById('btnBack1').addEventListener('click', () => goStep(0));
    document.getElementById('btn1').addEventListener('click', () => goStep(2));
    document.getElementById('btnBack2').addEventListener('click', () => goStep(1));
    document.getElementById('btn2').addEventListener('click', () => goStep(3));
    document.getElementById('btnBack3').addEventListener('click', () => goStep(2));
    document.getElementById('btn3').addEventListener('click', () => goStep(4));
    document.getElementById('btnResetApp').addEventListener('click', resetBookingFlow);

    document.getElementById('btnMercadoPago').addEventListener('click', () => {
      const pay = DB.getPaymentSettings();
      if (pay.mpLink) {
        window.open(pay.mpLink, '_blank', 'noopener,noreferrer');
      } else if (pay.mpAlias) {
        showNotif('Alias Mercado Pago', `Podés transferir al alias ${pay.mpAlias} (${pay.mpHolder}).`);
      } else {
        showNotif(
          'Mercado Pago',
          'Todavía falta cargar el link o alias de Mercado Pago desde el panel del dueño. Podés coordinar el pago por WhatsApp.'
        );
      }
    });

    document.getElementById('btnCopyAlias').addEventListener('click', () => {
      const pay = DB.getPaymentSettings();
      if (!pay.mpAlias) return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(pay.mpAlias).then(
          () => showNotif('Alias copiado', `Se copió "${pay.mpAlias}" al portapapeles.`),
          () => showNotif('Alias Mercado Pago', `Copiá manualmente: ${pay.mpAlias}`)
        );
      } else {
        showNotif('Alias Mercado Pago', `Copiá manualmente: ${pay.mpAlias}`);
      }
    });

    ['fNombre', 'fApellido', 'fTel', 'fEmail', 'fNota'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', () => {
        if ((id === 'fEmail' || id === 'fTel') && state.appliedCoupon) {
          clearAppliedCouponUI('Cambiaste tus datos de contacto. Volvé a aplicar el cupón en el paso de pago.');
        }
        validateForm(false);
      });
      el.addEventListener('blur', () => {
        el.dataset.touched = 'true';
        validateForm(false);
      });
    });

    document.querySelectorAll('.pay-card').forEach((card) => {
      card.addEventListener('click', () => {
        selectPayment(card.dataset.payment, card);
      });
    });

    // Cupón en Paso 4 (Pago)
    document.getElementById('btnApplyCoupon')?.addEventListener('click', handleApplyCoupon);
    document.getElementById('btnRemoveCoupon')?.addEventListener('click', handleRemoveCoupon);
    document.getElementById('couponCodeInput')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleApplyCoupon();
      }
    });

    document.getElementById('btnLoyaltyLogin')?.addEventListener('click', () => {
      openAuthModal('login');
    });

    // Panel del dueño
    document.getElementById('openOwnerBtn').addEventListener('click', () => toggleAdminPanel());
    document.getElementById('closeAdminBtn').addEventListener('click', () => toggleAdminPanel(false));
    document.getElementById('btnAdminLoginPrompt').addEventListener('click', () => {
      toggleAdminPanel(false);
      openAuthModal('login', { openAdminOnSuccess: true, prefillEmail: DB.getAdminEmail() });
    });
    document.getElementById('adminSearch').addEventListener('input', renderAdminList);

    // Pestañas y filtros del panel admin
    document.querySelectorAll('#adminTabs .admin-tab').forEach((tab) => {
      tab.addEventListener('click', () => switchAdminTab(tab.dataset.adminTab));
    });
    document.querySelectorAll('#adminStatusFilters .admin-filter').forEach((btn) => {
      btn.addEventListener('click', () => {
        adminStatusFilter = btn.dataset.statusFilter;
        document.querySelectorAll('#adminStatusFilters .admin-filter').forEach((f) => {
          f.classList.toggle('active', f === btn);
        });
        renderAdminList();
      });
    });

    // Controles de disponibilidad (admin)
    document.getElementById('btnSaveHours').addEventListener('click', async () => {
      const openH = Number(document.getElementById('schOpenHour').value);
      const closeH = Number(document.getElementById('schCloseHour').value);
      const res = await DB.updateWorkingHours(openH, closeH, currentUser);
      if (!res.ok) {
        showNotif('Horario inválido', res.error);
        return;
      }
      renderAdminSchedule();
      refreshBookingCalendarIfNeeded();
      showNotif('Horario guardado', `Atención configurada de ${String(openH).padStart(2, '0')}:00 a ${String(closeH).padStart(2, '0')}:00.`);
    });

    document.getElementById('btnAddBlockedDate').addEventListener('click', async () => {
      const dateInput = document.getElementById('schBlockDate');
      const reasonInput = document.getElementById('schBlockReason');
      const res = await DB.addBlockedDate(dateInput.value, reasonInput.value, currentUser);
      if (!res.ok) {
        showNotif('Fecha inválida', res.error);
        return;
      }
      dateInput.value = '';
      reasonInput.value = '';
      renderAdminSchedule();
      refreshBookingCalendarIfNeeded();
      showNotif('Día bloqueado', 'Esa fecha quedó cerrada en el calendario de turnos.');
    });

    document.getElementById('schSlotDate').addEventListener('change', (e) => {
      renderAdminDaySlots(e.target.value);
    });

    // Gestión de servicios (admin)
    document.getElementById('btnNewService').addEventListener('click', () => openServiceForm(null));
    document.getElementById('btnCloseServiceForm').addEventListener('click', closeServiceForm);
    document.getElementById('btnCancelService').addEventListener('click', closeServiceForm);
    document.querySelectorAll('#svcEmojiPicks .svc-emoji-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const inp = document.getElementById('svcEmoji');
        if (inp) inp.value = btn.dataset.emoji;
      });
    });
    document.querySelectorAll('[data-svc-mode]').forEach((btn) => {
      btn.addEventListener('click', () => setServiceFormMode(btn.dataset.svcMode));
    });
    document.getElementById('btnAddVariantRow').addEventListener('click', () => addServiceVariantRow());
    document.getElementById('adminServiceForm').addEventListener('submit', handleSaveServiceSubmit);

    // Gestión de cupones (admin)
    document.getElementById('btnNewCoupon').addEventListener('click', () => openCouponForm(null));
    document.getElementById('btnCloseCouponForm').addEventListener('click', closeCouponForm);
    document.getElementById('btnCancelCoupon').addEventListener('click', closeCouponForm);
    document.getElementById('cpnType').addEventListener('change', syncCouponTypeUI);
    document.querySelectorAll('[data-cpn-scope]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const currentChecked = Array.from(
          document.querySelectorAll('#cpnServicesCheckboxes input[type="checkbox"]:checked')
        ).map((cb) => cb.value);
        setCouponScopeMode(btn.dataset.cpnScope, currentChecked);
      });
    });
    document.getElementById('adminCouponForm').addEventListener('submit', handleSaveCouponSubmit);

    document.getElementById('btnResetPrices').addEventListener('click', async () => {
      const res = await DB.resetServicePrices(currentUser);
      if (!res.ok) {
        showNotif('Error', res.error);
        return;
      }
      applyStoredPrices();
      renderServices();
      renderAdminPrices();
      showNotif('Precios restaurados', 'Todos los servicios volvieron a sus precios base.');
    });

    document.getElementById('btnSavePayment').addEventListener('click', async () => {
      const res = await DB.updatePaymentSettings(
        {
          mpLink: document.getElementById('mpLinkInput').value,
          mpAlias: document.getElementById('mpAliasInput').value,
          mpHolder: document.getElementById('mpHolderInput').value,
        },
        currentUser
      );
      if (!res.ok) {
        showNotif('Error en Mercado Pago', res.error);
        return;
      }
      renderMercadoPagoConfirm();
      showNotif('Mercado Pago guardado', 'Los datos de cobro se actualizaron correctamente.');
    });

    document.getElementById('btnSendRemindersNow').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Enviando recordatorios...';
      const res = await DB.triggerTomorrowReminders();
      btn.disabled = false;
      btn.textContent = '🔔 Enviar recordatorios de mañana ahora';
      if (!res.ok) {
        showNotif('Recordatorios', res.error);
        return;
      }
      renderAdminNotifications();
      showNotif(
        'Recordatorios procesados',
        res.message ||
          (res.sent > 0
            ? `Se enviaron ${res.sent} recordatorio${res.sent > 1 ? 's' : ''} para mañana (${res.targetDate}).`
            : 'No había turnos confirmados pendientes de recordatorio para mañana.')
      );
    });

    document.getElementById('btnSendWinbackNow').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Buscando clientes (+15 días)...';
      const res = await DB.triggerWinbackReminders();
      btn.disabled = false;
      btn.textContent = '✂️ Enviar promos 15 días (10% OFF) ahora';
      if (!res.ok) {
        showNotif('Promo 15 días', res.error);
        return;
      }
      renderAdminNotifications();
      showNotif('Promo 15 días procesada', res.message || 'Proceso finalizado.');
    });

    bindAuthEvents();
  }

  function setupStickyHeaderLimit() {
    const header = document.querySelector('.site-header');
    const bookingSection = document.getElementById('reservar');
    if (!header || !bookingSection) return;

    let ticking = false;
    function updateHeaderVisibility() {
      const headerHeight = header.offsetHeight || 70;
      const reachedBooking = bookingSection.getBoundingClientRect().top <= headerHeight + 8;
      header.classList.toggle('header-hidden', reachedBooking);
      if (reachedBooking) {
        closeMobileNav();
      }
      ticking = false;
    }

    function onScrollOrResize() {
      if (!ticking) {
        window.requestAnimationFrame(updateHeaderVisibility);
        ticking = true;
      }
    }

    window.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });
    updateHeaderVisibility();
  }

  /* ---------- Bootstrap ---------- */
  document.addEventListener('DOMContentLoaded', async () => {
    const yearEl = document.getElementById('footerYear');
    if (yearEl) yearEl.textContent = String(new Date().getFullYear());

    const todayMin = getTodayISO();
    ['schBlockDate', 'schSlotDate', 'cpnExpires'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.min = todayMin;
    });

    setupMobileNav();
    setupStickyHeaderLimit();
    updateStampsUI();
    updateStepIndicators(0);
    bindEvents();

    // Pintado inicial inmediato con catálogo y horarios base (evita salto visual mientras sincroniza Supabase)
    renderServices();
    renderCalendar();
    renderLocationHours();

    // Abrir automáticamente modal de nueva contraseña cuando llega desde el mail de Supabase
    DB.onPasswordRecoveryLink(() => {
      openAuthModal('reset');
      resetVerified = true;
      document.getElementById('resetStepRequest').hidden = true;
      document.getElementById('resetStepNewPass').hidden = false;
      document.getElementById('resetIntroText').textContent = 'Elegí tu nueva contraseña para tu cuenta.';
      document.getElementById('btnResetSubmit').textContent = 'Guardar nueva contraseña';
      document.getElementById('resetNewPass').focus();
    });

    // Sincronizar en vivo con Supabase (precios, agenda, feriados, franjas ocupadas y sesión)
    await DB.syncFromCloud();
    currentUser = DB.getSession();
    bookings = DB.getBookings();

    applyStoredPrices();
    renderServices();
    renderCalendar();
    renderLocationHours();
    renderAuthUI();
    autofillBookingForm();
    handleAdminReviewDeepLink();
  });
})();
