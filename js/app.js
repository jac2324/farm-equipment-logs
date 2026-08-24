// ---------------------------------------------------------------------------
// app.js — view routing, rendering, and event wiring for the Farm Equipment
// Hour & Service Tracker. Plain JS, hash-based router, no framework.
// ---------------------------------------------------------------------------

import * as db from './db.js';
import { exportAllCSV, exportEquipmentCSV } from './export.js';

// ---- DOM refs --------------------------------------------------------------

const els = {
  headerTitle: document.getElementById('header-title'),
  headerSubtitle: document.getElementById('header-subtitle'),
  btnBack: document.getElementById('btn-back'),
  btnSettings: document.getElementById('btn-settings'),
  fabAdd: document.getElementById('fab-add'),
  toast: document.getElementById('toast'),

  offlineBanner: document.getElementById('offline-banner'),
  equipmentListContainer: document.getElementById('equipment-list-container'),
  btnExportAll: document.getElementById('btn-export-all'),

  formEquipment: document.getElementById('form-equipment'),
  eqName: document.getElementById('eq-name'),
  eqNotes: document.getElementById('eq-notes'),
  eqStartHours: document.getElementById('eq-start-hours'),
  eqDateAdded: document.getElementById('eq-date-added'),
  eqFormError: document.getElementById('eq-form-error'),
  btnEqCancel: document.getElementById('btn-eq-cancel'),
  eqDeleteRow: document.getElementById('eq-delete-row'),
  btnEqDelete: document.getElementById('btn-eq-delete'),

  logListContainer: document.getElementById('log-list-container'),
  btnExportEquipment: document.getElementById('btn-export-equipment'),

  formEntry: document.getElementById('form-entry'),
  entryDate: document.getElementById('entry-date'),
  entryTotalHours: document.getElementById('entry-total-hours'),
  entryPreviousTotalHint: document.getElementById('entry-previous-total-hint'),
  entryHoursUsedPreview: document.getElementById('entry-hours-used-preview'),
  entryQuicknoteChips: document.getElementById('entry-quicknote-chips'),
  entryNotes: document.getElementById('entry-notes'),
  entryFormError: document.getElementById('entry-form-error'),
  btnEntryCancel: document.getElementById('btn-entry-cancel'),
  entryDeleteRow: document.getElementById('entry-delete-row'),
  btnEntryDelete: document.getElementById('btn-entry-delete'),

  quicknotesListContainer: document.getElementById('quicknotes-list-container'),
  btnQuicknoteAdd: document.getElementById('btn-quicknote-add'),

  confirmOverlay: document.getElementById('confirm-overlay'),
  confirmTitle: document.getElementById('confirm-title'),
  confirmBody: document.getElementById('confirm-body'),
  confirmOk: document.getElementById('confirm-ok'),
  confirmCancel: document.getElementById('confirm-cancel'),
};

const views = {
  list: document.getElementById('view-equipment-list'),
  eqForm: document.getElementById('view-equipment-form'),
  log: document.getElementById('view-equipment-log'),
  entryForm: document.getElementById('view-entry-form'),
  quicknotes: document.getElementById('view-quicknotes'),
};

// ---- small state kept between renders --------------------------------------

const state = {
  route: null,
  previousTotal: 0, // running total "before" the entry currently being edited/added
};

let toastTimer = null;
let confirmResolve = null;

// ---- generic UI helpers -----------------------------------------------------

function showView(view) {
  Object.values(views).forEach((v) => v.classList.remove('active'));
  view.classList.add('active');
}

function setHeader({ title, subtitle = '', showBack }) {
  els.headerTitle.textContent = title;
  els.headerSubtitle.textContent = subtitle;
  els.btnBack.style.display = showBack ? 'flex' : 'none';
}

function setFabVisible(visible) {
  els.fabAdd.style.display = visible ? 'flex' : 'none';
}

function toast(message, duration = 2200) {
  els.toast.textContent = message;
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), duration);
}

