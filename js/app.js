import { LocalDatabase } from "./db.js";
import {
  DEFAULT_STATE,
  DEFAULT_MESSAGE_TEMPLATES,
  SERVICE_CATEGORIES,
  PAYMENT_METHODS
} from "./seed.js";
import {
  escapeHtml,
  formatCurrency,
  formatDateFr,
  formatLongDateFr,
  addDaysIso,
  getWeekRangeIso,
  timeToMinutes,
  minutesToTime,
  daysSince,
  generateId
} from "./utils.js";

const db = new LocalDatabase();
let state = null;

const MONTH_LABELS = [
  "Jan", "Fév", "Mar", "Avr", "Mai", "Juin",
  "Juil", "Août", "Sep", "Oct", "Nov", "Déc"
];

const GCAL_START_HOUR = 9;
const GCAL_END_HOUR = 19;
const BASE_PX_PER_MIN = 1.15;

function getTodayIsoLocal() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const ui = {
  tab: "agenda",
  selectedDate: getTodayIsoLocal(),
  agendaMode: "day",
  agendaZoom: 1, // 0.75 à 1.6
  clientQuery: "",
  clientSegment: "all",
  serviceCategory: "Tout",
  campaignSegment: "inactive",
  campaignClientId: "",
  campaignTemplate: "relance",
  customCampaignBody: "",
  editingTemplate: false,
  comptaYear: "",
  comptaMonth: "",
  compareYearA: "",
  compareYearB: ""
};

function normalizeState(raw) {
  if (!Array.isArray(raw.expenses)) raw.expenses = [];
  if (!Array.isArray(raw.appointments)) raw.appointments = [];
  if (!Array.isArray(raw.campaigns)) raw.campaigns = [];
  raw.messageTemplates = {
    ...DEFAULT_MESSAGE_TEMPLATES,
    ...(raw.messageTemplates || {})
  };
  // Migration catégorie Soins Main/Pied -> Soins Mains/Pieds
  raw.services = (raw.services || []).map((s) => {
    const copy = { ...s };
    delete copy.description;
    if (copy.category === "Soins Main/Pied") copy.category = "Soins Mains/Pieds";
    return copy;
  });
  return raw;
}

function boot() {
  state = normalizeState(db.loadSync(DEFAULT_STATE));
  if (!ui.campaignClientId && state.clients[0]) {
    ui.campaignClientId = state.clients[0].id;
  }
  syncComptaDefaults();
  bindGlobalEvents();
  updateConnectivityStatus();
  render();
  db.hydrateFromIndexedDB(state, (hydrated) => {
    state = normalizeState(hydrated);
    syncComptaDefaults();
    render();
  });
}

function getAvailableYears() {
  const years = new Set();
  (state.appointments || []).forEach((a) => {
    if (a.date && a.date.length >= 4) years.add(a.date.slice(0, 4));
    if (a.paidDate && a.paidDate.length >= 4) years.add(a.paidDate.slice(0, 4));
  });
  (state.expenses || []).forEach((e) => {
    if (e.date && e.date.length >= 4) years.add(e.date.slice(0, 4));
  });
  if (ui.selectedDate && ui.selectedDate.length >= 4) years.add(ui.selectedDate.slice(0, 4));
  const sorted = [...years].sort((a, b) => b.localeCompare(a));
  return sorted.length > 0 ? sorted : [String(new Date().getFullYear())];
}

function syncComptaDefaults() {
  const years = getAvailableYears();
  const currentYear = String(new Date().getFullYear());
  if (!ui.comptaYear || !years.includes(ui.comptaYear)) {
    ui.comptaYear = years.includes(currentYear) ? currentYear : years[0];
  }
  if (!ui.comptaMonth) {
    ui.comptaMonth = (ui.selectedDate || getTodayIsoLocal()).slice(5, 7);
  }
  if (!ui.compareYearA || !years.includes(ui.compareYearA)) {
    ui.compareYearA = ui.comptaYear;
  }
  if (!ui.compareYearB || !years.includes(ui.compareYearB)) {
    const idxA = years.indexOf(ui.compareYearA);
    ui.compareYearB = years[idxA + 1] || years[0];
  }
}

function bindGlobalEvents() {
  window.addEventListener("online", updateConnectivityStatus);
  window.addEventListener("offline", updateConnectivityStatus);

  document.querySelectorAll("[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      ui.tab = btn.dataset.tab;
      document.querySelectorAll("[data-tab]").forEach((b) =>
        b.classList.toggle("active", b.dataset.tab === ui.tab)
      );
      render();
    });
  });

  document.getElementById("btnSettings").addEventListener("click", openSettingsSheet);
  document.getElementById("sheetOverlay").addEventListener("click", (e) => {
    if (e.target.id === "sheetOverlay") closeSheet();
  });
}

function updateConnectivityStatus() {
  const el = document.getElementById("syncBadge");
  if (!el) return;
  if (navigator.onLine) {
    el.className = "sync-badge";
    el.textContent = "● Base locale prête";
  } else {
    el.className = "sync-badge offline";
    el.textContent = "● Mode hors-ligne";
  }
}

function notify(message) {
  const el = document.getElementById("toastMsg");
  el.textContent = message;
  el.classList.add("visible");
  clearTimeout(notify._t);
  notify._t = setTimeout(() => el.classList.remove("visible"), 2400);
}

function getClientById(id) {
  return state.clients.find((c) => c.id === id) || null;
}

function getClientFullName(client) {
  if (!client) return "Cliente inconnue";
  return `${client.firstName || ""} ${client.lastName || ""}`.trim();
}

function hasMobileNumber(client) {
  const digits = (client?.phone || "").replace(/\D/g, "");
  return digits.length >= 10;
}

function getNextClientAppointment(clientId) {
  const nowIso = getTodayIsoLocal();
  const now = new Date();
  const nowHm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

  return (state.appointments || [])
    .filter((a) => {
      if (a.type === "personal" || a.status === "cancelled" || a.clientId !== clientId) return false;
      if (a.date > nowIso) return true;
      if (a.date === nowIso && (a.startTime || "00:00") >= nowHm) return true;
      return false;
    })
    .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime))[0] || null;
}

function getServicesByIds(ids = []) {
  return ids.map((id) => state.services.find((s) => s.id === id)).filter(Boolean);
}

function getLastAppointmentServiceIds(clientId) {
  const clientAppts = state.appointments
    .filter((a) => a.clientId === clientId && a.status !== "cancelled")
    .sort((a, b) => (b.date + b.startTime).localeCompare(a.date + a.startTime));
  if (clientAppts.length > 0 && Array.isArray(clientAppts[0].serviceIds) && clientAppts[0].serviceIds.length > 0) {
    return [...clientAppts[0].serviceIds];
  }
  return state.services[0] ? [state.services[0].id] : [];
}

function getPaymentAccountingDate(appt) {
  return appt.paidDate || appt.date || "";
}

