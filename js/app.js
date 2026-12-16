import { LocalDatabase } from "./db.js";
import { DEFAULT_STATE, SERVICE_CATEGORIES, PAYMENT_METHODS } from "./seed.js";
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

const ui = {
  tab: "agenda",
  selectedDate: "2026-12-10",
  agendaMode: "day",
  clientQuery: "",
  clientSegment: "all",
  serviceCategory: "Tout",
  campaignSegment: "inactive",
  campaignClientId: "",
  campaignTemplate: "relance",
  customCampaignBody: "",
  comptaYear: "",
  comptaMonth: "",
  compareYearA: "",
  compareYearB: ""
};

function boot() {
  state = db.loadSync(DEFAULT_STATE);
  if (!Array.isArray(state.expenses)) state.expenses = [];
  if (!ui.campaignClientId && state.clients[0]) {
    ui.campaignClientId = state.clients[0].id;
  }
  syncComptaDefaults();
  bindGlobalEvents();
  updateConnectivityStatus();
  render();
  db.hydrateFromIndexedDB(state, (hydrated) => {
    state = hydrated;
    if (!Array.isArray(state.expenses)) state.expenses = [];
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
  return sorted.length > 0 ? sorted : ["2026"];
}

function syncComptaDefaults() {
  const years = getAvailableYears();
  if (!ui.comptaYear || !years.includes(ui.comptaYear)) {
    ui.comptaYear = years.includes("2026") ? "2026" : years[0];
  }
  if (!ui.comptaMonth) {
    const selMonth = (ui.selectedDate || "").slice(5, 7);
    if (selMonth && /^[0-1][0-9]$/.test(selMonth)) {
      ui.comptaMonth = selMonth;
    } else {
      const firstInYear = (state.appointments || []).find((a) => a.date?.startsWith(ui.comptaYear + "-"));
      ui.comptaMonth = firstInYear ? firstInYear.date.slice(5, 7) : "12";
    }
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
    return {
      label: method ? `✓ ${method}` : "✓ Encaissé",
      tagClass: "paid",
      cardClass: "paid",
      isPaid: true,
      isPending: false,
      isBon: false
    };
  }
  return { label: "Confirmé", tagClass: "confirmed", cardClass: "", isPaid: false, isPending: false, isBon: false };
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
  if (ui.tab === "agenda") {
    const scrollBox = document.getElementById("gcalScrollArea");
    if (scrollBox && scrollBox.scrollTop === 0) {
      scrollBox.scrollTop = Math.round(60 * GCAL_PX_PER_MIN);
    }
  }
}

const GCAL_START_HOUR = 7;
const GCAL_END_HOUR = 21;
const GCAL_PX_PER_MIN = 1.05; // ~63px par heure pour une lecture claire

function getTodayIsoLocal() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function layoutDayEvents(dayAppts) {
  const sorted = [...dayAppts].sort((a, b) => {
    const diff = timeToMinutes(a.startTime) - timeToMinutes(b.startTime);
    if (diff !== 0) return diff;
    return Number(b.duration || 45) - Number(a.duration || 45);
  });

  // Regrouper les événements qui se chevauchent en clusters
  const clusters = [];
  let currentCluster = [];
  let clusterEnd = -1;

  sorted.forEach((ev) => {
    const start = timeToMinutes(ev.startTime);
    const end = Math.max(start + 20, start + Number(ev.duration || 45));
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
      if (cluster.some((c) => c.ev.id === p.ev.id)) {
        p.totalCols = totalCols;
      }
    });
  });

  return placed;
}