function confirmDialog(title, body, okLabel = 'Delete') {
  els.confirmTitle.textContent = title;
  els.confirmBody.textContent = body;
  els.confirmOk.textContent = okLabel;
  els.confirmOverlay.classList.add('show');
  return new Promise((resolve) => {
    confirmResolve = resolve;
  });
}

function closeConfirm(result) {
  els.confirmOverlay.classList.remove('show');
  if (confirmResolve) {
    confirmResolve(result);
    confirmResolve = null;
  }
}

els.confirmOk.addEventListener('click', () => closeConfirm(true));
els.confirmCancel.addEventListener('click', () => closeConfirm(false));
els.confirmOverlay.addEventListener('click', (e) => {
  if (e.target === els.confirmOverlay) closeConfirm(false);
});

function fmtHours(n) {
  const num = Number(n) || 0;
  // Trim to at most 1 decimal place, but don't force ".0" noise for whole numbers... keep 1 decimal for consistency in a gauge-reading context.
  return num.toFixed(1);
}

function fmtDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  if (!y) return iso;
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return dt.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function showError(el, message) {
  if (!message) {
    el.style.display = 'none';
    el.textContent = '';
    return;
  }
  el.textContent = message;
  el.style.display = 'block';
}

// ---- offline banner ---------------------------------------------------------

function updateOfflineBanner() {
  els.offlineBanner.style.display = navigator.onLine ? 'none' : 'block';
}
window.addEventListener('online', updateOfflineBanner);
window.addEventListener('offline', updateOfflineBanner);

// ---- router ------------------------------------------------------------------