function getStatusInfo(appt) {
  if (appt.type === "personal") {
    return { label: "Personnel", tagClass: "personal", cardClass: "personal", isPaid: false, isPending: false, isBon: false, isPersonal: true };
  }
  const method = appt.paymentMethod || "";
  if (appt.status === "cancelled") {
    return { label: "Annulé", tagClass: "danger", cardClass: "cancelled", isPaid: false, isPending: false, isBon: false };
  }
  if (method === "En attente" || appt.status === "pending") {
    return { label: "En attente", tagClass: "warn", cardClass: "pending", isPaid: false, isPending: true, isBon: false };
  }
  if (method === "Bon clinique" || appt.status === "bon") {
    return { label: "Bon clinique", tagClass: "bon", cardClass: "bon", isPaid: false, isPending: false, isBon: true };
  }
  if (appt.status === "paid" || ["Virement", "Virement clinique", "CB", "Chèque", "Espèces"].includes(method)) {
    return { label: method ? `✓ ${method}` : "✓ Encaissé", tagClass: "paid", cardClass: "paid", isPaid: true, isPending: false, isBon: false };
  }
  return { label: "Confirmé", tagClass: "confirmed", cardClass: "", isPaid: false, isPending: false, isBon: false };
}

function getPxPerMin() {
  return BASE_PX_PER_MIN * ui.agendaZoom;
}

function render() {
  const bName = state.profile.businessName || "Mon Institut";
  const brandEl = document.getElementById("brandNameTitle");
  if (brandEl) brandEl.textContent = bName;
  const logoEl = document.querySelector(".brand-logo");
  if (logoEl) {
    const parts = bName.trim().split(/\s+/);
    logoEl.textContent = parts.length >= 2
      ? (parts[0][0] + parts[1][0]).toUpperCase()
      : bName.slice(0, 2).toUpperCase() || "MI";
  }
  const sub = document.getElementById("headerSub");
  if (sub) {
    sub.textContent = `${bName} • ${state.clients.length} clientes • Stockage téléphone`;
  }

  const root = document.getElementById("viewRoot");
  if (ui.tab === "agenda") root.innerHTML = renderAgendaView();
  else if (ui.tab === "clients") root.innerHTML = renderClientsView();
  else if (ui.tab === "services") root.innerHTML = renderServicesView();
  else if (ui.tab === "marketing") root.innerHTML = renderMarketingView();
  else if (ui.tab === "accounting") {
    syncComptaDefaults();
    root.innerHTML = renderAccountingView();
  }

  attachViewHandlers();
}

function layoutDayEvents(dayAppts) {
  const sorted = [...dayAppts].sort((a, b) => {
    const diff = timeToMinutes(a.startTime) - timeToMinutes(b.startTime);
    if (diff !== 0) return diff;
    return Number(b.duration || 45) - Number(a.duration || 45);
  });

  const clusters = [];
  let currentCluster = [];
  let clusterEnd = -1;

  sorted.forEach((ev) => {
    const start = timeToMinutes(ev.startTime);
    const end = Math.max(start + 15, start + Number(ev.duration || 45));
    if (currentCluster.length === 0 || start < clusterEnd) {
      currentCluster.push({ ev, start, end });
      clusterEnd = Math.max(clusterEnd, end);
    } else {
      clusters.push(currentCluster);
      currentCluster = [{ ev, start, end }];
      clusterEnd = end;
    }
  });
  if (currentCluster.length > 0) clusters.push(currentCluster);

  const placed = [];
  clusters.forEach((cluster) => {
    const colEnds = [];
    cluster.forEach((item) => {
      let colIndex = colEnds.findIndex((endMin) => endMin <= item.start);
      if (colIndex === -1) {
        colIndex = colEnds.length;
        colEnds.push(item.end);
      } else {
        colEnds[colIndex] = item.end;
      }
      placed.push({ ...item, colIndex, totalCols: 1 });
    });
    const totalCols = Math.max(1, colEnds.length);
    placed.forEach((p) => {
      if (cluster.some((c) => c.ev.id === p.ev.id)) p.totalCols = totalCols;
    });
  });

  return placed;
}

function renderGoogleCalendarGrid(days, mode) {
  const isWeek = mode === "week";
  const gridModeClass = isWeek ? "week-mode" : "day-mode";
  const pxPerMin = getPxPerMin();
  const totalMinutes = (GCAL_END_HOUR - GCAL_START_HOUR) * 60;
  const gridHeight = Math.round(totalMinutes * pxPerMin);
  const todayIso = getTodayIsoLocal();
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const nowTopPx = Math.round((nowMin - GCAL_START_HOUR * 60) * pxPerMin);

  const hours = [];
  for (let h = GCAL_START_HOUR; h <= GCAL_END_HOUR; h++) hours.push(h);

  const headerCells = days.map((dayIso) => {
    const [y, m, d] = dayIso.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    const dow = dt.toLocaleDateString("fr-FR", { weekday: "short" }).replace(/\.$/, "");
    const dom = dt.getDate();
    const dayApptsCount = state.appointments.filter((a) => a.date === dayIso && a.status !== "cancelled").length;
    const isToday = dayIso === todayIso;
    const isSelected = dayIso === ui.selectedDate;
    return `
      <div class="gcal-day-head ${isToday ? "is-today" : ""} ${isSelected ? "selected" : ""}" data-action="gcal-select-day" data-val="${dayIso}">
        <span class="gcal-dow">${escapeHtml(dow)}</span>
        <span class="gcal-dom">${dom}</span>
        <span class="gcal-day-count">${dayApptsCount > 0 ? `${dayApptsCount} RDV` : ""}</span>
      </div>
    `;
  }).join("");

  const timeColHtml = hours.map((h) => {
    const topPx = Math.round((h - GCAL_START_HOUR) * 60 * pxPerMin);
    return `<div class="gcal-hour-label" style="top:${topPx}px;">${String(h).padStart(2, "0")}h</div>`;
  }).join("");

  const dayColsHtml = days.map((dayIso) => {
    const dayAppts = state.appointments.filter((a) => a.date === dayIso);
    const laidOut = layoutDayEvents(dayAppts);
    const isSelectedCol = dayIso === ui.selectedDate;

    // Précision au 1/4 d'heure (15 min)
    const slotButtons = [];
    for (let min = GCAL_START_HOUR * 60; min < GCAL_END_HOUR * 60; min += 15) {
      const topPx = Math.round((min - GCAL_START_HOUR * 60) * pxPerMin);
      const slotH = Math.max(10, Math.round(15 * pxPerMin));
      const isHour = min % 60 === 0;
      const hhmm = minutesToTime(min);
      slotButtons.push(
        `<button type="button" class="gcal-slot-btn ${isHour ? "hour-line" : ""}" style="top:${topPx}px;height:${slotH}px;" data-action="gcal-slot-new" data-date="${dayIso}" data-time="${hhmm}" title="Nouveau RDV le ${formatDateFr(dayIso)} à ${hhmm}"></button>`
      );
    }

    const eventsHtml = laidOut.map(({ ev, start, end, colIndex, totalCols }) => {
      const clampedStart = Math.max(GCAL_START_HOUR * 60, start);
      const clampedEnd = Math.min(GCAL_END_HOUR * 60, Math.max(clampedStart + 15, end));
      const topPx = Math.round((clampedStart - GCAL_START_HOUR * 60) * pxPerMin) + 1;
      const heightPx = Math.max(18, Math.round((clampedEnd - clampedStart) * pxPerMin) - 2);
      const widthPct = 100 / totalCols;
      const leftPct = colIndex * widthPct;

      const isPersonal = ev.type === "personal";
      const client = isPersonal ? null : getClientById(ev.clientId);
      const services = isPersonal ? [] : getServicesByIds(ev.serviceIds);
      const st = getStatusInfo(ev);
      const endFormatted = minutesToTime(start + Number(ev.duration || 45));
      const titleLabel = isPersonal ? (ev.title || "Rendez-vous personnel") : getClientFullName(client);
      const isQuarterHour = Number(ev.duration) <= 15;

      return `
        <div
          class="gcal-event ${st.cardClass}"
          style="top:${topPx}px;height:${heightPx}px;left:calc(${leftPct}% + 2px);width:calc(${widthPct}% - 4px);"
          data-action="gcal-open-event"
          data-id="${ev.id}"
        >
          <div class="gcal-ev-title">${escapeHtml(titleLabel)}</div>
          ${!isQuarterHour ? `
            <div class="gcal-ev-meta">${escapeHtml(ev.startTime)}–${escapeHtml(endFormatted)} • ${escapeHtml(isPersonal ? (ev.notes || "Personnel") : (services.map((s) => s.name).join(" + ") || "Soin"))}</div>
          ` : ""}
        </div>
      `;
    }).join("");

    const nowLineHtml = (dayIso === todayIso && nowMin >= GCAL_START_HOUR * 60 && nowMin <= GCAL_END_HOUR * 60)
      ? `<div class="gcal-now-line" style="top:${nowTopPx}px;"><span class="gcal-now-dot"></span></div>`
      : "";

    return `
      <div class="gcal-day-col ${isSelectedCol ? "selected-col" : ""}" style="height:${gridHeight}px;">
        ${slotButtons.join("")}
        ${eventsHtml}
        ${nowLineHtml}
      </div>
    `;
  }).join("");

  return `
    <div class="gcal-scroll-area" id="gcalScrollArea">
      <div class="gcal-grid-wrapper ${gridModeClass}">
        <div class="gcal-header-row ${gridModeClass}">
          <div class="gcal-corner-cell">9h–19h</div>
          ${headerCells}
        </div>
        <div class="gcal-body-grid ${gridModeClass}" style="height:${gridHeight}px;">
          <div class="gcal-time-col" style="height:${gridHeight}px;">${timeColHtml}</div>
          ${dayColsHtml}
        </div>
      </div>
    </div>
  `;
}

