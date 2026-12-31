// Optional independently versioned sidecar. No inventory contract changes.
export const FIELD_LABELS = {
  seniority: "Seniority", employment: "Employment", sponsorship: "Visa sponsorship",
  skills: "Skills", experience: "Experience", education: "Education",
  languages: "Languages", timezone: "Time zone", benefits: "Benefits",
  compensation: "Compensation", companySize: "Company size"
};
const records = new Map();
const states = new Map();
let loading;
let inventoryBinding = null;
export function bindIntelligence(binding) {
  if (inventoryBinding?.generatedAt === binding?.generatedAt && inventoryBinding?.parts === binding?.parts) return;
  inventoryBinding = binding;
  loading = null;
  records.clear();
}
const listeners = new Set();
const display = value => typeof value === "boolean" ? (value ? "Yes" : "No")
  : value && typeof value === "object" ? (value.minYears != null ? `${value.minYears} years`
    : `${value.currency ?? "?"} ${value.min ?? "?"}â€“${value.max ?? "?"} / ${value.period ?? "?"} (${value.component ?? "unknown"}`) : String(value);
const key = fact => display(fact.value) + (["required", "preferred", "alternative"].includes(fact.qualifier) ? ` Â· ${fact.qualifier}` : "");
const filterKey = (field, fact) => field === "compensation" && fact.value && typeof fact.value === "object"
  ? `${fact.value.currency} / ${fact.value.period} / ${fact.value.component} / ${fact.value.estimate ? "estimate" : "disclosed"}`
  : key(fact);
