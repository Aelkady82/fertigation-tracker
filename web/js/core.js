// Pure logic for the fertigation tracker: validation, CSV, summaries.
// No DOM access here so it can be unit-tested with `node --test`.

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function newId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function isValidDate(s) {
  if (typeof s !== "string" || !DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function timeToMinutes(t) {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

export function durationMinutes(start, end) {
  return timeToMinutes(end) - timeToMinutes(start);
}

// Returns a list of problem keys. Empty list means the entry is valid.
// Keys: date, zoneId, time, time-order, quantity, unit, content.
export function validateEntry(e) {
  const errors = [];
  if (!isValidDate(e.date)) errors.push("date");
  if (!e.zoneId) errors.push("zoneId");

  const hasWindow = Boolean(e.start || e.end);
  if (hasWindow) {
    if (!TIME_RE.test(e.start || "") || !TIME_RE.test(e.end || "")) {
      errors.push("time");
    } else if (timeToMinutes(e.end) <= timeToMinutes(e.start)) {
      // Windows crossing midnight are not supported yet.
      errors.push("time-order");
    }
  }

  const hasProduct = Boolean(e.product && String(e.product).trim());
  if (hasProduct) {
    const raw = e.quantity;
    const q = raw === "" || raw == null ? NaN : Number(raw);
    if (!Number.isFinite(q) || q < 0) errors.push("quantity");
    if (!e.unit || !String(e.unit).trim()) errors.push("unit");
  }

  if (!hasWindow && !hasProduct) errors.push("content");
  return errors;
}

// Irrigation entries have a time window and no product.
// Fertigation entries have a product. An entry may have both.
export function entryKinds(e) {
  const kinds = [];
  if (e.start && e.end) kinds.push("irrigation");
  if (e.product) kinds.push("fertigation");
  return kinds;
}

// ---------- CSV ----------

// Minimal RFC 4180 parser: quoted fields, escaped quotes, CRLF or LF.
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  const src = text.replace(/^﻿/, "");

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

function csvCell(v) {
  const s = v == null ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const CSV_COLUMNS = [
  "date",
  "zone",
  "product",
  "quantity",
  "unit",
  "irrigation_start",
  "irrigation_end",
  "notes",
];

export function toCsv(entries, zones) {
  const zoneName = new Map(zones.map((z) => [z.id, z.name]));
  const lines = [CSV_COLUMNS.join(",")];
  const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date));
  for (const e of sorted) {
    lines.push(
      [
        e.date,
        zoneName.get(e.zoneId) ?? "",
        e.product ?? "",
        e.product ? e.quantity : "",
        e.unit ?? "",
        e.start ?? "",
        e.end ?? "",
        e.notes ?? "",
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return lines.join("\n") + "\n";
}

// Imports CSV text. Accepts the original template columns
// (date, product, quantity, unit, irrigation_start, irrigation_end, notes)
// and an optional `zone` column. Rows without a zone use defaultZoneId.
// Zone names not yet known are created (returned in newZones).
export function importCsv(text, { zones, defaultZoneId }) {
  const rows = parseCsv(text);
  const errors = [];
  const entries = [];
  const newZones = [];

  if (rows.length === 0) return { entries, newZones, errors: [{ line: 0, problems: ["empty"] }] };

  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = (name) => header.indexOf(name);
  const required = ["date"];
  const missing = required.filter((n) => col(n) === -1);
  if (missing.length) {
    return { entries, newZones, errors: [{ line: 1, problems: ["missing-columns:" + missing.join(",")] }] };
  }

  const byName = new Map(zones.map((z) => [z.name.trim().toLowerCase(), z]));
  const get = (r, name) => {
    const i = col(name);
    return i === -1 ? "" : (r[i] ?? "").trim();
  };

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const line = i + 1;
    const zoneName = get(r, "zone");
    let zoneId = defaultZoneId;
    if (zoneName) {
      const key = zoneName.toLowerCase();
      let z = byName.get(key);
      if (!z) {
        z = { id: newId(), name: zoneName };
        byName.set(key, z);
        newZones.push(z);
      }
      zoneId = z.id;
    }

    const entry = {
      id: newId(),
      date: get(r, "date"),
      zoneId,
      product: get(r, "product"),
      quantity: get(r, "quantity"),
      unit: get(r, "unit"),
      start: get(r, "irrigation_start"),
      end: get(r, "irrigation_end"),
      notes: get(r, "notes"),
    };
    if (!entry.product) entry.quantity = "";
    if (entry.quantity !== "") entry.quantity = Number(entry.quantity);

    const problems = validateEntry(entry);
    if (problems.length) errors.push({ line, problems });
    else entries.push(entry);
  }
  return { entries, newZones, errors };
}

// ---------- Summaries ----------

const round2 = (n) => Math.round(n * 100) / 100;

// Fertigation: totals per month, product and unit (units are never mixed).
// Irrigation: total minutes and event count per month and zone.
export function summarize(entries, zones) {
  const zoneName = new Map(zones.map((z) => [z.id, z.name]));
  const fert = new Map();
  const irr = new Map();

  for (const e of entries) {
    const month = e.date.slice(0, 7);

    if (e.product) {
      const key = [month, e.product, e.unit].join("\u0000");
      if (!fert.has(key)) {
        fert.set(key, { month, product: e.product, unit: e.unit, quantity: 0, days: new Set() });
      }
      const row = fert.get(key);
      row.quantity += Number(e.quantity);
      row.days.add(e.date);
    }

    if (e.start && e.end) {
      const key = [month, e.zoneId].join("\u0000");
      if (!irr.has(key)) {
        irr.set(key, {
          month,
          zone: zoneName.get(e.zoneId) ?? "(deleted zone)",
          minutes: 0,
          events: 0,
          days: new Set(),
        });
      }
      const row = irr.get(key);
      row.minutes += durationMinutes(e.start, e.end);
      row.events += 1;
      row.days.add(e.date);
    }
  }

  const fertigation = [...fert.values()]
    .map((r) => ({ month: r.month, product: r.product, unit: r.unit, quantity: round2(r.quantity), days: r.days.size }))
    .sort((a, b) => a.month.localeCompare(b.month) || a.product.localeCompare(b.product) || a.unit.localeCompare(b.unit));

  const irrigation = [...irr.values()]
    .map((r) => ({ month: r.month, zone: r.zone, minutes: r.minutes, events: r.events, days: r.days.size }))
    .sort((a, b) => a.month.localeCompare(b.month) || a.zone.localeCompare(b.zone));

  return { fertigation, irrigation };
}