function getReminderEveDateTime(appt) {
  if (!appt?.date) return null;
  return { date: addDaysIso(appt.date, -1), time: "11:00" };
}

function buildReminderSmsText(client, appt) {
  const bName = state.profile.businessName || "Mon Institut";
  const srvs = getServicesByIds(appt.serviceIds).map((s) => s.name).join(" + ") || "votre soin";
  return `Bonjour ${client?.firstName || ""} ✨ Rappel de ${bName} : votre rendez-vous (${srvs}) est prévu demain ${formatDateFr(appt.date)} à ${appt.startTime}. À très vite !`;
}

function openAppointmentDetailSheet(apptId) {
  const appt = state.appointments.find((a) => a.id === apptId);
  if (!appt) return;
  const startMin = timeToMinutes(appt.startTime);
  const endTime = minutesToTime(startMin + Number(appt.duration || 45));
  const st = getStatusInfo(appt);

  if (appt.type === "personal") {
    openSheet(`
      <div class="sheet-head">
        <h2>Rendez-vous personnel</h2>
        <button class="btn btn-subtle btn-sm" id="btnCloseSheet">✕</button>
      </div>
      <span class="time-pill">${formatDateFr(appt.date)} • ${escapeHtml(appt.startTime)} → ${escapeHtml(endTime)} (${appt.duration} min)</span>
      <h3 class="card-title" style="margin-top:8px;">${escapeHtml(appt.title || "Rendez-vous personnel")}</h3>
      ${appt.notes ? `<p class="card-sub" style="margin-top:10px;">📝 ${escapeHtml(appt.notes)}</p>` : ""}
      <div class="btn-row" style="margin-top:16px;">
        <button type="button" class="btn btn-outline btn-sm" id="btnSheetEditAppt">Modifier</button>
        <button type="button" class="btn btn-danger btn-sm" id="btnSheetDelAppt">Supprimer</button>
      </div>
    `);
    document.getElementById("btnCloseSheet").onclick = closeSheet;
    document.getElementById("btnSheetEditAppt").onclick = () => openAppointmentSheet(appt.id);
    document.getElementById("btnSheetDelAppt").onclick = () => {
      state.appointments = state.appointments.filter((a) => a.id !== appt.id);
      db.persist(state);
      closeSheet();
      notify("Rendez-vous personnel supprimé");
      render();
    };
    return;
  }

  const client = getClientById(appt.clientId);
  const services = getServicesByIds(appt.serviceIds);
  const reminder = getReminderEveDateTime(appt);
  const canSms = hasMobileNumber(client);
  const smsBody = buildReminderSmsText(client, appt);
  const cleanPhone = (client?.phone || "").replace(/\s+/g, "");
  const smsUri = `sms:${encodeURIComponent(cleanPhone)}?body=${encodeURIComponent(smsBody)}`;

  openSheet(`
    <div class="sheet-head">
      <h2>Détails du rendez-vous</h2>
      <button class="btn btn-subtle btn-sm" id="btnCloseSheet">✕</button>
    </div>
    <div class="card-head" style="margin-bottom:10px;">
      <div>
        <span class="time-pill">${formatDateFr(appt.date)} • ${escapeHtml(appt.startTime)} → ${escapeHtml(endTime)} (${appt.duration} min)</span>
        <h3 class="card-title" style="margin-top:8px;">${escapeHtml(getClientFullName(client))}</h3>
        <p class="card-sub">${client?.city ? escapeHtml(client.city) + " • " : ""}<strong>${formatCurrency(appt.totalPrice)}</strong></p>
      </div>
      <span class="status-tag ${st.tagClass}">${escapeHtml(st.label)}</span>
    </div>

    <div class="service-tags" style="margin-bottom:10px;">
      ${services.map((s) => `<span class="service-chip">${escapeHtml(s.name)} (${s.duration} min • ${formatCurrency(s.price)})</span>`).join("")}
    </div>

    <div class="meta-strip">
      <span>📱 Rappel SMS veille 11h00 : <strong>${appt.smsReminderEnabled && canSms ? `Programmé le ${formatDateFr(reminder.date)} à 11:00` : canSms ? "Désactivé" : "N° mobile absent"}</strong></span>
      ${appt.smsReminderEnabled && canSms ? `<a class="btn btn-gold btn-sm" href="${smsUri}">Préparer SMS</a>` : ""}
    </div>

    ${appt.notes ? `<p class="card-sub" style="margin-top:10px;">📝 ${escapeHtml(appt.notes)}</p>` : ""}

    <div class="btn-row" style="margin-top:16px;">
      ${appt.status !== "cancelled" && !st.isPaid ? `<button type="button" class="btn btn-emerald btn-sm" id="btnSheetPayAppt">Encaisser</button>` : ""}
      <button type="button" class="btn btn-outline btn-sm" id="btnSheetEditAppt">Modifier</button>
      <button type="button" class="btn btn-danger btn-sm" id="btnSheetDelAppt">Supprimer</button>
    </div>
  `);

  document.getElementById("btnCloseSheet").onclick = closeSheet;
  const payBtn = document.getElementById("btnSheetPayAppt");
  if (payBtn) payBtn.onclick = () => openPaymentSheet(appt.id, () => openAppointmentDetailSheet(appt.id));
  document.getElementById("btnSheetEditAppt").onclick = () => openAppointmentSheet(appt.id);
  document.getElementById("btnSheetDelAppt").onclick = () => {
    state.appointments = state.appointments.filter((a) => a.id !== appt.id);
    db.persist(state);
    closeSheet();
    notify("Rendez-vous supprimé");
    render();
  };
}