const bound = (job, index = records) => {
  const record = index.get(job.id);
  return record && typeof job.contentHash === "string" && record.contentHash === job.contentHash ? record : null;
};
export function matchesIntelligence(job, filters = {}, index = records) {
  const record = bound(job, index);
  const mode = filters.unknown ?? "exclude";
  for (const [field, wanted] of Object.entries(filters.values ?? {})) {
    if (!wanted || !(field in FIELD_LABELS)) continue;
    const facts = record?.fields?.[field] ?? [];
    if (!facts.length) { if (mode === "include" || mode === "only") continue; return false; }
    if (mode === "only" || !facts.some(fact => filterKey(field, fact) === wanted)) return false;
  }
  const salary = filters.salary;
  if (salary && (salary.min !== "" || salary.max !== "")) {
    const facts = record?.fields?.compensation ?? [];
    if (!facts.length) return mode === "include" || mode === "only";
    if (mode === "only") return false;
    if (!facts.some(({ value: v }) => v.currency === salary.currency && v.period === salary.period
      && !v.estimate && (salary.min === "" || v.max != null && v.max >= Number(salary.min))
      && (salary.max === "" || v.min != null && v.min <= Number(salary.max)))) return false;
  }
  return true;
}
export function intelligenceDetails(job) {
  const record = bound(job);
  if (!record) return null;
  return Object.entries(FIELD_LABELS).map(([field, label]) => ({
    label: ["experience", "education", "languages", "timezone", "benefits", "companySize"].includes(field) ? `${label} (experimental)` : label, facts: (record.fields[field] ?? []).map(f => ({
      value: key(f), quote: String(f.evidence?.quote ?? ""), source: f.evidence?.field,
      confidence: f.confidence, provenance: f.provenance, context: f.contextEvidence
    }))
  }));
}
async function hash(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), b => b.toString(16).padStart(2, "0")).join("");
}
export async function loadIntelligence(base = new URL("./data/vacancy-intelligence/", import.meta.url), fetcher = fetch) {
  if (!inventoryBinding) throw new Error("Complete inventory is not ready.");
  const binding = inventoryBinding;
  if (loading) return loading;
  loading = (async () => {
    const response = await fetcher(new URL("manifest.json", base));
    if (!response.ok) throw new Error("Optional vacancy intelligence is unavailable.");
    const manifest = await response.json();
    if (manifest.schemaVersion !== 1 || typeof manifest.extractorVersion !== "string"
      || !Array.isArray(manifest.parts) || manifest.parts.length > 10000) throw new Error("Unsupported sidecar.");
    if (manifest.generatedAt !== binding.generatedAt ||
        await hash(new TextEncoder().encode(binding.parts)) !== manifest.inventoryPartsSha256)
      throw new Error("Sidecar belongs to another inventory.");
    const next = new Map();
    let cursor = 0;
    async function worker() {
      while (cursor < manifest.parts.length) {
        const part = manifest.parts[cursor++];
        if (!/^[a-f0-9]{64}$/.test(part.hash) || !Number.isSafeInteger(part.count) || part.count > 250 || part.count < 1)
          throw new Error("Invalid sidecar part.");
        const res = await fetcher(new URL(part.hash + ".json", base));
        if (!res.ok) throw new Error("Sidecar part unavailable.");
        const bytes = await res.arrayBuffer();
        if (bytes.byteLength > 16 * 1024 * 1024 || await hash(bytes) !== part.hash) throw new Error("Invalid sidecar hash.");
        const rows = JSON.parse(new TextDecoder().decode(bytes));
        if (!Array.isArray(rows) || rows.length !== part.count) throw new Error("Invalid sidecar rows.");
        for (const row of rows) {
          if (!row || typeof row.id !== "string" || typeof row.contentHash !== "string"
            || row.version !== manifest.extractorVersion || !row.fields || next.has(row.id)) throw new Error("Invalid identity.");
          for (const field of Object.keys(FIELD_LABELS)) {
            if (!Array.isArray(row.fields[field]) || row.fields[field].some(f => !f || !f.evidence || !("value" in f)))
              throw new Error("Invalid facts.");
          }
          next.set(row.id, row);
        }
      }
    }
    await Promise.all(Array.from({ length: 6 }, worker));
    if (next.size !== (manifest.records ?? manifest.eligible)) throw new Error("Incomplete sidecar.");
    if (inventoryBinding !== binding) throw new Error("Inventory changed during loading.");
    records.clear();
    for (const [id, row] of next) records.set(id, row);
    return records.size;
  })().catch(error => { loading = null; throw error; });
  return loading;
}
export function currentIntelligenceFilters(name) { return states.get(name) ?? {}; }
export function resetIntelligenceFilters(name) {
  const state = states.get(name);
  if (state) {
    state.values = {};
    state.unknown = "exclude";
    if (state.salary) Object.assign(state.salary, { currency: "USD", period: "year", min: "", max: "" });
  }
  document.querySelectorAll(`[data-intelligence-view="${name}"] select`).forEach(el => { el.selectedIndex = 0; });
  document.querySelectorAll(`[data-intelligence-view="${name}"] input`).forEach(el => { el.value = ""; });
}
export function mountIntelligenceFilters(name, changed) {
  listeners.add(changed);
  const target = document.querySelector(`#${name}-salary-range-label`)?.closest("details");
  if (!target || document.querySelector(`[data-intelligence-view="${name}"]`)) return;
  const panel = document.createElement("details");
  panel.className = "advanced-filters";
  panel.dataset.intelligenceView = name;
  const summary = document.createElement("summary");
  summary.textContent = "Structured vacancy filters";
  panel.append(summary);
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Load optional vacancy intelligence";
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  status.textContent = "Source-backed filters are available when the optional sidecar is published.";
  panel.append(button, status);
  target.after(panel);
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      const count = await loadIntelligence();
      status.textContent = `${count.toLocaleString()} enriched listings loaded. Unmatched listings have unknown values.`;
      button.hidden = true;
      const container = document.createElement("div");
      container.className = "primary-grid";
      function select(label, options, onChange) {
        const wrapper = document.createElement("label");
        wrapper.className = "filter-control";
        wrapper.append(document.createTextNode(label));
        const control = document.createElement("select");
        for (const [value, text] of options) {
          const option = document.createElement("option");
          option.value = value; option.textContent = text; control.append(option);
        }
        control.addEventListener("change", () => { onChange(control.value); changed(); });
        wrapper.append(control); container.append(wrapper);
      }
      const state = { values: {}, unknown: "exclude" };
      states.set(name, state);
      for (const [field, label] of Object.entries(FIELD_LABELS)) {
        // Secondary fields remain visible as evidence in details pending review.
        if (!["seniority", "employment", "sponsorship", "skills", "compensation"].includes(field)) continue;
        const values = new Set();
        for (const row of records.values()) for (const fact of row.fields[field]) values.add(filterKey(field, fact));
        select(label, [["", "Any"], ...[...values].sort().map(v => [v, v])], value => { state.values[field] = value; });
      }
      select("Unknown values", [["exclude", "Exclude when filtering"], ["include", "Include when filtering"],
        ["only", "Only unknown for selected fields"]], value => { state.unknown = value; });
      state.salary = { currency: "USD", period: "year", min: "", max: "" };
      select("Pay currency", ["USD", "EUR", "GBP", "CAD", "AUD", "PLN", "HUF", "CZK"].map(v => [v, v]),
        value => { state.salary.currency = value; });
      select("Pay period", ["year", "month", "hour", "day"].map(v => [v, v]), value => { state.salary.period = value; });
      for (const [label, field] of [["Minimum pay", "min"], ["Maximum pay", "max"]]) {
        const wrapper = document.createElement("label");
        wrapper.className = "filter-control"; wrapper.append(document.createTextNode(label));
        const input = document.createElement("input"); input.type = "number"; input.min = "0";
        input.addEventListener("change", () => { state.salary[field] = input.value; changed(); });
        wrapper.append(input); container.append(wrapper);
      }
      panel.append(container);
      for (const listener of listeners) listener();
    } catch (error) { status.textContent = error.message; button.disabled = false; }
  });
}