function parseHash() {
  const hash = location.hash.replace(/^#\/?/, '');
  const parts = hash.split('/').filter(Boolean);
  // [] -> list
  // ['equipment','new'] -> equipment form, new
  // ['equipment', ':id', 'edit'] -> equipment form, edit
  // ['equipment', ':id'] -> log view
  // ['equipment', ':id', 'entry', 'new'] -> entry form, new
  // ['equipment', ':id', 'entry', ':entryId', 'edit'] -> entry form, edit
  // ['quicknotes'] -> quicknotes manager
  if (parts.length === 0) return { name: 'list' };
  if (parts[0] === 'quicknotes') return { name: 'quicknotes' };
  if (parts[0] === 'equipment' && parts[1] === 'new') return { name: 'eqNew' };
  if (parts[0] === 'equipment' && parts[2] === 'edit') {
    return { name: 'eqEdit', equipmentId: Number(parts[1]) };
  }
  if (parts[0] === 'equipment' && parts[2] === 'entry' && parts[3] === 'new') {
    return { name: 'entryNew', equipmentId: Number(parts[1]) };
  }
  if (parts[0] === 'equipment' && parts[2] === 'entry' && parts[4] === 'edit') {
    return { name: 'entryEdit', equipmentId: Number(parts[1]), entryId: Number(parts[3]) };
  }
  if (parts[0] === 'equipment' && parts.length === 2) {
    return { name: 'log', equipmentId: Number(parts[1]) };
  }
  return { name: 'list' };
}

function navigate(hash) {
  if (location.hash === hash) {
    router();
  } else {
    location.hash = hash;
  }
}

function goBack() {
  history.back();
}

async function router() {
  const route = parseHash();
  state.route = route;

  try {
    switch (route.name) {
      case 'list':
        setHeader({ title: 'Farm Hours', showBack: false });
        setFabVisible(true);
        showView(views.list);
        await renderEquipmentList();
        break;
      case 'eqNew':
        setHeader({ title: 'Add Equipment', showBack: true });
        setFabVisible(false);
        showView(views.eqForm);
        renderEquipmentForm(null);
        break;
      case 'eqEdit':
        setHeader({ title: 'Edit Equipment', showBack: true });
        setFabVisible(false);
        showView(views.eqForm);
        await renderEquipmentForm(route.equipmentId);
        break;
      case 'log':
        setFabVisible(true);
        showView(views.log);
        await renderEquipmentLog(route.equipmentId);
        break;
      case 'entryNew':
        setFabVisible(false);
        showView(views.entryForm);
        await renderEntryForm(route.equipmentId, null);
        break;
      case 'entryEdit':
        setFabVisible(false);
        showView(views.entryForm);
        await renderEntryForm(route.equipmentId, route.entryId);
        break;
      case 'quicknotes':
        setHeader({ title: 'Quick Note Presets', subtitle: 'Add, edit, or remove your buttons', showBack: true });
        setFabVisible(false);
        showView(views.quicknotes);
        await renderQuickNotesManager();
        break;
    }
  } catch (err) {
    console.error(err);
    toast('Something went wrong loading that screen.');
    if (route.name !== 'list') navigate('#/');
  }
}

window.addEventListener('hashchange', router);
els.btnBack.addEventListener('click', goBack);
els.btnSettings.addEventListener('click', () => navigate('#/quicknotes'));

// ---- FAB: context-dependent add button --------------------------------------

els.fabAdd.addEventListener('click', () => {
  if (state.route.name === 'list') {
    navigate('#/equipment/new');
  } else if (state.route.name === 'log') {
    navigate(`#/equipment/${state.route.equipmentId}/entry/new`);
  }
});

// ===========================================================================
// EQUIPMENT LIST
// ===========================================================================

async function renderEquipmentList() {
  const list = await db.listEquipment();
  els.headerSubtitle.textContent = list.length === 1 ? '1 piece of equipment' : `${list.length} pieces of equipment`;

  if (list.length === 0) {
    els.equipmentListContainer.innerHTML = `
      <div class="empty-state">
        <div class="big">🚜</div>
        <p><strong>No equipment yet.</strong></p>
        <p>Tap the + button to add your first tractor, mower, or implement.</p>
      </div>`;
    return;
  }

  const cards = await Promise.all(
    list.map(async (eq) => {
      const total = await db.getCurrentTotalHours(eq.id);
      return `
        <button class="equip-card" data-id="${eq.id}">
          <div>
            <div class="name">${escapeHtml(eq.name)}</div>
            <div class="meta">${escapeHtml(eq.notes) || 'Added ' + fmtDate(eq.dateAdded)}</div>
          </div>
          <div class="hours">
            <div class="num">${fmtHours(total)}</div>
            <div class="lbl">hours</div>
          </div>
        </button>`;
    })
  );
  els.equipmentListContainer.innerHTML = cards.join('');

  els.equipmentListContainer.querySelectorAll('.equip-card').forEach((btn) => {
    btn.addEventListener('click', () => navigate(`#/equipment/${btn.dataset.id}`));
  });
}

els.btnExportAll.addEventListener('click', async () => {
  els.btnExportAll.disabled = true;
  try {
    const { result, rowCount } = await exportAllCSV();
    if (result === 'shared') toast('Export shared.');
    else if (result === 'downloaded') toast(rowCount ? 'CSV downloaded.' : 'CSV downloaded (no entries logged yet).');
    // 'cancelled' -> silent, user backed out of the share sheet
  } catch (err) {
    console.error(err);
    toast('Export failed. Please try again.');
  } finally {
    els.btnExportAll.disabled = false;
  }
});

// ===========================================================================
// ADD / EDIT EQUIPMENT
// ===========================================================================

let editingEquipmentId = null;

async function renderEquipmentForm(equipmentId) {
  editingEquipmentId = equipmentId;
  showError(els.eqFormError, '');
  els.formEquipment.reset();

  if (equipmentId == null) {
    els.eqStartHours.value = '0';
    els.eqDateAdded.value = db.todayISO();
    els.eqDeleteRow.style.display = 'none';
  } else {
    const eq = await db.getEquipment(equipmentId);
    if (!eq) {
      toast('Equipment not found.');
      navigate('#/');
      return;
    }
    els.eqName.value = eq.name;
    els.eqNotes.value = eq.notes || '';
    els.eqStartHours.value = eq.startHours;
    els.eqDateAdded.value = eq.dateAdded;
    els.eqDeleteRow.style.display = 'block';
  }
}

els.formEquipment.addEventListener('submit', async (e) => {
  e.preventDefault();
  showError(els.eqFormError, '');

  const name = els.eqName.value.trim();
  const startHours = Number(els.eqStartHours.value);

  if (!name) {
    showError(els.eqFormError, 'Equipment name is required.');
    return;
  }
  if (!Number.isFinite(startHours) || startHours < 0) {
    showError(els.eqFormError, 'Starting hour meter reading must be zero or a positive number.');
    return;
  }

  const payload = {
    name,
    notes: els.eqNotes.value,
    startHours,
    dateAdded: els.eqDateAdded.value || db.todayISO(),
  };

  try {
    if (editingEquipmentId == null) {
      const id = await db.addEquipment(payload);
      toast('Equipment added.');
      navigate(`#/equipment/${id}`);
    } else {
      await db.updateEquipment(editingEquipmentId, payload);
      toast('Equipment updated.');
      navigate(`#/equipment/${editingEquipmentId}`);
    }
  } catch (err) {
    console.error(err);
    showError(els.eqFormError, err.message || 'Could not save. Please try again.');
  }
});

els.btnEqCancel.addEventListener('click', goBack);

els.btnEqDelete.addEventListener('click', async () => {
  if (editingEquipmentId == null) return;
  const eq = await db.getEquipment(editingEquipmentId);
  const entries = await db.listEntriesForEquipment(editingEquipmentId);
  const ok = await confirmDialog(
    `Delete ${eq.name}?`,
    entries.length
      ? `This will also permanently delete ${entries.length} log ${entries.length === 1 ? 'entry' : 'entries'}. This cannot be undone.`
      : 'This cannot be undone.'
  );
  if (!ok) return;
  await db.deleteEquipment(editingEquipmentId);
  toast('Equipment deleted.');
  navigate('#/');
});

// ===========================================================================
// EQUIPMENT LOG (entries for one piece of equipment)
// ===========================================================================

async function renderEquipmentLog(equipmentId) {
  const eq = await db.getEquipment(equipmentId);
  if (!eq) {
    toast('Equipment not found.');
    navigate('#/');
    return;
  }

  const entriesAsc = await db.listEntriesForEquipment(equipmentId);
  const currentTotal = entriesAsc.length ? entriesAsc[entriesAsc.length - 1].totalHours : eq.startHours;

  setHeader({ title: eq.name, subtitle: `${fmtHours(currentTotal)} hrs total`, showBack: true });

  const summaryCard = `
    <div class="card">
      <div class="entry-row1">
        <h3>${escapeHtml(eq.name)}</h3>
        <button class="btn-ghost" id="btn-edit-equipment" type="button">Edit</button>
      </div>
      ${eq.notes ? `<p class="meta">${escapeHtml(eq.notes)}</p>` : ''}
      <p class="meta">Starting hours: ${fmtHours(eq.startHours)} &middot; Added ${fmtDate(eq.dateAdded)}</p>
    </div>`;

  let entriesHtml;
  if (entriesAsc.length === 0) {
    entriesHtml = `
      <div class="empty-state">
        <div class="big">&#128203;</div>
        <p><strong>No log entries yet.</strong></p>
        <p>Tap the + button to log hours or a service note.</p>
      </div>`;
  } else {
    const entriesDesc = [...entriesAsc].reverse();
    entriesHtml = entriesDesc
      .map(
        (entry) => `
      <button class="entry-card" data-id="${entry.id}">
        <div class="entry-row1">
          <span class="entry-date">${fmtDate(entry.date)}</span>
          <span class="entry-total">${fmtHours(entry.totalHours)} hrs total</span>
        </div>
        <div class="entry-row2">
          <span class="entry-used">+${fmtHours(entry.hoursUsed)} hrs used</span>
        </div>
        ${entry.notes ? `<div class="entry-notes">${escapeHtml(entry.notes)}</div>` : ''}
      </button>`
      )
      .join('');
  }

  els.logListContainer.innerHTML = summaryCard + entriesHtml;

  document.getElementById('btn-edit-equipment').addEventListener('click', () => {
    navigate(`#/equipment/${equipmentId}/edit`);
  });
  els.logListContainer.querySelectorAll('.entry-card').forEach((btn) => {
    btn.addEventListener('click', () => {
      navigate(`#/equipment/${equipmentId}/entry/${btn.dataset.id}/edit`);
    });
  });
}

els.btnExportEquipment.addEventListener('click', async () => {
  if (state.route.name !== 'log') return;
  els.btnExportEquipment.disabled = true;
  try {
    const { result, rowCount } = await exportEquipmentCSV(state.route.equipmentId);
    if (result === 'shared') toast('Export shared.');
    else if (result === 'downloaded') toast(rowCount ? 'CSV downloaded.' : 'CSV downloaded (no entries yet).');
  } catch (err) {
    console.error(err);
    toast('Export failed. Please try again.');
  } finally {
    els.btnExportEquipment.disabled = false;
  }
});

// ===========================================================================
// ADD / EDIT LOG ENTRY
// ===========================================================================

let entryFormEquipmentId = null;
let editingEntryId = null;

async function renderEntryForm(equipmentId, entryId) {
  const eq = await db.getEquipment(equipmentId);
  if (!eq) {
    toast('Equipment not found.');
    navigate('#/');
    return;
  }

  entryFormEquipmentId = equipmentId;
  editingEntryId = entryId;
  showError(els.entryFormError, '');
  els.formEntry.reset();

  if (entryId == null) {
    setHeader({ title: 'Add Entry', subtitle: eq.name, showBack: true });
    els.entryDate.value = db.todayISO();
    state.previousTotal = await db.getPreviousTotal(equipmentId, null);
    // Pre-fill with the current reading so the user just dials it up to what's on the meter now.
    els.entryTotalHours.value = state.previousTotal;
    els.entryNotes.value = '';
    els.entryDeleteRow.style.display = 'none';
  } else {
    setHeader({ title: 'Edit Entry', subtitle: eq.name, showBack: true });
    const entry = await db.getLogEntry(entryId);
    if (!entry) {
      toast('Entry not found.');
      navigate(`#/equipment/${equipmentId}`);
      return;
    }
    els.entryDate.value = entry.date;
    state.previousTotal = await db.getPreviousTotal(equipmentId, entryId);
    els.entryTotalHours.value = entry.totalHours;
    els.entryNotes.value = entry.notes || '';
    els.entryDeleteRow.style.display = 'block';
  }

  els.entryPreviousTotalHint.textContent = `Previous reading: ${fmtHours(state.previousTotal)} hrs`;
  await renderQuickNoteChips();
  updateHoursUsedPreview();
}

function updateHoursUsedPreview() {
  const total = Number(els.entryTotalHours.value);
  const used = Number.isFinite(total) ? total - state.previousTotal : 0;
  els.entryHoursUsedPreview.textContent = fmtHours(used);
}
els.entryTotalHours.addEventListener('input', updateHoursUsedPreview);

async function renderQuickNoteChips() {
  const notes = await db.listQuickNotes();
  if (notes.length === 0) {
    els.entryQuicknoteChips.innerHTML = `<span class="meta">No quick notes yet — add some in Settings (&#9998;).</span>`;
    return;
  }
  els.entryQuicknoteChips.innerHTML = notes
    .map((n) => `<button type="button" class="chip" data-label="${escapeHtml(n.label)}">${escapeHtml(n.label)}</button>`)
    .join('');
  els.entryQuicknoteChips.querySelectorAll('.chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      appendQuickNoteText(chip.dataset.label);
      chip.classList.add('selected');
      setTimeout(() => chip.classList.remove('selected'), 300);
    });
  });
}

