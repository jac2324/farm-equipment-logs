// ---------------------------------------------------------------------------
// export.js — CSV building + Web Share (Android share sheet) with a plain
// file-download fallback. No network involved; everything stays on-device
// until the user explicitly shares/saves it somewhere.
// ---------------------------------------------------------------------------

import { listEquipment, getEquipment, listEntriesForEquipment, todayISO } from './db.js';

const CSV_HEADER = ['Equipment', 'Date', 'Total Hours', 'Hours Used', 'Notes'];

function csvField(value) {
  const s = String(value ?? '');
  if (/[",\r\n]/.test(s)) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

function buildCSV(rows) {
  const lines = [CSV_HEADER.map(csvField).join(',')];
  for (const r of rows) lines.push(r.map(csvField).join(','));
  return lines.join('\r\n') + '\r\n';
}

function slugify(name) {
  return (
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-+|-+$)/g, '') || 'equipment'
  );
}

/**
 * Writes the CSV via the Android share sheet (navigator.share with files),
 * falling back to a plain browser download if that API/mode isn't available.
 * Returns 'shared' | 'downloaded' | 'cancelled'.
 */
async function shareOrDownloadCSV(csvText, filename) {
  const blob = new Blob([csvText], { type: 'text/csv' });
  let file = null;
  try {
    file = new File([blob], filename, { type: 'text/csv' });
  } catch {
    file = null; // very old browsers without File constructor support
  }

  if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({
        files: [file],
        title: filename,
        text: 'Farm equipment log export',
      });
      return 'shared';
    } catch (err) {
      if (err && err.name === 'AbortError') return 'cancelled';
      // fall through to download fallback for any other share failure
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'downloaded';
}

export async function exportAllCSV() {
  const equipmentList = await listEquipment();
  const rows = [];
  for (const eq of equipmentList) {
    const entries = await listEntriesForEquipment(eq.id);
    for (const entry of entries) {
      rows.push([eq.name, entry.date, entry.totalHours, entry.hoursUsed, entry.notes]);
    }
  }
  const csv = buildCSV(rows);
  const filename = `farm-equipment-log-${todayISO()}.csv`;
  return { result: await shareOrDownloadCSV(csv, filename), filename, rowCount: rows.length };
}

export async function exportEquipmentCSV(equipmentId) {
  const eq = await getEquipment(equipmentId);
  if (!eq) throw new Error('Equipment not found');
  const entries = await listEntriesForEquipment(equipmentId);
  const rows = entries.map((entry) => [eq.name, entry.date, entry.totalHours, entry.hoursUsed, entry.notes]);
  const csv = buildCSV(rows);
  const filename = `${slugify(eq.name)}-log-${todayISO()}.csv`;
  return { result: await shareOrDownloadCSV(csv, filename), filename, rowCount: rows.length };
}
