// ---------------------------------------------------------------------------
// db.js — IndexedDB data layer for Farm Equipment Hour & Service Tracker
// Everything here is promise-based and works fully offline (IndexedDB is a
// local, on-device store — no network involved at all).
// ---------------------------------------------------------------------------

const DB_NAME = 'farm-tracker';
const DB_VERSION = 1;

const STORE_EQUIPMENT = 'equipment';
const STORE_ENTRIES = 'entries';
const STORE_QUICKNOTES = 'quicknotes';

const DEFAULT_QUICKNOTES = [
  'Oil change',
  'Greased fittings',
  'Filter replaced',
  'Field mowing',
  'Hauling',
  'Tire check',
  'Belt inspected',
  'Blades sharpened',
];

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = (event) => {
      const db = req.result;

      if (!db.objectStoreNames.contains(STORE_EQUIPMENT)) {
        db.createObjectStore(STORE_EQUIPMENT, { keyPath: 'id', autoIncrement: true });
      }

      if (!db.objectStoreNames.contains(STORE_ENTRIES)) {
        const entries = db.createObjectStore(STORE_ENTRIES, { keyPath: 'id', autoIncrement: true });
        entries.createIndex('by_equipment', 'equipmentId', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_QUICKNOTES)) {
        const qn = db.createObjectStore(STORE_QUICKNOTES, { keyPath: 'id', autoIncrement: true });
        // Seed sensible farm-equipment defaults on first run. The upgrade
        // transaction is still open here, so these adds are part of it.
        DEFAULT_QUICKNOTES.forEach((label) => qn.add({ label }));
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(storeNames, mode) {
  return openDB().then((db) => db.transaction(storeNames, mode));
}

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// ---- generic helpers -------------------------------------------------------

async function getAll(storeName) {
  const t = await tx(storeName, 'readonly');
  return reqToPromise(t.objectStore(storeName).getAll());
}

async function getOne(storeName, id) {
  const t = await tx(storeName, 'readonly');
  return reqToPromise(t.objectStore(storeName).get(id));
}

async function putOne(storeName, value) {
  const t = await tx(storeName, 'readwrite');
  const id = await reqToPromise(t.objectStore(storeName).put(value));
  return id;
}

async function addOne(storeName, value) {
  const t = await tx(storeName, 'readwrite');
  const id = await reqToPromise(t.objectStore(storeName).add(value));
  return id;
}

async function deleteOne(storeName, id) {
  const t = await tx(storeName, 'readwrite');
  await reqToPromise(t.objectStore(storeName).delete(id));
}

// ---- Equipment ---------------------------------------------------------

export async function listEquipment() {
  const list = await getAll(STORE_EQUIPMENT);
  list.sort((a, b) => a.name.localeCompare(b.name));
  return list;
}

export async function getEquipment(id) {
  return getOne(STORE_EQUIPMENT, id);
}

export async function addEquipment({ name, notes, startHours, dateAdded }) {
  return addOne(STORE_EQUIPMENT, {
    name: name.trim(),
    notes: (notes || '').trim(),
    startHours: Number(startHours) || 0,
    dateAdded: dateAdded || todayISO(),
  });
}

export async function updateEquipment(id, { name, notes, startHours, dateAdded }) {
  const existing = await getEquipment(id);
  if (!existing) throw new Error('Equipment not found');
  const newStartHours = Number(startHours) || 0;

  const entries = await listEntriesForEquipment(id);
  if (entries.length && newStartHours > entries[0].totalHours) {
    throw new Error(
      `Starting hours can't be greater than the first log entry's reading of ${round2(entries[0].totalHours)}.`
    );
  }

  const updated = {
    ...existing,
    name: name.trim(),
    notes: (notes || '').trim(),
    startHours: newStartHours,
    dateAdded: dateAdded || existing.dateAdded,
  };
  await putOne(STORE_EQUIPMENT, updated);
  // Starting hours changing affects the first entry's derived hours-used — recalc.
  await recalcEquipmentLedger(id);
  return updated;
}

export async function deleteEquipment(id) {
  // Cascade: remove all log entries for this equipment first.
  const entries = await listEntriesForEquipment(id);
  const t = await tx([STORE_ENTRIES], 'readwrite');
  await Promise.all(entries.map((e) => reqToPromise(t.objectStore(STORE_ENTRIES).delete(e.id))));
  await deleteOne(STORE_EQUIPMENT, id);
}

/** Current running total hours for a piece of equipment. */
export async function getCurrentTotalHours(equipmentId) {
  const equipment = await getEquipment(equipmentId);
  if (!equipment) return 0;
  const entries = await listEntriesForEquipment(equipmentId); // ascending ledger order
  if (entries.length === 0) return equipment.startHours;
  return entries[entries.length - 1].totalHours;
}

// ---- Log entries ---------------------------------------------------------

/** Entries for one piece of equipment, in ledger order (ascending id = chronological entry order). */
export async function listEntriesForEquipment(equipmentId) {
  const t = await tx(STORE_ENTRIES, 'readonly');
  const idx = t.objectStore(STORE_ENTRIES).index('by_equipment');
  const list = await reqToPromise(idx.getAll(IDBKeyRange.only(equipmentId)));
  list.sort((a, b) => a.id - b.id);
  return list;
}

export async function getLogEntry(id) {
  return getOne(STORE_ENTRIES, id);
}

export async function listAllEntries() {
  const list = await getAll(STORE_ENTRIES);
  list.sort((a, b) => a.id - b.id);
  return list;
}

/** What the running total was immediately before a given ledger position. */
export async function getPreviousTotal(equipmentId, beforeEntryId = null) {
  const equipment = await getEquipment(equipmentId);
  const entries = await listEntriesForEquipment(equipmentId);
  if (beforeEntryId == null) {
    // Appending a new entry at the end of the ledger.
    return entries.length === 0 ? equipment.startHours : entries[entries.length - 1].totalHours;
  }
  const idx = entries.findIndex((e) => e.id === beforeEntryId);
  if (idx <= 0) return equipment.startHours;
  return entries[idx - 1].totalHours;
}

/** The total of the ledger entry right after a given entry, or null if it's the last (no upper bound). */
export async function getNextTotal(equipmentId, afterEntryId) {
  const entries = await listEntriesForEquipment(equipmentId);
  const idx = entries.findIndex((e) => e.id === afterEntryId);
  if (idx === -1 || idx === entries.length - 1) return null;
  return entries[idx + 1].totalHours;
}

/** Log entries are keyed off the machine's hour-meter reading (totalHours); hoursUsed is always derived. */
export async function addLogEntry({ equipmentId, date, totalHours, notes }) {
  const total = Number(totalHours);
  if (!Number.isFinite(total)) throw new Error('Total hours must be a number.');

  const previousTotal = await getPreviousTotal(equipmentId, null);
  if (total < previousTotal) {
    throw new Error(`Total hours can't be less than the current reading of ${round2(previousTotal)}.`);
  }

  return addOne(STORE_ENTRIES, {
    equipmentId,
    date: date || todayISO(),
    totalHours: round2(total),
    hoursUsed: round2(total - previousTotal),
    notes: (notes || '').trim(),
  });
}

export async function updateLogEntry(entryId, { date, totalHours, notes }) {
  const t = await tx(STORE_ENTRIES, 'readonly');
  const existing = await reqToPromise(t.objectStore(STORE_ENTRIES).get(entryId));
  if (!existing) throw new Error('Entry not found');

  const total = Number(totalHours);
  if (!Number.isFinite(total)) throw new Error('Total hours must be a number.');

  const previousTotal = await getPreviousTotal(existing.equipmentId, entryId);
  if (total < previousTotal) {
    throw new Error(`Total hours can't be less than the previous reading of ${round2(previousTotal)}.`);
  }
  const nextTotal = await getNextTotal(existing.equipmentId, entryId);
  if (nextTotal != null && total > nextTotal) {
    throw new Error(`Total hours can't be more than the next logged reading of ${round2(nextTotal)}.`);
  }

  const updated = {
    ...existing,
    date: date || existing.date,
    totalHours: round2(total),
    hoursUsed: round2(total - previousTotal),
    notes: (notes || '').trim(),
  };
  await putOne(STORE_ENTRIES, updated);
  await recalcEquipmentLedger(existing.equipmentId);
  return updated;
}

export async function deleteLogEntry(entryId) {
  const entry = await getOne(STORE_ENTRIES, entryId);
  if (!entry) return;
  await deleteOne(STORE_ENTRIES, entryId);
  await recalcEquipmentLedger(entry.equipmentId);
}

/**
 * Recompute every entry's hoursUsed in ledger order (used after edits/deletes/
 * starting-hour changes). totalHours is the authoritative, user-entered hour-meter
 * reading and is never changed here — only the derived hoursUsed (the gap from the
 * previous reading) is kept in sync.
 */
async function recalcEquipmentLedger(equipmentId) {
  const equipment = await getEquipment(equipmentId);
  if (!equipment) return;
  const entries = await listEntriesForEquipment(equipmentId);
  let previousTotal = equipment.startHours;
  const t = await tx(STORE_ENTRIES, 'readwrite');
  const store = t.objectStore(STORE_ENTRIES);
  for (const entry of entries) {
    const hoursUsed = round2(entry.totalHours - previousTotal);
    if (entry.hoursUsed !== hoursUsed) {
      entry.hoursUsed = hoursUsed;
      store.put(entry);
    }
    previousTotal = entry.totalHours;
  }
}

// ---- Quick note presets ---------------------------------------------------

export async function listQuickNotes() {
  const list = await getAll(STORE_QUICKNOTES);
  list.sort((a, b) => a.label.localeCompare(b.label));
  return list;
}

export async function addQuickNote(label) {
  const trimmed = (label || '').trim();
  if (!trimmed) throw new Error('Label required');
  return addOne(STORE_QUICKNOTES, { label: trimmed });
}

export async function updateQuickNote(id, label) {
  const trimmed = (label || '').trim();
  if (!trimmed) throw new Error('Label required');
  await putOne(STORE_QUICKNOTES, { id, label: trimmed });
}

export async function deleteQuickNote(id) {
  await deleteOne(STORE_QUICKNOTES, id);
}

// ---- utils -----------------------------------------------------------------

export function todayISO() {
  const d = new Date();
  const tzOffset = d.getTimezoneOffset() * 60000;
  return new Date(d - tzOffset).toISOString().slice(0, 10);
}

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