function renderGoogleCalendarGrid(days, mode) {
  const isWeek = mode === "week";
  const gridModeClass = isWeek ? "week-mode" : "day-mode";
  const totalMinutes = (GCAL_END_HOUR - GCAL_START_HOUR) * 60;
  const gridHeight = Math.round(totalMinutes * GCAL_PX_PER_MIN);
  const todayIso = getTodayIsoLocal();
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const nowTopPx = Math.round((nowMin - GCAL_START_HOUR * 60) * GCAL_PX_PER_MIN);

  const hours = [];
  for (let h = GCAL_START_HOUR; h <= GCAL_END_HOUR; h++) {
    hours.push(h);
  }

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
    const topPx = Math.round((h - GCAL_START_HOUR) * 60 * GCAL_PX_PER_MIN);
    return `<div class="gcal-hour-label" style="top:${topPx}px;">${String(h).padStart(2, "0")}h</div>`;
  }).join("");

  const dayColsHtml = days.map((dayIso) => {
    const dayAppts = state.appointments.filter((a) => a.date === dayIso);
    const laidOut = layoutDayEvents(dayAppts);
    const isSelectedCol = dayIso === ui.selectedDate;

    // Créneaux cliquables toutes les 30 minutes
    const slotButtons = [];
    for (let min = GCAL_START_HOUR * 60; min < GCAL_END_HOUR * 60; min += 30) {
      const topPx = Math.round((min - GCAL_START_HOUR * 60) * GCAL_PX_PER_MIN);
      const slotH = Math.max(18, Math.round(30 * GCAL_PX_PER_MIN));
      const isHour = min % 60 === 0;
      const hhmm = minutesToTime(min);
      slotButtons.push(
        `<button type="button" class="gcal-slot-btn ${isHour ? "hour-line" : ""}" style="top:${topPx}px;height:${slotH}px;" data-action="gcal-slot-new" data-date="${dayIso}" data-time="${hhmm}" title="Nouveau RDV le ${formatDateFr(dayIso)} à ${hhmm}" aria-label="Créer un rendez-vous à ${hhmm}"></button>`
      );
    }

    const eventsHtml = laidOut.map(({ ev, start, end, colIndex, totalCols }) => {
      const clampedStart = Math.max(GCAL_START_HOUR * 60, start);
      const clampedEnd = Math.min(GCAL_END_HOUR * 60, Math.max(clampedStart + 24, end));
      const topPx = Math.round((clampedStart - GCAL_START_HOUR * 60) * GCAL_PX_PER_MIN) + 1;
      const heightPx = Math.max(22, Math.round((clampedEnd - clampedStart) * GCAL_PX_PER_MIN) - 2);
      const widthPct = 100 / totalCols;
      const leftPct = colIndex * widthPct;

      const isPersonal = ev.type === "personal";
      const client = isPersonal ? null : getClientById(ev.clientId);
      const services = isPersonal ? [] : getServicesByIds(ev.serviceIds);
      const st = getStatusInfo(ev);
      const endFormatted = minutesToTime(start + Number(ev.duration || 45));
      const titleLabel = isPersonal ? (ev.title || "Rendez-vous personnel") : getClientFullName(client);
      const subLabel = isPersonal ? (ev.notes || "Personnel") : (services.map((s) => s.name).join(" + ") || "Soin");
      const tooltipText = isPersonal
        ? `${ev.startTime} - ${endFormatted} • ${titleLabel}${ev.notes ? " • " + ev.notes : ""}`
        : `${ev.startTime} - ${endFormatted} • ${titleLabel} • ${subLabel} (${formatCurrency(ev.totalPrice)})`;

      return `
        <div
          class="gcal-event ${st.cardClass}"
          style="top:${topPx}px;height:${heightPx}px;left:calc(${leftPct}% + 2px);width:calc(${widthPct}% - 4px);"
          data-action="gcal-open-event"
          data-id="${ev.id}"
          title="${escapeHtml(tooltipText)}"
        >
          <div class="gcal-ev-title">${escapeHtml(titleLabel)}</div>
          <div class="gcal-ev-meta">${escapeHtml(ev.startTime)}–${escapeHtml(endFormatted)} • ${escapeHtml(subLabel)}</div>
          ${!isPersonal && heightPx >= 46 ? `<div class="gcal-ev-meta"><strong>${formatCurrency(ev.totalPrice)}</strong>${client?.city ? ` • ${escapeHtml(client.city)}` : ""}</div>` : ""}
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
          <div class="gcal-corner-cell">GMT+1</div>
          ${headerCells}
        </div>
        <div class="gcal-body-grid ${gridModeClass}" style="height:${gridHeight}px;">
          <div class="gcal-time-col" style="height:${gridHeight}px;">
            ${timeColHtml}
          </div>
          ${dayColsHtml}
        </div>
      </div>
    </div>
  `;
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

      <div class="card-head" style="margin-bottom:10px;">
        <div>
          <span class="time-pill">${formatDateFr(appt.date)} • ${escapeHtml(appt.startTime)} → ${escapeHtml(endTime)} (${appt.duration} min)</span>
          <h3 class="card-title" style="margin-top:8px;">${escapeHtml(appt.title || "Rendez-vous personnel")}</h3>
        </div>
        <span class="status-tag personal">Personnel</span>
      </div>

      ${appt.notes ? `<p class="card-sub" style="margin-top:10px;">📝 ${escapeHtml(appt.notes)}</p>` : ""}

      <div class="btn-row" style="margin-top:16px;">
        <button type="button" class="btn btn-outline btn-sm" id="btnSheetEditAppt">Modifier</button>
        <button type="button" class="btn btn-danger btn-sm" id="btnSheetDelAppt">Supprimer</button>
      </div>
    `);

    document.getElementById("btnCloseSheet").onclick = closeSheet;
    document.getElementById("btnSheetEditAppt").onclick = () => openAppointmentSheet(appt.id);
    document.getElementById("btnSheetDelAppt").onclick = () => {
      const label = `le rendez-vous personnel « ${appt.title || "Personnel"} » du ${formatDateFr(appt.date)} à ${appt.startTime}`;
      openConfirmDeleteSheet(label, () => {
        state.appointments = state.appointments.filter((a) => a.id !== appt.id);
        db.persist(state);
        notify("Rendez-vous personnel supprimé");
        render();
      });
    };
    return;
  }

  const client = getClientById(appt.clientId);
  const services = getServicesByIds(appt.serviceIds);
  const fullAddr = client ? `${client.address || ""}, ${client.postalCode || ""} ${client.city || ""}`.trim().replace(/^,|,$/g, "") : "";
  const mapsUrl = fullAddr ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fullAddr)}` : "";

  openSheet(`
    <div class="sheet-head">
      <h2>Détails du rendez-vous</h2>
      <button class="btn btn-subtle btn-sm" id="btnCloseSheet">✕</button>
    </div>

    <div class="card-head" style="margin-bottom:10px;">
      <div>
        <span class="time-pill">${formatDateFr(appt.date)} • ${escapeHtml(appt.startTime)} → ${escapeHtml(endTime)} (${appt.duration} min)</span>
        <h3 class="card-title" style="margin-top:8px;">${escapeHtml(getClientFullName(client))}</h3>
        <p class="card-sub">${client?.city ? escapeHtml(client.city) + " • " : ""}<strong>${formatCurrency(appt.totalPrice)}</strong>${st.isPaid && appt.paidDate ? ` • Encaissé le ${formatDateFr(appt.paidDate)}` : ""}</p>
      </div>
      <span class="status-tag ${st.tagClass}">${escapeHtml(st.label)}</span>
    </div>

    <div class="service-tags" style="margin-bottom:10px;">
      ${services.map((s) => `<span class="service-chip">${escapeHtml(s.name)} (${s.duration} min • ${formatCurrency(s.price)})</span>`).join("")}
    </div>

    ${fullAddr ? `
      <div class="meta-strip">
        <span>📍 ${escapeHtml(fullAddr)} (${client?.distanceKm ? client.distanceKm + " km • " : ""}~${client?.travelMin || 15} min)</span>
        <a class="btn btn-outline btn-sm" href="${mapsUrl}" target="_blank" rel="noopener">GPS</a>
      </div>
    ` : ""}

    ${client?.allergies && client.allergies !== "Aucune connue" ? `
      <div class="allergy-alert">⚠️ Vigilance : ${escapeHtml(client.allergies)}</div>
    ` : ""}

    ${appt.notes ? `<p class="card-sub" style="margin-top:10px;">📝 ${escapeHtml(appt.notes)}</p>` : ""}

    <div class="btn-row" style="margin-top:16px;">
      ${appt.status !== "cancelled" && !st.isPaid ? `
        <button type="button" class="btn btn-emerald btn-sm" id="btnSheetPayAppt">Encaisser</button>
      ` : ""}
      <button type="button" class="btn btn-outline btn-sm" id="btnSheetEditAppt">Modifier</button>
      ${client?.phone ? `<a class="btn btn-subtle btn-sm" href="tel:${escapeHtml(client.phone.replace(/\s+/g, ""))}">Appeler</a>` : ""}
      <button type="button" class="btn btn-danger btn-sm" id="btnSheetDelAppt">Supprimer</button>
    </div>
  `);

  document.getElementById("btnCloseSheet").onclick = closeSheet;
  const payBtn = document.getElementById("btnSheetPayAppt");
  if (payBtn) payBtn.onclick = () => openPaymentSheet(appt.id, () => openAppointmentDetailSheet(appt.id));
  document.getElementById("btnSheetEditAppt").onclick = () => openAppointmentSheet(appt.id);
  document.getElementById("btnSheetDelAppt").onclick = () => {
    const label = `le rendez-vous de ${getClientFullName(client)} du ${formatDateFr(appt.date)} à ${appt.startTime}`;
    openConfirmDeleteSheet(label, () => {
      state.appointments = state.appointments.filter((a) => a.id !== appt.id);
      db.persist(state);
      notify("Rendez-vous supprimé");
      render();
    });
  };
}

function renderAgendaView() {
  const mode = ui.agendaMode === "week" ? "week" : "day";
  const week = getWeekRangeIso(ui.selectedDate);
  const days = mode === "week" ? week.days : [ui.selectedDate];

  const scopedAppts = state.appointments.filter((a) => days.includes(a.date) && a.type !== "personal");
  const activeAppts = scopedAppts.filter((a) => a.status !== "cancelled");
  const totalRevenue = activeAppts.reduce((sum, a) => sum + Number(a.totalPrice || 0), 0);
  const paidRevenue = activeAppts
    .filter((a) => getStatusInfo(a).isPaid)
    .reduce((sum, a) => sum + Number(a.totalPrice || 0), 0);
  const pendingAmount = activeAppts
    .filter((a) => getStatusInfo(a).isPending)
    .reduce((sum, a) => sum + Number(a.totalPrice || 0), 0);
  const careMinutes = activeAppts.reduce((sum, a) => sum + Number(a.duration || 0), 0);

  const rangeTitle = mode === "week"
    ? `${formatLongDateFr(week.start)} – ${formatLongDateFr(week.end)}`
    : formatLongDateFr(ui.selectedDate);

  const selectedDayAppts = state.appointments
    .filter((a) => a.date === ui.selectedDate && a.status !== "cancelled" && a.type !== "personal")
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
  const firstClient = selectedDayAppts[0] ? getClientById(selectedDayAppts[0].clientId) : null;
  const firstAddr = firstClient ? `${firstClient.address || ""}, ${firstClient.postalCode || ""} ${firstClient.city || ""}`.trim().replace(/^,|,$/g, "") : "";
  const homeAddr = state.profile.homeAddress || "Domicile";

  return `
    <div class="view-head">
      <div>
        <h2 class="view-title">Agenda</h2>
        <p class="view-subtitle">Grille horaire style Google Agenda • Quotidien ou hebdomadaire</p>
      </div>
      <button class="btn btn-primary" data-action="new-appt">+ Rendez-vous</button>
    </div>

    <button type="button" class="fab-mobile-add" data-action="new-appt" aria-label="Ajouter un rendez-vous">+</button>

    <div class="gcal-shell">
      <div class="gcal-toolbar">
        <div class="gcal-nav-group">
          <button type="button" class="gcal-today-btn" data-action="gcal-today">Aujourd'hui</button>
          <button type="button" class="btn btn-subtle btn-sm" data-action="prev-period" aria-label="Période précédente">◀</button>
          <button type="button" class="btn btn-subtle btn-sm" data-action="next-period" aria-label="Période suivante">▶</button>
          <span class="gcal-range-title">${escapeHtml(rangeTitle)}</span>
        </div>

        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <input type="date" id="jumpDateInput" value="${ui.selectedDate}" style="width:auto;min-height:32px;padding:3px 10px;border-radius:999px;border:1px solid var(--border-strong);background:#fff;font-size:12px;" />
          <div class="gcal-mode-switch" role="group" aria-label="Choix d'affichage">
            <button type="button" class="gcal-mode-btn ${mode === "day" ? "active" : ""}" data-action="agenda-mode" data-val="day">Jour</button>
            <button type="button" class="gcal-mode-btn ${mode === "week" ? "active" : ""}" data-action="agenda-mode" data-val="week">Semaine</button>
          </div>
        </div>
      </div>

      ${renderGoogleCalendarGrid(days, mode)}

      <div class="gcal-day-summary-bar">
        <span>${selectedDayAppts.length > 0 && firstAddr ? `📍 1er trajet (${formatDateFr(ui.selectedDate)}) depuis ${escapeHtml(homeAddr)} → ${escapeHtml(firstAddr)} (~${firstClient.distanceKm ? firstClient.distanceKm + " km • " : ""}${firstClient.travelMin || 15} min)` : "Appuyez sur un créneau horaire pour ajouter un rendez-vous"}</span>
        <strong style="color:var(--ink);">${formatDateFr(ui.selectedDate)} • ${selectedDayAppts.length} RDV</strong>
      </div>
    </div>

    <div class="kpi-row">
      <div class="kpi-box">
        <div class="kpi-title">Prestations (${mode === "week" ? "Semaine" : "Jour"})</div>
        <div class="kpi-num">${activeAppts.length} RDV</div>
        <div class="kpi-foot">${Math.round((careMinutes / 60) * 10) / 10} h de soin</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-title">CA Prévu</div>
        <div class="kpi-num">${formatCurrency(totalRevenue)}</div>
        <div class="kpi-foot">Encaissé : ${formatCurrency(paidRevenue)}</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-title">Paiements en attente</div>
        <div class="kpi-num" style="color:var(--amber);">${formatCurrency(pendingAmount)}</div>
        <div class="kpi-foot">${activeAppts.filter((x) => getStatusInfo(x).isPending).length} en attente</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-title">Reste à encaisser</div>
        <div class="kpi-num">${formatCurrency(Math.max(0, totalRevenue - paidRevenue))}</div>
        <div class="kpi-foot">${activeAppts.filter((x) => !getStatusInfo(x).isPaid && x.status !== "cancelled").length} non réglé(s)</div>
      </div>
    </div>
  `;
}

function renderClientsCardsHtml() {
  const q = ui.clientQuery.trim().toLowerCase();
  const list = state.clients.filter((c) => {
    const full = getClientFullName(c).toLowerCase();
    const matchesQuery =
      !q ||
      full.includes(q) ||
      (c.city || "").toLowerCase().includes(q) ||
      (c.skinType || "").toLowerCase().includes(q) ||
      (c.phone || "").includes(q);

    if (!matchesQuery) return false;
    if (ui.clientSegment === "inactive") return daysSince(c.lastVisit) > 60;
    if (ui.clientSegment === "vip") return Number(c.totalSpent || 0) >= 150;
    return true;
  });

  if (list.length === 0) {
    return `<div class="empty-box">Aucune fiche cliente ne correspond à ce filtre.</div>`;
  }

  return list.map((c) => {
    const inactive = daysSince(c.lastVisit) > 60;
    return `
      <article class="card">
        <div class="card-head">
          <div>
            <h3 class="card-title">${escapeHtml(getClientFullName(c))}</h3>
            <p class="card-sub">📞 ${escapeHtml(c.phone || "Non renseigné")} • 📍 ${escapeHtml(c.city || "Commune non précisée")} (${c.distanceKm ? c.distanceKm + " km • " : ""}~${c.travelMin || 15} min)</p>
          </div>
          <span class="status-tag ${inactive ? "warn" : "confirmed"}">${inactive ? `Inactive (${daysSince(c.lastVisit)}j)` : "Active"}</span>
        </div>

        <div class="meta-strip">
          <span><strong>Peau :</strong> ${escapeHtml(c.skinType || "Non diagnostiquée")}</span>
          <span><strong>CA cumulé :</strong> ${formatCurrency(c.totalSpent || 0)} (${c.visitCount || 0} visite(s))</span>
        </div>

        ${c.allergies ? `<div class="allergy-alert">⚠️ Allergies / Contre-indications : ${escapeHtml(c.allergies)}</div>` : ""}
        ${c.notes ? `<p class="card-sub" style="margin-top:8px;">🏠 <em>${escapeHtml(c.notes)}</em></p>` : ""}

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
      <div>
        <h2 class="view-title">Fichier Clientes</h2>
        <p class="view-subtitle">${state.clients.length} fiche(s) • Diagnostic cutané, contre-indications & accès domicile</p>
      </div>
      <button class="btn btn-primary" data-action="new-client">+ Nouvelle cliente</button>
    </div>

    <div class="field">
      <input type="search" id="clientSearchInput" placeholder="Rechercher par nom, commune, téléphone ou type de peau..." value="${escapeHtml(ui.clientQuery)}" />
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
  const list = state.services.filter(
    (s) => ui.serviceCategory === "Tout" || s.category === ui.serviceCategory
  );

  return `
    <div class="view-head">
      <div>
        <h2 class="view-title">Catalogue de Soins</h2>
        <p class="view-subtitle">${state.services.length} prestation(s) • Tarifs, durées et protocoles</p>
      </div>
      <button class="btn btn-primary" data-action="new-service">+ Prestation</button>
    </div>

    <div class="filter-bar">
      ${categories.map((cat) => `
        <button class="pill-btn ${ui.serviceCategory === cat ? "active" : ""}" data-action="srv-cat" data-val="${escapeHtml(cat)}">${escapeHtml(cat)}</button>
      `).join("")}
    </div>

    ${list.length === 0 ? `
      <div class="empty-box">Aucune prestation dans cette catégorie.</div>
    ` : list.map((s) => `
      <article class="card">
        <div class="card-head">
          <div>
            <span class="status-tag confirmed">${escapeHtml(s.category)}</span>
            <h3 class="card-title" style="margin-top:6px;">${escapeHtml(s.name)}</h3>
            <p class="card-sub">⏱ ${s.duration} min</p>
          </div>
          <div style="display:flex;gap:6px;">
            <button class="btn btn-outline btn-sm" data-action="edit-service" data-id="${s.id}">Éditer</button>
            <button class="btn btn-danger btn-sm" data-action="del-service" data-id="${s.id}">✕</button>
          </div>
        </div>
        <div class="srv-desc-row">
          <p class="card-sub">${escapeHtml(s.description || "")}</p>
          <span class="srv-price-inline">${formatCurrency(s.price)}</span>
        </div>
      </article>
    `).join("")}
  `;
}

const MESSAGE_TEMPLATES = {
  relance: (c) =>
    `Bonjour ${c?.firstName || ""} ✨\nC'est ${state.profile.businessName}. Cela fait un petit moment que je ne me suis pas déplacée chez vous ! Souhaitez-vous réserver un créneau soin ou épilation à domicile cette semaine ?\nÀ très vite !`,
  saison: (c) =>
    `Bonjour ${c?.firstName || ""} ✨\nOffrez-vous une parenthèse bien-être à la maison : Soin Visage Hydra-Éclat ou Massage Corps aux huiles tièdes. Dites-moi quel créneau vous arrangerait !`,
  creneau: (c) =>
    `Bonjour ${c?.firstName || ""} 🌿\nUn créneau à domicile vient de se libérer dans votre secteur (${c?.city || "près de chez vous"}). Faites-moi signe si vous souhaitez en profiter !`,
  anniversaire: (c) =>
    `Joyeux anniversaire ${c?.firstName || ""} 🎂✨\nPour célébrer votre journée, ${state.profile.businessName} vous offre -15 % sur votre prochain soin à domicile ce mois-ci !`
};

function renderMarketingView() {
  const recipients = getCampaignRecipients();
  const previewClient =
    ui.campaignSegment === "single"
      ? getClientById(ui.campaignClientId) || state.clients[0]
      : recipients[0] || state.clients[0];

  const generatedBody =
    ui.campaignTemplate === "custom"
      ? ui.customCampaignBody
      : MESSAGE_TEMPLATES[ui.campaignTemplate](previewClient);

  const singlePhone = (previewClient?.phone || "").replace(/\s+/g, "");
  const smsUri = `sms:${encodeURIComponent(singlePhone)}?body=${encodeURIComponent(generatedBody)}`;
  const waUri = `https://wa.me/${encodeURIComponent(singlePhone.replace(/^0/, "33"))}?text=${encodeURIComponent(generatedBody)}`;

  return `
    <div class="view-head">
      <div>
        <h2 class="view-title">Diffusion Commerciale</h2>
        <p class="view-subtitle">Campagnes SMS, WhatsApp et relances personnalisées sans abonnement externe</p>
      </div>
    </div>

    <div class="card">
      <div class="field">
        <label>1. Audience ciblée</label>
        <div class="filter-bar" style="margin-bottom:0;">
          <button class="pill-btn ${ui.campaignSegment === "inactive" ? "active" : ""}" data-action="cmp-seg" data-val="inactive">Inactives +60j (${state.clients.filter((c) => daysSince(c.lastVisit) > 60).length})</button>
          <button class="pill-btn ${ui.campaignSegment === "all" ? "active" : ""}" data-action="cmp-seg" data-val="all">Toutes (${state.clients.length})</button>
          <button class="pill-btn ${ui.campaignSegment === "single" ? "active" : ""}" data-action="cmp-seg" data-val="single">Cliente précise</button>
        </div>
      </div>

      ${ui.campaignSegment === "single" ? `
        <div class="field">
          <label>Sélectionner la cliente</label>
          <select id="cmpClientSelect">
            ${state.clients.map((c) => `
              <option value="${c.id}" ${c.id === ui.campaignClientId ? "selected" : ""}>${escapeHtml(getClientFullName(c))} (${escapeHtml(c.phone || "Sans tél.")})</option>
            `).join("")}
          </select>
        </div>
      ` : `
        <div class="meta-strip" style="margin-bottom:12px;">
          <span>🎯 <strong>${recipients.length} cliente(s)</strong> sélectionnée(s)</span>
          <button class="btn btn-outline btn-sm" data-action="copy-phones">Copier les numéros</button>
        </div>
      `}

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

      ${ui.campaignTemplate === "custom" ? `
        <div class="field">
          <label>Votre message personnalisé</label>
          <textarea id="customCampaignInput" placeholder="Rédigez votre offre commerciale...">${escapeHtml(ui.customCampaignBody)}</textarea>
        </div>
      ` : ""}

      <div class="field" style="margin-bottom:0;">
        <label>3. Aperçu prêt à l'envoi (${escapeHtml(getClientFullName(previewClient))})</label>
        <div class="sms-box" id="campaignPreviewBox">${escapeHtml(generatedBody)}</div>
      </div>

      <div class="btn-row">
        <button class="btn btn-primary" data-action="copy-sms">Copier le message</button>
        <a class="btn btn-gold" href="${smsUri}">Envoyer par SMS</a>
        ${singlePhone ? `<a class="btn btn-emerald" href="${waUri}" target="_blank" rel="noopener">WhatsApp</a>` : ""}
        <button class="btn btn-outline" data-action="log-campaign">Journaliser</button>
      </div>
    </div>

    <div class="card">
      <h3 class="card-title" style="margin-bottom:8px;">Historique des campagnes</h3>
      ${state.campaigns.length === 0 ? `<p class="card-sub">Aucune campagne archivée.</p>` : state.campaigns.map((cmp) => `
        <div class="ledger-row">
          <div>
            <strong>${escapeHtml(cmp.title)}</strong>
            <div class="card-sub">${formatDateFr(cmp.date)} • ${cmp.recipientCount} destinataire(s) • ${escapeHtml(cmp.channel)}</div>
          </div>
          <span class="status-tag paid">Envoyée</span>
        </div>
      `).join("")}
    </div>
  `;
}

function getCampaignRecipients() {
  if (ui.campaignSegment === "single") {
    const c = getClientById(ui.campaignClientId);
    return c ? [c] : [];
  }
  if (ui.campaignSegment === "inactive") {
    return state.clients.filter((c) => daysSince(c.lastVisit) > 60);
  }
  return state.clients;
}

function computeYearMetrics(yearStr) {
  const proAppts = (state.appointments || []).filter(
    (a) => a.status !== "cancelled" && a.type !== "personal"
  );
  const paidAppts = proAppts.filter(
    (a) => getStatusInfo(a).isPaid && getPaymentAccountingDate(a).startsWith(yearStr + "-")
  );
  const pendingAppts = proAppts.filter(
    (a) => getStatusInfo(a).isPending && a.date && a.date.startsWith(yearStr + "-")
  );
  const bonAppts = proAppts.filter(
    (a) => getStatusInfo(a).isBon && a.date && a.date.startsWith(yearStr + "-")
  );

  const caTotal = paidAppts.reduce((sum, a) => sum + Number(a.totalPrice || 0), 0);
  const pendingTotal = pendingAppts.reduce((sum, a) => sum + Number(a.totalPrice || 0), 0);
  const bonTotal = bonAppts.reduce((sum, a) => sum + Number(a.totalPrice || 0), 0);

  const yearExpensesList = (state.expenses || []).filter(
    (e) => e.date && e.date.startsWith(yearStr + "-")
  );
  const expensesTotal = yearExpensesList.reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const estimatedResult = Math.round((caTotal - expensesTotal) * 100) / 100;

  const monthly = Array.from({ length: 12 }, (_, idx) => {
    const mm = String(idx + 1).padStart(2, "0");
    const prefix = `${yearStr}-${mm}-`;
    const mCa = paidAppts
      .filter((a) => getPaymentAccountingDate(a).startsWith(prefix))
      .reduce((s, a) => s + Number(a.totalPrice || 0), 0);
    const mExp = yearExpensesList
      .filter((e) => e.date.startsWith(prefix))
      .reduce((s, e) => s + Number(e.amount || 0), 0);
    return {
      monthIndex: idx,
      mm,
      label: MONTH_LABELS[idx],
      ca: mCa,
      expenses: mExp,
      result: Math.round((mCa - mExp) * 100) / 100
    };
  });

  return {
    year: yearStr,
    caTotal,
    pendingTotal,
    bonTotal,
    expensesTotal,
    estimatedResult,
    paidAppts,
    pendingAppts,
    bonAppts,
    yearExpensesList,
    monthly
  };
}

function formatEvolutionBadge(currentVal, prevVal) {
  if (!prevVal || prevVal === 0) {
    if (currentVal > 0) {
      return `<span class="trend-up">▲ +100 %</span>`;
    }
    return `<span class="trend-flat">• 0 %</span>`;
  }
  const pct = Math.round(((currentVal - prevVal) / Math.abs(prevVal)) * 1000) / 10;
  if (pct > 0) {
    return `<span class="trend-up">▲ +${pct.toLocaleString("fr-FR")} %</span>`;
  }
  if (pct < 0) {
    return `<span class="trend-down">▼ ${pct.toLocaleString("fr-FR")} %</span>`;
  }
  return `<span class="trend-flat">• 0 %</span>`;
}

function renderAccountingView() {
  const years = getAvailableYears();
  const activeYear = ui.comptaYear || years[0];
  const allNonCancelled = (state.appointments || []).filter((a) => a.status !== "cancelled" && a.type !== "personal");
  const allBonAppts = allNonCancelled
    .filter((a) => getStatusInfo(a).isBon)
    .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
  const allBonTotal = allBonAppts.reduce((sum, a) => sum + Number(a.totalPrice || 0), 0);
  const allPendingAppts = allNonCancelled
    .filter((a) => getStatusInfo(a).isPending)
    .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
  const allPendingTotal = allPendingAppts.reduce((sum, a) => sum + Number(a.totalPrice || 0), 0);
  const activeMonth = ui.comptaMonth || "12";
  const prevYear = String(Number(activeYear) - 1);

  const curYearData = computeYearMetrics(activeYear);
  const prevYearData = computeYearMetrics(prevYear);

  const monthObj = curYearData.monthly.find((m) => m.mm === activeMonth) || curYearData.monthly[11];
  const monthCa = monthObj.ca;
  const monthExpenses = monthObj.expenses;
  const monthEstimatedResult = Math.round((monthCa - monthExpenses) * 100) / 100;

  const rate = Number(state.profile.urssafRate || 21.2);
  const urssafProvision = Math.round(curYearData.caTotal * (rate / 100) * 100) / 100;
  const netAfterUrssaf = Math.round((curYearData.caTotal - urssafProvision) * 100) / 100;

  const maxMonthlyVal = Math.max(
    1,
    ...curYearData.monthly.map((m) => Math.max(m.ca, m.expenses))
  );

  const activeMonths = curYearData.monthly.filter((m) => m.ca > 0 || m.expenses > 0);
  const poolForExtremes = activeMonths.length > 0 ? activeMonths : curYearData.monthly;
  const bestMonth = [...poolForExtremes].sort((a, b) => b.ca - a.ca)[0];
  const worstMonth = [...poolForExtremes].sort((a, b) => a.ca - b.ca)[0];

  const cmpA = computeYearMetrics(ui.compareYearA || activeYear);
  const cmpB = computeYearMetrics(ui.compareYearB || prevYear);
  const diffCaEur = Math.round((cmpA.caTotal - cmpB.caTotal) * 100) / 100;
  const diffCaPct =
    cmpB.caTotal && cmpB.caTotal !== 0
      ? Math.round(((cmpA.caTotal - cmpB.caTotal) / Math.abs(cmpB.caTotal)) * 1000) / 10
      : cmpA.caTotal > 0
      ? 100
      : 0;
  const maxCmpAnnual = Math.max(1, cmpA.caTotal, cmpB.caTotal, cmpA.expensesTotal, cmpB.expensesTotal);
  const maxCmpMonthly = Math.max(
    1,
    ...cmpA.monthly.map((m) => m.ca),
    ...cmpB.monthly.map((m) => m.ca)
  );

  const breakdownByMethod = PAYMENT_METHODS.map((method) => {
    const matching = curYearData.paidAppts.concat(curYearData.pendingAppts, curYearData.bonAppts).filter((a) => {
      if (method === "En attente") return getStatusInfo(a).isPending;
      if (method === "Bon clinique") return getStatusInfo(a).isBon;
      return getStatusInfo(a).isPaid && a.paymentMethod === method;
    });
    const sum = matching.reduce((acc, item) => acc + Number(item.totalPrice || 0), 0);
    return { method, count: matching.length, sum };
  });

  return `
    <div class="view-head">
      <div>
        <h2 class="view-title">Comptabilité</h2>
        <p class="view-subtitle">Tableau de bord comptable • Recettes (date d'encaissement), dépenses et résultats (${escapeHtml(activeYear)})</p>
      </div>
      <div class="compta-controls">
        <select id="comptaYearSelect" class="compta-select" aria-label="Sélectionner l'année">
          ${years.map((y) => `<option value="${y}" ${y === activeYear ? "selected" : ""}>Année ${y}</option>`).join("")}
        </select>
        <select id="comptaMonthSelect" class="compta-select" aria-label="Sélectionner le mois">
          ${curYearData.monthly.map((m) => `<option value="${m.mm}" ${m.mm === activeMonth ? "selected" : ""}>${m.label} ${activeYear}</option>`).join("")}
        </select>
        <button class="btn btn-primary btn-sm" data-action="new-expense">+ Dépense</button>
        <button class="btn btn-gold btn-sm" data-action="open-print-pdf">Imprimer PDF (A4)</button>
        <button class="btn btn-outline btn-sm" data-action="export-csv">Export CSV</button>
      </div>
    </div>

    <div class="kpi-grid-6">
      <div class="kpi-box">
        <div class="kpi-title">CA du mois (${escapeHtml(monthObj.label)})</div>
        <div class="kpi-num">${formatCurrency(monthCa)}</div>
        <div class="kpi-foot">Résultat mois : ${formatCurrency(monthEstimatedResult)}</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-title">CA total (${escapeHtml(activeYear)})</div>
        <div class="kpi-num">${formatCurrency(curYearData.caTotal)}</div>
        <div class="kpi-foot">${curYearData.paidAppts.length} encaissé(s) • En attente : ${formatCurrency(curYearData.pendingTotal)}</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-title">Dépenses du mois (${escapeHtml(monthObj.label)})</div>
        <div class="kpi-num" style="color:var(--amber);">${formatCurrency(monthExpenses)}</div>
        <div class="kpi-foot">Charges & achats ${escapeHtml(monthObj.label)}</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-title">Dépenses de l'année (${escapeHtml(activeYear)})</div>
        <div class="kpi-num" style="color:var(--amber);">${formatCurrency(curYearData.expensesTotal)}</div>
        <div class="kpi-foot">${curYearData.yearExpensesList.length} écriture(s)</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-title">Résultat estimé (${escapeHtml(activeYear)})</div>
        <div class="kpi-num" style="color:${curYearData.estimatedResult >= 0 ? "var(--emerald)" : "var(--crimson)"};">${formatCurrency(curYearData.estimatedResult)}</div>
        <div class="kpi-foot">Recettes − Dépenses • Net URSSAF : ${formatCurrency(netAfterUrssaf)} (${rate}%)</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-title">Évolution CA vs ${escapeHtml(prevYear)}</div>
        <div class="kpi-num">${formatEvolutionBadge(curYearData.caTotal, prevYearData.caTotal)}</div>
        <div class="kpi-foot">${escapeHtml(prevYear)} : ${formatCurrency(prevYearData.caTotal)}</div>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <div>
          <h3 class="card-title">Suivi mensuel (${escapeHtml(activeYear)})</h3>
          <p class="card-sub">Chiffre d'affaires et dépenses des 12 mois — cliquez sur un mois pour le sélectionner</p>
        </div>
        <span class="status-tag confirmed">${escapeHtml(monthObj.label)} ${escapeHtml(activeYear)}</span>
      </div>

      <div class="legend-row">
        <span class="legend-item"><span class="legend-swatch" style="background:var(--ink);"></span>CA encaissé</span>
        <span class="legend-item"><span class="legend-swatch" style="background:var(--gold);"></span>Dépenses</span>
      </div>

      <div class="bar-chart-scroll">
        <div class="bar-chart-12">
          ${curYearData.monthly.map((m) => {
            const hCa = Math.max(2, Math.round((m.ca / maxMonthlyVal) * 124));
            const hExp = Math.max(2, Math.round((m.expenses / maxMonthlyVal) * 124));
            const isBest = bestMonth && m.mm === bestMonth.mm && bestMonth.ca > 0;
            const isWorst = worstMonth && m.mm === worstMonth.mm && bestMonth && bestMonth.mm !== worstMonth.mm;
            const lblClass = [
              m.mm === activeMonth ? "active" : "",
              isBest ? "best" : "",
              isWorst ? "worst" : ""
            ].filter(Boolean).join(" ");
            return `
              <div class="month-col">
                <div class="month-val-mini">${m.ca > 0 ? formatCurrency(m.ca) : "0 €"}</div>
                <div class="month-bars-pair" title="${m.label} ${activeYear} — CA: ${formatCurrency(m.ca)} | Dépenses: ${formatCurrency(m.expenses)} | Résultat: ${formatCurrency(m.result)}">
                  <div class="vbar ca" style="height:${hCa}px;"></div>
                  <div class="vbar dep" style="height:${hExp}px;"></div>
                </div>
                <button type="button" class="month-lbl-btn ${lblClass}" data-action="pick-compta-month" data-val="${m.mm}">${m.label}</button>
              </div>
            `;
          }).join("")}
        </div>
      </div>

      <div class="highlights-grid">
        <div class="highlight-box best">
          <strong>▲ Meilleur mois (${escapeHtml(bestMonth?.label || "—")}) :</strong> ${formatCurrency(bestMonth?.ca || 0)} de CA
        </div>
        <div class="highlight-box worst">
          <strong>▼ Mois le plus faible (${escapeHtml(worstMonth?.label || "—")}) :</strong> ${formatCurrency(worstMonth?.ca || 0)} de CA
        </div>
      </div>

      <div class="table-wrap">
        <table class="compta-table">
          <thead>
            <tr>
              <th>Mois</th>
              <th class="num">CA</th>
              <th class="num">Dépenses</th>
              <th class="num">Résultat</th>
            </tr>
          </thead>
          <tbody>
            ${curYearData.monthly.map((m) => `
              <tr>
                <td><strong>${escapeHtml(m.label)} ${escapeHtml(activeYear)}</strong></td>
                <td class="num">${formatCurrency(m.ca)}</td>
                <td class="num">${formatCurrency(m.expenses)}</td>
                <td class="num" style="color:${m.result >= 0 ? "var(--emerald)" : "var(--crimson)"};font-weight:700;">${formatCurrency(m.result)}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <div>
          <h3 class="card-title">Comparaison annuelle</h3>
          <p class="card-sub">Comparez deux années sur le global et mois par mois</p>
        </div>
        <div class="compta-controls">
          <select id="cmpYearASelect" class="compta-select" aria-label="Année A">
            ${years.map((y) => `<option value="${y}" ${y === cmpA.year ? "selected" : ""}>${y}</option>`).join("")}
          </select>
          <span style="font-size:12px;font-weight:700;color:var(--ink-muted);">vs</span>
          <select id="cmpYearBSelect" class="compta-select" aria-label="Année B">
            ${years.map((y) => `<option value="${y}" ${y === cmpB.year ? "selected" : ""}>${y}</option>`).join("")}
          </select>
        </div>
      </div>

      <div class="compare-summary-grid">
        <div class="compare-mini-card">
          <div class="compare-mini-label">CA ${escapeHtml(cmpA.year)} / ${escapeHtml(cmpB.year)}</div>
          <div class="compare-mini-val">${formatCurrency(cmpA.caTotal)} / ${formatCurrency(cmpB.caTotal)}</div>
        </div>
        <div class="compare-mini-card">
          <div class="compare-mini-label">Écart CA (€)</div>
          <div class="compare-mini-val" style="color:${diffCaEur >= 0 ? "var(--emerald)" : "var(--crimson)"};">${diffCaEur >= 0 ? "+" : ""}${formatCurrency(diffCaEur)}</div>
        </div>
        <div class="compare-mini-card">
          <div class="compare-mini-label">Évolution (%)</div>
          <div class="compare-mini-val">${diffCaPct > 0 ? `<span class="trend-up">▲ +${diffCaPct.toLocaleString("fr-FR")} %</span>` : diffCaPct < 0 ? `<span class="trend-down">▼ ${diffCaPct.toLocaleString("fr-FR")} %</span>` : `<span class="trend-flat">• 0 %</span>`}</div>
        </div>
        <div class="compare-mini-card">
          <div class="compare-mini-label">Dépenses ${escapeHtml(cmpA.year)} / ${escapeHtml(cmpB.year)}</div>
          <div class="compare-mini-val">${formatCurrency(cmpA.expensesTotal)} / ${formatCurrency(cmpB.expensesTotal)}</div>
        </div>
        <div class="compare-mini-card">
          <div class="compare-mini-label">Résultat ${escapeHtml(cmpA.year)} / ${escapeHtml(cmpB.year)}</div>
          <div class="compare-mini-val">${formatCurrency(cmpA.estimatedResult)} / ${formatCurrency(cmpB.estimatedResult)}</div>
        </div>
      </div>

      <div class="legend-row">
        <span class="legend-item"><span class="legend-swatch" style="background:var(--ink);"></span>CA ${escapeHtml(cmpA.year)}</span>
        <span class="legend-item"><span class="legend-swatch" style="background:var(--gold);"></span>CA ${escapeHtml(cmpB.year)}</span>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:14px;">
        <div class="highlight-box" style="background:#fff;">
          <div style="display:flex;justify-content:space-between;font-size:12.5px;font-weight:700;margin-bottom:6px;">
            <span>CA ${escapeHtml(cmpA.year)}</span>
            <span>${formatCurrency(cmpA.caTotal)}</span>
          </div>
          <div style="height:12px;background:var(--surface-subtle);border-radius:999px;overflow:hidden;">
            <div style="height:100%;width:${Math.max(3, Math.round((cmpA.caTotal / maxCmpAnnual) * 100))}%;background:var(--ink);"></div>
          </div>
        </div>
        <div class="highlight-box" style="background:#fff;">
          <div style="display:flex;justify-content:space-between;font-size:12.5px;font-weight:700;margin-bottom:6px;">
            <span>CA ${escapeHtml(cmpB.year)}</span>
            <span>${formatCurrency(cmpB.caTotal)}</span>
          </div>
          <div style="height:12px;background:var(--surface-subtle);border-radius:999px;overflow:hidden;">
            <div style="height:100%;width:${Math.max(3, Math.round((cmpB.caTotal / maxCmpAnnual) * 100))}%;background:var(--gold);"></div>
          </div>
        </div>
      </div>

      <p class="card-sub" style="font-weight:700;color:var(--ink);margin-bottom:4px;">Comparaison mois par mois (CA ${escapeHtml(cmpA.year)} vs ${escapeHtml(cmpB.year)})</p>
      <div class="bar-chart-scroll">
        <div class="bar-chart-12">
          ${cmpA.monthly.map((mA, i) => {
            const mB = cmpB.monthly[i];
            const hA = Math.max(2, Math.round((mA.ca / maxCmpMonthly) * 124));
            const hB = Math.max(2, Math.round((mB.ca / maxCmpMonthly) * 124));
            return `
              <div class="month-col">
                <div class="month-val-mini">${formatCurrency(mA.ca)}</div>
                <div class="month-bars-pair" title="${mA.label} — ${cmpA.year}: ${formatCurrency(mA.ca)} vs ${cmpB.year}: ${formatCurrency(mB.ca)}">
                  <div class="vbar year-a" style="height:${hA}px;"></div>
                  <div class="vbar year-b" style="height:${hB}px;"></div>
                </div>
                <span class="month-lbl-btn">${mA.label}</span>
              </div>
            `;
          }).join("")}
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <h3 class="card-title">Répartition par mode de règlement (${escapeHtml(activeYear)})</h3>
        <span class="status-tag confirmed">Synthèse</span>
      </div>
      <div class="table-wrap">
        <table class="compta-table">
          <thead>
            <tr>
              <th>Mode / Statut</th>
              <th class="num">Nb</th>
              <th class="num">Montant</th>
              <th class="num">URSSAF (${rate}%)</th>
            </tr>
          </thead>
          <tbody>
            ${breakdownByMethod.map((row) => {
              const prov = getStatusInfo({ status: "paid", paymentMethod: row.method }).isPaid
                ? Math.round(row.sum * (rate / 100) * 100) / 100
                : 0;
              return `
                <tr>
                  <td><strong>${escapeHtml(row.method)}</strong></td>
                  <td class="num">${row.count}</td>
                  <td class="num">${formatCurrency(row.sum)}</td>
                  <td class="num">${formatCurrency(prov)}</td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card clickable-card" data-action="open-bons-list" role="button" tabindex="0">
      <div class="card-head">
        <div>
          <h3 class="card-title">Bons clinique en cours</h3>
          <p class="card-sub">Appuyez pour voir tous les bons clinique en cours et les encaisser en virement clinique</p>
        </div>
        <span class="status-tag bon">${allBonAppts.length} • ${formatCurrency(allBonTotal)}</span>
      </div>
      <div class="summary-card-footer">
        <span>${allBonAppts.length === 0 ? "Aucun bon clinique en cours" : `${allBonAppts.length} bon(s) clinique en cours`}</span>
        <strong style="color:var(--ink);">Voir & encaisser ›</strong>
      </div>
    </div>

    <div class="card clickable-card" data-action="open-pending-list" role="button" tabindex="0">
      <div class="card-head">
        <div>
          <h3 class="card-title">Paiements en attente</h3>
          <p class="card-sub">Appuyez pour voir tous les paiements en attente et choisir leur moyen de paiement</p>
        </div>
        <span class="status-tag warn">${allPendingAppts.length} • ${formatCurrency(allPendingTotal)}</span>
      </div>
      <div class="summary-card-footer">
        <span>${allPendingAppts.length === 0 ? "Aucun paiement en attente" : `${allPendingAppts.length} paiement(s) en attente`}</span>
        <strong style="color:var(--ink);">Voir & encaisser ›</strong>
      </div>
    </div>

    <div class="card">
      <div class="card-head" style="margin-bottom:8px;">
        <h3 class="card-title">Dépenses enregistrées (${escapeHtml(activeYear)})</h3>
        <span class="status-tag warn">${curYearData.yearExpensesList.length}</span>
      </div>
      ${curYearData.yearExpensesList.length === 0 ? `<p class="card-sub">Aucune dépense enregistrée pour ${escapeHtml(activeYear)}.</p>` : curYearData.yearExpensesList.map((exp) => `
        <div class="ledger-row">
          <div>
            <strong>${escapeHtml(exp.label || "Dépense")}</strong>
            <div class="card-sub">${formatDateFr(exp.date)}${exp.category ? " • " + escapeHtml(exp.category) : ""}</div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            <strong style="color:var(--amber);">-${formatCurrency(exp.amount)}</strong>
            <button class="btn btn-danger btn-sm" data-action="del-expense" data-id="${exp.id}">✕</button>
          </div>
        </div>
      `).join("")}
    </div>

    <div class="card">
      <div class="card-head" style="margin-bottom:8px;">
        <h3 class="card-title">Livre des recettes encaissées (${escapeHtml(activeYear)})</h3>
        <span class="status-tag paid">Conforme</span>
      </div>
      ${curYearData.paidAppts.length === 0 ? `<p class="card-sub">Aucune recette encaissée pour ${escapeHtml(activeYear)}.</p>` : curYearData.paidAppts.map((a) => {
        const c = getClientById(a.clientId);
        const srvs = getServicesByIds(a.serviceIds).map((s) => s.name).join(" + ");
        return `
          <div class="ledger-row">
            <div>
              <strong>${escapeHtml(getClientFullName(c))}</strong>
              <div class="card-sub">Encaissé le ${formatDateFr(getPaymentAccountingDate(a))}${a.paidDate && a.paidDate !== a.date ? ` (soin du ${formatDateFr(a.date)})` : ""} • ${escapeHtml(srvs)} • ${escapeHtml(a.paymentMethod || "")}</div>
            </div>
            <strong style="color:var(--emerald);">+${formatCurrency(a.totalPrice)}</strong>
          </div>
        `;
      }).join("")}
    </div>
  `;
}

function openExpenseSheet() {
  const defaultExpDate = `${ui.comptaYear || "2026"}-${ui.comptaMonth || "12"}-10`;
  openSheet(`
    <div class="sheet-head">
      <h2>Ajouter une dépense</h2>
      <button class="btn btn-subtle btn-sm" id="btnCloseSheet">✕</button>
    </div>
    <form id="expenseForm">
      <div class="grid-2">
        <div class="field">
          <label>Date</label>
          <input type="date" name="date" value="${defaultExpDate}" required />
        </div>
        <div class="field">
          <label>Montant (€)</label>
          <input type="number" name="amount" min="0.5" step="0.5" required />
        </div>
      </div>
      <div class="field">
        <label>Libellé</label>
        <input type="text" name="label" placeholder="Ex. : Produits de soin, cire, consommables..." required />
      </div>
      <div class="field">
        <label>Catégorie</label>
        <input type="text" name="category" placeholder="Ex. : Produits & Soins, Déplacements, Matériel..." />
      </div>
      <button type="submit" class="btn btn-primary" style="width:100%;">Enregistrer la dépense</button>
    </form>
  `);

  document.getElementById("btnCloseSheet").onclick = closeSheet;
  document.getElementById("expenseForm").onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const expDate = fd.get("date");
    state.expenses.push({
      id: generateId("exp"),
      date: expDate,
      amount: Number(fd.get("amount")),
      label: fd.get("label"),
      category: fd.get("category") || "Charge"
    });
    if (expDate && expDate.length >= 7) {
      ui.comptaYear = expDate.slice(0, 4);
      ui.comptaMonth = expDate.slice(5, 7);
    }
    db.persist(state);
    closeSheet();
    notify("Dépense enregistrée");
    render();
  };
}

function openSheet(html) {
  document.getElementById("sheetPanel").innerHTML = html;
  document.getElementById("sheetOverlay").classList.add("open");
}

function closeSheet() {
  document.getElementById("sheetOverlay").classList.remove("open");
}

function renderServiceTreeHtml(selectedSet, categoryFilter = "Tout") {
  const categoriesToRender = categoryFilter === "Tout"
    ? SERVICE_CATEGORIES
    : SERVICE_CATEGORIES.filter((cat) => cat === categoryFilter);

  const html = categoriesToRender.map((cat) => {
    const catServices = state.services.filter((s) => s.category === cat);
    if (catServices.length === 0) return "";
    return `
      <div class="tree-cat-group">
        <div class="tree-cat-header">${escapeHtml(cat)}</div>
        <div class="tree-cat-items">
          ${catServices.map((s) => `
            <label class="check-item">
              <span style="display:flex;align-items:center;gap:8px;">
                <input type="checkbox" class="srv-checkbox" value="${s.id}" data-price="${s.price}" data-dur="${s.duration}" ${selectedSet.has(s.id) ? "checked" : ""} />
                <span>${escapeHtml(s.name)} <small style="color:var(--ink-muted);">(${s.duration} min)</small></span>
              </span>
              <strong>${formatCurrency(s.price)}</strong>
            </label>
          `).join("")}
        </div>
      </div>
    `;
  }).join("");

  return html || `<p class="card-sub" style="padding:10px;text-align:center;">Aucune prestation dans cette catégorie.</p>`;
}

function renderSelectedServicesBoxHtml(selectedSet) {
  const chosen = [...selectedSet]
    .map((id) => state.services.find((s) => s.id === id))
    .filter(Boolean);

  if (chosen.length === 0) {
    return `<p class="card-sub" style="margin:4px 0;text-align:center;">Aucune prestation sélectionnée.</p>`;
  }

  return chosen.map((s) => `
    <div class="selected-chip-row">
      <span><strong>${escapeHtml(s.name)}</strong> <small>(${s.duration} min • ${formatCurrency(s.price)})</small></span>
      <button type="button" class="uncheck-btn" data-uncheck-id="${s.id}" title="Retirer cette prestation" aria-label="Retirer ${escapeHtml(s.name)}">✕</button>
    </div>
  `).join("");
}

function openAppointmentSheet(apptId = null, preselectedClientId = null, presetDate = null, presetTime = null) {
  const appt = apptId ? state.appointments.find((a) => a.id === apptId) : null;
  let apptType = appt?.type === "personal" ? "personal" : "pro";
  let modalCatFilter = "Tout";
  const defaultClientId = appt?.clientId || preselectedClientId || state.clients[0]?.id || "";
  const initialIds = appt && apptType === "pro"
    ? [...(appt.serviceIds || [])]
    : getLastAppointmentServiceIds(defaultClientId);
  const selectedSet = new Set(initialIds);

  const initialSum = [...selectedSet].reduce((acc, id) => {
    const s = state.services.find((x) => x.id === id);
    return acc + Number(s?.price || 0);
  }, 0);
  const initialDur = [...selectedSet].reduce((acc, id) => {
    const s = state.services.find((x) => x.id === id);
    return acc + Number(s?.duration || 0);
  }, 0);

  const catFilterButtons = ["Tout", ...SERVICE_CATEGORIES];

  openSheet(`
    <div class="sheet-head">
      <h2>${appt ? "Modifier le rendez-vous" : "Planifier un rendez-vous"}</h2>
      <button class="btn btn-subtle btn-sm" id="btnCloseSheet">✕</button>
    </div>
    <form id="apptForm">
      <div class="appt-type-switch" role="group" aria-label="Type de rendez-vous">
        <button type="button" class="appt-type-btn ${apptType === "pro" ? "active" : ""}" data-appt-type="pro">Soin cliente</button>
        <button type="button" class="appt-type-btn personal-type ${apptType === "personal" ? "active" : ""}" data-appt-type="personal">Rendez-vous personnel</button>
      </div>

      <div class="grid-2">
        <div class="field">
          <label>Date</label>
          <input type="date" name="date" value="${appt?.date || presetDate || ui.selectedDate}" required />
        </div>
        <div class="field">
          <label>Heure de début</label>
          <input type="time" name="startTime" value="${appt?.startTime || presetTime || "14:00"}" required />
        </div>
      </div>

      <div id="personalFieldsWrap" style="display:${apptType === "personal" ? "block" : "none"};">
        <div class="field">
          <label>Intitulé du rendez-vous personnel</label>
          <input type="text" name="personalTitle" id="personalTitleInput" value="${escapeHtml(appt?.type === "personal" ? (appt.title || "") : "")}" placeholder="Ex. : Médecin, banque, chantier maison, école..." />
        </div>
        <div class="field">
          <label>Durée (min)</label>
          <input type="number" name="personalDuration" id="personalDurationInput" value="${appt?.type === "personal" ? (appt.duration || 60) : 60}" min="10" step="5" />
        </div>
        <div class="field">
          <label>Notes personnelles</label>
          <input type="text" name="personalNotes" value="${escapeHtml(appt?.type === "personal" ? (appt.notes || "") : "")}" placeholder="Lieu, précision..." />
        </div>
      </div>

      <div id="proFieldsWrap" style="display:${apptType === "pro" ? "block" : "none"};">
        <div class="field">
          <label>Cliente</label>
          <select name="clientId" id="apptClientSelect">
            ${state.clients.map((c) => `
              <option value="${c.id}" ${c.id === defaultClientId ? "selected" : ""}>
                ${escapeHtml(getClientFullName(c))} — ${escapeHtml(c.city || "Domicile")}
              </option>
            `).join("")}
          </select>
        </div>

        <div class="field">
          <label>Prestations</label>
          <div class="modal-cat-bar" id="modalCatBar">
            ${catFilterButtons.map((cat) => `
              <button type="button" class="modal-cat-pill ${modalCatFilter === cat ? "active" : ""}" data-modal-cat="${escapeHtml(cat)}">${escapeHtml(cat)}</button>
            `).join("")}
          </div>
          <div class="checklist-box" id="srvTreeBox">
            ${renderServiceTreeHtml(selectedSet, modalCatFilter)}
          </div>
        </div>

        <div class="field">
          <label>Prestations sélectionnées</label>
          <div class="selected-box" id="selectedServicesBox">
            ${renderSelectedServicesBoxHtml(selectedSet)}
          </div>
        </div>

        <div class="grid-2">
          <div class="field">
            <label>Total facturé (€)</label>
            <input type="number" name="totalPrice" id="apptTotalPrice" value="${appt?.totalPrice ?? initialSum}" min="0" step="0.5" />
          </div>
          <div class="field">
            <label>Durée totale (min)</label>
            <input type="number" name="duration" id="apptDuration" value="${appt?.duration ?? (initialDur || 60)}" min="10" step="5" />
          </div>
        </div>

        <div class="field">
          <label>Notes de séance</label>
          <input type="text" name="notes" value="${escapeHtml(appt?.type !== "personal" ? (appt?.notes || "") : "")}" placeholder="Ex. : table de massage, produit spécifique..." />
        </div>
      </div>

      <button type="submit" class="btn btn-primary" style="width:100%;">Enregistrer le rendez-vous</button>
    </form>
  `);

  document.getElementById("btnCloseSheet").onclick = closeSheet;

  document.querySelectorAll("[data-appt-type]").forEach((btn) => {
    btn.onclick = () => {
      apptType = btn.dataset.apptType;
      document.querySelectorAll("[data-appt-type]").forEach((b) =>
        b.classList.toggle("active", b.dataset.apptType === apptType)
      );
      document.getElementById("personalFieldsWrap").style.display = apptType === "personal" ? "block" : "none";
      document.getElementById("proFieldsWrap").style.display = apptType === "pro" ? "block" : "none";
    };
  });

  document.querySelectorAll("[data-modal-cat]").forEach((btn) => {
    btn.onclick = () => {
      modalCatFilter = btn.dataset.modalCat;
      document.querySelectorAll("[data-modal-cat]").forEach((b) =>
        b.classList.toggle("active", b.dataset.modalCat === modalCatFilter)
      );
      const treeBox = document.getElementById("srvTreeBox");
      if (treeBox) {
        treeBox.innerHTML = renderServiceTreeHtml(selectedSet, modalCatFilter);
      }
    };
  });

  const syncSelectionUi = (recomputeTotals = true) => {
    document.querySelectorAll(".srv-checkbox").forEach((cb) => {
      cb.checked = selectedSet.has(cb.value);
    });
    const box = document.getElementById("selectedServicesBox");
    if (box) {
      box.innerHTML = renderSelectedServicesBoxHtml(selectedSet);
      box.querySelectorAll("[data-uncheck-id]").forEach((btn) => {
        btn.onclick = () => {
          selectedSet.delete(btn.dataset.uncheckId);
          syncSelectionUi(true);
        };
      });
    }
    if (recomputeTotals) {
      let srvSum = 0;
      let durSum = 0;
      selectedSet.forEach((id) => {
        const s = state.services.find((x) => x.id === id);
        if (s) {
          srvSum += Number(s.price || 0);
          durSum += Number(s.duration || 0);
        }
      });
      document.getElementById("apptTotalPrice").value = srvSum;
      if (durSum > 0) document.getElementById("apptDuration").value = durSum;
    }
  };

  syncSelectionUi(false);

  document.getElementById("srvTreeBox").addEventListener("change", (e) => {
    const cb = e.target.closest(".srv-checkbox");
    if (!cb) return;
    if (cb.checked) selectedSet.add(cb.value);
    else selectedSet.delete(cb.value);
    syncSelectionUi(true);
  });

  document.getElementById("apptClientSelect").addEventListener("change", (e) => {
    if (!appt) {
      const lastIds = getLastAppointmentServiceIds(e.target.value);
      selectedSet.clear();
      lastIds.forEach((id) => selectedSet.add(id));
      syncSelectionUi(true);
    }
  });

  document.getElementById("apptForm").onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);

    if (apptType === "personal") {
      const pTitle = String(fd.get("personalTitle") || "").trim();
      if (!pTitle) {
        notify("Indiquez l'intitulé du rendez-vous personnel");
        return;
      }
      const payload = {
        id: appt?.id || generateId("apt"),
        type: "personal",
        title: pTitle,
        date: fd.get("date"),
        startTime: fd.get("startTime"),
        clientId: "",
        serviceIds: [],
        duration: Number(fd.get("personalDuration") || 60),
        totalPrice: 0,
        status: "personal",
        paymentMethod: "",
        notes: fd.get("personalNotes") || ""
      };
      if (appt) {
        Object.assign(appt, payload);
      } else {
        state.appointments.push(payload);
      }
      ui.selectedDate = payload.date;
      db.persist(state);
      closeSheet();
      notify(appt ? "Rendez-vous personnel mis à jour" : "Rendez-vous personnel ajouté");
      render();
      return;
    }

    const serviceIds = [...selectedSet];
    if (serviceIds.length === 0) {
      notify("Sélectionnez au moins une prestation");
      return;
    }
    const payload = {
      id: appt?.id || generateId("apt"),
      type: "pro",
      title: "",
      date: fd.get("date"),
      startTime: fd.get("startTime"),
      clientId: fd.get("clientId"),
      serviceIds,
      duration: Number(fd.get("duration")),
      totalPrice: Number(fd.get("totalPrice")),
      status: appt?.type === "personal" ? "confirmed" : (appt?.status || "confirmed"),
      paymentMethod: appt?.type === "personal" ? "" : (appt?.paymentMethod || ""),
      paidDate: appt?.paidDate || "",
      notes: fd.get("notes")
    };

    if (appt) {
      Object.assign(appt, payload);
    } else {
      state.appointments.push(payload);
    }
    ui.selectedDate = payload.date;
    db.persist(state);
    closeSheet();
    notify(appt ? "Rendez-vous mis à jour" : "Rendez-vous planifié");
    render();
  };
}

function openConfirmDeleteSheet(label, onConfirm) {
  openSheet(`
    <div class="sheet-head">
      <h2>Confirmer la suppression</h2>
      <button class="btn btn-subtle btn-sm" id="btnCloseSheet">✕</button>
    </div>
    <p style="margin:0 0 18px;font-size:14.5px;line-height:1.5;">
      Êtes-vous sûre de vouloir supprimer <strong>${escapeHtml(label)}</strong> ?
    </p>
    <div class="grid-2">
      <button type="button" class="btn btn-outline" id="btnCancelDelete">Annuler</button>
      <button type="button" class="btn btn-danger" id="btnConfirmDelete">Supprimer</button>
    </div>
  `);
  document.getElementById("btnCloseSheet").onclick = closeSheet;
  document.getElementById("btnCancelDelete").onclick = closeSheet;
  document.getElementById("btnConfirmDelete").onclick = () => {
    closeSheet();
    onConfirm();
  };
}

function encaisserBonClinique(apptId, validationDate = null) {
  const appt = state.appointments.find((a) => a.id === apptId);
  if (!appt) return;
  const client = getClientById(appt.clientId);
  const wasAlreadyPaid = getStatusInfo(appt).isPaid;
  const effectivePaidDate = validationDate || getTodayIsoLocal();
  appt.paymentMethod = "Virement clinique";
  appt.status = "paid";
  appt.paidDate = effectivePaidDate;
  if (!wasAlreadyPaid && client) {
    client.totalSpent = Number(client.totalSpent || 0) + Number(appt.totalPrice || 0);
    client.visitCount = Number(client.visitCount || 0) + 1;
    client.lastVisit = appt.date;
  }
  db.persist(state);
  notify(`Bon clinique encaissé au ${formatDateFr(effectivePaidDate)} (${formatCurrency(appt.totalPrice)})`);
}

function openBonsCliniqueSheet() {
  const bons = (state.appointments || [])
    .filter((a) => a.status !== "cancelled" && getStatusInfo(a).isBon)
    .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));

  openSheet(`
    <div class="sheet-head">
      <h2>Bons clinique en cours (${bons.length})</h2>
      <button class="btn btn-subtle btn-sm" id="btnCloseSheet">✕</button>
    </div>
    <p class="card-sub" style="margin-bottom:12px;">
      Encaissez chaque bon individuellement pour le faire passer de <strong>Bon clinique en cours</strong> à <strong>Virement clinique</strong>.
    </p>
    <div id="bonsSheetList">
      ${bons.length === 0 ? `
        <div class="empty-box" style="padding:22px 14px;">Aucun bon clinique en cours.</div>
      ` : bons.map((a) => {
        const c = getClientById(a.clientId);
        const srvs = getServicesByIds(a.serviceIds).map((s) => s.name).join(" + ");
        return `
          <div class="ledger-row" style="align-items:flex-start;">
            <div style="flex:1;min-width:0;">
              <strong>${escapeHtml(getClientFullName(c))}</strong>
              <div class="card-sub">${formatDateFr(a.date)} à ${escapeHtml(a.startTime)} • ${escapeHtml(srvs)}</div>
              <span class="status-tag bon" style="margin-top:4px;">Bon clinique en cours</span>
            </div>
            <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px;flex-shrink:0;">
              <strong>${formatCurrency(a.totalPrice)}</strong>
              <button type="button" class="btn btn-emerald btn-sm" data-sheet-pay-bon="${a.id}">Encaisser → Virement clinique</button>
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `);

  document.getElementById("btnCloseSheet").onclick = closeSheet;
  document.querySelectorAll("[data-sheet-pay-bon]").forEach((btn) => {
    btn.onclick = () => {
      encaisserBonClinique(btn.dataset.sheetPayBon);
      render();
      openBonsCliniqueSheet();
    };
  });
}

function openPaiementsAttenteSheet() {
  const pendings = (state.appointments || [])
    .filter((a) => a.status !== "cancelled" && getStatusInfo(a).isPending)
    .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));

  openSheet(`
    <div class="sheet-head">
      <h2>Paiements en attente (${pendings.length})</h2>
      <button class="btn btn-subtle btn-sm" id="btnCloseSheet">✕</button>
    </div>
    <p class="card-sub" style="margin-bottom:12px;">
      Encaissez chaque paiement en attente individuellement en choisissant son moyen de paiement.
    </p>
    <div id="pendingSheetList">
      ${pendings.length === 0 ? `
        <div class="empty-box" style="padding:22px 14px;">Aucun paiement en attente.</div>
      ` : pendings.map((a) => {
        const c = getClientById(a.clientId);
        const srvs = getServicesByIds(a.serviceIds).map((s) => s.name).join(" + ");
        return `
          <div class="ledger-row" style="align-items:flex-start;">
            <div style="flex:1;min-width:0;">
              <strong>${escapeHtml(getClientFullName(c))}</strong>
              <div class="card-sub">${formatDateFr(a.date)} à ${escapeHtml(a.startTime)} • ${escapeHtml(srvs)}</div>
              <span class="status-tag warn" style="margin-top:4px;">En attente</span>
            </div>
            <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px;flex-shrink:0;">
              <strong>${formatCurrency(a.totalPrice)}</strong>
              <button type="button" class="btn btn-emerald btn-sm" data-sheet-pay-pending="${a.id}">Encaisser</button>
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `);

  document.getElementById("btnCloseSheet").onclick = closeSheet;
  document.querySelectorAll("[data-sheet-pay-pending]").forEach((btn) => {
    btn.onclick = () => {
      openPaymentSheet(btn.dataset.sheetPayPending, () => {
        openPaiementsAttenteSheet();
      });
    };
  });
}

function openPaymentSheet(apptId, onAfterSave = null) {
  const appt = state.appointments.find((a) => a.id === apptId);
  if (!appt) return;
  const client = getClientById(appt.clientId);
  let chosenMethod = PAYMENT_METHODS.includes(appt.paymentMethod) ? appt.paymentMethod : "CB";
  const defaultValidationDate = appt.paidDate || getTodayIsoLocal();

  openSheet(`
    <div class="sheet-head">
      <h2>Encaisser le rendez-vous</h2>
      <button class="btn btn-subtle btn-sm" id="btnCloseSheet">✕</button>
    </div>
    <p class="card-sub" style="margin-bottom:4px;"><strong>${escapeHtml(getClientFullName(client))}</strong> • Soin du ${formatDateFr(appt.date)} à ${escapeHtml(appt.startTime)}</p>
    <p class="card-title" style="margin-bottom:12px;">Montant : ${formatCurrency(appt.totalPrice)}</p>

    <div class="field">
      <label>Date de validation du paiement (prise en compte comptable)</label>
      <input type="date" id="paymentValidationDate" value="${defaultValidationDate}" required />
    </div>

    <label style="display:block;font-size:12px;font-weight:700;color:var(--ink-secondary);margin-bottom:6px;">Choisir le moyen de paiement</label>
    <div class="payment-choice-grid" id="paymentChoiceGrid">
      ${PAYMENT_METHODS.map((m) => `
        <button type="button" class="pay-choice-btn ${m === chosenMethod ? "active" : ""}" data-pay-method="${escapeHtml(m)}">${escapeHtml(m)}</button>
      `).join("")}
    </div>

    <button type="button" class="btn btn-emerald" id="btnConfirmPayment" style="width:100%;">Valider</button>
  `);

  document.getElementById("btnCloseSheet").onclick = closeSheet;
  const grid = document.getElementById("paymentChoiceGrid");
  grid.querySelectorAll("[data-pay-method]").forEach((btn) => {
    btn.onclick = () => {
      chosenMethod = btn.dataset.payMethod;
      grid.querySelectorAll("[data-pay-method]").forEach((b) =>
        b.classList.toggle("active", b.dataset.payMethod === chosenMethod)
      );
    };
  });

  document.getElementById("btnConfirmPayment").onclick = () => {
    const wasAlreadyPaid = getStatusInfo(appt).isPaid;
    const validDate = document.getElementById("paymentValidationDate")?.value || getTodayIsoLocal();
    appt.paymentMethod = chosenMethod;

    if (chosenMethod === "En attente") {
      appt.status = "pending";
      appt.paidDate = "";
    } else if (chosenMethod === "Bon clinique") {
      appt.status = "bon";
      appt.paidDate = "";
    } else {
      appt.status = "paid";
      appt.paidDate = validDate;
      if (!wasAlreadyPaid && client) {
        client.totalSpent = Number(client.totalSpent || 0) + Number(appt.totalPrice || 0);
        client.visitCount = Number(client.visitCount || 0) + 1;
        client.lastVisit = appt.date;
      }
    }

    db.persist(state);
    closeSheet();
    notify(`Enregistré : ${chosenMethod} (${formatCurrency(appt.totalPrice)})`);
    render();
    if (typeof onAfterSave === "function") {
      onAfterSave();
    }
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
        <div class="field">
          <label>Prénom</label>
          <input type="text" name="firstName" value="${escapeHtml(c?.firstName || "")}" required />
        </div>
        <div class="field">
          <label>Nom</label>
          <input type="text" name="lastName" value="${escapeHtml(c?.lastName || "")}" required />
        </div>
      </div>
      <div class="grid-2">
        <div class="field">
          <label>Téléphone mobile</label>
          <input type="tel" name="phone" value="${escapeHtml(c?.phone || "")}" placeholder="06..." />
        </div>
        <div class="field">
          <label>Trajet estimé (min)</label>
          <input type="number" name="travelMin" value="${c?.travelMin ?? 15}" min="1" max="180" />
        </div>
      </div>
      <div class="grid-2">
        <div class="field">
          <label>Distance depuis domicile (km)</label>
          <input type="number" name="distanceKm" value="${c?.distanceKm ?? ""}" min="0" step="0.5" placeholder="Ex. : 8.5" />
        </div>
        <div class="field">
          <label>Code postal</label>
          <input type="text" name="postalCode" value="${escapeHtml(c?.postalCode || "56700")}" />
        </div>
      </div>
      <div class="field">
        <label>Adresse (rue / lieu-dit)</label>
        <input type="text" name="address" value="${escapeHtml(c?.address || "")}" />
      </div>
      <div class="field">
        <label>Commune</label>
        <input type="text" name="city" value="${escapeHtml(c?.city || "")}" />
      </div>
      <div class="field">
        <label>Diagnostic cutané / Type de peau</label>
        <input type="text" name="skinType" value="${escapeHtml(c?.skinType || "")}" placeholder="Ex. : Sensible, déshydratée, mixte..." />
      </div>
      <div class="field">
        <label>Allergies & Contre-indications</label>
        <input type="text" name="allergies" value="${escapeHtml(c?.allergies || "")}" placeholder="Ex. : Huiles essentielles, colophane..." />
      </div>
      <div class="field">
        <label>Préférences & Infos d'accès domicile</label>
        <textarea name="notes" placeholder="Digicode, stationnement, préférences soins...">${escapeHtml(c?.notes || "")}</textarea>
      </div>
      <button type="submit" class="btn btn-primary" style="width:100%;">Enregistrer la fiche</button>
    </form>
  `);

  document.getElementById("btnCloseSheet").onclick = closeSheet;
  document.getElementById("clientForm").onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const distVal = fd.get("distanceKm");
    const data = {
      firstName: fd.get("firstName"),
      lastName: fd.get("lastName"),
      phone: fd.get("phone"),
      travelMin: Number(fd.get("travelMin") || 15),
      distanceKm: distVal !== "" ? Number(distVal) : 0,
      address: fd.get("address"),
      postalCode: fd.get("postalCode"),
      city: fd.get("city"),
      skinType: fd.get("skinType"),
      allergies: fd.get("allergies"),
      notes: fd.get("notes")
    };

    if (c) {
      Object.assign(c, data);
    } else {
      state.clients.push({
        id: generateId("cli"),
        ...data,
        email: "",
        birthday: "",
        lastVisit: ui.selectedDate,
        totalSpent: 0,
        visitCount: 0
      });
    }
    db.persist(state);
    closeSheet();
    notify("Fiche cliente sauvegardée");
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
          ${SERVICE_CATEGORIES.map((cat) => `
            <option value="${escapeHtml(cat)}" ${currentCat === cat ? "selected" : ""}>${escapeHtml(cat)}</option>
          `).join("")}
        </select>
      </div>
      <div class="grid-2">
        <div class="field">
          <label>Durée (minutes)</label>
          <input type="number" name="duration" value="${s?.duration ?? 60}" min="10" step="5" required />
        </div>
        <div class="field">
          <label>Tarif TTC (€)</label>
          <input type="number" name="price" value="${s?.price ?? 60}" min="0" step="1" required />
        </div>
      </div>
      <div class="field">
        <label>Descriptif protocole</label>
        <textarea name="description">${escapeHtml(s?.description || "")}</textarea>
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
      description: fd.get("description"),
      active: true
    };
    if (s) {
      Object.assign(s, data);
    } else {
      state.services.push({ id: generateId("srv"), ...data });
    }
    db.persist(state);
    closeSheet();
    notify("Catalogue mis à jour");
    render();
  };
}

function openSettingsSheet() {
  openSheet(`
    <div class="sheet-head">
      <h2>Paramètres & Sauvegarde</h2>
      <button class="btn btn-subtle btn-sm" id="btnCloseSheet">✕</button>
    </div>
    <form id="settingsForm">
      <div class="field">
        <label>Nom commercial de votre activité</label>
        <input type="text" name="businessName" value="${escapeHtml(state.profile.businessName || "")}" required />
      </div>
      <div class="field">
        <label>Domicile</label>
        <input type="text" name="homeAddress" value="${escapeHtml(state.profile.homeAddress || "")}" placeholder="Votre adresse domicile" />
      </div>
      <div class="field">
        <label>Taux de cotisations URSSAF (%)</label>
        <input type="number" name="urssafRate" value="${state.profile.urssafRate}" min="0" max="50" step="0.1" required />
      </div>
      <button type="submit" class="btn btn-primary" style="width:100%;">Enregistrer les paramètres</button>
    </form>

    <hr style="border:none;border-top:1px solid var(--border);margin:18px 0;" />
    <h3 style="margin:0 0 6px;font-size:15px;">Sauvegarde intégrale du téléphone</h3>
    <p class="card-sub" style="margin-bottom:10px;">Exportez ou restaurez toutes vos fiches clientes, prestations, rendez-vous et comptes dans un fichier JSON.</p>
    <div class="btn-row">
      <button type="button" class="btn btn-outline btn-sm" id="btnBackupJson">Exporter sauvegarde (.json)</button>
      <label class="btn btn-subtle btn-sm" style="margin:0;cursor:pointer;">
        Restaurer (.json)
        <input type="file" id="inputRestoreJson" accept=".json,application/json" style="display:none;" />
      </label>
    </div>
  `);

  document.getElementById("btnCloseSheet").onclick = closeSheet;
  document.getElementById("settingsForm").onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    state.profile.businessName = fd.get("businessName");
    state.profile.homeAddress = fd.get("homeAddress");
    state.profile.urssafRate = Number(fd.get("urssafRate"));
    db.persist(state);
    closeSheet();
    notify("Paramètres mis à jour");
    render();
  };

  document.getElementById("btnBackupJson").onclick = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sauvegarde_institut_${ui.selectedDate}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify("Sauvegarde JSON téléchargée");
  };

  document.getElementById("inputRestoreJson").onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed.clients || !parsed.services || !parsed.appointments) {
        notify("Fichier de sauvegarde invalide");
        return;
      }
      if (!Array.isArray(parsed.expenses)) parsed.expenses = [];
      state = parsed;
      syncComptaDefaults();
      db.persist(state);
      closeSheet();
      notify("Données restaurées avec succès");
      render();
    } catch {
      notify("Erreur lors de la lecture du fichier");
    }
  };
}

function attachViewHandlers() {
  const root = document.getElementById("viewRoot");

  const jumpInput = document.getElementById("jumpDateInput");
  if (jumpInput) {
    jumpInput.onchange = (e) => {
      if (e.target.value) {
        ui.selectedDate = e.target.value;
        if (ui.agendaMode === "all") ui.agendaMode = "day";
        render();
      }
    };
  }

  const clientSearchInput = document.getElementById("clientSearchInput");
  if (clientSearchInput) {
    clientSearchInput.oninput = (e) => {
      ui.clientQuery = e.target.value;
      const container = document.getElementById("clientsListContainer");
      if (container) {
        container.innerHTML = renderClientsCardsHtml();
      }
    };
  }

  const cmpClientSelect = document.getElementById("cmpClientSelect");
  if (cmpClientSelect) {
    cmpClientSelect.onchange = (e) => {
      ui.campaignClientId = e.target.value;
      render();
    };
  }

  const customCampaignInput = document.getElementById("customCampaignInput");
  if (customCampaignInput) {
    customCampaignInput.oninput = (e) => {
      ui.customCampaignBody = e.target.value;
      const box = document.getElementById("campaignPreviewBox");
      if (box) box.textContent = ui.customCampaignBody;
    };
  }

  const comptaYearSelect = document.getElementById("comptaYearSelect");
  if (comptaYearSelect) {
    comptaYearSelect.onchange = (e) => {
      ui.comptaYear = e.target.value;
      render();
    };
  }

  const comptaMonthSelect = document.getElementById("comptaMonthSelect");
  if (comptaMonthSelect) {
    comptaMonthSelect.onchange = (e) => {
      ui.comptaMonth = e.target.value;
      render();
    };
  }

  const cmpYearASelect = document.getElementById("cmpYearASelect");
  if (cmpYearASelect) {
    cmpYearASelect.onchange = (e) => {
      ui.compareYearA = e.target.value;
      render();
    };
  }

  const cmpYearBSelect = document.getElementById("cmpYearBSelect");
  if (cmpYearBSelect) {
    cmpYearBSelect.onchange = (e) => {
      ui.compareYearB = e.target.value;
      render();
    };
  }

  root.onclick = async (e) => {
    const target = e.target.closest("[data-action]");
    if (!target) return;
    const action = target.dataset.action;
    const id = target.dataset.id;
    const val = target.dataset.val;

    if (action === "prev-period") {
      const step = ui.agendaMode === "week" ? -7 : -1;
      ui.selectedDate = addDaysIso(ui.selectedDate, step);
      render();
    } else if (action === "next-period") {
      const step = ui.agendaMode === "week" ? 7 : 1;
      ui.selectedDate = addDaysIso(ui.selectedDate, step);
      render();
    } else if (action === "gcal-today") {
      ui.selectedDate = getTodayIsoLocal();
      render();
    } else if (action === "gcal-select-day") {
      ui.selectedDate = val;
      render();
    } else if (action === "gcal-slot-new") {
      const slotDate = target.dataset.date || ui.selectedDate;
      const slotTime = target.dataset.time || "09:00";
      ui.selectedDate = slotDate;
      openAppointmentSheet(null, null, slotDate, slotTime);
    } else if (action === "gcal-open-event") {
      e.stopPropagation();
      openAppointmentDetailSheet(id);
    } else if (action === "agenda-mode") {
      ui.agendaMode = val === "week" ? "week" : "day";
      render();
    } else if (action === "new-appt") {
      openAppointmentSheet(null, null, ui.selectedDate, "09:00");
    } else if (action === "edit-appt") {
      openAppointmentSheet(id);
    } else if (action === "pay-appt") {
      openPaymentSheet(id);
    } else if (action === "del-appt") {
      const targetAppt = state.appointments.find((a) => a.id === id);
      const c = targetAppt ? getClientById(targetAppt.clientId) : null;
      const label = targetAppt
        ? `le rendez-vous de ${getClientFullName(c)} du ${formatDateFr(targetAppt.date)} à ${targetAppt.startTime}`
        : "ce rendez-vous";
      openConfirmDeleteSheet(label, () => {
        state.appointments = state.appointments.filter((a) => a.id !== id);
        db.persist(state);
        notify("Rendez-vous supprimé");
        render();
      });
    } else if (action === "client-seg") {
      ui.clientSegment = val;
      render();
    } else if (action === "new-client") {
      openClientSheet();
    } else if (action === "edit-client") {
      openClientSheet(id);
    } else if (action === "book-client") {
      openAppointmentSheet(null, id);
    } else if (action === "msg-client") {
      ui.campaignSegment = "single";
      ui.campaignClientId = id;
      ui.tab = "marketing";
      document.querySelectorAll("[data-tab]").forEach((b) =>
        b.classList.toggle("active", b.dataset.tab === "marketing")
      );
      render();
    } else if (action === "del-client") {
      const targetClient = getClientById(id);
      const label = targetClient
        ? `la fiche cliente de ${getClientFullName(targetClient)}`
        : "cette fiche cliente";
      openConfirmDeleteSheet(label, () => {
        state.clients = state.clients.filter((c) => c.id !== id);
        db.persist(state);
        notify("Fiche cliente supprimée");
        render();
      });
    } else if (action === "srv-cat") {
      ui.serviceCategory = val;
      render();
    } else if (action === "new-service") {
      openServiceSheet();
    } else if (action === "edit-service") {
      openServiceSheet(id);
    } else if (action === "del-service") {
      const targetSrv = state.services.find((s) => s.id === id);
      const label = targetSrv
        ? `la prestation « ${targetSrv.name} »`
        : "cette prestation";
      openConfirmDeleteSheet(label, () => {
        state.services = state.services.filter((s) => s.id !== id);
        db.persist(state);
        notify("Prestation retirée");
        render();
      });
    } else if (action === "cmp-seg") {
      ui.campaignSegment = val;
      render();
    } else if (action === "cmp-tpl") {
      ui.campaignTemplate = val;
      render();
    } else if (action === "copy-sms") {
      const text = document.getElementById("campaignPreviewBox")?.textContent || "";
      await navigator.clipboard?.writeText(text);
      notify("Message copié dans le presse-papiers");
    } else if (action === "copy-phones") {
      const phones = getCampaignRecipients()
        .map((c) => c.phone)
        .filter(Boolean)
        .join(", ");
      await navigator.clipboard?.writeText(phones);
      notify(`${getCampaignRecipients().length} numéro(s) copié(s)`);
    } else if (action === "log-campaign") {
      const recs = getCampaignRecipients();
      const text = document.getElementById("campaignPreviewBox")?.textContent || "";
      state.campaigns.unshift({
        id: generateId("cmp"),
        date: ui.selectedDate,
        title: `Campagne (${ui.campaignTemplate})`,
        channel: "SMS / WhatsApp",
        recipientCount: recs.length,
        preview: text.slice(0, 90)
      });
      db.persist(state);
      notify("Campagne enregistrée dans l'historique");
      render();
    } else if (action === "pick-compta-month") {
      ui.comptaMonth = val;
      render();
    } else if (action === "new-expense") {
      openExpenseSheet();
    } else if (action === "open-bons-list") {
      openBonsCliniqueSheet();
    } else if (action === "open-pending-list") {
      openPaiementsAttenteSheet();
    } else if (action === "del-expense") {
      const targetExp = (state.expenses || []).find((exp) => exp.id === id);
      const label = targetExp
        ? `la dépense « ${targetExp.label || "Dépense"} » (${formatCurrency(targetExp.amount)})`
        : "cette dépense";
      openConfirmDeleteSheet(label, () => {
        state.expenses = (state.expenses || []).filter((exp) => exp.id !== id);
        db.persist(state);
        notify("Dépense supprimée");
        render();
      });
    } else if (action === "open-print-pdf") {
      openPrintAccountingSheet();
    } else if (action === "export-csv") {
      exportAccountingCsv();
    }
  };
}

function openPrintAccountingSheet() {
  const years = getAvailableYears();
  const selYear = ui.comptaYear || years[0];
  const selMonth = ui.comptaMonth || "12";

  openSheet(`
    <div class="sheet-head">
      <h2>Imprimer un compte rendu comptable (PDF A4)</h2>
      <button class="btn btn-subtle btn-sm" id="btnCloseSheet">✕</button>
    </div>
    <p class="card-sub" style="margin-bottom:14px;">
      Sélectionnez la période à éditer au format <strong>A4</strong> (choisissez « Enregistrer au format PDF » dans la fenêtre d'impression).
    </p>

    <div class="field">
      <label>Type de compte rendu</label>
      <div class="appt-type-switch">
        <button type="button" class="appt-type-btn active" data-pdf-scope="month">Compte rendu mensuel</button>
        <button type="button" class="appt-type-btn" data-pdf-scope="year">Compte rendu annuel</button>
      </div>
    </div>

    <div class="grid-2">
      <div class="field">
        <label>Année</label>
        <select id="pdfYearSelect">
          ${years.map((y) => `<option value="${y}" ${y === selYear ? "selected" : ""}>${y}</option>`).join("")}
        </select>
      </div>
      <div class="field" id="pdfMonthFieldWrap">
        <label>Mois</label>
        <select id="pdfMonthSelect">
          ${MONTH_LABELS.map((lbl, idx) => {
            const mm = String(idx + 1).padStart(2, "0");
            return `<option value="${mm}" ${mm === selMonth ? "selected" : ""}>${lbl}</option>`;
          }).join("")}
        </select>
      </div>
    </div>

    <button type="button" class="btn btn-primary" id="btnTriggerPdfPrint" style="width:100%;margin-top:6px;">
      Générer & Imprimer en PDF (A4)
    </button>
  `);

  let scope = "month";
  document.getElementById("btnCloseSheet").onclick = closeSheet;
  document.querySelectorAll("[data-pdf-scope]").forEach((btn) => {
    btn.onclick = () => {
      scope = btn.dataset.pdfScope;
      document.querySelectorAll("[data-pdf-scope]").forEach((b) =>
        b.classList.toggle("active", b.dataset.pdfScope === scope)
      );
      document.getElementById("pdfMonthFieldWrap").style.display = scope === "month" ? "block" : "none";
    };
  });

  document.getElementById("btnTriggerPdfPrint").onclick = () => {
    const y = document.getElementById("pdfYearSelect").value;
    const m = document.getElementById("pdfMonthSelect").value;
    closeSheet();
    printAccountingReportA4(scope, y, m);
  };
}

function printAccountingReportA4(scope, yearStr, monthMm) {
  const yearData = computeYearMetrics(yearStr);
  const rate = Number(state.profile.urssafRate || 21.2);
  const bName = state.profile.businessName || "Mon Institut";
  const addr = state.profile.homeAddress || "";
  const siret = state.profile.siret ? ` • SIRET : ${state.profile.siret}` : "";

  let periodLabel = `Année ${yearStr}`;
  let receipts = yearData.paidAppts;
  let expenses = yearData.yearExpensesList;
  let caTotal = yearData.caTotal;
  let expTotal = yearData.expensesTotal;

  if (scope === "month") {
    const mIdx = Math.max(0, Number(monthMm) - 1);
    const mName = MONTH_LABELS[mIdx] || monthMm;
    const prefix = `${yearStr}-${monthMm}-`;
    periodLabel = `Mois de ${mName} ${yearStr}`;
    receipts = yearData.paidAppts.filter((a) => getPaymentAccountingDate(a).startsWith(prefix));
    expenses = yearData.yearExpensesList.filter((e) => (e.date || "").startsWith(prefix));
    caTotal = receipts.reduce((s, a) => s + Number(a.totalPrice || 0), 0);
    expTotal = expenses.reduce((s, e) => s + Number(e.amount || 0), 0);
  }

  const resultTotal = Math.round((caTotal - expTotal) * 100) / 100;
  const urssafEst = Math.round(caTotal * (rate / 100) * 100) / 100;

  const sortedReceipts = [...receipts].sort((a, b) =>
    getPaymentAccountingDate(a).localeCompare(getPaymentAccountingDate(b))
  );
  const sortedExpenses = [...expenses].sort((a, b) =>
    (a.date || "").localeCompare(b.date || "")
  );

  const methodSummaryHtml = PAYMENT_METHODS.filter((m) => m !== "En attente" && m !== "Bon clinique").map((method) => {
    const items = sortedReceipts.filter((a) => a.paymentMethod === method);
    const sum = items.reduce((s, a) => s + Number(a.totalPrice || 0), 0);
    return `
      <tr>
        <td>${escapeHtml(method)}</td>
        <td class="num">${items.length}</td>
        <td class="num">${formatCurrency(sum)}</td>
      </tr>
    `;
  }).join("");

  const annualBreakdownHtml = scope === "year" ? `
    <h3 class="print-section-title">Récapitulatif mensuel (${escapeHtml(yearStr)})</h3>
    <table class="print-table">
      <thead>
        <tr>
          <th>Mois</th>
          <th class="num">Recettes encaissées</th>
          <th class="num">Dépenses</th>
          <th class="num">Résultat</th>
        </tr>
      </thead>
      <tbody>
        ${yearData.monthly.map((m) => `
          <tr>
            <td>${escapeHtml(m.label)} ${escapeHtml(yearStr)}</td>
            <td class="num">${formatCurrency(m.ca)}</td>
            <td class="num">${formatCurrency(m.expenses)}</td>
            <td class="num">${formatCurrency(m.result)}</td>
          </tr>
        `).join("")}
      </tbody>
    </table>
  ` : "";

  const printArea = document.getElementById("printReportArea");
  printArea.innerHTML = `
    <div class="print-doc-header">
      <div>
        <h1 class="print-doc-title">${escapeHtml(bName)}</h1>
        <p class="print-doc-sub">${escapeHtml(addr)}${escapeHtml(siret)}</p>
      </div>
      <div style="text-align:right;">
        <strong>Compte rendu comptable</strong><br/>
        <span>${escapeHtml(periodLabel)}</span><br/>
        <small>Édité le ${formatDateFr(getTodayIsoLocal())}</small>
      </div>
    </div>

    <div class="print-kpi-grid">
      <div class="print-kpi-box">
        <div class="print-kpi-lbl">CA Encaissé</div>
        <div class="print-kpi-val">${formatCurrency(caTotal)}</div>
      </div>
      <div class="print-kpi-box">
        <div class="print-kpi-lbl">Dépenses</div>
        <div class="print-kpi-val">${formatCurrency(expTotal)}</div>
      </div>
      <div class="print-kpi-box">
        <div class="print-kpi-lbl">Résultat</div>
        <div class="print-kpi-val">${formatCurrency(resultTotal)}</div>
      </div>
      <div class="print-kpi-box">
        <div class="print-kpi-lbl">URSSAF (${rate}%)</div>
        <div class="print-kpi-val">${formatCurrency(urssafEst)}</div>
      </div>
    </div>

    ${annualBreakdownHtml}

    <h3 class="print-section-title">Ventilation par mode d'encaissement</h3>
    <table class="print-table">
      <thead>
        <tr>
          <th>Mode de paiement</th>
          <th class="num">Nombre</th>
          <th class="num">Montant encaissé</th>
        </tr>
      </thead>
      <tbody>
        ${methodSummaryHtml}
      </tbody>
    </table>

    <h3 class="print-section-title">Livre des recettes encaissées (${sortedReceipts.length})</h3>
    <table class="print-table">
      <thead>
        <tr>
          <th>Date encaissement</th>
          <th>Cliente</th>
          <th>Prestations</th>
          <th>Mode</th>
          <th class="num">Montant</th>
        </tr>
      </thead>
      <tbody>
        ${sortedReceipts.length === 0 ? `<tr><td colspan="5">Aucune recette encaissée sur cette période.</td></tr>` : sortedReceipts.map((a) => {
          const c = getClientById(a.clientId);
          const srvs = getServicesByIds(a.serviceIds).map((s) => s.name).join(" + ");
          return `
            <tr>
              <td>${formatDateFr(getPaymentAccountingDate(a))}</td>
              <td>${escapeHtml(getClientFullName(c))}</td>
              <td>${escapeHtml(srvs)}</td>
              <td>${escapeHtml(a.paymentMethod || "")}</td>
              <td class="num">${formatCurrency(a.totalPrice)}</td>
            </tr>
          `;
        }).join("")}
      </tbody>
    </table>

    <h3 class="print-section-title">Registre des dépenses (${sortedExpenses.length})</h3>
    <table class="print-table">
      <thead>
        <tr>
          <th>Date</th>
          <th>Libellé</th>
          <th>Catégorie</th>
          <th class="num">Montant</th>
        </tr>
      </thead>
      <tbody>
        ${sortedExpenses.length === 0 ? `<tr><td colspan="4">Aucune dépense enregistrée sur cette période.</td></tr>` : sortedExpenses.map((e) => `
          <tr>
            <td>${formatDateFr(e.date)}</td>
            <td>${escapeHtml(e.label || "")}</td>
            <td>${escapeHtml(e.category || "")}</td>
            <td class="num">${formatCurrency(e.amount)}</td>
          </tr>
        `).join("")}
      </tbody>
    </table>

    <div class="print-footer-note">
      Document généré depuis ${escapeHtml(bName)} • Prise en compte comptable à la date de validation du paiement.
    </div>
  `;

  setTimeout(() => {
    window.print();
  }, 80);
}

function exportAccountingCsv() {
  const rows = [["Date", "Type", "Statut / Mode / Libellé", "Détail", "Montant EUR"]];
  state.appointments
    .filter((a) => a.status !== "cancelled" && a.type !== "personal")
    .forEach((a) => {
      const c = getClientById(a.clientId);
      const srvs = getServicesByIds(a.serviceIds).map((s) => s.name).join(" + ");
      const acctDate = getStatusInfo(a).isPaid ? getPaymentAccountingDate(a) : a.date;
      rows.push([acctDate, "Recette", a.paymentMethod || getStatusInfo(a).label, `${getClientFullName(c)} - ${srvs}`, a.totalPrice]);
    });
  (state.expenses || []).forEach((exp) => {
    rows.push([exp.date, "Dépense", exp.category || "Charge", exp.label || "", -Math.abs(Number(exp.amount || 0))]);
  });

  const csvContent = rows
    .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(";"))
    .join("\r\n");

  const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `comptabilite_${ui.comptaYear || ui.selectedDate}.csv`;
  link.click();
  URL.revokeObjectURL(url);
  notify("Export comptable CSV généré");
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

boot();
