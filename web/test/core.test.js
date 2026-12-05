import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isValidDate,
  validateEntry,
  durationMinutes,
  parseCsv,
  toCsv,
  importCsv,
  summarize,
  entryKinds,
} from "../js/core.js";

const zones = [
  { id: "z1", name: "Block A" },
  { id: "z2", name: "Block B" },
];

test("isValidDate accepts real calendar dates only", () => {
  assert.equal(isValidDate("2026-07-03"), true);
  assert.equal(isValidDate("2026-02-30"), false);
  assert.equal(isValidDate("2026-7-3"), false);
  assert.equal(isValidDate(""), false);
});

test("durationMinutes computes window length", () => {
  assert.equal(durationMinutes("06:00", "08:30"), 150);
});

test("validateEntry: irrigation-only entry is valid", () => {
  assert.deepEqual(
    validateEntry({ date: "2026-07-03", zoneId: "z1", start: "06:00", end: "08:00" }),
    [],
  );
});

test("validateEntry: fertigation entry needs quantity and unit", () => {
  assert.deepEqual(
    validateEntry({ date: "2026-07-03", zoneId: "z1", product: "A", quantity: "", unit: "" }).sort(),
    ["quantity", "unit"],
  );
  assert.deepEqual(
    validateEntry({ date: "2026-07-03", zoneId: "z1", product: "A", quantity: "-1", unit: "kg" }),
    ["quantity"],
  );
});

test("validateEntry: rejects reversed or crossing-midnight windows", () => {
  assert.deepEqual(
    validateEntry({ date: "2026-07-03", zoneId: "z1", start: "08:00", end: "06:00" }),
    ["time-order"],
  );
  assert.deepEqual(
    validateEntry({ date: "2026-07-03", zoneId: "z1", start: "06:00", end: "" }),
    ["time"],
  );
});

test("validateEntry: entry with no content is rejected", () => {
  assert.deepEqual(
    validateEntry({ date: "2026-07-03", zoneId: "z1" }),
    ["content"],
  );
});

test("entryKinds reports both kinds when an entry has a window and a product", () => {
  assert.deepEqual(entryKinds({ start: "06:00", end: "07:00", product: "A" }), ["irrigation", "fertigation"]);
  assert.deepEqual(entryKinds({ product: "A" }), ["fertigation"]);
});

test("parseCsv handles quoted fields, escaped quotes and CRLF", () => {
  const rows = parseCsv('a,b\r\n"x, y","say ""hi"""\r\n');
  assert.deepEqual(rows, [
    ["a", "b"],
    ["x, y", 'say "hi"'],
  ]);
});

test("importCsv reads the original template format", () => {
  const text = [
    "date,product,quantity,unit,irrigation_start,irrigation_end,notes",
    "2026-07-03,Product A,12,kg,06:00,08:30,",
    "2026-07-03,Product B,4,L,06:00,08:30,",
  ].join("\n");
  const { entries, errors, newZones } = importCsv(text, { zones, defaultZoneId: "z1" });
  assert.deepEqual(errors, []);
  assert.deepEqual(newZones, []);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].zoneId, "z1");
  assert.equal(entries[0].quantity, 12);
  assert.equal(entries[1].unit, "L");
});

test("importCsv maps zone names, creates unknown zones and reports bad lines", () => {
  const text = [
    "date,zone,product,quantity,unit,irrigation_start,irrigation_end,notes",
    "2026-07-03,block a,,,,06:00,07:00,",
    "2026-07-04,Block C,Product A,10,kg,,,",
    "not-a-date,Block A,,,,06:00,07:00,",
  ].join("\n");
  const { entries, newZones, errors } = importCsv(text, { zones, defaultZoneId: "z2" });
  assert.equal(entries[0].zoneId, "z1");
  assert.equal(newZones.length, 1);
  assert.equal(newZones[0].name, "Block C");
  assert.equal(entries[1].zoneId, newZones[0].id);
  assert.deepEqual(errors, [{ line: 4, problems: ["date"] }]);
});

test("toCsv round-trips through importCsv", () => {
  const entries = [
    { id: "e1", date: "2026-07-04", zoneId: "z2", product: "Product A", quantity: 10, unit: "kg", start: "", end: "", notes: 'has, comma "quote"' },
    { id: "e2", date: "2026-07-03", zoneId: "z1", product: "", quantity: "", unit: "", start: "06:00", end: "08:00", notes: "" },
  ];
  const csv = toCsv(entries, zones);
  const { entries: back, errors } = importCsv(csv, { zones, defaultZoneId: "z1" });
  assert.deepEqual(errors, []);
  assert.equal(back.length, 2);
  assert.equal(back[0].date, "2026-07-03");
  assert.equal(back[1].zoneId, "z2");
  assert.equal(back[1].notes, 'has, comma "quote"');
});

test("summarize keeps units separate and counts distinct days", () => {
  const entries = [
    { date: "2026-07-03", zoneId: "z1", product: "A", quantity: 5, unit: "kg", start: "06:00", end: "07:00" },
    { date: "2026-07-03", zoneId: "z1", product: "A", quantity: 3, unit: "kg" },
    { date: "2026-07-03", zoneId: "z1", product: "A", quantity: 2, unit: "L" },
    { date: "2026-07-04", zoneId: "z2", start: "06:00", end: "06:30" },
    { date: "2026-08-01", zoneId: "z1", product: "A", quantity: 1, unit: "kg" },
  ];
  const { fertigation, irrigation } = summarize(entries, zones);
  assert.deepEqual(fertigation, [
    { month: "2026-07", product: "A", unit: "kg", quantity: 8, days: 1 },
    { month: "2026-07", product: "A", unit: "L", quantity: 2, days: 1 },
    { month: "2026-08", product: "A", unit: "kg", quantity: 1, days: 1 },
  ]);
  assert.deepEqual(irrigation, [
    { month: "2026-07", zone: "Block A", minutes: 60, events: 1, days: 1 },
    { month: "2026-07", zone: "Block B", minutes: 30, events: 1, days: 1 },
  ]);
});

test("summarize labels entries from deleted zones", () => {
  const { irrigation } = summarize(
    [{ date: "2026-07-03", zoneId: "gone", start: "06:00", end: "06:10" }],
    zones,
  );
  assert.equal(irrigation[0].zone, "(deleted zone)");
});