function renderAgendaView() {
  const mode = ui.agendaMode === "week" ? "week" : "day";
  const week = getWeekRangeIso(ui.selectedDate);
  const days = mode === "week" ? week.days : [ui.selectedDate];
  const zoomPct = Math.round(ui.agendaZoom * 100);

  const rangeTitle = mode === "week"
    ? `${formatLongDateFr(week.start)} – ${formatLongDateFr(week.end)}`
    : formatLongDateFr(ui.selectedDate);

  const upcomingReminders = (state.appointments || [])
    .filter((a) => a.type !== "personal" && a.status !== "cancelled" && a.smsReminderEnabled)
    .filter((a) => hasMobileNumber(getClientById(a.clientId)))
    .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime))
    .slice(0, 5);

  return `
    <div class="view-head">
      <div><h2 class="view-title">Agenda</h2></div>
      <button class="btn btn-primary" data-action="new-appt">+ Rendez-vous</button>
    </div>

    <button type="button" class="fab-mobile-add" data-action="new-appt" aria-label="Ajouter un rendez-vous">+</button>

    <div class="gcal-shell">
      <div class="gcal-toolbar">
        <div class="gcal-nav-group">
          <button type="button" class="gcal-today-btn" data-action="gcal-today">Aujourd'hui</button>
          <button type="button" class="btn btn-subtle btn-sm" data-action="prev-period">◀</button>
          <button type="button" class="btn btn-subtle btn-sm" data-action="next-period">▶</button>
          <span class="gcal-range-title">${escapeHtml(rangeTitle)}</span>
        </div>

        <div class="gcal-date-mode-group">
          <input type="date" id="jumpDateInput" value="${ui.selectedDate}" style="width:auto;min-height:32px;padding:3px 10px;border-radius:999px;border:1px solid var(--border-strong);background:#fff;font-size:12px;" />
          <div class="gcal-zoom-group" aria-label="Zoom agenda">
            <button type="button" class="btn btn-subtle btn-sm" data-action="zoom-out">−</button>
            <span class="gcal-zoom-label">${zoomPct}%</span>
            <button type="button" class="btn btn-subtle btn-sm" data-action="zoom-in">+</button>
          </div>
          <div class="gcal-mode-switch">
            <button type="button" class="gcal-mode-btn ${mode === "day" ? "active" : ""}" data-action="agenda-mode" data-val="day">Jour</button>
            <button type="button" class="gcal-mode-btn ${mode === "week" ? "active" : ""}" data-action="agenda-mode" data-val="week">Semaine</button>
          </div>
        </div>
      </div>

      ${renderGoogleCalendarGrid(days, mode)}
    </div>

    <div class="card">
      <div class="card-head" style="margin-bottom:6px;">
        <h3 class="card-title">Rappels SMS programmés (veille à 11h00)</h3>
        <span class="status-tag confirmed">${upcomingReminders.length}</span>
      </div>
      ${upcomingReminders.length === 0 ? `<p class="card-sub">Aucun rappel SMS programmé sur un mobile.</p>` : upcomingReminders.map((a) => {
        const c = getClientById(a.clientId);
        const rem = getReminderEveDateTime(a);
        const smsUri = `sms:${encodeURIComponent((c?.phone || "").replace(/\s+/g, ""))}?body=${encodeURIComponent(buildReminderSmsText(c, a))}`;
        return `
          <div class="ledger-row">
            <div>
              <strong>${escapeHtml(getClientFullName(c))}</strong>
              <div class="card-sub">Envoi prévu le ${formatDateFr(rem.date)} à 11:00 • RDV ${formatDateFr(a.date)} à ${escapeHtml(a.startTime)}</div>
            </div>
            <a class="btn btn-gold btn-sm" href="${smsUri}">SMS</a>
          </div>
        `;
      }).join("")}
    </div>
  `;
}

function renderClientsCardsHtml() {
  const q = ui.clientQuery.trim().toLowerCase();
  const list = state.clients.filter((c) => {
    const full = getClientFullName(c).toLowerCase();
    const matchesQuery = !q || full.includes(q) || (c.city || "").toLowerCase().includes(q) || (c.phone || "").includes(q);
    if (!matchesQuery) return false;
    if (ui.clientSegment === "inactive") return daysSince(c.lastVisit) > 60;
    if (ui.clientSegment === "vip") return Number(c.totalSpent || 0) >= 150;
    return true;
  });

  if (list.length === 0) return `<div class="empty-box">Aucune fiche cliente ne correspond à ce filtre.</div>`;

  return list.map((c) => {
    const inactive = daysSince(c.lastVisit) > 60;
    const nextAppt = getNextClientAppointment(c.id);
    const nextSrvs = nextAppt ? getServicesByIds(nextAppt.serviceIds).map((s) => s.name).join(" + ") : "";

    return `
      <article class="card">
        <div class="card-head">
          <div>
            <h3 class="card-title">${escapeHtml(getClientFullName(c))}</h3>
            <p class="card-sub">📞 ${escapeHtml(c.phone || "Non renseigné")} • 📍 ${escapeHtml(c.city || "Commune non précisée")}</p>
          </div>
          <span class="status-tag ${inactive ? "warn" : "confirmed"}">${inactive ? `Inactive (${daysSince(c.lastVisit)}j)` : "Active"}</span>
        </div>

        ${nextAppt ? `
          <div class="next-appt-box">
            <div>
              <strong style="font-size:12.5px;">📅 Prochain RDV : ${formatDateFr(nextAppt.date)} à ${escapeHtml(nextAppt.startTime)}</strong>
              <div class="card-sub">${escapeHtml(nextSrvs || "Soin")} • ${formatCurrency(nextAppt.totalPrice)}</div>
            </div>
            <button type="button" class="btn btn-primary btn-sm" data-action="open-appt-detail" data-id="${nextAppt.id}">Voir le RDV ›</button>
          </div>
        ` : `<p class="card-sub" style="margin-top:8px;">Aucun prochain RDV programmé.</p>`}

        <div class="btn-row">
          <button class="btn btn-primary btn-sm" data-action="book-client" data-id="${c.id}">+ RDV</button>
          <button class="btn btn-outline btn-sm" data-action="edit-client" data-id="${c.id}">Modifier</button>
          <button class="btn btn-gold btn-sm" data-action="msg-client" data-id="${c.id}">Message</button>
          <button class="btn btn-danger btn-sm" data-action="del-client" data-id="${c.id}">Suppr.</button>
        </div>
      </article>
    `;
  }).join("");
}

function renderClientsView() {
  const inactiveCount = state.clients.filter((c) => daysSince(c.lastVisit) > 60).length;
  return `
    <div class="view-head">
      <div><h2 class="view-title">Fichier Clientes</h2></div>
      <button class="btn btn-primary" data-action="new-client">+ Nouvelle cliente</button>
    </div>
    <div class="field">
      <input type="search" id="clientSearchInput" placeholder="Rechercher par nom, commune ou téléphone..." value="${escapeHtml(ui.clientQuery)}" />
    </div>
    <div class="filter-bar">
      <button class="pill-btn ${ui.clientSegment === "all" ? "active" : ""}" data-action="client-seg" data-val="all">Toutes (${state.clients.length})</button>
      <button class="pill-btn ${ui.clientSegment === "inactive" ? "active" : ""}" data-action="client-seg" data-val="inactive">À relancer +60j (${inactiveCount})</button>
      <button class="pill-btn ${ui.clientSegment === "vip" ? "active" : ""}" data-action="client-seg" data-val="vip">Fidèles +150 €</button>
    </div>
    <div id="clientsListContainer">${renderClientsCardsHtml()}</div>
  `;
}

