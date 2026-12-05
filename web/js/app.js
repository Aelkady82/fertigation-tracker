import {
  newId,
  validateEntry,
  entryKinds,
  durationMinutes,
  toCsv,
  importCsv,
  summarize,
} from "./core.js";

const STORAGE_KEY = "fertigation-tracker.v1";

// ---------- state ----------

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { zones: [], entries: [] };
    const data = JSON.parse(raw);
    return { zones: data.zones ?? [], entries: data.entries ?? [] };
  } catch {
    return { zones: [], entries: [] };
  }
}

let state = load();

function save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

// ---------- tiny DOM helpers (no innerHTML with user data) ----------

const $ = (sel, root = document) => root.querySelector(sel);

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") node.className = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (v === true) node.setAttribute(k, "");
    else if (v !== false && v != null) node.setAttribute(k, v);
  }
  for (const c of children) {
    if (c == null || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

// Local calendar date as YYYY-MM-DD (toISOString would give the UTC date).
function localToday() {
  return new Date().toLocaleDateString("en-CA");
}

function fmtHours(minutes) {
  return (minutes / 60).toFixed(2);
}

function zoneName(id) {
  return state.zones.find((z) => z.id === id)?.name ?? "(deleted zone)";
}

// ---------- tabs ----------

function showTab(name) {
  for (const btn of document.querySelectorAll("[data-tab]")) {
    btn.setAttribute("aria-selected", String(btn.dataset.tab === name));
  }
  for (const section of document.querySelectorAll(".panel")) {
    section.hidden = section.id !== `tab-${name}`;
  }
  if (name === "report") renderReport();
}

// ---------- zones ----------

function renderZoneSelects() {
  const selects = [$('#entry-form select[name="zoneId"]'), $("#import-default-zone")];
  for (const sel of selects) {
    const prev = sel.value;
    sel.replaceChildren(
      ...(state.zones.length
        ? state.zones.map((z) => el("option", { value: z.id }, z.name))
        : [el("option", { value: "" }, "Add a zone first")]),
    );
    if (state.zones.some((z) => z.id === prev)) sel.value = prev;
  }
}

function renderZones() {
  const list = $("#zones");
  list.replaceChildren(
    ...state.zones.map((z) => {
      const count = state.entries.filter((e) => e.zoneId === z.id).length;
      return el(
        "li",
        {},
        el("span", {}, z.name, " ", el("span", { class: "muted" }, `(${count} entries)`)),
        el(
          "button",
          {
            type: "button",
            class: "small danger-text",
            onclick: () => deleteZone(z.id),
          },
          "Delete",
        ),
      );
    }),
  );
}

function deleteZone(id) {
  const count = state.entries.filter((e) => e.zoneId === id).length;
  if (count > 0) {
    showZoneError(`This zone has ${count} entries. Delete or move them first.`);
    return;
  }
  state.zones = state.zones.filter((z) => z.id !== id);
  save();
  refreshAll();
}

function showZoneError(msg) {
  const p = $("#zone-error");
  p.textContent = msg;
  p.hidden = !msg;
}

// ---------- entry form ----------

function setGroupVisible(name, visible) {
  const group = $(`[data-group="${name}"]`);
  group.hidden = !visible;
  for (const input of group.querySelectorAll("input")) input.disabled = !visible;
}

function bindFormToggles() {
  const form = $("#entry-form");
  form.withIrrigation.addEventListener("change", (e) => setGroupVisible("irrigation", e.target.checked));
  form.withFertigation.addEventListener("change", (e) => setGroupVisible("fertigation", e.target.checked));
  setGroupVisible("irrigation", form.withIrrigation.checked);
  setGroupVisible("fertigation", form.withFertigation.checked);
}

const ERROR_TEXT = {
  date: "Enter a valid date.",
  zoneId: "Pick a zone (add one under Zones & data).",
  time: "Enter both start and end times.",
  "time-order": "End time must be after start time (windows past midnight are not supported yet).",
  quantity: "Enter a quantity of 0 or more.",
  unit: "Enter a unit for the fertigation product.",
  content: "Add an irrigation window, a fertigation product, or both.",
};

function handleEntrySubmit(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const f = new FormData(form);
  const withIrr = form.withIrrigation.checked;
  const withFert = form.withFertigation.checked;

  const entry = {
    id: newId(),
    date: f.get("date") ?? "",
    zoneId: f.get("zoneId") ?? "",
    start: withIrr ? f.get("start") ?? "" : "",
    end: withIrr ? f.get("end") ?? "" : "",
    product: withFert ? String(f.get("product") ?? "").trim() : "",
    quantity: withFert ? f.get("quantity") ?? "" : "",
    unit: withFert ? String(f.get("unit") ?? "").trim() : "",
    notes: String(f.get("notes") ?? "").trim(),
  };

  const problems = validateEntry(entry);
  if (withIrr && (!entry.start || !entry.end) && !problems.includes("time")) problems.push("time");
  const errBox = $("#entry-errors");
  if (problems.length) {
    errBox.textContent = problems.map((p) => ERROR_TEXT[p] ?? p).join(" ");
    errBox.hidden = false;
    return;
  }
  errBox.hidden = true;

  if (entry.quantity !== "") entry.quantity = Number(entry.quantity);
  state.entries.push(entry);
  save();

  // Keep date and zone for fast repeat entry; clear the rest.
  const keepDate = entry.date;
  const keepZone = entry.zoneId;
  form.reset();
  form.date.value = keepDate;
  form.zoneId.value = keepZone;
  form.withIrrigation.checked = false;
  bindFormToggles();
  refreshAll();
}

// ---------- entries list ----------

function describeEntry(e) {
  const parts = [];
  if (entryKinds(e).includes("irrigation")) {
    parts.push(`Irrigation ${e.start}–${e.end} (${durationMinutes(e.start, e.end)} min)`);
  }
  if (e.product) parts.push(`${e.product}: ${e.quantity} ${e.unit}`);
  return parts.join(" · ");
}

function renderEntries() {
  const list = $("#entries");
  const recent = [...state.entries]
    .sort((a, b) => b.date.localeCompare(a.date) || (b.start || "").localeCompare(a.start || ""))
    .slice(0, 100);

  $("#entries-empty").hidden = state.entries.length > 0;
  list.replaceChildren(
    ...recent.map((e) =>
      el(
        "li",
        { class: "entry" },
        el(
          "div",
          { class: "entry-main" },
          el("div", { class: "entry-title" }, `${e.date} · ${zoneName(e.zoneId)}`),
          el("div", {}, describeEntry(e)),
          e.notes ? el("div", { class: "muted" }, e.notes) : null,
        ),
        el(
          "button",
          { type: "button", class: "small danger-text", onclick: () => deleteEntry(e.id), "aria-label": "Delete entry" },
          "Delete",
        ),
      ),
    ),
  );
}

function deleteEntry(id) {
  if (!confirm("Delete this entry?")) return;
  state.entries = state.entries.filter((e) => e.id !== id);
  save();
  refreshAll();
}

// ---------- report ----------

function renderReport() {
  const { fertigation, irrigation } = summarize(state.entries, state.zones);

  const fertBody = $("#fert-table tbody");
  fertBody.replaceChildren(
    ...fertigation.map((r) =>
      el("tr", {}, el("td", {}, r.month), el("td", {}, r.product), el("td", {}, r.unit),
        el("td", { class: "num" }, String(r.quantity)), el("td", { class: "num" }, String(r.days))),
    ),
  );
  $("#fert-empty").hidden = fertigation.length > 0;
  $("#fert-table").hidden = fertigation.length === 0;

  const irrBody = $("#irr-table tbody");
  irrBody.replaceChildren(
    ...irrigation.map((r) =>
      el("tr", {}, el("td", {}, r.month), el("td", {}, r.zone), el("td", { class: "num" }, fmtHours(r.minutes)),
        el("td", { class: "num" }, String(r.events)), el("td", { class: "num" }, String(r.days))),
    ),
  );
  $("#irr-empty").hidden = irrigation.length > 0;
  $("#irr-table").hidden = irrigation.length === 0;
}

// ---------- import / export / reset ----------

function exportCsv() {
  const csv = toCsv(state.entries, state.zones);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = el("a", { href: url, download: `fertigation-${localToday()}.csv` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function importFile(file) {
  const out = $("#import-result");
  const defaultZoneId = $("#import-default-zone").value;
  if (!defaultZoneId && state.zones.length === 0) {
    out.textContent = "Add a zone before importing.";
    return;
  }
  const text = await file.text();
  const { entries, newZones, errors } = importCsv(text, { zones: state.zones, defaultZoneId });

  if (entries.length === 0 && errors.length === 0) {
    out.textContent = "Nothing to import.";
    return;
  }
  state.zones.push(...newZones);
  state.entries.push(...entries);
  save();
  refreshAll();

  const lines = [`Imported ${entries.length} row(s).`];
  if (newZones.length) lines.push(`Created zone(s): ${newZones.map((z) => z.name).join(", ")}.`);
  if (errors.length) {
    const shown = errors.slice(0, 10).map((e) => `line ${e.line}: ${e.problems.join(", ")}`);
    lines.push(`Skipped ${errors.length} row(s): ${shown.join("; ")}${errors.length > 10 ? "…" : ""}`);
  }
  out.textContent = lines.join(" ");
}

function eraseAll() {
  if (!confirm("Erase all zones and entries on this device? This cannot be undone.")) return;
  state = { zones: [], entries: [] };
  save();
  refreshAll();
}

// ---------- wiring ----------

function refreshAll() {
  renderZoneSelects();
  renderEntries();
  renderZones();
  const report = $("#tab-report");
  if (!report.hidden) renderReport();
}

function init() {
  document.querySelectorAll("[data-tab]").forEach((btn) =>
    btn.addEventListener("click", () => showTab(btn.dataset.tab)),
  );

  $("#entry-form").date.value = localToday();
  $("#entry-form").addEventListener("submit", handleEntrySubmit);
  bindFormToggles();

  $("#zone-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = e.currentTarget.querySelector("input").value.trim();
    if (!name) return;
    if (state.zones.some((z) => z.name.toLowerCase() === name.toLowerCase())) {
      showZoneError("A zone with that name already exists.");
      return;
    }
    showZoneError("");
    state.zones.push({ id: newId(), name });
    save();
    e.currentTarget.reset();
    refreshAll();
  });

  $("#import-file").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (file) importFile(file);
    e.target.value = "";
  });
  $("#export-btn").addEventListener("click", exportCsv);
  $("#clear-btn").addEventListener("click", eraseAll);

  refreshAll();
  registerServiceWorker();
}

function registerServiceWorker() {
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}

init();
