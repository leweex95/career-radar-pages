// Only public listing identifiers and short display labels are stored here.
export const TRACKER_KEY = "career-radar-job-tracker-v1";
export const TRACKER_LIMIT = 500;
export const TRACKER_STATES = ["saved", "applied", "hidden"];
const validId = id => typeof id === "string" && id.length > 0 && id.length <= 256;
const label = value => typeof value === "string" ? value.trim().slice(0, 200) : "";

export function readTracked(storage) {
  try {
    const data = JSON.parse(storage.getItem(TRACKER_KEY) || "[]");
    const result = new Map();
    if (Array.isArray(data)) for (const item of data) {
      if (result.size >= TRACKER_LIMIT) break;
      if (validId(item?.id) && TRACKER_STATES.includes(item.state)) {
        result.set(item.id, { id: item.id, state: item.state, title: label(item.title), company: label(item.company) });
      }
    }
    return result;
  } catch { return new Map(); }
}

export function changeTracked(records, job, company, state) {
  if (!validId(job?.id) || (state !== "" && !TRACKER_STATES.includes(state))) throw Error("Invalid job status.");
  if (state && !records.has(job.id) && records.size >= TRACKER_LIMIT) {
    throw Error("Job tracking is full. Remove a tracked job before adding another.");
  }
  const next = new Map(records);
  if (!state) next.delete(job.id);
  else next.set(job.id, { id: job.id, state, title: label(job.title), company: label(company) });
  return next;
}

export function writeTracked(storage, records) {
  storage.setItem(TRACKER_KEY, JSON.stringify([...records.values()]));
}

export function trackingControl(document, record, onChange, accessibleName) {
  const select = document.createElement("select");
  select.className = "tracking-select";
  select.setAttribute("aria-label", "Track " + accessibleName);
  for (const [value, text] of [["", "Not tracked"], ["saved", "Saved"], ["applied", "Applied"], ["hidden", "Hidden"]]) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text;
    select.append(option);
  }
  select.value = record?.state || "";
  select.addEventListener("change", () => onChange(select.value, select));
  return select;
}

export function renderTracked(document, list, records, filter, onChange, listingUrl = () => "") {
  if (!list) return;
  const rows = [];
  for (const record of [...records.values()].reverse()) {
    if (filter !== "all" && record.state !== filter) continue;
    const row = document.createElement("li");
    const title = document.createElement("strong");
    title.textContent = record.title || "Untitled posting";
    const company = document.createElement("span");
    company.textContent = record.company || "Unknown company";
    const control = trackingControl(document, record, (state, element) => onChange(record.id, state, element), record.title || "posting");
    row.append(title, company, control);
    const url = listingUrl(record.id);
    if (url) {
      const link = document.createElement("a");
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "Open listing";
      link.setAttribute("aria-label", "Open listing for " + (record.title || "posting"));
      row.append(link);
    }
    rows.push(row);
  }
  if (!rows.length) {
    const empty = document.createElement("li");
    empty.textContent = "No jobs in this view yet.";
    rows.push(empty);
  }
  list.replaceChildren(...rows);
}