function renderServicesView() {
  const categories = ["Tout", ...SERVICE_CATEGORIES];
  const list = state.services.filter((s) => ui.serviceCategory === "Tout" || s.category === ui.serviceCategory);
  return `
    <div class="view-head">
      <div><h2 class="view-title">Catalogue de Soins</h2></div>
      <button class="btn btn-primary" data-action="new-service">+ Prestation</button>
    </div>
    <div class="filter-bar">
      ${categories.map((cat) => `
        <button class="pill-btn ${ui.serviceCategory === cat ? "active" : ""}" data-action="srv-cat" data-val="${escapeHtml(cat)}">${escapeHtml(cat)}</button>
      `).join("")}
    </div>
    ${list.length === 0 ? `<div class="empty-box">Aucune prestation dans cette catégorie.</div>` : list.map((s) => `
      <article class="card">
        <div class="card-head">
          <div>
            <span class="status-tag confirmed">${escapeHtml(s.category)}</span>
            <h3 class="card-title" style="margin-top:6px;">${escapeHtml(s.name)}</h3>
            <p class="card-sub">⏱ ${s.duration} min</p>
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            <span class="srv-price-inline">${formatCurrency(s.price)}</span>
            <button class="btn btn-outline btn-sm" data-action="edit-service" data-id="${s.id}">Éditer</button>
            <button class="btn btn-danger btn-sm" data-action="del-service" data-id="${s.id}">✕</button>
          </div>
        </div>
      </article>
    `).join("")}
  `;
}

function renderTemplateMessage(templateKey, client) {
  const raw = state.messageTemplates[templateKey] || DEFAULT_MESSAGE_TEMPLATES[templateKey] || "";
  return raw
    .replaceAll("{prenom}", client?.firstName || "")
    .replaceAll("{nom}", client?.lastName || "")
    .replaceAll("{ville}", client?.city || "votre secteur")
    .replaceAll("{institut}", state.profile.businessName || "Mon Institut");
}

function renderMarketingView() {
  const recipients = getCampaignRecipients();
  const previewClient = ui.campaignSegment === "single"
    ? getClientById(ui.campaignClientId) || state.clients[0]
    : recipients[0] || state.clients[0];

  const generatedBody = ui.campaignTemplate === "custom"
    ? ui.customCampaignBody
    : renderTemplateMessage(ui.campaignTemplate, previewClient);

  const singlePhone = (previewClient?.phone || "").replace(/\s+/g, "");
  const smsUri = `sms:${encodeURIComponent(singlePhone)}?body=${encodeURIComponent(generatedBody)}`;

  return `
    <div class="view-head">
      <div><h2 class="view-title">Diffusion Commerciale</h2></div>
      ${ui.campaignTemplate !== "custom" ? `
        <button class="btn btn-outline btn-sm" data-action="toggle-edit-tpl">${ui.editingTemplate ? "Fermer l'édition" : "Éditer ce modèle"}</button>
      ` : ""}
    </div>

    <div class="card">
      <div class="field">
        <label>1. Audience ciblée</label>
        <div class="filter-bar" style="margin-bottom:0;">
          <button class="pill-btn ${ui.campaignSegment === "inactive" ? "active" : ""}" data-action="cmp-seg" data-val="inactive">Inactives +60j</button>
          <button class="pill-btn ${ui.campaignSegment === "all" ? "active" : ""}" data-action="cmp-seg" data-val="all">Toutes (${state.clients.length})</button>
          <button class="pill-btn ${ui.campaignSegment === "single" ? "active" : ""}" data-action="cmp-seg" data-val="single">Cliente précise</button>
        </div>
      </div>

      ${ui.campaignSegment === "single" ? `
        <div class="field">
          <label>Sélectionner la cliente</label>
          <select id="cmpClientSelect">
            ${state.clients.map((c) => `<option value="${c.id}" ${c.id === ui.campaignClientId ? "selected" : ""}>${escapeHtml(getClientFullName(c))}</option>`).join("")}
          </select>
        </div>
      ` : ""}

      <div class="field">
        <label>2. Scénario du message</label>
        <div class="filter-bar" style="margin-bottom:0;">
          <button class="pill-btn ${ui.campaignTemplate === "relance" ? "active" : ""}" data-action="cmp-tpl" data-val="relance">Relance douce</button>
          <button class="pill-btn ${ui.campaignTemplate === "saison" ? "active" : ""}" data-action="cmp-tpl" data-val="saison">Offre soin</button>
          <button class="pill-btn ${ui.campaignTemplate === "creneau" ? "active" : ""}" data-action="cmp-tpl" data-val="creneau">Créneau libre</button>
          <button class="pill-btn ${ui.campaignTemplate === "anniversaire" ? "active" : ""}" data-action="cmp-tpl" data-val="anniversaire">Anniversaire</button>
          <button class="pill-btn ${ui.campaignTemplate === "custom" ? "active" : ""}" data-action="cmp-tpl" data-val="custom">Libre</button>
        </div>
      </div>

      ${ui.editingTemplate && ui.campaignTemplate !== "custom" ? `
        <div class="field">
          <label>Modifier le modèle (variables : {prenom}, {nom}, {ville}, {institut})</label>
          <textarea id="editTemplateInput">${escapeHtml(state.messageTemplates[ui.campaignTemplate] || "")}</textarea>
          <div class="btn-row">
            <button type="button" class="btn btn-emerald btn-sm" data-action="save-template">Enregistrer le modèle</button>
            <button type="button" class="btn btn-subtle btn-sm" data-action="reset-template">Réinitialiser</button>
          </div>
        </div>
      ` : ""}

      ${ui.campaignTemplate === "custom" ? `
        <div class="field">
          <label>Votre message personnalisé</label>
          <textarea id="customCampaignInput">${escapeHtml(ui.customCampaignBody)}</textarea>
        </div>
      ` : ""}

      <div class="field" style="margin-bottom:0;">
        <label>3. Aperçu (${escapeHtml(getClientFullName(previewClient))})</label>
        <div class="sms-box" id="campaignPreviewBox">${escapeHtml(generatedBody)}</div>
      </div>

      <div class="btn-row">
        <button class="btn btn-primary" data-action="copy-sms">Copier le message</button>
        <a class="btn btn-gold" href="${smsUri}">Envoyer par SMS</a>
      </div>
    </div>
  `;
}

function getCampaignRecipients() {
  if (ui.campaignSegment === "single") {
    const c = getClientById(ui.campaignClientId);
    return c ? [c] : [];
  }
  if (ui.campaignSegment === "inactive") return state.clients.filter((c) => daysSince(c.lastVisit) > 60);
  return state.clients;
}

function openSheet(html) {
  document.getElementById("sheetPanel").innerHTML = html;
  document.getElementById("sheetOverlay").classList.add("open");
}

function closeSheet() {
  document.getElementById("sheetOverlay").classList.remove("open");
}