function appendQuickNoteText(text) {
  const current = els.entryNotes.value.trim();
  els.entryNotes.value = current ? `${current}, ${text}` : text;
}

els.formEntry.addEventListener('submit', async (e) => {
  e.preventDefault();
  showError(els.entryFormError, '');

  const totalHours = Number(els.entryTotalHours.value);
  if (els.entryTotalHours.value === '' || !Number.isFinite(totalHours) || totalHours < 0) {
    showError(els.entryFormError, 'Total hours must be zero or a positive number.');
    return;
  }

  const payload = {
    equipmentId: entryFormEquipmentId,
    date: els.entryDate.value || db.todayISO(),
    totalHours,
    notes: els.entryNotes.value,
  };

  try {
    if (editingEntryId == null) {
      await db.addLogEntry(payload);
      toast('Entry added.');
    } else {
      await db.updateLogEntry(editingEntryId, payload);
      toast('Entry updated.');
    }
    navigate(`#/equipment/${entryFormEquipmentId}`);
  } catch (err) {
    console.error(err);
    showError(els.entryFormError, err.message || 'Could not save. Please try again.');
  }
});

els.btnEntryCancel.addEventListener('click', goBack);

els.btnEntryDelete.addEventListener('click', async () => {
  if (editingEntryId == null) return;
  const ok = await confirmDialog('Delete this entry?', 'This cannot be undone. Later totals will be recalculated.');
  if (!ok) return;
  await db.deleteLogEntry(editingEntryId);
  toast('Entry deleted.');
  navigate(`#/equipment/${entryFormEquipmentId}`);
});