function renderTimePickerHtml(initialTime) {
  const [initHStr, initMStr] = (initialTime || "09:00").split(":");
  const initH = Math.min(19, Math.max(9, Number(initHStr) || 9));
  const initM = [0, 15, 30, 45].includes(Number(initMStr)) ? Number(initMStr) : 0;

  const hours = [];
  for (let h = GCAL_START_HOUR; h <= GCAL_END_HOUR; h++) hours.push(h);

  return `
    <div class="time-picker-panel" id="timePickerPanel" data-hour="${initH}" data-minute="${initM}">
      <div class="time-picker-hours">
        ${hours.map((h) => `
          <button type="button" class="tp-btn ${h === initH ? "active" : ""}" data-tp-hour="${h}">${String(h).padStart(2, "0")}h</button>
        `).join("")}
      </div>
      <div class="time-picker-quarters">
        ${[0, 15, 30, 45].map((m) => `
          <button type="button" class="tp-btn ${m === initM ? "active" : ""}" data-tp-min="${m}">:${String(m).padStart(2, "0")}</button>
        `).join("")}
      </div>
    </div>
  `;
}

function renderServiceTreeHtml(selectedSet, categoryFilter = "Tout") {
  const categoriesToRender = categoryFilter === "Tout"
    ? SERVICE_CATEGORIES
    : SERVICE_CATEGORIES.filter((cat) => cat === categoryFilter);

  return categoriesToRender.map((cat) => {
    const catServices = state.services.filter((s) => s.category === cat);
    if (catServices.length === 0) return "";
    return `
      <div class="tree-cat-group">
        <div class="tree-cat-header">${escapeHtml(cat)}</div>
        <div class="tree-cat-items">
          ${catServices.map((s) => `
            <label class="check-item">
              <span style="display:flex;align-items:center;gap:8px;">
                <input type="checkbox" class="srv-checkbox" value="${s.id}" ${selectedSet.has(s.id) ? "checked" : ""} />
                <span>${escapeHtml(s.name)} <small style="color:var(--ink-muted);">(${s.duration} min)</small></span>
              </span>
              <strong>${formatCurrency(s.price)}</strong>
            </label>
          `).join("")}
        </div>
      </div>
    `;
  }).join("") || `<p class="card-sub" style="padding:10px;text-align:center;">Aucune prestation.</p>`;
}

function openAppointmentSheet(apptId = null, preselectedClientId = null, presetDate = null, presetTime = null) {
  const appt = apptId ? state.appointments.find((a) => a.id === apptId) : null;
  const isEditing = Boolean(appt);
  let apptType = appt?.type === "personal" ? "personal" : "pro";
  let modalCatFilter = "Tout";
  let selectedClientId = appt?.clientId || preselectedClientId || state.clients[0]?.id || "";
  let clientFilterText = "";
  let smsReminderEnabled = appt ? Boolean(appt.smsReminderEnabled) : true;

  const initialIds = appt && apptType === "pro"
    ? [...(appt.serviceIds || [])]
    : getLastAppointmentServiceIds(selectedClientId);
  const selectedSet = new Set(initialIds);
  const initialTime = appt?.startTime || presetTime || "09:00";

  openSheet(`
    <div class="sheet-head">
      <h2>${appt ? "Modifier le rendez-vous" : "Planifier un rendez-vous"}</h2>
      <button class="btn btn-subtle btn-sm" id="btnCloseSheet">✕</button>
    </div>
    <form id="apptForm">
      <div class="appt-type-switch">
        <button type="button" class="appt-type-btn ${apptType === "pro" ? "active" : ""}" data-appt-type="pro">Soin cliente</button>
        <button type="button" class="appt-type-btn personal-type ${apptType === "personal" ? "active" : ""}" data-appt-type="personal">Rendez-vous personnel</button>
      </div>

      <div class="field">
        <label>Date</label>
        <input type="date" name="date" value="${appt?.date || presetDate || ui.selectedDate}" required />
      </div>

      <div class="field">
        <label>Heure de début (précision 1/4 d'heure)</label>
        <input type="hidden" name="startTime" id="apptStartTimeInput" value="${escapeHtml(initialTime)}" />
        ${renderTimePickerHtml(initialTime)}
      </div>

      <div id="personalFieldsWrap" style="display:${apptType === "personal" ? "block" : "none"};">
        <div class="field">
          <label>Intitulé</label>
          <input type="text" name="personalTitle" value="${escapeHtml(appt?.type === "personal" ? (appt.title || "") : "")}" />
        </div>
        <div class="field">
          <label>Durée (min)</label>
          <input type="number" name="personalDuration" value="${appt?.type === "personal" ? (appt.duration || 60) : 60}" min="15" step="15" />
        </div>
      </div>

      <div id="proFieldsWrap" style="display:${apptType === "pro" ? "block" : "none"};">
        <div class="field">
          <label>Cliente (recherche)</label>
          <input type="search" id="apptClientSearch" placeholder="Tapez un prénom, nom ou commune..." autocomplete="off" />
          <div class="client-search-results" id="apptClientResults"></div>
          <input type="hidden" name="clientId" id="apptClientIdHidden" value="${escapeHtml(selectedClientId)}" />
        </div>

        <div class="field">
          <label>Prestations</label>
          <div class="modal-cat-bar">
            ${["Tout", ...SERVICE_CATEGORIES].map((cat) => `
              <button type="button" class="modal-cat-pill ${modalCatFilter === cat ? "active" : ""}" data-modal-cat="${escapeHtml(cat)}">${escapeHtml(cat)}</button>
            `).join("")}
          </div>
          <div class="checklist-box" id="srvTreeBox">${renderServiceTreeHtml(selectedSet, modalCatFilter)}</div>
        </div>

        <div class="grid-2">
          <div class="field">
            <label>Total facturé (€)</label>
            <input type="number" name="totalPrice" id="apptTotalPrice" value="${appt?.totalPrice ?? 0}" min="0" step="0.5" />
          </div>
          <div class="field">
            <label>Durée totale (min)</label>
            <input type="number" name="duration" id="apptDuration" value="${appt?.duration ?? 60}" min="15" step="15" />
          </div>
        </div>

        <label class="check-item" style="border:1px solid var(--border-strong);border-radius:var(--radius-md);margin-bottom:12px;">
          <span>📱 Programmer un SMS de rappel la veille à 11h00</span>
          <input type="checkbox" id="smsReminderCheckbox" ${smsReminderEnabled ? "checked" : ""} />
        </label>
      </div>

      <button type="submit" class="btn btn-primary" style="width:100%;">Enregistrer le rendez-vous</button>
    </form>
  `);

  document.getElementById("btnCloseSheet").onclick = closeSheet;

  // Sélecteur d'heures tactile
  const panel = document.getElementById("timePickerPanel");
  const syncTimePicker = () => {
    const h = Number(panel.dataset.hour || 9);
    const m = Number(panel.dataset.minute || 0);
    document.getElementById("apptStartTimeInput").value = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
    panel.querySelectorAll("[data-tp-hour]").forEach((b) => b.classList.toggle("active", Number(b.dataset.tp-hour) === h));
    panel.querySelectorAll("[data-tp-min]").forEach((b) => b.classList.toggle("active", Number(b.dataset.tp-min) === m));
  };
  panel.addEventListener("click", (e) => {
    const hb = e.target.closest("[data-tp-hour]");
    const mb = e.target.closest("[data-tp-min]");
    if (hb) { panel.dataset.hour = hb.dataset.tpHour; syncTimePicker(); }
    if (mb) { panel.dataset.minute = mb.dataset.tpMin; syncTimePicker(); }
  });

  // Recherche cliente (remplace la liste déroulante)
  const renderClientResults = () => {
    const q = clientFilterText.trim().toLowerCase();
    const matches = state.clients.filter((c) =>
      !q ||
      getClientFullName(c).toLowerCase().includes(q) ||
      (c.city || "").toLowerCase().includes(q) ||
      (c.phone || "").includes(q)
    );
    const box = document.getElementById("apptClientResults");
    box.innerHTML = matches.length === 0
      ? `<div class="card-sub" style="padding:10px;text-align:center;">Aucune cliente trouvée</div>`
      : matches.map((c) => `
          <button type="button" class="client-search-item ${c.id === selectedClientId ? "active" : ""}" data-pick-client="${c.id}">
            <span>${escapeHtml(getClientFullName(c))} <small style="color:var(--ink-muted);">• ${escapeHtml(c.city || "")}</small></span>
            <small>${escapeHtml(c.phone || "Sans mobile")}</small>
          </button>
        `).join("");

    box.querySelectorAll("[data-pick-client]").forEach((btn) => {
      btn.onclick = () => {
        selectedClientId = btn.dataset.pickClient;
        document.getElementById("apptClientIdHidden").value = selectedClientId;
        if (!isEditing) {
          selectedSet.clear();
          getLastAppointmentServiceIds(selectedClientId).forEach((id) => selectedSet.add(id));
          recomputeTotalsFromSet();
        }
        renderClientResults();
      };
    });
  };
  renderClientResults();
  document.getElementById("apptClientSearch").oninput = (e) => {
    clientFilterText = e.target.value;
    renderClientResults();
  };

  const recomputeTotalsFromSet = () => {
    document.querySelectorAll(".srv-checkbox").forEach((cb) => { cb.checked = selectedSet.has(cb.value); });
    let sum = 0;
    let dur = 0;
    selectedSet.forEach((id) => {
      const s = state.services.find((x) => x.id === id);
      if (s) { sum += Number(s.price || 0); dur += Number(s.duration || 0); }
    });
    if (!appt) {
      document.getElementById("apptTotalPrice").value = sum;
      if (dur > 0) document.getElementById("apptDuration").value = dur;
    }
  };
  recomputeTotalsFromSet();

  document.getElementById("srvTreeBox").addEventListener("change", (e) => {
    const cb = e.target.closest(".srv-checkbox");
    if (!cb) return;
    if (cb.checked) selectedSet.add(cb.value); else selectedSet.delete(cb.value);
    let sum = 0, dur = 0;
    selectedSet.forEach((id) => {
      const s = state.services.find((x) => x.id === id);
      if (s) { sum += Number(s.price || 0); dur += Number(s.duration || 0); }
    });
    document.getElementById("apptTotalPrice").value = sum;
    if (dur > 0) document.getElementById("apptDuration").value = dur;
  });

  document.querySelectorAll("[data-modal-cat]").forEach((btn) => {
    btn.onclick = () => {
      modalCatFilter = btn.dataset.modalCat;
      document.querySelectorAll("[data-modal-cat]").forEach((b) => b.classList.toggle("active", b.dataset.modalCat === modalCatFilter));
      document.getElementById("srvTreeBox").innerHTML = renderServiceTreeHtml(selectedSet, modalCatFilter);
      document.querySelectorAll(".srv-checkbox").forEach((cb) => { cb.checked = selectedSet.has(cb.value); });
    };
  });

  document.querySelectorAll("[data-appt-type]").forEach((btn) => {
    btn.onclick = () => {
      apptType = btn.dataset.apptType;
      document.querySelectorAll("[data-appt-type]").forEach((b) => b.classList.toggle("active", b.dataset.apptType === apptType));
      document.getElementById("personalFieldsWrap").style.display = apptType === "personal" ? "block" : "none";
      document.getElementById("proFieldsWrap").style.display = apptType === "pro" ? "block" : "none";
    };
  });

  document.getElementById("apptForm").onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);

    if (apptType === "personal") {
      const payload = {
        id: appt?.id || generateId("apt"),
        type: "personal",
        title: String(fd.get("personalTitle") || "Rendez-vous personnel").trim(),
        date: fd.get("date"),
        startTime: fd.get("startTime"),
        clientId: "",
        serviceIds: [],
        duration: Number(fd.get("personalDuration") || 60),
        totalPrice: 0,
        status: "personal",
        paymentMethod: "",
        smsReminderEnabled: false
      };
      if (appt) Object.assign(appt, payload); else state.appointments.push(payload);
      ui.selectedDate = payload.date;
      db.persist(state);
      closeSheet();
      notify("Rendez-vous personnel enregistré");
      render();
      return;
    }

    const serviceIds = [...selectedSet];
    if (serviceIds.length === 0) {
      notify("Sélectionnez au moins une prestation");
      return;
    }
    const client = getClientById(selectedClientId);
    const wantsReminder = document.getElementById("smsReminderCheckbox")?.checked ?? false;
    const reminderActive = wantsReminder && hasMobileNumber(client);

    const payload = {
      id: appt?.id || generateId("apt"),
      type: "pro",
      title: "",
      date: fd.get("date"),
      startTime: fd.get("startTime"),
      clientId: selectedClientId,
      serviceIds,
      duration: Number(fd.get("duration")),
      totalPrice: Number(fd.get("totalPrice")),
      status: appt?.status || "confirmed",
      paymentMethod: appt?.paymentMethod || "",
      paidDate: appt?.paidDate || "",
      smsReminderEnabled: reminderActive
    };

    if (appt) Object.assign(appt, payload); else state.appointments.push(payload);
    ui.selectedDate = payload.date;
    db.persist(state);
    closeSheet();
    notify(reminderActive ? "RDV enregistré • Rappel SMS veille 11h00 activé" : "Rendez-vous enregistré");
    render();
  };
}