// ===========================================================================
// QUICK NOTE PRESETS MANAGER
// ===========================================================================

async function renderQuickNotesManager() {
  const notes = await db.listQuickNotes();
  if (notes.length === 0) {
    els.quicknotesListContainer.innerHTML = `
      <div class="empty-state">
        <div class="big">&#128221;</div>
        <p>No quick notes yet. Add a few common tasks below.</p>
      </div>`;
    return;
  }
  els.quicknotesListContainer.innerHTML = notes
    .map(
      (n) => `
    <div class="qn-row" data-id="${n.id}">
      <input type="text" value="${escapeHtml(n.label)}" aria-label="Quick note label" />
      <button type="button" class="icon-btn-sm delete" aria-label="Delete">&times;</button>
    </div>`
    )
    .join('');

  els.quicknotesListContainer.querySelectorAll('.qn-row').forEach((row) => {
    const id = Number(row.dataset.id);
    const input = row.querySelector('input');
    const deleteBtn = row.querySelector('.delete');

    input.addEventListener('change', async () => {
      const label = input.value.trim();
      if (!label) {
        input.value = notes.find((n) => n.id === id)?.label || '';
        return;
      }
      await db.updateQuickNote(id, label);
      toast('Saved.');
    });

    deleteBtn.addEventListener('click', async () => {
      const ok = await confirmDialog('Delete this quick note?', 'You can always add it back later.');
      if (!ok) return;
      await db.deleteQuickNote(id);
      toast('Quick note deleted.');
      await renderQuickNotesManager();
    });
  });
}

els.btnQuicknoteAdd.addEventListener('click', async () => {
  const id = await db.addQuickNote('New note');
  await renderQuickNotesManager();
  const row = els.quicknotesListContainer.querySelector(`.qn-row[data-id="${id}"]`);
  if (row) {
    const input = row.querySelector('input');
    input.focus();
    input.select();
  }
});

// ---- misc helpers ------------------------------------------------------------

function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));
}

// ---- boot ----------------------------------------------------------------

updateOfflineBanner();
router();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch((err) => {
      console.warn('Service worker registration failed:', err);
    });
  });
}