function openServiceSheet(serviceId = null) {
  const s = serviceId ? state.services.find((x) => x.id === serviceId) : null;
  const currentCat = SERVICE_CATEGORIES.includes(s?.category) ? s.category : SERVICE_CATEGORIES[0];
  openSheet(`
    <div class="sheet-head">
      <h2>${s ? "Modifier la prestation" : "Nouvelle prestation"}</h2>
      <button class="btn btn-subtle btn-sm" id="btnCloseSheet">✕</button>
    </div>
    <form id="serviceForm">
      <div class="field">
        <label>Intitulé du soin</label>
        <input type="text" name="name" value="${escapeHtml(s?.name || "")}" required />
      </div>
      <div class="field">
        <label>Catégorie</label>
        <select name="category">
          ${SERVICE_CATEGORIES.map((cat) => `<option value="${escapeHtml(cat)}" ${currentCat === cat ? "selected" : ""}>${escapeHtml(cat)}</option>`).join("")}
        </select>
      </div>
      <div class="grid-2">
        <div class="field">
          <label>Durée (minutes)</label>
          <input type="number" name="duration" value="${s?.duration ?? 60}" min="15" step="15" required />
        </div>
        <div class="field">
          <label>Tarif TTC (€)</label>
          <input type="number" name="price" value="${s?.price ?? 60}" min="0" step="1" required />
        </div>
      </div>
      <button type="submit" class="btn btn-primary" style="width:100%;">Enregistrer au catalogue</button>
    </form>
  `);
  document.getElementById("btnCloseSheet").onclick = closeSheet;
  document.getElementById("serviceForm").onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const data = {
      name: fd.get("name"),
      category: fd.get("category"),
      duration: Number(fd.get("duration")),
      price: Number(fd.get("price")),
      active: true
    };
    if (s) Object.assign(s, data); else state.services.push({ id: generateId("srv"), ...data });
    db.persist(state);
    closeSheet();
    notify("Catalogue mis à jour");
    render();
  };
}

function openClientSheet(clientId = null) {
  const c = clientId ? getClientById(clientId) : null;
  openSheet(`
    <div class="sheet-head">
      <h2>${c ? "Modifier la fiche cliente" : "Nouvelle fiche cliente"}</h2>
      <button class="btn btn-subtle btn-sm" id="btnCloseSheet">✕</button>
    </div>
    <form id="clientForm">
      <div class="grid-2">
        <div class="field"><label>Prénom</label><input type="text" name="firstName" value="${escapeHtml(c?.firstName || "")}" required /></div>
        <div class="field"><label>Nom</label><input type="text" name="lastName" value="${escapeHtml(c?.lastName || "")}" required /></div>
      </div>
      <div class="grid-2">
        <div class="field"><label>Téléphone mobile</label><input type="tel" name="phone" value="${escapeHtml(c?.phone || "")}" /></div>
        <div class="field"><label>Commune</label><input type="text" name="city" value="${escapeHtml(c?.city || "")}" /></div>
      </div>
      <button type="submit" class="btn btn-primary" style="width:100%;">Enregistrer</button>
    </form>
  `);
  document.getElementById("btnCloseSheet").onclick = closeSheet;
  document.getElementById("clientForm").onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const data = {
      firstName: fd.get("firstName"),
      lastName: fd.get("lastName"),
      phone: fd.get("phone"),
      city: fd.get("city")
    };
    if (c) Object.assign(c, data);
    else state.clients.push({ id: generateId("cli"), ...data, lastVisit: getTodayIsoLocal(), totalSpent: 0, visitCount: 0 });
    db.persist(state);
    closeSheet();
    notify("Fiche cliente enregistrée");
    render();
  };
}

function openSettingsSheet() {
  openSheet(`
    <div class="sheet-head"><h2>Paramètres</h2><button class="btn btn-subtle btn-sm" id="btnCloseSheet">✕</button></div>
    <form id="settingsForm">
      <div class="field"><label>Nom commercial</label><input type="text" name="businessName" value="${escapeHtml(state.profile.businessName || "")}" required /></div>
      <div class="field"><label>Taux URSSAF (%)</label><input type="number" name="urssafRate" value="${state.profile.urssafRate}" step="0.1" required /></div>
      <button type="submit" class="btn btn-primary" style="width:100%;">Enregistrer</button>
    </form>
  `);
  document.getElementById("btnCloseSheet").onclick = closeSheet;
  document.getElementById("settingsForm").onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    state.profile.businessName = fd.get("businessName");
    state.profile.urssafRate = Number(fd.get("urssafRate"));
    db.persist(state);
    closeSheet();
    notify("Paramètres enregistrés");
    render();
  };
}

function attachViewHandlers() {
  const root = document.getElementById("viewRoot");

  const jumpInput = document.getElementById("jumpDateInput");
  if (jumpInput) jumpInput.onchange = (e) => { if (e.target.value) { ui.selectedDate = e.target.value; render(); } };

  const clientSearchInput = document.getElementById("clientSearchInput");
  if (clientSearchInput) {
    clientSearchInput.oninput = (e) => {
      ui.clientQuery = e.target.value;
      const container = document.getElementById("clientsListContainer");
      if (container) container.innerHTML = renderClientsCardsHtml();
    };
  }

  const cmpClientSelect = document.getElementById("cmpClientSelect");
  if (cmpClientSelect) cmpClientSelect.onchange = (e) => { ui.campaignClientId = e.target.value; render(); };

  const customCampaignInput = document.getElementById("customCampaignInput");
  if (customCampaignInput) {
    customCampaignInput.oninput = (e) => {
      ui.customCampaignBody = e.target.value;
      const box = document.getElementById("campaignPreviewBox");
      if (box) box.textContent = ui.customCampaignBody;
    };
  }

  root.onclick = async (e) => {
    const target = e.target.closest("[data-action]");
    if (!target) return;
    const { action, id, val } = target.dataset;

    if (action === "prev-period") { ui.selectedDate = addDaysIso(ui.selectedDate, ui.agendaMode === "week" ? -7 : -1); render(); }
    else if (action === "next-period") { ui.selectedDate = addDaysIso(ui.selectedDate, ui.agendaMode === "week" ? 7 : 1); render(); }
    else if (action === "gcal-today") { ui.selectedDate = getTodayIsoLocal(); render(); }
    else if (action === "gcal-select-day") { ui.selectedDate = val; render(); }
    else if (action === "zoom-in") { ui.agendaZoom = Math.min(1.6, Math.round((ui.agendaZoom + 0.15) * 100) / 100); render(); }
    else if (action === "zoom-out") { ui.agendaZoom = Math.max(0.75, Math.round((ui.agendaZoom - 0.15) * 100) / 100); render(); }
    else if (action === "agenda-mode") { ui.agendaMode = val === "week" ? "week" : "day"; render(); }
    else if (action === "gcal-slot-new") { openAppointmentSheet(null, null, target.dataset.date, target.dataset.time); }
    else if (action === "gcal-open-event" || action === "open-appt-detail") { e.stopPropagation(); openAppointmentDetailSheet(id); }
    else if (action === "new-appt") { openAppointmentSheet(null, null, ui.selectedDate, "09:00"); }
    else if (action === "book-client") { openAppointmentSheet(null, id, ui.selectedDate, "09:00"); }
    else if (action === "new-client") { openClientSheet(); }
    else if (action === "edit-client") { openClientSheet(id); }
    else if (action === "del-client") { state.clients = state.clients.filter((c) => c.id !== id); db.persist(state); render(); }
    else if (action === "client-seg") { ui.clientSegment = val; render(); }
    else if (action === "srv-cat") { ui.serviceCategory = val; render(); }
    else if (action === "new-service") { openServiceSheet(); }
    else if (action === "edit-service") { openServiceSheet(id); }
    else if (action === "del-service") { state.services = state.services.filter((s) => s.id !== id); db.persist(state); render(); }
    else if (action === "cmp-seg") { ui.campaignSegment = val; render(); }
    else if (action === "cmp-tpl") { ui.campaignTemplate = val; ui.editingTemplate = false; render(); }
    else if (action === "toggle-edit-tpl") { ui.editingTemplate = !ui.editingTemplate; render(); }
    else if (action === "save-template") {
      const txt = document.getElementById("editTemplateInput")?.value ?? "";
      state.messageTemplates[ui.campaignTemplate] = txt;
      db.persist(state);
      ui.editingTemplate = false;
      notify("Modèle commercial enregistré");
      render();
    } else if (action === "reset-template") {
      state.messageTemplates[ui.campaignTemplate] = DEFAULT_MESSAGE_TEMPLATES[ui.campaignTemplate];
      db.persist(state);
      notify("Modèle réinitialisé");
      render();
    } else if (action === "copy-sms") {
      const text = document.getElementById("campaignPreviewBox")?.textContent || "";
      await navigator.clipboard?.writeText(text);
      notify("Message copié");
    }
  };
}

function openPaymentSheet(apptId, onAfterSave) {
  const appt = state.appointments.find((a) => a.id === apptId);
  if (!appt) return;
  appt.status = "paid";
  appt.paymentMethod = appt.paymentMethod || "CB";
  appt.paidDate = getTodayIsoLocal();
  db.persist(state);
  notify("Rendez-vous encaissé");
  render();
  if (typeof onAfterSave === "function") onAfterSave();
}

function renderAccountingView() {
  return `<div class="card"><h2 class="card-title">Comptabilité</h2><p class="card-sub">Conservez votre bloc comptabilité existant ou réactivez-le depuis votre version complète.</p></div>`;
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

boot();
