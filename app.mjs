const labels = {
  keywords: "Search", workplace: "Work arrangement", engagement: "Employment",
  geography: "EU eligibility", includeUncertain: "Include uncertain",
  hiringCountry: "Hiring country", includeCountryUnknown: "Include unconfirmed hiring country",
  salaryMinimum: "Minimum pay", salaryMaximum: "Maximum pay", salary: "Pay text",
  company: "Company", source: "Platform", status: "Status", rating: "Rating",
  minimumRating: "Minimum rating", query: "Search all fields", showClosed: "Show closed",
  hideWithoutSalary: "Hide undisclosed pay",
  verifiedFullOnly: "Verified full descriptions only",
};
export function verifiedDescriptionView(jobs, strict = false) {
  if (!strict) return { jobs, excluded: 0 };
  const verified = jobs.filter(job => job.verifiedFullDescription === true &&
    (job.__lazyDescription ? job.__hasDescription === true : typeof job.descriptionText === "string" && Boolean(job.descriptionText.trim())));
  return { jobs: verified, excluded: jobs.length - verified.length };
}
export function filterChipEntries(filters) {
  return Object.entries(labels).filter(([key]) => Boolean(filters[key])).map(([key, label]) => ({
    key, label: typeof filters[key] === "boolean" ? label
      : `${label}: ${key === "hiringCountry" && HIRING_COUNTRIES.includes(filters[key]) ? countryNames.of(filters[key]) : filters[key]}`,
  }));
}

import { updateDigest } from "./saved-digest.mjs";
import { readTracked, changeTracked, writeTracked, trackingControl, renderTracked } from "./job-tracker.mjs";
import { loadPublicInventory, createDiscoveryClient } from "./inventory.mjs";
import { bindIntelligence, currentIntelligenceFilters, intelligenceDetails, matchesIntelligence,
  mountIntelligenceFilters, resetIntelligenceFilters } from "./vacancy-intelligence.mjs";
const WORKPLACE_LABELS = {
  remote: "Remote",
  hybrid: "Hybrid",
  onsite: "On-site",
  unknown: "Unspecified",
};

const GEOGRAPHY_LABELS = {
  match: "EU match",
  uncertain: "Uncertain",
  excluded: "Outside EU",
};

export const TABLE_COLUMNS = [
  { key: "company", label: "Company" },
  { key: "title", label: "Position" },
  { key: "salary", label: "Salary" },
  { key: "source", label: "Platform" },
  { key: "location", label: "Location" },
  { key: "workplace", label: "Work style" },
  { key: "geography", label: "EU eligibility" },
  { key: "rating", label: "Glassdoor" },
  { key: "status", label: "Status" },
  { key: "sourceFreshness", label: "Source last succeeded" },
];

export function directAvailabilityLabel(status) {
  return ({ open: "Listed", absent: "Absent from board", closed: "Confirmed closed",
    inaccessible: "Inaccessible", inconclusive: "Inconclusive" })[status] ?? "Unknown";
}

// A transparent discovery heuristic. It orders titles for exploration and
// never claims a personalized assessment or rejects an unrecognized role.
export function discoveryPriority(job) {
  const title = String(job.title ?? "");
  const ai = /\b(?:ai|ml|llm|genai|mlops|machine learning|artificial intelligence|agentic|generative ai)\b/i.test(title);
  const senior = /\b(?:senior|staff|principal|lead|head|director|vp|vice president|chief|engineering manager)\b/i.test(title);
  const product = /\b(?:product manager|product owner|product management|head of product|director of product|vp of product|chief product officer|product lead)\b/i.test(title);
  const engineering = /\b(?:engineer|engineering|architect|scientist|researcher|research)\b/i.test(title);
  const leadership = /\b(?:head of|director of|vp of|vice president of|chief|engineering manager)\b/i.test(title);
  if (/\b(?:physician|medical|clinical|language specialist|video recording|recorder|data contributor|social worker|nurse|sales|recruiter|intern)\b/i.test(title)) return 0;
  const role = product ? 40 : engineering && ai ? 38 : leadership && /\b(?:technology|engineering|technical|product|ai|ml)\b/i.test(title) ? 35 : 0;
  if (!role) return 0;
  return role + (senior ? 15 : 0) + (ai ? 12 : 0)
    + (job.geographyDecision === "match" ? 3 : 0) + (job.status === "active" ? 1 : 0);
}

export function geographicPrediction(job, workplace = "") {
  const row = job.geographicIntelligence;
  if (!row) return null;
  if (workplace && row.workplace !== workplace) return "unknown";
  return ["eligible", "ineligible", "unknown"].includes(row.hungary) ? row.hungary : null;
}

export function geographicFilterStatus(job, selection, workplace = "") {
  const decision = geographicPrediction(job, workplace);
  if (selection === "hungary_eligible") return decision === "eligible";
  if (selection === "hungary_ineligible") return decision === "ineligible";
  if (selection === "hungary_unknown") return decision === "unknown";
  if (selection === "hungary_pending") return !decision;
  return null;
}

export function eligibilityPresentation(job, workplace = "") {
  const prediction = geographicPrediction(job, workplace);
  if (prediction) return ({ eligible: "Hungary supported · AI unverified",
    ineligible: "Hungary excluded · AI unverified", unknown: "Hungary unknown · AI unverified" })[prediction];
  const scoped = scopedEuStatus(job, workplace);
  if (scoped !== null) {
    const hungary = hiringCountryStatus(job, "HU", workplace);
    if (hungary === "listed") return "Hungary listed";
    if (hungary === "conflict") return "Conflicting location · verify Hungary";
    return scoped === "match" ? "EU match · verify Hungary"
      : scoped === "excluded" ? "Outside EU" : "Uncertain · verify Hungary";
  }
  const decision = job.geographyDecision;
  if (decision === "excluded") return "Outside EU";
  if (decision !== "match") return "Uncertain · verify Hungary";
  // An EU match alone does not establish that the employer hires in Hungary.
  const location = String(job.locationOriginal ?? "");
  if (/\b(?:hungary|budapest|magyarország)\b/i.test(location)) return "Hungary listed";
  return "EU match · verify Hungary";
}

export function safeApplicationUrl(value) {
  if (typeof value !== "string") return null;
  try {
    const parsed = new URL(value, globalThis.location?.href ?? "https://example.invalid/");
    if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

// Only validated, immutable view snapshots use cached indexes. External/mutable
// documents continue to be validated on every call.
const snapshotIndexes = new WeakMap();

export function validatePublicData(data) {
  if (snapshotIndexes.has(data)) return true;
  const isJobRecord = (job) => Boolean(
    job && typeof job === "object" && typeof job.id === "string" && typeof job.title === "string"
    && typeof job.companyId === "string" && typeof job.source === "string" && typeof job.boardId === "string"
    && typeof job.descriptionText === "string" && typeof job.salaryOriginal !== "undefined"
  );
  return Boolean(
    data && typeof data === "object" && !Array.isArray(data)
    && [3, 4].includes(data.schemaVersion)
    && Array.isArray(data.jobs)
    && Array.isArray(data.collectedJobs)
    && Array.isArray(data.companies)
    && Array.isArray(data.sources)
    && data.jobs.every(isJobRecord)
    && data.collectedJobs.every(isJobRecord)
    && data.companies.every((company) => company && typeof company.id === "string")
    && data.sources.every((source) => source && typeof source.ats === "string" && typeof source.boardId === "string")
  );
}

export function prepareDashboardSnapshot(data, owned = false) {
  if (snapshotIndexes.has(data)) return data;
  if (!validatePublicData(data)) throw new Error("public data failed schema validation");
  const rows = records => {
    if (!owned) return Object.freeze(records.map(record => Object.freeze({ ...record })));
    for (const record of records) Object.freeze(record);
    return Object.freeze(records);
  };
  const snapshot = Object.freeze({ ...data, jobs: rows(data.jobs), collectedJobs: rows(data.collectedJobs),
    companies: rows(data.companies), sources: rows(data.sources) });
  snapshotIndexes.set(snapshot, { maps: null, discovery: null, complete: new WeakMap() });
  return snapshot;
}

// The original published inventory remains authoritative for history and audits.
const FIRST_SEEN_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

export function expiredFirstSeen(job, now = Date.now()) {
  const value = job?.firstSeenAt;
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})[T ]([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.\d{1,6})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value);
  if (!match) return false;
  const [year, month, day] = match.slice(1, 4).map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > days[month - 1]) return false;
  const firstSeen = Date.parse(value.replace(" ", "T"));
  return Number.isFinite(firstSeen) && firstSeen < now - FIRST_SEEN_RETENTION_MS;
}

export function dashboardInventory(data, now = Date.now()) {
  // Closed records without descriptions have no useful historical content.
  const retired = job => job.status === "closed"
    && (job.__lazyDescription ? !job.__hasDescription : typeof job.descriptionText !== "string" || !job.descriptionText.trim());
  const collectedJobs = data.collectedJobs.filter(job => !retired(job));
  if (!data.jobs.length) return { ...data, collectedJobs };
  const retained = new Set(collectedJobs.map(job => job.id));
  return { ...data, collectedJobs, jobs: data.jobs.filter(job => retained.has(job.id)) };
}

function mapsFor(data) {
  const index = snapshotIndexes.get(data);
  if (index?.maps) return index.maps;
  const maps = {
    companies: new Map(data.companies.map((company) => [company.id, company])),
    sources: new Map(data.sources.map((source) => [`${source.ats}:${source.boardId}`, source])),
  };
  if (index) index.maps = maps;
  return maps;
}

export function columnValue(job, maps, key) {
  const company = maps.companies.get(job.companyId);
  const source = maps.sources.get(`${job.source}:${job.boardId}`);
  switch (key) {
    case "company": return company?.name ?? "";
    case "title": return job.title ?? "";
    case "source": return sourceLabel(job.source);
    case "location": return job.locationOriginal ?? "";
    case "workplace": return workplaceScopes(job).map(scope => scope.workplace).sort().join(", ") || job.workplace || "unknown";
    case "geography": return scopedEuStatus(job) ?? job.geographyDecision ?? "uncertain";
    case "salary": return job.salaryOriginal ?? null;
    case "rating":
      return typeof company?.glassdoorRating === "number" && Number.isFinite(company.glassdoorRating)
        ? company.glassdoorRating : null;
    case "status": return job.status ?? "unknown";
    case "roleFit": return ({ strong: 3, adjacent: 2, not_relevant: 1, not_screened: 0 })[job.roleFit] ?? -1;
    case "sourceFreshness": {
      const parsed = Date.parse(source?.lastSuccessfulAt ?? "");
      return Number.isFinite(parsed) ? parsed : null;
    }
    default: return null;
  }
}

const RATE_CACHE_KEY = "career-radar-exchange-rates-v1";
const RATE_MAX_AGE_MS = 60 * 60 * 1000;
export function salaryPeriod(job) {
  const raw = String(salarySource(job).period ?? "").toLowerCase();
  if (["hour", "hourly", "hr", "per hour"].includes(raw)) return "hour";
  if (["day", "daily", "per day"].includes(raw)) return "day";
  if (["week", "weekly", "per week"].includes(raw)) return "week";
  if (["month", "monthly", "per month"].includes(raw)) return "month";
  if (["year", "yearly", "annual", "annually", "per year"].includes(raw)) return "year";
  return null;
}

// Full-time estimates use 40 hours and 5 days per week, 52 weeks per year.
const PERIODS_PER_YEAR = { hour: 2080, day: 260, week: 52, month: 12, year: 1 };

export function convertedSalaryRange(job, targetCurrency = "EUR", rates = {}, targetPeriod = "month") {
  const source = salarySource(job);
  const numeric = value => typeof value === "number" && Number.isFinite(value)
    ? value : typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value)) ? Number(value) : null;
  const minimum = numeric(job.salaryMin) ?? numeric(source.minimum);
  const maximum = numeric(job.salaryMax) ?? numeric(source.maximum);
  const currency = String(job.salaryCurrency || source.currency || "").toUpperCase();
  const period = salaryPeriod(job);
  if (minimum == null && maximum == null) return null;
  if (!currency || !period || !Object.hasOwn(PERIODS_PER_YEAR, targetPeriod)) return null;
  if (currency !== targetCurrency && (!Number.isFinite(rates[currency]) || !Number.isFinite(rates[targetCurrency]))) return null;
  const exchangeFactor = currency === targetCurrency ? 1 : rates[targetCurrency] / rates[currency];
  const factor = exchangeFactor * PERIODS_PER_YEAR[period] / PERIODS_PER_YEAR[targetPeriod];
  if (!Number.isFinite(factor) || factor <= 0) return null;
  return {
    min: minimum == null ? null : minimum * factor,
    max: maximum == null ? null : maximum * factor,
    period: targetPeriod,
    sourcePeriod: period,
    estimated: period !== targetPeriod && ["hour", "day", "week"].includes(period),
    currency: targetCurrency,
    basis: job.salaryBasis && job.salaryBasis !== "unknown" ? job.salaryBasis : source.basis ?? null,
  };
}

function salarySource(job) {
  let raw = job.salaryOriginal;
  if (typeof raw === "string" && /^\s*\{/.test(raw)) {
    try { raw = JSON.parse(raw); } catch { /* keep the original string */ }
  }
  const record = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  return {
    minimum: record.from ?? record.minimum ?? record.min,
    maximum: record.to ?? record.maximum ?? record.max,
    currency: record.currency,
    period: job.salaryPeriod || record.period,
    basis: record.type ?? record.basis,
  };
}

function originalSalaryText(value) {
  if (typeof value === "string") {
    if (/^\s*\{/.test(value)) {
      try { return originalSalaryText(JSON.parse(value)); } catch { /* use the text as supplied */ }
    }
    return value;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const minimum = value.from ?? value.minimum ?? value.min;
    const maximum = value.to ?? value.maximum ?? value.max;
    const currency = value.currency ?? "";
    const period = value.period ? ` / ${value.period}` : "";
    if (minimum != null || maximum != null) return `${minimum ?? "—"}${maximum != null && maximum !== minimum ? `–${maximum}` : ""} ${currency}${period}`.trim();
    return value.containsSalary === "VISIBLE" ? "Listed salary (range not parsed)" : "Salary details unavailable";
  }
  return "Not listed";
}

export async function fetchExchangeRates(fetcher = globalThis.fetch, now = Date.now()) {
  try {
    const cached = JSON.parse(globalThis.localStorage?.getItem(RATE_CACHE_KEY) ?? "null");
    if (cached?.rates && typeof cached.date === "string" && Number.isFinite(cached.fetchedAt)
        && now >= cached.fetchedAt && now - cached.fetchedAt < RATE_MAX_AGE_MS) return { ...cached, stale: false };
  } catch { /* storage may be disabled or contain invalid data */ }
  try {
    const response = await fetcher("https://api.frankfurter.dev/v1/latest?base=EUR");
    if (!response.ok) throw new Error("Exchange rate service unavailable");
    const payload = await response.json();
    if (typeof payload.date !== "string" || !payload.rates || typeof payload.rates !== "object") throw new Error("Invalid exchange rate response");
    const rates = { ...payload.rates, EUR: 1 };
    if (Object.values(rates).some(value => !Number.isFinite(value) || value <= 0)) throw new Error("Invalid exchange rates");
    const result = { rates, date: payload.date, fetchedAt: now, stale: false };
    try { globalThis.localStorage?.setItem(RATE_CACHE_KEY, JSON.stringify(result)); } catch { /* storage may be disabled */ }
    return result;
  } catch (error) {
    try {
      const cached = JSON.parse(globalThis.localStorage?.getItem(RATE_CACHE_KEY) ?? "null");
      if (cached?.rates && typeof cached.date === "string" && Number.isFinite(cached.fetchedAt)
          && now >= cached.fetchedAt && now - cached.fetchedAt <= 7 * 24 * 60 * 60 * 1000) {
        return { ...cached, stale: true, error: error.message };
      }
    } catch { /* ignore invalid cache */ }
    return { rates: { EUR: 1 }, date: null, stale: false, error: error.message };
  }
}

export function filterSalaryRange(jobs, filters = {}, currency = "EUR", rates = {}) {
  const hasBounds = filters.salaryMinimum !== "" && filters.salaryMinimum != null
    || filters.salaryMaximum !== "" && filters.salaryMaximum != null;
  if (!hasBounds && !filters.hideWithoutSalary) return jobs;
  const min = filters.salaryMinimum === "" || filters.salaryMinimum == null ? null : Number(filters.salaryMinimum);
  const max = filters.salaryMaximum === "" || filters.salaryMaximum == null ? null : Number(filters.salaryMaximum);
  return jobs.filter(job => {
    const range = convertedSalaryRange(job, currency, rates, filters.salaryPeriod || "year");
    if (!range) {
      const source = salarySource(job);
      const sourceHasRange = [job.salaryMin, job.salaryMax, source.minimum, source.maximum].some(value =>
        (typeof value === "number" || typeof value === "string" && value.trim() !== "") && Number.isFinite(Number(value)));
      return sourceHasRange && !hasBounds || !filters.hideWithoutSalary && !hasBounds;
    }
    if (filters.hideWithoutSalary && range.min == null && range.max == null) return false;
    if (!hasBounds) return true;
    if (hasBounds) {
      if (min != null && (!Number.isFinite(min) || (range.max != null && range.max < min) || range.max == null)) return false;
      if (max != null && (!Number.isFinite(max) || (range.min != null && range.min > max) || range.min == null)) return false;
    }
    return true;
  });
}

export function engagementTypes(job) {
  const aliases = new Map([
    ["contract", "contract"],
    ["contractor", "contract"], ["freelance", "contract"],
    ["freelanceremote", "contract"], ["freelancecontract", "contract"], ["temporary", "temporary"],
    ["internship", "internship"], ["intern", "internship"], ["b2b", "b2b"],
    ["permanent", "permanent"], ["permanentcontract", "permanent"],
    ["b2bcontractor", ["b2b", "contract"]], ["b2bcontract", ["b2b", "contract"]]
  ]);
  return [...new Set([job.employmentType, job.contractType].flatMap(value =>
    aliases.get(String(value ?? "").toLowerCase().replace(/[\s_-]+/g, "")) ?? []).filter(Boolean))];
}

const explicitKeywordAliases = [
  { query: /^(?:llms?|large language models?)$/iu, text: /\b(?:llms?|large language models?)\b/iu },
  { query: /^(?:b2b|business[ -]to[ -]business)$/iu, text: /\b(?:b2b|business[ -]to[ -]business)\b/iu }
];
function matchesSearchQuery(searchable, query) {
  const alias = explicitKeywordAliases.find(item => item.query.test(query));
  if (alias) return alias.text.test(searchable);
  return searchable.includes(query);
}

export function filterJobs(data, filters = {}, collection = data?.jobs) {
  if (!validatePublicData(data)) return [];
  if (!Array.isArray(collection)) return [];
  const maps = mapsFor(data);
  const query = String(filters.query ?? "").trim().toLocaleLowerCase();
  const keywordPatterns = words(filters.keywords).map(word =>
    new RegExp(`(?:^|[^\\p{L}\\p{N}])${word}s?(?=$|[^\\p{L}\\p{N}])`, "iu"));
  const salaryQuery = String(filters.salary ?? "").trim().toLocaleLowerCase();
  const minimumRating = filters.minimumRating === "" || filters.minimumRating == null
    ? null : Number(filters.minimumRating);

  return collection.filter((job) => {
    const company = maps.companies.get(job.companyId);
    const rating = columnValue(job, maps, "rating");
    if (job.status === "closed" && !filters.showClosed && filters.status !== "closed") return false;
    if (filters.company && job.companyId !== filters.company) return false;
    if (filters.source) {
      const provenance = Array.isArray(job.sourceProvenance) ? job.sourceProvenance : [];
      const matchesSource = (source, boardId) => source === filters.source || `${source}:${boardId}` === filters.source;
      if (!matchesSource(job.source, job.boardId)
          && !provenance.some((item) => matchesSource(item.source, item.boardId))) return false;
    }
    if (filters.workplace && !(workplaceScopes(job).length
      ? workplaceScopes(job).some(scope => scope.workplace === filters.workplace)
      : job.workplace === filters.workplace)) return false;
    if (filters.engagement) {
      const types = engagementTypes(job);
      const hours = String(job.employmentType ?? "").toLowerCase().replace(/[\s_-]+/g, "");
      if (["full-time", "part-time"].includes(filters.engagement)) {
        if (hours !== filters.engagement.replace("-", "")) return false;
      } else if (filters.engagement === "unknown" ? types.length > 0 : !types.includes(filters.engagement)) return false;
    }
    const geography = scopedEuStatus(job, filters.workplace) ?? job.geographyDecision;
    const hungaryMatch = geographicFilterStatus(job, filters.geography, filters.workplace);
    if (hungaryMatch === false) return false;
    if (hungaryMatch === null && filters.geography && geography !== filters.geography
        && !(filters.geography === "match" && filters.includeUncertain && geography === "uncertain")) return false;
    if (filters.hiringCountry) {
      if (!HIRING_COUNTRIES.includes(filters.hiringCountry)) return false;
      const country = hiringCountryStatus(job, filters.hiringCountry, filters.workplace);
      if (!["listed", "regional"].includes(country) && !(filters.includeCountryUnknown && ["unknown", "conflict"].includes(country))) return false;
    }
    if (filters.status && job.status !== filters.status) return false;
    if (filters.roleFit && job.roleFit !== filters.roleFit) return false;
    if (filters.rating === "known" && rating == null) return false;
    if (filters.rating === "unknown" && rating != null) return false;
    if (minimumRating != null && (!Number.isFinite(minimumRating) || rating == null || rating < minimumRating)) return false;
    const keywordAlias = explicitKeywordAliases.find(alias => alias.query.test(String(filters.keywords ?? "").trim()));
    if (keywordPatterns.length && !(keywordAlias
        ? keywordAlias.text.test(String(job.title ?? "") + "\n" + String(job.descriptionText ?? ""))
        : matchesKeywords(job, keywordPatterns))) return false;
    if (salaryQuery && !originalSalaryText(job.salaryOriginal).toLocaleLowerCase().includes(salaryQuery)) return false;
    if (query) {
      const searchable = [
        company?.name, job.title, job.descriptionText, job.locationOriginal,
        originalSalaryText(job.salaryOriginal), job.salaryCurrency, job.salaryPeriod, job.salaryBasis,
        job.employmentType, job.contractType,
        job.workplace, job.geographyDecision, job.status,
        job.roleFit, job.roleFitReason, ...(Array.isArray(job.roleFitEvidence) ? job.roleFitEvidence : []),
        sourceLabel(job.source), company?.ratingEvidence, company?.identityEvidence,
      ].filter((value) => typeof value === "string").join(" ").toLocaleLowerCase();
      if (!matchesSearchQuery(searchable, query)) return false;
    }
    return true;
  });
}

export function filterCollectedJobs(data, filters = {}) {
  return filterJobs(data, { showClosed: true, ...filters }, data?.collectedJobs);
}

function words(text) {
  return String(text ?? "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

export function discoveryJobs(data) {
  if (!validatePublicData(data)) return [];
  const index = snapshotIndexes.get(data);
  if (index?.discovery) return index.discovery;
  const jobs = data.collectedJobs.filter(job => ["active", "pending_absence"].includes(job.status));
  if (index) index.discovery = Object.freeze(jobs);
  return jobs;
}

// Retained for the optional legacy browser-only matcher; public discovery does
// not apply candidate geography/workplace assumptions.
export function careerEligibility(job) {
  if (workplaceScopes(job).length) {
    const status = scopedEuStatus(job, "remote");
    return status === "match" ? "eligible" : status === "excluded" ? "excluded" : "uncertain";
  }
  if (job.geographyDecision === "excluded" || ["onsite", "hybrid"].includes(job.workplace)) return "excluded";
  return job.geographyDecision === "match" ? "eligible" : "uncertain";
}

// Field coverage is reported separately from the minimum requirements for display.
function present(value) {
  return typeof value === "string" && value.trim() !== "" && !/^(?:unknown|not specified|not available|n\/a|unspecified|not disclosed|-)$/i.test(value.trim());
}
export function missingCrucialFields(job, company) {
  const missing = [];
  if (!present(job.title)) missing.push("title");
  if (!present(company?.name)) missing.push("company");
  // Public text can be a factual summary or a full description. The public
  // schema does not establish source completeness.
  const hasPublicText = job.__lazyDescription ? job.__hasDescription === true
    : typeof job.descriptionText === "string" && job.descriptionText.trim() !== "";
  if (!hasPublicText) missing.push("description");
  if (!present(job.locationOriginal)) missing.push("location");
  if (!["remote", "hybrid", "onsite"].includes(job.workplace)) missing.push("workplace");
  if (!/^https:\/\//i.test(job.applyUrl ?? "") || !safeApplicationUrl(job.applyUrl)) missing.push("application");
  return missing;
}
function displayableJob(job, company) {
  return present(job.title) && present(company?.name) && /^https:\/\//i.test(job.applyUrl ?? "") && Boolean(safeApplicationUrl(job.applyUrl));
}
export function completeJobs(data, collection = data?.collectedJobs) {
  if (!validatePublicData(data) || !Array.isArray(collection)) return [];
  const companies = mapsFor(data).companies;
  const index = snapshotIndexes.get(data);
  const cacheable = index && [data.jobs, data.collectedJobs, index.discovery].includes(collection);
  if (cacheable && index.complete.has(collection)) return index.complete.get(collection);
  if (index && collection === index.discovery) {
    const ready = Object.freeze(completeJobs(data).filter(job => ["active", "pending_absence"].includes(job.status)));
    index.complete.set(collection, ready);
    return ready;
  }
  const ready = collection.filter(job => displayableJob(job, companies.get(job.companyId)));
  if (cacheable) index.complete.set(collection, Object.freeze(ready));
  return ready;
}
export function completenessCounts(data) {
  const result = new Map();
  if (!validatePublicData(data)) return result;
  const companies = mapsFor(data).companies;
  const empty = () => ({open:0, ready:0, description:0, title:0, company:0, location:0, workplace:0, application:0, salaryMissing:0, salaryUnparsed:0, employment:0, contract:0, published:0, geography:0});
  result.set("All sources", empty());
  for (const job of data.collectedJobs) {
    if (!["active","pending_absence"].includes(job.status)) continue;
    if (!result.has(job.source)) result.set(job.source, empty());
    const missing = missingCrucialFields(job, companies.get(job.companyId));
    for (const counts of [result.get("All sources"), result.get(job.source)]) {
      counts.open++;
      if (displayableJob(job, companies.get(job.companyId))) counts.ready++;
      for (const key of missing) counts[key]++;
      if (!present(job.salaryOriginal)) counts.salaryMissing++;
      else if (job.salaryDisclosureStatus === "disclosed_unparsed" || job.salaryMin == null && job.salaryMax == null || !present(job.salaryCurrency) || !present(job.salaryPeriod)) counts.salaryUnparsed++;
      if (!present(job.employmentType)) counts.employment++;
      if (!present(job.contractType)) counts.contract++;
      if (!job.publishedAt || !Number.isFinite(Date.parse(job.publishedAt))) counts.published++;
      if (!["match","excluded"].includes(job.geographyDecision)) counts.geography++;
    }
  }
  return result;
}

export function coverageCounts(data) {
  const buckets = new Map([["All sources", [0, 0, 0, 0, 0]]]);
  for (const job of data.collectedJobs) {
    const source = job.source;
    if (!buckets.has(source)) buckets.set(source, [0, 0, 0, 0, 0]);
    const stages = [true, ["active", "pending_absence"].includes(job.status),
      Boolean(job.__lazyDescription ? job.__hasDescription : job.descriptionText?.trim()), Boolean(job.salaryOriginal?.trim()), Boolean(job.locationOriginal?.trim())];
    for (const bucket of [buckets.get("All sources"), buckets.get(source)]) {
      for (let i = 0; i < stages.length; i++) if (stages[i]) bucket[i]++;
    }
  }
  return buckets;
}


export async function matchFingerprint(job) {
  const fields = [job.id, job.title, job.descriptionText];
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(fields)));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function scoresForJobs(document, jobs, profileFingerprint = null, hydrateJob = async job => job) {
  if (document?.schemaVersion !== 1 || !Array.isArray(document.scores)) {
    throw new Error("Invalid private score file.");
  }
  if ((document.profileFingerprint ?? null) !== profileFingerprint) {
    throw new Error("These scores belong to a different profile version. Export your current qualifications and rescore.");
  }
  const scores = new Map();
  for (const entry of document.scores) {
    if (typeof entry?.id !== "string" || !/^[a-f0-9]{64}$/.test(entry.fingerprint)
        || !Number.isInteger(entry.score) || entry.score < 0 || entry.score > 100 || scores.has(entry.id)) {
      throw new Error("Invalid private score entry.");
    }
    scores.set(entry.id, entry);
  }
  const candidates = jobs.filter(job => scores.has(job.id));
  const verified = new Map();
  for (let offset = 0; offset < candidates.length; offset += 8) {
    await Promise.all(candidates.slice(offset, offset + 8).map(async job => {
      const item = scores.get(job.id);
      if (item.fingerprint === await matchFingerprint(await hydrateJob(job))) verified.set(job.id, item.score);
    }));
  }
  return verified;
}

function matchesKeywords(job, patterns) {
  const title = String(job.title ?? "");
  const description = String(job.descriptionText ?? "");
  return patterns.every(pattern => pattern.test(title) || pattern.test(description));
}

// Prefer explicit title matches while retaining description-only discoveries.
export function searchTitleRank(job, query) {
  const terms = words(query);
  if (!terms.length) return 0;
  const title = words(job.title);
  const exact = title.join(" ").includes(terms.join(" "));
  const hits = terms.filter(term => title.some(word => word === term || word === `${term}s`)).length;
  return (exact ? 10000 : 0) + hits * 100;
}

const CURRENCIES = { "€": "EUR", "£": "GBP", "$": "$", "US$": "USD", "CA$": "CAD", "C$": "CAD", "A$": "AUD" };
const SALARY_AMOUNT = /^(?:((?:US|CA|C|A)?\$|€|£|[A-Z]{3})\s*)?(\d{1,3}(?:[., \u00a0\u202f]\d{3})+|\d+(?:[.,]\d+)?)\s*([kKmM])?(?:\s*([A-Z]{3}|€|£|\$)\b|\s*([€£$]))?(?=$|[\s–—+/-])/u;

function salaryRank(text) {
  if (typeof text !== "string") return null;
  if (isUnknown(text)) return null;
  const base = text.split("•", 1)[0].trim();
  const amount = base.replace(/^(?:from|starting at)\s+/i, "").match(SALARY_AMOUNT);
  const currency = amount && (amount[1] || amount[4] || amount[5]);
  if (!amount || !currency) return { group: "1", amount: 0 };
  const digits = amount[2];
  const grouped = /^\d{1,3}(?:[., \u00a0\u202f]\d{3})+$/.test(digits);
  const numeric = Number(grouped ? digits.replace(/[^0-9]/g, "") : digits.replace(",", "."));
  if (!Number.isFinite(numeric)) return { group: "1", amount: 0 };
  const period = /(?:\/\s*|per\s+)(hour|hr|day|week|month)\b/i.exec(base)?.[1].toLowerCase();
  const code = CURRENCIES[currency] ?? currency;
  const group = `0:${code === "EUR" ? "" : code}:${period === "hr" ? "hour" : period ?? "annual"}`;
  return { group, currency: code, period: period === "hr" ? "hour" : period ?? "annual", amount: numeric * ({ k: 1_000, m: 1_000_000 }[amount[3]?.toLowerCase()] ?? 1) };
}

function salarySortValue(job, currency, rates) {
  const converted = convertedSalaryRange(job, currency, rates);
  if (converted) return { ...converted, group: `0:${({ year: "0", month: "1", week: "2", day: "3", hour: "4" })[converted.period]}` };
  const legacy = salaryRank(job.salaryOriginal);
  return legacy ? { ...legacy, group: legacy.group } : null;
}

export function annualEurLowerBound(salary) {
  const parsed = salaryRank(salary);
  const annual = /(?:\bper\s+year\b|\/\s*(?:year|yr)\b|\bannual(?:ly)?\b|\byearly\b|\bp\.a\.)/i.test(salary ?? "");
  return parsed?.currency === "EUR" && parsed.period === "annual" && annual ? parsed.amount : null;
}

const EUROPE_COUNTRIES = "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE GB IS LI NO CH".split(" ");
// ISO 3166-1 alpha-2 codes for the independent hiring-country selector.
const HIRING_COUNTRIES = ("AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ "
  + "CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR "
  + "GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP "
  + "KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ "
  + "NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW").split(" ");
const countryNames = new Intl.DisplayNames(["en"], { type: "region" });
const EU_COUNTRY_CODES = new Set("AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE".split(" "));
const countryExclusions = new Map();

// Each scope is a distinct way to perform this role. Never combine a country
// from one scope with the work arrangement from another.
export function validWorkplaceEligibility(scopes) {
  const unique = values => Array.isArray(values) && values.length <= 300 && new Set(values).size === values.length;
  return Array.isArray(scopes) && scopes.length > 0 && scopes.length <= 16 && scopes.every(scope =>
    scope && typeof scope === "object" && !Array.isArray(scope)
    && Object.keys(scope).sort().join(",") === "countries,excludedCountries,regions,workplace"
    && ["remote", "hybrid", "onsite", "unknown"].includes(scope.workplace)
    && unique(scope.countries) && scope.countries.every(code => HIRING_COUNTRIES.includes(code))
    && unique(scope.excludedCountries) && scope.excludedCountries.every(code => HIRING_COUNTRIES.includes(code))
    && unique(scope.regions) && scope.regions.every(region => ["EU", "Europe", "worldwide"].includes(region))
    && !scope.countries.some(code => scope.excludedCountries.includes(code)));
}

export function workplaceScopes(job) {
  return validWorkplaceEligibility(job?.workplaceEligibility) ? job.workplaceEligibility : [];
}

function scopeCountryStatus(scope, country) {
  if (scope.excludedCountries.includes(country)) return "excluded";
  if (scope.countries.includes(country)) return "listed";
  if (scope.regions.includes("worldwide")
      || (scope.regions.includes("EU") && EU_COUNTRY_CODES.has(country))
      || (scope.regions.includes("Europe") && EUROPE_COUNTRIES.includes(country))) return "regional";
  return "unknown";
}

// Recognize only a complete source location made up of country names. A
// narrower native location can conflict with a broader description scope.
let locationCountryNames;
function sourceLocationCountries(job) {
  const location = String(job.locationOriginal ?? "").trim();
  if (!location) return [];
  locationCountryNames ??= new Map([
    ...HIRING_COUNTRIES.map(code => [countryNames.of(code).toLowerCase(), code]),
    ["uk", "GB"], ["u.k.", "GB"], ["us", "US"], ["usa", "US"],
    ["czech republic", "CZ"], ["budapest", "HU"],
  ]);
  const parts = location.toLowerCase().replace(/\b(?:fully\s+)?remote\b/g, "")
    .split(/[,;|/]/).map(part => part.replace(/^[\s()–—-]+|[\s()–—-]+$/g, "")).filter(Boolean);
  const codes = parts.map(part => locationCountryNames.get(part));
  return codes.length && codes.every(Boolean) ? [...new Set(codes)] : [];
}

export function hiringCountryLabel(status) {
  return ({ listed: "country listed", regional: "regional scope · verify country",
    conflict: "conflicting location · verify country", excluded: "excluded" })[status] ?? "hiring unconfirmed";
}

function selectedScopes(scopes, workplace) {
  const selected = Array.isArray(workplace) ? workplace : workplace ? [workplace] : [];
  return selected.length ? scopes.filter(scope => selected.includes(scope.workplace)) : scopes;
}

export function scopedEuStatus(job, workplace = "") {
  const all = workplaceScopes(job);
  if (!all.length) return null;
  const scopes = selectedScopes(all, workplace);
  if (!scopes.length) return "uncertain";
  const results = [...EU_COUNTRY_CODES].flatMap(country => scopes.map(scope => scopeCountryStatus(scope, country)));
  if (results.some(status => ["listed", "regional"].includes(status))) return "match";
  return results.every(status => status === "excluded") ? "excluded" : "uncertain";
}

export function profileCountries() {
  return EUROPE_COUNTRIES.map(code => [code, countryNames.of(code)]).sort((a, b) => a[1].localeCompare(b[1]));
}

export function hiringCountryOptions() {
  return HIRING_COUNTRIES.map(code => [code, countryNames.of(code)]).sort((a, b) => a[1].localeCompare(b[1]));
}

export function publishedHiringCountries(job) {
  if (job.source !== "euro_remote"
      || !["source_hiring_countries", "source_hiring_countries_mixed"].includes(job.geographyReason)
      || typeof job.geographyEvidence !== "string"
      || !/^[A-Z]{2}(?:, [A-Z]{2})*$/.test(job.geographyEvidence)) return [];
  return job.geographyEvidence.split(", ");
}

// A location or regional match alone cannot establish hiring authorization.
export function hiringCountryStatus(job, country, workplace = "") {
  if (!HIRING_COUNTRIES.includes(country)) return "unknown";
  const checkLocation = status => {
    const countries = sourceLocationCountries(job);
    return ["listed", "regional"].includes(status) && countries.length && !countries.includes(country)
      ? "conflict" : status;
  };
  const all = workplaceScopes(job);
  if (all.length) {
    const scopes = selectedScopes(all, workplace);
    const results = scopes.map(scope => scopeCountryStatus(scope, country));
    if (results.includes("listed")) return checkLocation("listed");
    if (results.includes("regional")) return checkLocation("regional");
    return results.length && results.every(status => status === "excluded") ? "excluded" : "unknown";
  }
  if (publishedHiringCountries(job).includes(country)) return checkLocation("listed");
  const reason = String(job.geographyReason ?? "");
  const evidence = String(job.geographyEvidence ?? "");
  const conditional = /\b(?:unless|if|subject to|may|sometimes)\b/i.test(evidence);
  // Only interpret exclusions in the backend's explicit restriction evidence.
  // Conditional clauses remain unconfirmed.
  if ((reason.startsWith("restricted_") || reason === "mixed_or_unsupported_restriction")
      && !conditional) {
    let exclusion = countryExclusions.get(country);
    if (!exclusion) {
      const name = countryNames.of(country).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      exclusion = new RegExp(`\\b(?:except(?:ing)?|excluding|not (?:available|eligible|hiring|open) in|cannot (?:hire|employ) in)\\s+${name}\\b`, "i");
      countryExclusions.set(country, exclusion);
    }
    if (exclusion.test(evidence)) return "excluded";
  }
  if (EU_COUNTRY_CODES.has(country) && reason === "restricted_outside_eu" && evidence.trim() && !conditional) return "excluded";
  return "unknown";
}

export function evaluateProfilePreferences(job, preferences) {
  const criteria = [];
  const scopes = workplaceScopes(job);
  const arrangement = job.workplace ?? "unknown";
  const requestedWorkplace = preferences.arrangement === "remote" ? "remote"
    : preferences.arrangement === "remote-hybrid" ? ["remote", "hybrid"] : "";
  const location = String(job.location ?? "").toLowerCase().replace(/\bremote\b/g, "").replace(/^[\s,–—-]+|[\s,–—-]+$/g, "");
  const country = preferences.country;
  if (country) {
    const name = countryNames.of(country);
    const listed = EUROPE_COUNTRIES.find(code => countryNames.of(code).toLowerCase() === location);
    const hiringCountries = Array.isArray(job.hiringCountries) ? job.hiringCountries : [];
    const explicitlyListed = hiringCountries.some(value => String(value).toUpperCase() === country
      || String(value).toLowerCase() === name.toLowerCase());
    const scoped = scopes.length ? hiringCountryStatus(job, country, requestedWorkplace) : null;
    const status = scoped ? ({ listed: "met", regional: "uncertain", conflict: "uncertain", excluded: "excluded", unknown: "uncertain" })[scoped]
      : job.geographyDecision === "excluded" ? "excluded" : explicitlyListed ? "met" : "uncertain";
    criteria.push({ status, label: status === "met" ? `${name} listed`
      : listed ? `${countryNames.of(listed)} location listed · hiring unconfirmed`
      : status === "excluded" ? "Outside target geography" : `Hiring in ${name} needs checking` });
  } else {
    const geography = scopedEuStatus(job, requestedWorkplace) ?? job.geographyDecision ?? "uncertain";
    criteria.push({ status: geography === "match" ? "met" : geography,
      label: geography === "match" ? "Europe eligible" : geography === "excluded" ? "Outside target geography" : "Europe eligibility to verify" });
  }
  if (preferences.arrangement !== "any") {
    const met = scopes.length
      ? scopes.some(scope => scope.workplace === "remote" || (preferences.arrangement === "remote-hybrid" && scope.workplace === "hybrid"))
      : arrangement === "remote" || (preferences.arrangement === "remote-hybrid" && arrangement === "hybrid");
    criteria.push({ status: met ? "met" : scopes.length || arrangement === "unknown" ? "uncertain" : "excluded",
      label: scopes.length ? (met ? "Preferred work arrangement listed" : "Work arrangement to verify")
        : arrangement === "unknown" ? "Work arrangement to verify" : `${arrangement[0].toUpperCase()}${arrangement.slice(1)} listed` });
  }
  if (preferences.minimumPay) {
    const amount = annualEurLowerBound(job.salary);
    criteria.push({ status: amount === null ? "uncertain" : amount >= preferences.minimumPay ? "met" : "excluded",
      label: amount === null ? "Comparable annual EUR pay to verify" : amount >= preferences.minimumPay
        ? "Listed minimum meets pay target" : "Listed minimum below pay target" });
  }
  const status = criteria.some(item => item.status === "excluded") ? "excluded"
    : criteria.some(item => item.status === "uncertain") ? "uncertain" : "eligible";
  return { status, criteria };
}

export function isDisplayableCandidateMatch(match) {
  const assessment = match.assessment && typeof match.assessment === "object" ? match.assessment : match;
  const mandatory = assessment.mandatory_assessment ?? assessment.mandatoryAssessment;
  return match.eligibility !== "excluded" && match.preference?.status !== "excluded"
    && mandatory !== "unsatisfied"
    && !Object.values(assessment.constraints ?? {}).some(value => value?.status === "unsatisfied");
}

export function compareCandidateMatches(left, right) {
  const key = match => {
    const assessment = match.assessment && typeof match.assessment === "object" ? match.assessment : match;
    const freshness = match.assessmentFreshness ?? (match.assessmentStatus === "complete" || match.status === "complete" ? "current" : "not_assessed");
    const freshnessOrder = ({ current: 0, stale: 1, not_assessed: 2 })[freshness] ?? 2;
    const mandatory = assessment.mandatory_assessment ?? assessment.mandatoryAssessment ?? "unknown";
    const mandatoryOrder = ({ satisfied: 0, unknown: 1, unsatisfied: 2 })[mandatory] ?? 1;
    const qualification = assessment.qualification_score ?? assessment.qualificationScore;
    const retrieval = match.retrieval_score ?? match.retrievalScore;
    const preference = assessment.preference_score ?? assessment.preferenceScore;
    const constraints = assessment.constraints && typeof assessment.constraints === "object" ? assessment.constraints : {};
    let statuses = Object.values(constraints).filter(value => value && typeof value === "object").map(value => value.status ?? "unknown");
    if (!statuses.length && match.preference?.criteria) {
      statuses = match.preference.criteria.map(value => ({ met: "satisfied", uncertain: "unknown", excluded: "unsatisfied" })[value.status] ?? "unknown");
    }
    if (!statuses.length && match.eligibility) {
      statuses = [({ eligible: "satisfied", uncertain: "unknown", excluded: "unsatisfied" })[match.eligibility] ?? "unknown"];
    }
    return [freshnessOrder, mandatoryOrder,
      statuses.filter(value => value === "unsatisfied").length,
      statuses.filter(value => value === "unknown").length,
      freshnessOrder === 0 && Number.isFinite(qualification) ? -qualification
        : freshnessOrder === 2 && Number.isFinite(retrieval) ? -retrieval : 1,
      freshnessOrder === 0 && Number.isFinite(preference) ? -preference : 1,
      String(match.id ?? match.job_id ?? "").toLowerCase()];
  };
  const a = key(left), b = key(right);
  for (let index = 0; index < a.length; index++) {
    if (a[index] < b[index]) return -1;
    if (a[index] > b[index]) return 1;
  }
  return 0;
}

function isUnknown(value) {
  return value == null || (typeof value === "string" && value.trim() === "");
}

const titleCompare = new Intl.Collator(undefined, { sensitivity: "base" });
const valueCompare = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export function sortJobs(data, jobs, sortKey = "title", direction = "asc", salaryOptions = {}) {
  if (!validatePublicData(data)) return [];
  const maps = mapsFor(data);
  const multiplier = direction === "desc" ? -1 : 1;
  const ranks = sortKey === "salary" ? new Map(jobs.map((job) => [job, salarySortValue(job, salaryOptions.currency ?? "EUR", salaryOptions.rates ?? {})])) : null;
  const relevance = sortKey === "relevance" ? new Map(jobs.map(job => [job,
    salaryOptions.query ? searchTitleRank(job, salaryOptions.query) : discoveryPriority(job)])) : null;
  const values = !ranks && !relevance ? new Map(jobs.map(job => [job, columnValue(job, maps, sortKey)])) : null;
  return [...jobs].sort((left, right) => {
    if (sortKey === "relevance") {
      return (relevance.get(left) - relevance.get(right)) * multiplier
        || titleCompare.compare(left.title, right.title)
        || String(left.id).localeCompare(String(right.id));
    }
    if (ranks) {
      const first = ranks.get(left);
      const second = ranks.get(right);
      if (Boolean(first) !== Boolean(second)) return first ? -1 : 1;
      if (first && second) {
        const comparison = first.group.localeCompare(second.group)
          || ((first.min ?? first.amount ?? first.max ?? 0) - (second.min ?? second.amount ?? second.max ?? 0)) * multiplier
          || ((first.max ?? first.amount ?? 0) - (second.max ?? second.amount ?? 0)) * multiplier;
        if (comparison) return comparison;
      }
    }
    const leftValue = values?.get(left);
    const rightValue = values?.get(right);
    const leftUnknown = isUnknown(leftValue);
    const rightUnknown = isUnknown(rightValue);
    if (leftUnknown !== rightUnknown) return leftUnknown ? 1 : -1;
    if (!ranks && !leftUnknown) {
      const comparison = typeof leftValue === "number" && typeof rightValue === "number"
        ? leftValue - rightValue
        : valueCompare.compare(String(leftValue), String(rightValue));
      if (comparison !== 0) return comparison * multiplier;
    }
    return titleCompare.compare(left.title, right.title)
      || String(left.id).localeCompare(String(right.id));
  });
}

// Backwards-compatible helper for simple consumers/tests.
export function filterAndSortJobs(data, query = "", showClosed = false, sortBy = "rating") {
  const direction = sortBy === "rating" ? "desc" : "asc";
  return sortJobs(data, filterJobs(data, { query, showClosed }), sortBy, direction);
}

function appendText(parent, tagName, text, className) {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  element.textContent = String(text ?? "");
  parent.append(element);
  return element;
}

function appendSafeLink(parent, value, label, className) {
  const href = safeApplicationUrl(value);
  if (!href) return null;
  const link = document.createElement("a");
  if (className) link.className = className;
  link.href = href;
  link.rel = "noopener noreferrer";
  link.target = "_blank";
  link.textContent = label;
  parent.append(link);
  return link;
}

function renderGlassdoorRating(parent, company, rating) {
  const profileUrl = safeApplicationUrl(company?.glassdoorProfileUrl);
  const link = document.createElement(profileUrl ? "a" : "span");
  link.className = profileUrl ? "glassdoor-rating-link" : "glassdoor-rating-text";
  if (profileUrl) {
    link.href = profileUrl;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.setAttribute("aria-label", `Verify ${company.name} on Glassdoor: ${rating.toFixed(1)} out of 5${Number.isInteger(company.reviewCount) ? `, ${company.reviewCount.toLocaleString()} reviews` : ""}`);
  }
  appendText(link, "span", `${rating.toFixed(1)} / 5`, "glassdoor-rating-score");
  if (Number.isInteger(company?.reviewCount)) {
    appendText(link, "span", `(${company.reviewCount.toLocaleString()} reviews)`, "glassdoor-review-count");
  }
  parent.append(link);
}

function formatDate(value) {
  if (typeof value !== "string") return "Not recorded";
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? "Not recorded" : date.toLocaleString();
}

export function sourceLabel(source) {
  return ({greenhouse:"Greenhouse",lever:"Lever",ashby:"Ashby",smartrecruiters:"SmartRecruiters",career_page:"Employer career page",recruitee:"Recruitee",teamtailor:"Teamtailor",personio:"Personio",workable:"Workable",workday:"Workday",cloudjobs:"CloudJobs (CC BY 4.0)",jobicy:"Jobicy",remoteok:"Remote OK",arbeitnow:"Arbeitnow",euro_remote:"Euro Remote Talent",remote_rocketship:"Remote Rocketship",nofluffjobs:"No Fluff Jobs",wellfound:"Wellfound","All sources":"All sources"})[source] ?? "Other source";
}
export function sourceProviders(data) {
  const providers=new Set(data.sources.map(row=>row.ats));
  for(const job of data.collectedJobs) {
    providers.add(job.source);
    for(const item of Array.isArray(job.sourceProvenance)?job.sourceProvenance:[]) providers.add(item.source);
  }
  return [...providers].filter(value=>typeof value==="string"&&value).sort((a,b)=>sourceLabel(a).localeCompare(sourceLabel(b)));
}
export function inventoryPlatformChecks(sources) {
  const groups=new Map();
  for(const source of sources) {
    if(!groups.has(source.ats)) groups.set(source.ats,[]);
    groups.get(source.ats).push(source);
  }
  return [...groups].map(([id,rows])=>{
    const complete=rows.filter(row=>row.complete&&row.lastSuccessfulAt).length;
    const observed=rows.filter(row=>row.lastSuccessfulAt).length;
    const status=complete===rows.length?"Complete":observed||rows.some(row=>row.latestAttemptAt)?"Partial":"Unknown";
    const times=rows.map(row=>row.lastSuccessfulAt).filter(value=>typeof value==="string"&&Number.isFinite(Date.parse(value)));
    const oldest=times.length===rows.length?times.sort((a,b)=>Date.parse(a)-Date.parse(b))[0]:null;
    return {id,label:sourceLabel(id),status,reason:complete+"/"+rows.length+" endpoints with complete observations"+(oldest?" · oldest complete success "+formatDate(oldest):"")};
  }).sort((a,b)=>a.label.localeCompare(b.label));
}

function formatColumn(job, maps, key, salaryOptions = {}) {
  const company = maps.companies.get(job.companyId);
  const value = columnValue(job, maps, key);
  switch (key) {
    case "workplace": return workplaceScopes(job).length
      ? [...new Set(workplaceScopes(job).map(scope => WORKPLACE_LABELS[scope.workplace]))].join(" / ")
      : WORKPLACE_LABELS[job.workplace] ?? WORKPLACE_LABELS.unknown;
    case "source": return sourceLabel(job.source);
    case "geography": return GEOGRAPHY_LABELS[scopedEuStatus(job) ?? job.geographyDecision] ?? "Uncertain";
    case "salary": return formatConvertedSalary(job, salaryOptions.currency, salaryOptions.rates);
    case "rating": {
      if (value == null) return "Not rated";
      return `${value.toFixed(1)} / 5`;
    }
    case "status": return ({ active: "Active", pending_absence: "Pending", closed: "Closed" })[job.status] ?? "Unknown";
    case "roleFit": return ({ strong: "Strong match", adjacent: "Product-adjacent", not_relevant: "Not a match", not_screened: "Not screened" })[job.roleFit] ?? "Not screened";
    case "sourceFreshness": {
      const source = maps.sources.get(`${job.source}:${job.boardId}`);
      return source?.lastSuccessfulAt ? formatDate(source.lastSuccessfulAt) : "Unknown";
    }
    default: return String(value || (key === "location" ? "Not specified" : "?"));
  }
}

export function formatConvertedSalary(job, currency = "EUR", rates = {}) {
  const range = convertedSalaryRange(job, currency, rates);
  if (!range) return originalSalaryText(job.salaryOriginal);
  const number = new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 0 });
  const low = range.min == null ? "—" : number.format(range.min);
  const high = range.max == null ? "—" : number.format(range.max);
  const span = range.min != null && range.max != null && range.min === range.max ? low : `${low} – ${high}`;
  const rawBasis = String(range.basis ?? "").toLowerCase();
  const basis = ["gross", "net", "b2b", "uop"].includes(rawBasis) ? ` · ${rawBasis}` : "";
  return `${span} / ${range.period}${range.estimated ? " (est.)" : ""}${basis}`;
}

function renderSourceChecks(sources) {
  const list=document.querySelector("#source-list");
  if(!list) return;
  list.replaceChildren(...inventoryPlatformChecks(sources).map(source=>{
    const item=document.createElement("li");
    const label=appendText(item,"span",source.label+": "+source.status,"health-state health-"+({Complete:"healthy",Partial:"degraded",Unknown:"unknown"})[source.status]);
    label.title=source.reason;
    label.tabIndex=0;
    label.dataset.tooltip=source.reason;
    label.setAttribute("aria-label",label.textContent+". "+source.reason);
    return item;
  }));
}

function addDetailField(parent, label, value) {
  const item = document.createElement("div");
  item.className = "detail-field";
  appendText(item, "dt", label);
  appendText(item, "dd", value || "Not provided");
  parent.append(item);
}

let detailTabSequence = 0;

// Status means completed assessment against the active identity, revision and posting.
export function fitState(personal, job, fingerprint) {
  const match=personal?.matches?.get(job.id);
  if (personal?.profileAvailable && match?.assessmentFreshness==="stale") return "stale";
  if (!personal?.loaded || personal.loading) return "checking";
  if (!personal.profileAvailable) return "no_profile";
  if (!match) return "unassessed";
  if (match.assessmentStatus==="failed") return "failed";
  if (match.assessmentFreshness==="stale") return "stale";
  if (match.assessmentStatus!=="complete") return ["pending","running","deferred","not_assessable"].includes(match.processingState)?match.processingState:"unassessed";
  if(match.postingContentHash && job.contentHash && match.postingContentHash!==job.contentHash)return "stale";
  return personal.profileId && match.profileId===personal.profileId
    && Number.isInteger(personal.profileVersion) && match.profileVersion===personal.profileVersion
    && fingerprint && match.jobFingerprint===fingerprint
    && match.assessmentFreshness==="current" ? "current" : "stale";
}
const FIT_LABELS={checking:"Checking",no_profile:"Profile unavailable",unassessed:"Not assessed",failed:"Assessment failed",stale:"Potentially outdated",current:"Current assessment",pending:"Queued for matching",running:"Assessment running",deferred:"Deferred by retrieval policy",not_assessable:"Job description unavailable"};

// Keep private scores in the authenticated session and make every state visible.
export function fitPresentation(personal, job, fingerprint) {
  const state = fitState(personal, job, fingerprint);
  const match = personal?.matches?.get(job.id);
  if (personal?.loaded && !personal.loading && personal.profileAvailable && personal.source === "browser"
      && personal.listingFreshness === "current" && match?.listingFreshness === "current"
      && (job.__lazyDescription ? job.__hasDescription : typeof job.descriptionText === "string" && job.descriptionText.trim())
      && Number.isFinite(match.retrievalScore) && match.retrievalScore >= 0 && match.retrievalScore <= 1) {
    const score = Math.round(match.retrievalScore * 100);
    return { state: "preliminary", label: `~${score}/100`,
      description: `Preliminary browser-local relevance · ${score}/100 · keyword and role signals` };
  }
  const score = match?.qualificationScore ?? match?.score ?? match?.assessment?.qualification_score;
  const labels = { checking: "Checking", no_profile: "Fit unavailable", unassessed: "Not assessed",
    failed: "Failed", stale: "Outdated", current: "Current", pending: "Queued", running: "Running",
    deferred: "Deferred", not_assessable: "No description" };
  const validScore = Number.isInteger(score) && score >= 0 && score <= 100;
  const label = state === "current" && validScore ? `${score}/100` : labels[state] ?? "Not assessed";
  const description = (FIT_LABELS[state] ?? label)
    + (state === "current" && validScore ? ` · ${score}/100 qualification fit` : "");
  return { state, label, description };
}

function renderPersonalFit(job, personal) {
  const section = document.createElement("section");
  section.className = "personal-fit-panel";
  appendText(section, "h3", "Your fit for this role");
  const match = personal?.matches?.get(job.id) ?? null;
  const profileVersion = personal?.profileVersion ?? null;
  const assessmentVersion = match?.profileVersion ?? null;
  const state = fitState(personal, job, personal?.jobFingerprints?.get(job.id));
  const isStale = state === "stale";
  if (!personal?.loaded || personal.loading) {
    appendText(section, "p", "Checking for your saved private profile and match assessment…", "profile-note");
  } else if (!personal.profileAvailable) {
    appendText(section, "p", "Save a CV or career text under Career profile to calculate Fit privately in this browser.", "profile-note");
  } else if (personal.source === "browser" && (!match || match.assessmentStatus !== "complete")) {
    const broad = Number.isFinite(match?.retrievalScore) ? ` Broad role relevance: ${Math.round(match.retrievalScore * 100)}%.` : "";
    appendText(section, "p", `Fit is calculated in your browser from ${"your saved profile"} and the posting.${broad} The estimate uses recognized skill and role signals.`, "profile-note");
  } else if (isStale) {
    appendText(section, "p", "⚠ Likely outdated: your CV or LinkedIn profile changed after this assessment. Reassess using the active profile.", "assessment-freshness assessment-stale");
  } else if (state === "current") {
    appendText(section, "p", `✓ Fit assessment up to date${assessmentVersion == null ? "" : ` · profile v${assessmentVersion}`}`, "assessment-freshness assessment-current");
  } else if (match?.assessmentStatus === "failed") {
    appendText(section, "p", `⚠ The last fit assessment failed.${match.assessmentError ? ` ${match.assessmentError}` : " Retry it when the private runner is available."}`, "assessment-freshness assessment-stale");
  } else {
    appendText(section, "p", FIT_LABELS[state] ?? "This role has not been assessed against your saved qualifications yet.", "profile-note");
  }

  const assessment = match?.assessment && typeof match.assessment === "object" ? match.assessment : match;
  if (state === "current") {
    appendText(section, "p", `${match.qualificationScore ?? match.score ?? assessment.qualification_score ?? "—"}/100 qualification fit · ${match.preferenceScore ?? assessment.preference_score ?? "—"}/100 preference fit · ${match.confidence ?? assessment.confidence ?? "unknown"} confidence`, "profile-score");
    appendText(section, "p", `Mandatory requirements: ${match.mandatoryAssessment ?? assessment.mandatory_assessment ?? "unknown"} · Responsibilities: ${match.responsibilityAlignment ?? assessment.responsibility_alignment ?? "unknown"} · Technical/domain: ${match.technicalDomainAlignment ?? assessment.technical_domain_alignment ?? "unknown"} · Leadership: ${match.leadershipAlignment ?? assessment.leadership_alignment ?? "unknown"}`, "profile-note");
    if (match.explanation ?? assessment.explanation) appendText(section, "p", match.explanation ?? assessment.explanation, "profile-note");
    const matched = match.matched ?? (assessment.matched_requirements ?? []).map(item => item.text);
    const gaps = match.gaps ?? (assessment.confirmed_gaps ?? []).map(item => item.text);
    const unknown = match.unknown ?? (assessment.unknown_qualifications ?? []).map(item => item.text);
    const transferable = match.transferableStrengths ?? assessment.transferable_strengths ?? [];
    if (matched.length) appendText(section, "p", `Supported: ${matched.join("; ")}`, "profile-note");
    if (gaps.length) appendText(section, "p", `Confirmed gaps: ${gaps.join("; ")}`, "profile-note");
    if (unknown.length) appendText(section, "p", `Unknown from available evidence: ${unknown.join("; ")}`, "profile-note");
    if (transferable.length) appendText(section, "p", `Transferable strengths: ${transferable.join("; ")}`, "profile-note");
  } else if (Number.isFinite(match?.retrievalScore)) {
    appendText(section, "p", `Broad retrieval relevance ${Math.round(match.retrievalScore * 100)} · detailed qualification assessment not run`, "profile-note");
  }
  const action = document.createElement("button");
  action.type = "button";
  action.className = "quiet-button reassess-fit";
  action.dataset.reassessJob = job.id;
  action.textContent = "↻ Reassess fit";
  action.disabled = !personal?.loaded || personal?.loading || !personal?.runnerAvailable || !personal?.profileAvailable || !personal?.profileId || !Number.isInteger(personal?.profileVersion) || !["active","pending_absence"].includes(job.status);
  action.title = personal?.runnerAvailable ? "Reassess this posting with the active private profile" : "Start the private Windows Career Radar runner to reassess a role";
  if (personal?.runnerAvailable) section.append(action);
  if (!personal?.runnerAvailable) appendText(section, "p", "Browser estimates update when your saved profile or listings change. Your profile stays in this browser.", "profile-note");
  return section;
}

function renderDetails(job, company, source, personal) {
  const content = document.createElement("div");
  content.className = "detail-content";
  const tabId = `job-details-${++detailTabSequence}`;
  const tabList = appendText(content, "div", "", "detail-tabs");
  tabList.setAttribute("role", "tablist");
  tabList.setAttribute("aria-label", `Details for ${job.title}`);
  const applicantButton = appendText(tabList, "button", "Applicant information", "detail-tab");
  applicantButton.type = "button";
  applicantButton.id = `${tabId}-applicant-tab`;
  applicantButton.setAttribute("role", "tab");
  applicantButton.setAttribute("aria-selected", "true");
  applicantButton.setAttribute("aria-controls", `${tabId}-applicant`);
  applicantButton.dataset.detailTab = "applicant";
  const reproducibilityButton = appendText(tabList, "button", "Discovery record", "detail-tab");
  reproducibilityButton.type = "button";
  reproducibilityButton.id = `${tabId}-source-tab`;
  reproducibilityButton.setAttribute("role", "tab");
  reproducibilityButton.setAttribute("aria-selected", "false");
  reproducibilityButton.setAttribute("aria-controls", `${tabId}-source`);
  reproducibilityButton.tabIndex = -1;
  reproducibilityButton.dataset.detailTab = "source";

  const applicant = appendText(content, "section", "", "detail-tab-panel");
  applicant.id = `${tabId}-applicant`;
  applicant.setAttribute("role", "tabpanel");
  applicant.setAttribute("aria-labelledby", applicantButton.id);
  applicant.tabIndex = 0;
  const grid = document.createElement("dl");
  grid.className = "detail-grid";
  addDetailField(grid, "Employment / contract type", [job.employmentType, job.contractType].filter(Boolean).join(" · ") || null);
  addDetailField(grid, "Location as listed", job.locationOriginal);
  addDetailField(grid, "Source workplace label", job.sourceWorkplaceType);
  addDetailField(grid, "Source remote flag", job.sourceIsRemote === null ? null : String(job.sourceIsRemote));
  addDetailField(grid, "Interpreted work style", workplaceScopes(job).length
    ? [...new Set(workplaceScopes(job).map(scope => WORKPLACE_LABELS[scope.workplace]))].join(" / ")
    : WORKPLACE_LABELS[job.workplace] ?? "Unspecified");
  for (const scope of workplaceScopes(job)) {
    const markets = [...scope.countries.map(code => countryNames.of(code)), ...scope.regions];
    const excluded = scope.excludedCountries.map(code => countryNames.of(code));
    addDetailField(grid, `${WORKPLACE_LABELS[scope.workplace]} hiring scope`,
      markets.join(", ") + (excluded.length ? ` · Excludes ${excluded.join(", ")}` : ""));
  }
  addDetailField(grid, "Workplace evidence", job.workplaceEvidence);
  addDetailField(grid, "Hungary eligibility", eligibilityPresentation(job));
  addDetailField(grid, "EU eligibility", GEOGRAPHY_LABELS[scopedEuStatus(job) ?? job.geographyDecision] ?? "Uncertain");
  addDetailField(grid, "Eligibility evidence", job.geographyEvidence);
  addDetailField(grid, "Salary as published", originalSalaryText(job.salaryOriginal));
  const monthlyEstimate = convertedSalaryRange(job, String(job.salaryCurrency || salarySource(job).currency || "").toUpperCase());
  if (monthlyEstimate?.estimated) addDetailField(grid, "Monthly estimate (40 h/week, 5 days/week, 52 weeks/year)", formatConvertedSalary(job, monthlyEstimate.currency));
  const normalizedSalary = job.annualEurMin === null || job.annualEurMin === undefined
    ? null
    : `${new Intl.NumberFormat(undefined, { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(job.annualEurMin)}${job.annualEurMax && job.annualEurMax !== job.annualEurMin ? ` – ${new Intl.NumberFormat(undefined, { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(job.annualEurMax)}` : ""} / year`;
  addDetailField(grid, "Normalized annual EUR gross (only when source says gross)", normalizedSalary);
  addDetailField(grid, "Salary basis", job.salaryBasis ?? "unknown");
  addDetailField(grid, "Role category", ({ strong: "Strong match", adjacent: "Product-adjacent", not_relevant: "Not a match", not_screened: "Not screened" })[job.roleFit] ?? "Not screened");
  addDetailField(grid, "Role family", job.roleFamily?.replaceAll("_", " "));
  applicant.append(grid);
  const intelligence = intelligenceDetails(job);
  if (intelligence) {
    const section = appendText(applicant, "section", "", "detail-description");
    appendText(section, "h3", "Structured vacancy evidence");
    appendText(section, "p", "Secondary fields and skill qualifiers are experimental. Check the source evidence.");
    for (const { label, facts } of intelligence) {
      if (!facts.length) { appendText(section, "p", `${label} · Unknown`); continue; }
      for (const fact of facts) {
        appendText(section, "p", `${label} · ${fact.value} · ${fact.provenance} · confidence ${fact.confidence}`);
        appendText(section, "blockquote", `${fact.source}: ${fact.quote}`);
        if (fact.context && fact.context !== fact.quote) appendText(section, "blockquote", fact.context);
      }
    }
  }
  applicant.append(renderPersonalFit(job, personal));
  const description = document.createElement("section");
  description.className = "detail-description";
  const rocketship = job.source === "remote_rocketship";
  appendText(description, "h3", rocketship ? "Listing notes" : "Description");
      appendText(description, "p", job.descriptionText?.trim() || (job.__lazyDescription ? "Loading description…" : "Description not available from this source."), "description-text");
  applicant.append(description);

  if (job.source === "euro_remote") {
    const credit = document.createElement("p");
    credit.append("Jobs by ");
    appendSafeLink(credit, "https://euroremotetalent.com/remote-jobs", "Euro Remote Talent", "secondary-link");
    applicant.append(credit);
  }
  const links = document.createElement("div");
  links.className = "detail-links";
  appendSafeLink(links, job.applyUrl, rocketship ? "Open Remote Rocketship listing" : job.source === "cloudjobs" ? "Open CloudJobs listing" : "Open application", "primary-link");
  if (job.source === "cloudjobs") appendSafeLink(links, "https://cloudjobs.io/datasets/jobs", "CloudJobs dataset · CC BY 4.0", "secondary-link");
  if (!rocketship) appendSafeLink(links, job.jobUrl, job.source === "jobicy" ? "Jobicy source listing" : job.source === "remoteok" ? "Remote OK source listing" : job.source === "arbeitnow" ? "Arbeitnow source listing" : job.source === "euro_remote" ? "Euro Remote Talent source listing" : "Open source posting", "secondary-link");
  appendSafeLink(links, company?.website, "Company website", "secondary-link");
  appendSafeLink(links, company?.glassdoorProfileUrl, "Glassdoor profile", "secondary-link");
  applicant.append(links);

  if (company?.glassdoorRating != null) {
    const rating = document.createElement("section");
    rating.className = "rating-evidence";
    appendText(rating, "h3", `Glassdoor ${Number(company.glassdoorRating).toFixed(1)} / 5`);
    if (Number.isInteger(company.reviewCount)) appendText(rating, "p", `${company.reviewCount.toLocaleString()} reviews`);
    appendText(rating, "p", `Provenance: ${company.ratingSource || "Not recorded"}`);
    appendText(rating, "p", company.ratingEvidence || "Rating evidence not provided.");
    appendText(rating, "p", company.identityEvidence || "Company identity evidence not provided.");
    if (company.ratingObservedAt) appendText(rating, "p", `Observed ${formatDate(company.ratingObservedAt)} — ${company.ratingFreshness}`);
    if (company.manualOverrideNote) appendText(rating, "p", `Manual note: ${company.manualOverrideNote}`);
    if (Array.isArray(company.ratingSourceUrls)) {
      company.ratingSourceUrls.forEach((url, index) => appendSafeLink(rating, url, `Rating source ${index + 1}`, "secondary-link"));
    }
    applicant.append(rating);
  }

  const reproducibility = appendText(content, "section", "", "detail-tab-panel");
  reproducibility.id = `${tabId}-source`;
  reproducibility.setAttribute("role", "tabpanel");
  reproducibility.setAttribute("aria-labelledby", reproducibilityButton.id);
  reproducibility.tabIndex = 0;
  reproducibility.hidden = true;
  const record = document.createElement("dl");
  record.className = "detail-grid";
  // Internal inventory IDs are intentionally not displayed.
  addDetailField(record, "External source ID", job.sourceJobId);
  addDetailField(record, "Primary platform", sourceLabel(job.source));
  addDetailField(record, "Source job URL", safeApplicationUrl(job.jobUrl) || safeApplicationUrl(job.applyUrl));
  addDetailField(record, "Salary disclosure state", job.salaryDisclosureStatus?.replaceAll("_", " "));
  addDetailField(record, "First seen", job.firstSeenAt ? formatDate(job.firstSeenAt) : null);
  addDetailField(record, "Last seen", job.lastSeenAt ? formatDate(job.lastSeenAt) : null);
  const direct = job.directSourceVerification;
  addDetailField(record, "Direct source availability", direct ? directAvailabilityLabel(direct.status) : "Not checked");
  if (direct) {
    addDetailField(record, "Last direct check", direct.lastCheckedAt ? formatDate(direct.lastCheckedAt) : null);
    addDetailField(record, "Last confirmed open", direct.lastConfirmedOpenAt ? formatDate(direct.lastConfirmedOpenAt) : null);
    addDetailField(record, "Direct source", sourceLabel(direct.source));
    addDetailField(record, "Source board", direct.boardId);
  }
  addDetailField(record, "Listing status", ({ active: "Active", pending_absence: "Pending review", closed: "Closed" })[job.status] ?? "Unknown");
  addDetailField(record, "Closure reason", job.closureReason);
  addDetailField(record, "Last complete source observation", source?.lastSuccessfulAt ? formatDate(source.lastSuccessfulAt) : null);
  addDetailField(record, "Source completeness", source?.complete === true ? "Complete inventory observation" : "Partial or unknown inventory observation");
  if (Array.isArray(job.sourceProvenance) && job.sourceProvenance.length > 1) {
    addDetailField(record, "Other discovery sources", job.sourceProvenance
      .filter((item) => item.source !== job.source)
      .map((item) => sourceLabel(item.source)).filter((label,index,all)=>all.indexOf(label)===index).join(", "));
  }
  reproducibility.append(record);
  return content;
}

function initialize() {
  const publication = document.querySelector("#publication-time");
  if (!publication) return;
  const filterNames = ["keywords", "query", "company", "source", "workplace", "engagement", "geography", "includeUncertain", "hiringCountry", "includeCountryUnknown", "status", "salary", "rating", "minimumRating", "showClosed", "salaryPeriod", "salaryMinimum", "salaryMaximum", "hideWithoutSalary", "verifiedFullOnly"];
  const defaultFilters = () => ({ query: "", company: "", source: "", workplace: "remote", engagement: "", geography: "match", hiringCountry: "", includeCountryUnknown: false, status: "", salary: "", rating: "", minimumRating: "", showClosed: false, salaryPeriod: "year", salaryMinimum: "", salaryMaximum: "", hideWithoutSalary: false, verifiedFullOnly: false });
  const pageSize = 50;
  const views = {
    shortlist: { collection: "discovery", filters: { ...defaultFilters(), includeUncertain: true }, sortKey: "relevance", direction: "desc", expanded: new Set(), page: 0 },
    collected: { collection: "collectedJobs", filters: { ...defaultFilters(), showClosed: true }, sortKey: "title", direction: "asc", expanded: new Set(), page: 0 },
  };
  const controlSuffix = { salaryMinimum: "salary-min", salaryMaximum: "salary-max" };
  const controls = Object.fromEntries(Object.keys(views).map((name) => [name, Object.fromEntries(
    filterNames.map((key) => [key, document.querySelector(`#${name}-${controlSuffix[key] ?? key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`)]),
  )]));
  for (const name of Object.keys(views)) {
    const select = controls[name].hiringCountry;
    if (select) for (const [code, label] of hiringCountryOptions()) select.add(new Option(label, code));
    select?.addEventListener("change", () => {
      // The regional filter is independent and can otherwise hide explicitly
      // listed countries outside the EU or mixed-region hiring lists.
      if (select.value && controls[name].geography) controls[name].geography.value = "";
    });
  }
  let currency = "EUR";
  let rateData = { rates: { EUR: 1 }, date: null, error: null };
  const currencyControls = [...document.querySelectorAll("#shortlist-salary-currency, #collected-salary-currency")];
  const rateStatuses = [...document.querySelectorAll("[data-salary-rate-status]")];
  const localBackend = document.querySelector('meta[name="career-profile-backend"]')?.content === "local";
  const appState = {
    data: null, discovery: [], scores: null,
    personal: { loaded: false, loading: false, pending: null, source: null, profileAvailable: false,
      runnerAvailable: false, profileId: null, profileVersion: null, matches: new Map(), jobFingerprints: new Map() },
  };
  const trackingStorage = {
    getItem: key => window.localStorage.getItem(key),
    setItem: (key, value) => window.localStorage.setItem(key, value),
  };
  let tracked = readTracked(trackingStorage);
  const trackerPanel = document.querySelector("#tracking-panel");
  const trackerFilter = document.querySelector("#tracking-filter");
  const trackerStatus = document.querySelector("#tracking-status");
  const renderTracker = () => {
    if (!trackerPanel) return;
    const links = new Map();
    if (tracked.size && appState.data) for (const job of completeJobs(appState.data)) {
      if (tracked.has(job.id)) links.set(job.id, (job.jobUrl && safeApplicationUrl(job.jobUrl)) || (job.applyUrl && safeApplicationUrl(job.applyUrl)));
    }
    renderTracked(document, trackerPanel.querySelector("#tracking-list"), tracked,
      trackerFilter?.value || "all", (id, state, control) => {
        const record = tracked.get(id);
        if (record) updateTracked(record, record.company, state, control);
      }, id => links.get(id));
    const count = document.querySelector("#tracking-count");
    if (count) count.textContent = String(tracked.size);
  };
  function updateTracked(job, company, state, control) {
    try {
      const next = changeTracked(readTracked(trackingStorage), job, company, state);
      writeTracked(trackingStorage, next);
      tracked = next;
      window.dispatchEvent(new Event("career-job-tracking-changed"));
      const notice = document.querySelector("#tracking-notice");
      if (notice) notice.textContent = "";
      if (trackerStatus) trackerStatus.textContent = state ? `Marked ${state}.` : "Removed from job tracking.";
      renderTracker();
      renderAll();
      if (control?.isConnected) control.focus();
      else {
        const replacement = [...document.querySelectorAll("[data-track-job]")].find(el => el.dataset.trackJob === job.id && el.dataset.view === control?.dataset.view);
        (replacement || (trackerPanel?.hidden ? document.querySelector("#shortlist-tab") : trackerFilter))?.focus();
      }
    } catch (error) {
      if (control) control.value = tracked.get(job.id)?.state || "";
      if (trackerStatus) trackerStatus.textContent = error.message || "Could not save job status in this browser.";
      const notice = document.querySelector("#tracking-notice");
      if (notice) notice.textContent = error.message || "Could not save job status in this browser.";
    }
  }
  trackerFilter?.addEventListener("change", renderTracker);
  window.addEventListener("storage", event => {
    if (event.key !== "career-radar-job-tracker-v1" && event.key !== null) return;
    tracked = readTracked(trackingStorage);
    renderTracker();
    renderAll();
  });
  renderTracker();
  let selectedJobs=new Set();
  try { const saved=JSON.parse(localStorage.getItem("career-radar-selected-job-ids")||"[]"); if(Array.isArray(saved)) selectedJobs=new Set(saved.filter(id=>typeof id==="string")); } catch {}
  const runningFit=new Set();
  let discoveryClient = null, inventoryPartial = false;
  const experimentalToggle = document.querySelector("#experimental-bm25");
  const experimentalStatus = document.querySelector("#experimental-bm25-status");
  let recommendationCatalog = null, recommendationBinding = null, recommendationIndex = null;
  let experimental = null, experimentalRequest = 0;
  function resetExperimental(message = "Off by default. Uses your saved browser profile locally.") {
    experimentalRequest++;
    experimental = null;
    if (experimentalToggle) experimentalToggle.checked = false;
    if (experimentalStatus) experimentalStatus.textContent = message;
    sortCache.clear();
    resultCache.clear();
  }
  experimentalToggle?.addEventListener("change", async () => {
    if (!experimentalToggle.checked) { resetExperimental(); renderTable("shortlist"); return; }
    const request = ++experimentalRequest;
    if (experimentalStatus) experimentalStatus.textContent = "Loading experimental ranking locally…";
    try {
      if (!recommendationCatalog || !recommendationBinding) throw Error("Complete inventory is not ready.");
      const [engine, browser] = await Promise.all([
        import("./experimental-bm25.mjs"), import("./profile-browser.mjs")
      ]);
      const profile = await browser.readExperimentalProfile();
      if (!profile) throw Error("Save a browser profile first.");
      const index = recommendationIndex ??
        await engine.loadExperimental(document.baseURI, recommendationCatalog, recommendationBinding);
      if (request !== experimentalRequest) return;
      recommendationIndex = index;
      const ordered = engine.experimentalOrder(index, profile, recommendationCatalog,
        careerEligibility, browser.browserConstraintOutcomes);
      experimental = new Map(ordered.map((job, i) => [job.id, i]));
      sortCache.clear();
      resultCache.clear();
      if (experimentalStatus) experimentalStatus.textContent = "Experimental BM25 is active for career relevance sorting. Constraints remain enforced.";
      renderTable("shortlist");
    } catch (error) {
      if (request !== experimentalRequest) return;
      resetExperimental("Experimental ranking unavailable. Existing ranking remains active. " + error.message);
      renderTable("shortlist");
    }
  });
  window.addEventListener("career-profile-changed", () => {
    if (experimentalToggle?.checked) { resetExperimental("Profile changed. Enable experimental ranking again to refresh."); renderTable("shortlist"); }
  });
  const hydrated = new Map(), hydrating = new Map(), textResults = new Map();
  function hydrate(id) {
    if (hydrated.has(id)) return Promise.resolve(hydrated.get(id));
    if (hydrating.has(id)) return hydrating.get(id);
    const request = discoveryClient.hydrate(id).then(job => {
      hydrated.set(id, job);
      if (hydrated.size > 12) hydrated.delete(hydrated.keys().next().value);
      return job;
    }).finally(() => hydrating.delete(id));
    hydrating.set(id, request);
    return request;
  }
  const pendingFingerprints = new Set();
  function prepareVisibleFingerprints(jobs) {
    const personal = appState.personal;
    const needed = jobs.filter(job => (!job.__lazyDescription || hydrated.has(job.id)
      || (discoveryClient && personal.matches.get(job.id)?.assessmentStatus === "complete"))
      && personal.matches.has(job.id) && !personal.jobFingerprints.has(job.id) && !pendingFingerprints.has(job.id));
    if (!needed.length) return;
    needed.forEach(job => pendingFingerprints.add(job.id));
    void (async () => {
      for (let offset = 0; offset < needed.length; offset += 4) {
        await Promise.all(needed.slice(offset, offset + 4).map(async job => {
          try {
            const full = hydrated.get(job.id) ?? (job.__lazyDescription && discoveryClient ? await discoveryClient.hydrate(job.id) : job);
            personal.jobFingerprints.set(job.id, await matchFingerprint(full));
          } catch { personal.jobFingerprints.set(job.id, null); }
          finally { pendingFingerprints.delete(job.id); }
        }));
      }
    })().then(renderAll);
  }
  function saveSelection() {
    try { localStorage.setItem("career-radar-selected-job-ids",JSON.stringify([...selectedJobs])); } catch {}
  }
  const renderAll = () => Object.keys(views).forEach(renderTable);
  document.querySelectorAll("[data-clear-selection]").forEach(button=>button.addEventListener("click",()=>{selectedJobs.clear();saveSelection();renderAll();}));
  for(const name of Object.keys(views)) {
    document.querySelector("#"+name+"-select-visible")?.addEventListener("change",event=>{
      for(const row of document.querySelectorAll("#"+name+"-job-rows tr[data-job-id]")) {
        if(event.target.checked) selectedJobs.add(row.dataset.jobId); else selectedJobs.delete(row.dataset.jobId);
      }
      saveSelection();renderAll();
    });
    document.querySelector("#"+name+"-job-rows")?.addEventListener("change",event=>{
      const check=event.target.closest("[data-select-job]");
      if(!check)return;
      if(check.checked)selectedJobs.add(check.dataset.selectJob);else selectedJobs.delete(check.dataset.selectJob);
      saveSelection();renderAll();
    });
  }
  currencyControls.forEach(control => control.addEventListener("change", () => { currency = control.value; currencyControls.forEach(other => { other.value = currency; }); renderAll(); }));

  let profileLoadRevision=0;
  async function privateRequest(path, payload = null, timeoutMs = 25_000, ownerToken = null) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const headers = {};
    if (payload) headers["Content-Type"] = "application/json";
    if (localBackend || ownerToken) headers["X-Career-Profile-Token"] = ownerToken || sessionStorage.getItem("career-profile-token") || "";
    try {
      const base = localBackend ? "" : "http://127.0.0.1:8765";
      const response = await fetch(`${base}/api${path}`, {
        method: payload ? "POST" : "GET", headers,
        body: payload ? JSON.stringify(payload) : undefined,
        cache: "no-store", signal: controller.signal,
      });
      const value = await response.json();
      if (!response.ok) throw new Error(value.error || "Private profile data is unavailable.");
      return value;
    } finally { clearTimeout(timer); }
  }

  function setPersonalProfile(value, source, runnerAvailable, bridgeAvailable=runnerAvailable) {
    const candidate = value?.profile?.candidate_profile ?? value?.profile?.candidateProfile ?? null;
    appState.personal = {
      ...appState.personal, loaded: true, loading: false, pending: null,
      source, runnerAvailable, bridgeAvailable, profileAvailable: Boolean(value?.profile),
      profileId: candidate?.profile_id ?? value?.activeProfileId ?? null,
      profileVersion: candidate?.profile_version ?? null,
      profileSource: value?.profileSource ?? (source==="browser"?"browser_saved":"runner_saved"),
      listingFreshness: value?.listingFreshness === "current" && value?.snapshot === appState.data?.generatedAt ? "current" : "stale",
      profileEvidence: value?.profileEvidence ?? null,
      matchingCoverage: value?.matchingCoverage ?? null,
      matches: new Map((Array.isArray(value?.matches) ? value.matches : []).map(match => [match.id ?? match.job_id, match])),
    };
  }

  async function browserLocalProfile() {
    const browser = await import("./profile-browser.mjs");
    const saved = await browser.readBrowserProfile().catch(() => null);
    return saved?.profile ? saved : null;
  }

  async function loadPersonalAssessments(force = false) {
    const personal = appState.personal;
    if (personal.pending) return personal.pending;
    if (personal.loaded && !force) return;
    personal.loading = true;
    const revision=profileLoadRevision;
    const apply=(...args)=>{if(revision===profileLoadRevision)setPersonalProfile(...args);};
    personal.pending = (async () => {
      try {
        if (localBackend) {
          const value = await privateRequest("/profile");
          apply(value, "runner", true);
        } else if (sessionStorage.getItem("career-profile-token")) {
          // A paired runner is optional. Ordinary browsing never contacts localhost.
          try {
            const bridge = await privateRequest("/bridge", null, 2_500);
            if (!bridge.ownerAuthorized) throw new Error("Runner pairing unavailable.");
            const value = await privateRequest("/profile");
            const browserValue = await (await import("./profile-browser.mjs")).readBrowserProfile().catch(() => null);
            if (!value?.profile) {
              apply(await browserLocalProfile(), "browser", false, true);
              renderAll();
              return;
            }
            const browserCandidate = browserValue?.profile?.candidate_profile;
            const runnerCandidate = value?.profile?.candidate_profile;
            if (browserCandidate && (!runnerCandidate || value.profileSource === "repository_summary"
                || browserCandidate.profile_id !== runnerCandidate.profile_id
                || browserCandidate.profile_version > runnerCandidate.profile_version)) {
              apply(browserValue, "browser", false, true);
            } else apply(value, "runner", true, true);
          } catch {
            const value = await browserLocalProfile();
            apply(value, "browser", false);
          }
        } else {
          const value = await browserLocalProfile();
          apply(value, "browser", false);
        }
      } catch {
        apply(null, "none", false);
      }
      renderAll();
    })();
    try { await personal.pending; } finally { personal.pending = null; if(revision!==profileLoadRevision){appState.personal.pending=null;void loadPersonalAssessments(true);} }
  }

  async function importSavedBrowserProfile(button) {
    button.disabled=true;
    try {
      const browser=await import("./profile-browser.mjs");
      const record=await browser.exportBrowserProfileRecord();
      let token=sessionStorage.getItem("career-profile-token");
      if(!token)token=window.prompt("Enter the local profile app launch token (from its #profile= link). This authorizes import only to your private localhost runner.");
      if(!token)throw Error("Local runner pairing was cancelled.");
      const bridge=await privateRequest("/bridge",null,5000,token);
      if(bridge.ownerAuthorized!==true)throw Error("Local runner token is invalid or expired.");
      sessionStorage.setItem("career-profile-token",token);
      const result=await privateRequest("/profiles",{action:"import_saved",record},120000,token);
      if(!result.profile)throw Error("The runner did not confirm profile import.");
      setPersonalProfile(result,"runner",true,true);
      window.dispatchEvent(new Event("career-profile-imported"));
      window.dispatchEvent(new Event("career-profile-changed"));
      renderAll();
    }catch(error){
      for(const name of Object.keys(views)){const status=document.querySelector("#"+name+"-fit-profile");if(status)status.textContent=error.message||"Saved browser profile could not be imported.";}
    }finally{button.disabled=false;}
  }
  document.querySelectorAll("[data-import-saved-profile]").forEach(button=>button.addEventListener("click",()=>void importSavedBrowserProfile(button)));

  async function reassessJob(jobId, button) {
    if(runningFit.has(jobId)||!appState.personal.loaded||appState.personal.loading)return;
    const expectedId=appState.personal.profileId, expectedVersion=appState.personal.profileVersion;
    if(!expectedId||!Number.isInteger(expectedVersion))return;
    runningFit.add(jobId);
    button.disabled = true;
    button.textContent = "…";
    try {
      const result = await privateRequest("/score", { qualifications: null, job_id: jobId, force: true, profile_id: expectedId, profile_version: expectedVersion }, 120_000);
      const match = result.jobs?.find(item => item.id === jobId);
      if (!match) throw new Error("The runner returned no assessment for this posting.");
      if(appState.personal.profileId!==expectedId||appState.personal.profileVersion!==expectedVersion||match.profileId!==expectedId||match.profileVersion!==expectedVersion)throw new Error("Active profile changed. Reloading assessment status.");
      const previous = appState.personal.matches.get(jobId) ?? {};
      appState.personal.matches.set(jobId, { ...previous, ...match, assessmentStatus: match.status,
        assessmentFreshness: match.assessmentFreshness ?? (match.status === "complete" ? "current" : "stale") });
      renderAll();
    } catch (error) {
      if(appState.personal.profileId===expectedId&&appState.personal.profileVersion===expectedVersion)appState.personal.matches.set(jobId, {
        ...(appState.personal.matches.get(jobId) ?? {}), status: "failed", assessmentStatus: "failed",
        assessmentFreshness: "stale", assessmentError: error.message || "Private reassessment could not finish.",
      });
      renderAll();
      if(/profile changed/i.test(error.message||""))void loadPersonalAssessments(true);
    } finally { runningFit.delete(jobId); renderAll(); }
  }

  function markProfileChanged() {
    profileLoadRevision++;
    for (const [id, match] of appState.personal.matches) {
      appState.personal.matches.set(id, { ...match, assessmentFreshness: "stale" });
    }
    appState.personal.loaded = false;
    appState.scores = null;
    const scoreFile = document.querySelector("#private-match-file");
    if (scoreFile) scoreFile.value = "";
    const scoreStatus = document.querySelector("#private-match-status");
    if (scoreStatus) scoreStatus.textContent = "Profile changed. Imported scores were cleared; existing role assessments need checking.";
    renderAll();
    void loadPersonalAssessments(true);
  }

  window.addEventListener("career-profile-changed", markProfileChanged);
  if (typeof BroadcastChannel !== "undefined") {
    const profileChannel = new BroadcastChannel("career-radar-profile");
    profileChannel.addEventListener("message", markProfileChanged);
  }

  const chipContainers = {};
  for (const name of Object.keys(views)) {
    const heading = document.querySelector(`#${name}-filters-heading`)?.parentElement;
    if (!heading) continue;
    const container = document.createElement("div");
    container.className = "quick-filters active-filter-chips";
    container.setAttribute("aria-label", "Active filters");
    heading.after(container);
    chipContainers[name] = container;
  }
  function renderFilterChips(name) {
    const container = chipContainers[name];
    if (!container) return;
    container.replaceChildren();
    for (const { key, label } of filterChipEntries(views[name].filters)) {
      const control = controls[name][key];
      if (!control) continue;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "quiet-button";
      button.textContent = label + " x";
      button.setAttribute("aria-label", "Remove filter " + label);
      button.addEventListener("click", () => {
        if (control.type === "checkbox") control.checked = false;
        else control.value = "";
        if (key === "hiringCountry" && controls[name].includeCountryUnknown) controls[name].includeCountryUnknown.checked = false;
        updateFilters(name);
        container.querySelector("button")?.focus();
      });
      container.append(button);
    }
    container.hidden = !container.childElementCount;
  }

  function updateFilters(name) {
    views[name].page = 0;
    views[name].expanded.clear();
    const country = controls[name].hiringCountry, unknown = controls[name].includeCountryUnknown;
    if (unknown) {
      unknown.disabled = !country?.value;
      if (unknown.disabled) unknown.checked = false;
    }
    for (const key of filterNames) {
      const control = controls[name][key];
      if (control) views[name].filters[key] = control.type === "checkbox" ? control.checked : control.value;
    }
    const advancedKeys=["query","company","status","rating","minimumRating","showClosed","salary","verifiedFullOnly"];
    const active=advancedKeys.filter(key=>key==="query"&&name==="collected"?false:key==="showClosed"?views[name].filters[key] !== (name==="collected"):Boolean(views[name].filters[key])).length;
    const count=document.querySelector("#"+name+"-filter-count");
    if(count){count.hidden=active===0;count.textContent=active+" active";}
    renderFilterChips(name);
    renderTable(name);
  }

  for (const name of Object.keys(views)) renderFilterChips(name);
  const refreshDigests = [];
  async function digestIds(name, entry) {
    const data = appState.data;
    const collection = completeJobs(data, name === "shortlist" ? discoveryJobs(data) : data.collectedJobs);
    const filters = entry.filters;
    const text = { keywords: filters.keywords || "", query: filters.query || "" };
    let candidates = collection;
    let effective = filters;
    if (discoveryClient && (text.keywords.trim() || text.query.trim())) {
      const ids = new Set(await discoveryClient.search(text));
      candidates = collection.filter(job => ids.has(job.id));
      effective = { ...filters, keywords: "", query: "" };
    }
    const matches = filterSalaryRange(filterJobs(data, effective, candidates), filters,
      entry.currency || "EUR", rateData.rates);
    return matches.filter(job => job.status !== "closed").map(job => job.id);
  }
  // Saved searches contain filter settings only and never profile or match data.
  for (const [name, current] of Object.entries(views)) {
    const root = document.querySelector(`[data-saved-search="${name}"]`);
    if (!root) continue;
    const select = root.querySelector("[data-search-select]");
    const input = root.querySelector("[data-search-name]");
    const status = root.querySelector("[data-search-status]");
    const remove = root.querySelector("[data-search-delete]");
    const key = "career-radar-saved-searches-v1-" + name;
    let entries = [];
    try {
      const saved = JSON.parse(localStorage.getItem(key) || "[]");
      if (Array.isArray(saved)) entries = saved.filter(item => typeof item?.name === "string" && item.filters && typeof item.filters === "object").slice(0, 30);
    } catch {}
    function refresh(selected = "") {
      select.replaceChildren(new Option("Choose a saved search", ""));
      entries.forEach((entry, index) => select.add(new Option(entry.name, String(index + 1))));
      select.value = selected;
      remove.disabled = !select.value;
    }
    function persist() {
      try { localStorage.setItem(key, JSON.stringify(entries)); return true; }
      catch { status.textContent = "Browser storage is unavailable."; return false; }
    }
    const digestKey = key + "-digest-v1";
    const note = document.createElement("p");
    note.className = "filter-note";
    note.setAttribute("role", "status");
    root.append(note);
    let digests = {};
    try { digests = JSON.parse(localStorage.getItem(digestKey) || "{}") || {}; } catch {}
    function writeDigests() {
      try { localStorage.setItem(digestKey, JSON.stringify(digests)); } catch {}
    }
    let digestRevision = 0;
    async function refreshDigest() {
      const revision = ++digestRevision;
      if (!appState.data?.generatedAt || inventoryPartial) return;
      let total = 0;
      const next = Object.create(null);
      for (const entry of entries) {
        const signature = JSON.stringify([entry.name, entry.filters, entry.currency]);
        const old = Object.hasOwn(digests, signature) ? digests[signature] : null;
        if (old?.generation === appState.data.generatedAt) {
          next[signature] = old;
        } else {
          try {
            const ids = await digestIds(name, entry);
            if (revision !== digestRevision) return;
            next[signature] = updateDigest(old, appState.data.generatedAt, ids);
          } catch {
            if (old) next[signature] = old;
          }
        }
        total += next[signature]?.pending?.length || 0;
      }
      digests = next;
      writeDigests();
      note.textContent = total ? `In-app digest · ${total} new matching search results. Select a saved search to review.` :
        "In-app digest only. New matches appear here on your next visit after an inventory update.";
      if (total) {
        const jobs = new Map(completeJobs(appState.data).map(job => [job.id, job]));
        for (const entry of entries) {
          const pending = next[JSON.stringify([entry.name, entry.filters, entry.currency])]?.pending ?? [];
          if (!pending.length) continue;
          const line = document.createElement("span");
          line.style.display = "block";
          const titles = pending.slice(0, 5).map(id => jobs.get(id)?.title).filter(Boolean);
          line.textContent = `${entry.name} · ${pending.length} new · ${titles.join(", ")}`;
          note.append(line);
        }
      }
    }
    refreshDigests.push(refreshDigest);
    refresh();
    root.querySelector("[data-search-save]").addEventListener("click", () => {
      updateFilters(name);
      const label = input.value.trim() || current.filters.keywords || current.filters.query || "Search";
      const entry = { name: String(label).slice(0, 80), filters: { ...current.filters }, sortKey: current.sortKey, direction: current.direction, currency };
      const existing = entries.findIndex(item => item.name === entry.name);
      if (existing >= 0) entries[existing] = entry;
      else if (entries.length < 30) entries.push(entry);
      else { status.textContent = "Delete a saved search before adding another."; return; }
      if (!persist()) return;
      input.value = entry.name;
      refresh(String(entries.indexOf(entry) + 1));
      const signature = JSON.stringify([entry.name, entry.filters, entry.currency]);
      delete digests[signature];
      refreshDigest();
      status.textContent = "Search saved in this browser.";
    });
    select.addEventListener("change", () => {
      remove.disabled = !select.value;
      const entry = entries[Number(select.value) - 1];
      if (!entry) return;
      const signature = JSON.stringify([entry.name, entry.filters, entry.currency]);
      if (digests[signature]) { digests[signature].pending = []; writeDigests(); refreshDigest(); }
      current.filters = { ...defaultFilters(), includeUncertain: name === "shortlist" };
      if (controls[name].hiringCountry) controls[name].hiringCountry.value = "";
      if (controls[name].includeCountryUnknown) controls[name].includeCountryUnknown.checked = false;
      for (const key of filterNames) {
        const control = controls[name][key], value = entry.filters[key];
        if (!control || !["string", "boolean"].includes(typeof value)) continue;
        if (control.type === "checkbox") control.checked = value === true;
        else if (control.tagName !== "SELECT" || [...control.options].some(option => option.value === value)) control.value = String(value);
      }
      if (["relevance", ...TABLE_COLUMNS.map(column => column.key)].includes(entry.sortKey)) current.sortKey = entry.sortKey;
      if (["asc", "desc"].includes(entry.direction)) current.direction = entry.direction;
      if (["EUR", "USD", "HUF"].includes(entry.currency)) {
        currency = entry.currency;
        currencyControls.forEach(control => { control.value = currency; });
      }
      input.value = entry.name;
      status.textContent = "Saved search applied.";
      updateFilters(name);
    });
    remove.addEventListener("click", () => {
      if (!select.value) return;
      entries.splice(Number(select.value) - 1, 1);
      if (!persist()) return;
      refresh(); refreshDigest(); input.value = ""; status.textContent = "Saved search deleted.";
    });
  }

  document.querySelectorAll("[data-keywords]").forEach((button) => {
    button.addEventListener("click", () => {
      controls.shortlist.keywords.value = button.dataset.keywords;
      updateFilters("shortlist");
    });
  });

  for (const name of Object.keys(views)) {
    mountIntelligenceFilters(name, () => {
      views[name].page = 0;
      views[name].expanded.clear();
      resultCache.delete(name);
      renderTable(name);
    });
    const rangeDetails = document.querySelector(`#${name}-salary-range-label`)?.closest("details");
    rangeDetails?.addEventListener("toggle", () => { if (rangeDetails.open) renderTable(name); });
    let searchTimer;
    for (const control of Object.values(controls[name])) {
      if (!control) continue;
      const immediate = control.matches("select, [type=checkbox], [type=number]");
      control.addEventListener(immediate ? "change" : "input", () => {
        clearTimeout(searchTimer);
        if (immediate) updateFilters(name);
        else searchTimer = setTimeout(() => updateFilters(name), 50);
      });
    }
    const minRange = document.querySelector(`#${name}-salary-min-range`);
    const maxRange = document.querySelector(`#${name}-salary-max-range`);
    const minInput = controls[name].salaryMinimum;
    const maxInput = controls[name].salaryMaximum;
    const syncRange = (which, source) => {
      const low = Number(minRange?.value ?? 0), high = Number(maxRange?.value ?? 0);
      if (source === "slider") {
        if (which === "min") minInput.value = String(Math.min(Number(minRange.value), high));
        else maxInput.value = String(Math.max(Number(maxRange.value), low));
      } else {
        if (which === "min" && minInput.value !== "") minRange.value = String(Math.min(Number(minInput.value), high));
        if (which === "max" && maxInput.value !== "") maxRange.value = String(Math.max(Number(maxInput.value), low));
      }
      updateFilters(name);
    };
    minRange?.addEventListener("input", () => syncRange("min", "slider"));
    maxRange?.addEventListener("input", () => syncRange("max", "slider"));
    minInput?.addEventListener("change", () => syncRange("min", "input"));
    maxInput?.addEventListener("change", () => syncRange("max", "input"));
    document.querySelector(`#${name}-clear-filters`)?.addEventListener("click", () => {
      resetIntelligenceFilters(name);
      resultCache.delete(name);
      for (const control of Object.values(controls[name])) {
        if (!control) continue;
        if (control.type === "checkbox") control.checked = control.defaultChecked;
        else if (control.tagName === "SELECT") control.selectedIndex = Math.max(0,[...control.options].findIndex(option => option.defaultSelected));
        else control.value = "";
      }
      updateFilters(name);
    });
    const tbody = document.querySelector(`#${name}-job-rows`);
    const sortControl = document.querySelector(`#${name}-compact-sort`);
    if (sortControl) {
      const option = document.createElement("option");
      option.value = "relevance:desc";
      option.textContent = "Career relevance (title signals)";
      sortControl.append(option);
    }
    for (const column of TABLE_COLUMNS) {
      for (const [direction, wording] of [["asc", "ascending"], ["desc", "descending"]]) {
        const option = document.createElement("option");
        option.value = `${column.key}:${direction}`;
        option.textContent = `${column.label}, ${wording}`;
        sortControl?.append(option);
      }
    }
    sortControl?.addEventListener("change", () => {
      [views[name].sortKey, views[name].direction] = sortControl.value.split(":");
      views[name].page = 0;
      renderTable(name);
    });
    const changePage = delta => {
      views[name].page = Math.max(0, views[name].page + delta);
      views[name].expanded.clear();
      renderTable(name);
      tbody?.querySelector("[data-open-job]")?.focus();
    };
    document.querySelector(`#${name}-show-more`)?.addEventListener("click", () => changePage(1));
    document.querySelector(`#${name}-prev`)?.addEventListener("click", () => changePage(-1));
    tbody?.addEventListener("click", (event) => {
      const reassess = event.target.closest("[data-reassess-job]");
      if (reassess) {
        event.preventDefault();
        void reassessJob(reassess.dataset.reassessJob, reassess);
        return;
      }
      const detailTab = event.target.closest("[data-detail-tab]");
      if (detailTab) {
        const detailTabs = [...detailTab.closest('[role="tablist"]').querySelectorAll('[role="tab"]')];
        for (const tab of detailTabs) {
          const active = tab === detailTab;
          tab.setAttribute("aria-selected", active ? "true" : "false");
          tab.tabIndex = active ? 0 : -1;
          document.getElementById(tab.getAttribute("aria-controls")).hidden = !active;
        }
        return;
      }
      const button = event.target.closest("[data-open-job]");
      if (!button) return;
      const id = button.dataset.openJob;
      if (views[name].expanded.has(id)) views[name].expanded.delete(id);
      else views[name].expanded.add(id);
      renderTable(name);
      if (views[name].expanded.has(id)) void loadPersonalAssessments();
      if (views[name].expanded.has(id) && discoveryClient && !hydrated.has(id)) {
        void hydrate(id).then(() => renderTable(name)).catch(() => {
          const status = document.querySelector(`#${name}-load-status`);
          if (status) status.textContent = "Posting details could not be loaded. Close and reopen to retry.";
        });
      }
      [...tbody.querySelectorAll("[data-open-job]")].find((item) => item.dataset.openJob === id)?.focus();
    });
    tbody?.addEventListener("keydown", (event) => {
      const current = event.target.closest("[data-detail-tab]");
      if (!current || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const siblings = [...current.closest('[role="tablist"]').querySelectorAll('[role="tab"]')];
      const index = siblings.indexOf(current);
      const next = event.key === "Home" ? siblings[0] : event.key === "End" ? siblings.at(-1)
        : siblings[(index + (event.key === "ArrowRight" ? 1 : siblings.length - 1)) % siblings.length];
      next.click();
      next.focus();
    });
  }

  document.querySelectorAll("button[data-sort-key][data-view]").forEach((button) => {
    button.addEventListener("click", () => {
      const current = views[button.dataset.view];
      if (!current) return;
      const key = button.dataset.sortKey;
      if (current.sortKey === key) current.direction = current.direction === "asc" ? "desc" : "asc";
      else {
        current.sortKey = key;
        current.direction = ["rating", "sourceFreshness", "salary"].includes(key) ? "desc" : "asc";
      }
      current.page = 0;
      renderTable(button.dataset.view);
    });
  });

  const tabs = [...document.querySelectorAll("[data-tab-target]")];
  tabs.forEach((tab, index) => {
    tab.addEventListener("keydown", (event) => {
      const next = {
        ArrowLeft: (index + tabs.length - 1) % tabs.length,
        ArrowRight: (index + 1) % tabs.length,
        Home: 0,
        End: tabs.length - 1,
      }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      tabs[next].click();
      tabs[next].focus();
    });
    tab.addEventListener("click", () => {
      const selected = tab.dataset.tabTarget;
      document.querySelectorAll("[data-tab-target]").forEach((candidate) => {
        const active = candidate === tab;
        candidate.setAttribute("aria-selected", active ? "true" : "false");
        candidate.tabIndex = active ? 0 : -1;
      });
      document.querySelectorAll("[data-tab-panel]").forEach((panel) => {
        panel.hidden = panel.id !== `${selected}-panel`;
      });
      if (views[selected]) renderTable(selected);
    });
  });

  function populateFilters(data) {
    for (const name of Object.keys(views)) {
      const companyFilter = controls[name].company;
      const sourceFilter = controls[name].source;
      if (companyFilter) while (companyFilter.options.length > 1) companyFilter.remove(1);
      if (sourceFilter) while (sourceFilter.options.length > 1) sourceFilter.remove(1);
      for (const company of [...data.companies].sort((a, b) => a.name.localeCompare(b.name))) {
        const option = document.createElement("option");
        option.value = company.id;
        option.textContent = company.name;
        companyFilter?.append(option);
      }
      for (const provider of sourceProviders(data)) {
        const option=document.createElement("option");
        option.value=provider;
        option.textContent=sourceLabel(provider);
        sourceFilter?.append(option);
      }
    }
    renderSourceChecks(data.sources);
    const coverage = document.querySelector("#coverage-rows");
    if (coverage) {
      coverage.replaceChildren();
      for (const [source, counts] of coverageCounts(data)) {
        const row = appendText(coverage, "tr", "");
        const header = appendText(row, "th", sourceLabel(source));
        header.scope = "row";
        counts.forEach(count => appendText(row, "td", count.toLocaleString()));
      }
    }
    const quality = document.querySelector("#completeness-rows");
    if (quality) {
      quality.replaceChildren();
      for (const [source, counts] of completenessCounts(data)) {
        const row = appendText(quality, "tr", "");
        appendText(row, "th", sourceLabel(source)).scope = "row";
        for (const value of [counts.open, counts.ready, counts.open-counts.ready, counts.description, counts.location, counts.workplace, counts.title, counts.company, counts.application, counts.salaryMissing, counts.salaryUnparsed, counts.employment, counts.contract, counts.published, counts.geography]) {
          appendText(row, "td", value.toLocaleString());
        }
      }
    }
    if (data.sources.some((source) => source.ats === "remote_rocketship" && source.boardId === "test")) {
      const notice = document.querySelector("#testing-notice");
      if (notice) notice.hidden = false;
    }
    const published=formatDate(data.lastSuccessfulPublicationAt);
    publication.textContent=published==="Not recorded"?"Last updated: not recorded":`Last updated: ${published}`;
    publication.dataset.verified=String(published!=="Not recorded");
    if(published!=="Not recorded")publication.title=`Last successful inventory publication: ${data.lastSuccessfulPublicationAt}`;
    const collectedCount = document.querySelector("#collected-count");
    if (collectedCount) collectedCount.textContent = `${completeJobs(data).length.toLocaleString()} postings`;
  }

  const resultCache = new Map();
  const sortCache = new Map();
  function renderTable(name) {
    const data = appState.data;
    const current = views[name];
    const tbody = document.querySelector(`#${name}-job-rows`);
    const status = document.querySelector(`#${name}-load-status`);
    if (!data || !current || !tbody || !status || document.querySelector(`#${name}-panel`)?.hidden) return;
    const maps = mapsFor(data);
    const rawCollection = current.collection === "discovery" ? discoveryJobs(data) : data[current.collection];
    const collection = completeJobs(data, rawCollection);
    const intelligenceFilters = currentIntelligenceFilters(name);
    const cacheKey = JSON.stringify([current.filters, intelligenceFilters, current.sortKey, current.direction, currency, rateData.rates]);
    const textKey = JSON.stringify({ keywords: current.filters.keywords || "", query: current.filters.query || "" });
    const hasText = Boolean(current.filters.keywords?.trim() || current.filters.query?.trim());
    let textIds = null;
    if (discoveryClient && hasText) {
      let entry = textResults.get(textKey);
      if (!entry) {
        entry = {};
        textResults.set(textKey, entry);
        if (textResults.size > 8) textResults.delete(textResults.keys().next().value);
        void discoveryClient.search(JSON.parse(textKey)).then(ids => {
          entry.ids = new Set(ids);
          renderTable(name);
        }).catch(() => { entry.error = true; renderTable(name); });
      }
      if (entry.error) { status.textContent = "Full-text search is unavailable. Reset filters to retry."; return; }
      if (!entry.ids) {
        status.textContent = "Searching full posting descriptions…";
        tbody.replaceChildren();
        return;
      }
      textIds = entry.ids;
    }
    let result = resultCache.get(name);
    if (!result || result.key !== cacheKey || result.data !== data) {
      const filters = textIds ? { ...current.filters, keywords: "", query: "" } : current.filters;
      // Filtering preserves order. Reuse the ordering when only constraints change.
      const sortKey = JSON.stringify([textKey, current.sortKey, current.direction, currency, rateData.rates]);
      let orders = sortCache.get(name);
      if (!orders || orders.data !== data) {
        orders = { data, entries: new Map() };
        sortCache.set(name, orders);
      }
      let ordering = orders.entries.get(sortKey);
      if (!ordering) {
        const candidates = textIds ? collection.filter(job => textIds.has(job.id)) : collection;
        const useExperimental = name === "shortlist" && experimental && current.sortKey === "relevance";
        const orderedJobs = useExperimental
          ? candidates.filter(job => experimental.has(job.id)).sort((a, b) =>
              (experimental.get(a.id) - experimental.get(b.id)) * (current.direction === "desc" ? 1 : -1))
          : sortJobs(data, candidates, current.sortKey, current.direction, {
          currency, rates: rateData.rates, query: current.filters.keywords || current.filters.query,
        });
        ordering = { key: sortKey, data, jobs: orderedJobs };
        orders.entries.set(sortKey, ordering);
        if (orders.entries.size > 4) orders.entries.delete(orders.entries.keys().next().value);
      }
      const filteredBase = filterJobs(data, filters, ordering.jobs);
      const filtered = filterSalaryRange(filteredBase, current.filters, currency, rateData.rates)
        .filter(job => matchesIntelligence(job, intelligenceFilters));
      const { jobs: sorted, excluded } = verifiedDescriptionView(filtered, current.filters.verifiedFullOnly);
      result = { key: cacheKey, data, sorted, excluded, filteredBase, minimum: Infinity, maximum: -Infinity, boundsReady: false };
      resultCache.set(name, result);
    }
    const rangeLabel = document.querySelector(`#${name}-salary-range-label`);
    const rangeDetails = rangeLabel?.closest("details");
    if (!result.boundsReady && (!rangeDetails || rangeDetails.open)) {
      for (const job of result.filteredBase) {
        const range = convertedSalaryRange(job, currency, rateData.rates, current.filters.salaryPeriod || "year");
        if (range?.min == null || range.max == null) continue;
        result.minimum = Math.min(result.minimum, range.min);
        result.maximum = Math.max(result.maximum, range.max);
      }
      result.boundsReady = true;
    }
    const { minimum, maximum } = result;
    const sorted = [...tracked.values()].some(record => record.state === "hidden")
      ? result.sorted.filter(job => tracked.get(job.id)?.state !== "hidden") : result.sorted;
    const dynamicMax = Math.max(1000, Math.ceil(Math.max(0, Number.isFinite(maximum) ? maximum : 0) / 1000) * 1000);
    const minSlider = document.querySelector(`#${name}-salary-min-range`);
    const maxSlider = document.querySelector(`#${name}-salary-max-range`);
    for (const slider of [minSlider, maxSlider]) if (slider) slider.max = String(dynamicMax);
    if (minSlider && current.filters.salaryMinimum === "") minSlider.value = "0";
    if (maxSlider && current.filters.salaryMaximum === "") maxSlider.value = String(dynamicMax);
    const rangeTrack = document.querySelector(`[data-salary-filter="${name}"] .dual-range`);
    if (rangeTrack) {
      const lower = Number(minSlider?.value ?? 0), upper = Number(maxSlider?.value ?? dynamicMax);
      rangeTrack.style.setProperty("--range-low", `${Math.max(0, Math.min(100, lower / dynamicMax * 100))}%`);
      rangeTrack.style.setProperty("--range-high", `${Math.max(0, Math.min(100, upper / dynamicMax * 100))}%`);
    }
    if (rangeLabel && result.boundsReady) rangeLabel.textContent = Number.isFinite(minimum)
      ? `Available ${current.filters.salaryPeriod} range: ${new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 0 }).format(minimum)} – ${new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 0 }).format(maximum)}.`
      : `No convertible ${current.filters.salaryPeriod} salary ranges in this filtered result set.`;
    const rows = [];
    current.page = Math.min(current.page, Math.max(0, Math.ceil(sorted.length / pageSize) - 1));
    const start = current.page * pageSize;
    const visible = sorted.slice(start, start + pageSize);
    prepareVisibleFingerprints(visible);
    for (const job of visible) {
      const row = document.createElement("tr");
      row.dataset.jobId = job.id;
      row.setAttribute("role", "row");
      const selection=document.createElement("td");
      selection.className="selection-cell";selection.dataset.column="selection";selection.setAttribute("role","cell");
      const check=document.createElement("input");check.type="checkbox";check.className="row-check";
      check.dataset.selectJob=job.id;check.checked=selectedJobs.has(job.id);check.setAttribute("aria-label","Select "+job.title);
      selection.append(check);row.append(selection);
      for (const column of TABLE_COLUMNS) {
        const cell = document.createElement("td");
        cell.setAttribute("role", "cell");
        cell.dataset.column = column.key;
        const value = formatColumn(job, maps, column.key, { currency, rates: rateData.rates });
        const geography = scopedEuStatus(job, current.filters.workplace) ?? job.geographyDecision;
        if (column.key === "rating") cell.className = value === "Not rated" ? "muted-cell" : "rating-cell";
        if (column.key === "status") cell.className = `status-cell status-${job.status}`;
        if (column.key === "geography") cell.className = `geo-cell geo-${geography}`;
        if (column.key === "title") cell.className = "title-cell";
        if (column.key === "rating" && value !== "Not rated") {
          renderGlassdoorRating(cell, maps.companies.get(job.companyId), columnValue(job, maps, "rating"));
        } else {
          cell.textContent = column.key === "geography"
            ? current.filters.hiringCountry ? (GEOGRAPHY_LABELS[geography] ?? "Uncertain") : eligibilityPresentation(job, current.filters.workplace)
            : value;
          if (column.key === "geography" && current.filters.hiringCountry) {
            const country = current.filters.hiringCountry;
            const status = hiringCountryStatus(job, country, current.filters.workplace);
            appendText(cell, "span", `${countryNames.of(country)} · ${hiringCountryLabel(status)}`, "match-score");
          }
          if (column.key === "title") {
            const link = appendSafeLink(cell, job.jobUrl ?? job.applyUrl, value, "job-title-link");
            if (link) cell.replaceChildren(link);
            if (job.directSourceVerification) {
              const direct = job.directSourceVerification;
              appendText(cell, "span", `Direct source · ${directAvailabilityLabel(direct.status)}${direct.lastCheckedAt ? " · " + formatDate(direct.lastCheckedAt) : ""}`, "match-score");
            }
            if (name === "shortlist" && appState.scores !== null) {
              const score = appState.scores.get(job.id);
              appendText(cell, "span", score === undefined ? "Match score unavailable" : `Qualification match ${score}/100`, "match-score");
            }
          }
        }
        row.append(cell);
      }
      const fit=document.createElement("td");fit.className="fit-cell";fit.dataset.column="fit";fit.setAttribute("role","cell");
      const presentation=fitPresentation(appState.personal,job,appState.personal.jobFingerprints.get(job.id));
      const icon=appendText(fit,"span",presentation.label,"fit-indicator fit-"+presentation.state);
      icon.title=presentation.description+(appState.personal.profileSource==="repository_summary"?" · repository summary only":"");
      icon.setAttribute("aria-label",icon.title);icon.tabIndex=0;
      const refresh=document.createElement("button");refresh.type="button";refresh.className="fit-refresh";
      refresh.dataset.reassessJob=job.id;refresh.textContent=runningFit.has(job.id)?"…":"↻";
      refresh.title=appState.personal.runnerAvailable?"Reassess this role using the active private profile":"Connect the private runner for full qualification assessment";
      refresh.setAttribute("aria-label","Reassess "+job.title);
      refresh.hidden=!appState.personal.runnerAvailable;
      refresh.disabled=runningFit.has(job.id)||!appState.personal.loaded||appState.personal.loading||!appState.personal.runnerAvailable||!appState.personal.profileAvailable||!appState.personal.profileId||!Number.isInteger(appState.personal.profileVersion)||!["active","pending_absence"].includes(job.status);
      fit.append(refresh);row.append(fit);
      const actionCell = document.createElement("td");
      actionCell.className = "details-action";
      actionCell.setAttribute("role", "cell");
      const tracking = trackingControl(document, tracked.get(job.id),
        (state, control) => updateTracked(job, maps.companies.get(job.companyId)?.name, state, control), job.title);
      tracking.dataset.trackJob = job.id;
      tracking.dataset.view = name;
      actionCell.append(tracking);
      const open = document.createElement("button");
      open.type = "button";
      open.className = "detail-toggle";
      open.dataset.openJob = job.id;
      open.setAttribute("aria-expanded", current.expanded.has(job.id) ? "true" : "false");
      if (current.expanded.has(job.id)) open.setAttribute("aria-controls", `${name}-details-${job.id}`);
      open.textContent = current.expanded.has(job.id) ? "Hide details" : "View details";
      actionCell.append(open);
      row.append(actionCell);
      rows.push(row);
      if (current.expanded.has(job.id)) {
        const detailRow = document.createElement("tr");
        detailRow.className = "detail-row";
        detailRow.id = `${name}-details-${job.id}`;
        const cell = document.createElement("td");
        cell.colSpan = TABLE_COLUMNS.length + 3;
        cell.append(renderDetails(hydrated.get(job.id) ?? job, maps.companies.get(job.companyId), maps.sources.get(`${job.source}:${job.boardId}`), appState.personal));
        detailRow.append(cell);
        rows.push(detailRow);
      }
    }
    if (!sorted.length) {
      const empty = document.createElement("tr");
      empty.className = "empty-row";
      const cell = document.createElement("td");
      cell.colSpan = TABLE_COLUMNS.length + 3;
      cell.textContent = current.filters.verifiedFullOnly
        ? "No verified full descriptions match these filters. Turn off the beta filter to see general inventory."
        : collection.length === 0
        ? (name === "collected" ? "No displayable postings are available." : "No open postings are available in this snapshot.")
        : "No positions match these filters. Choose Reset filters to reset this table.";
      empty.append(cell);
      rows.push(empty);
    }
    tbody.replaceChildren(...rows);
    const selectAll=document.querySelector("#"+name+"-select-visible");
    if(selectAll){selectAll.checked=visible.length>0&&visible.every(job=>selectedJobs.has(job.id));selectAll.indeterminate=!selectAll.checked&&visible.some(job=>selectedJobs.has(job.id));selectAll.disabled=!visible.length;}
    const selectedCount=document.querySelector("#"+name+"-selected-count");if(selectedCount)selectedCount.textContent=selectedJobs.size+" selected";
    const importButton=document.querySelector("#"+name+"-panel [data-import-saved-profile]");
    if(importButton)importButton.hidden=!(appState.personal.source==="browser"&&appState.personal.bridgeAvailable&&appState.personal.profileAvailable);
    const fitStatus=document.querySelector("#"+name+"-fit-profile");
    if(fitStatus){
      const person=appState.personal;
      fitStatus.textContent=!person.loaded||person.loading?"Checking profile…":!person.profileAvailable?"Fit unavailable · profile data could not be loaded":person.profileSource==="published_cv"?"Preliminary Fit based on your public CV · ~ indicates an estimate":person.profileSource==="repository_summary"?"Fit based on repository career summary (full CV not available) · profile v"+person.profileVersion:person.runnerAvailable?"Private profile v"+person.profileVersion+" · ✓ current · ! outdated":"Browser-local preliminary Fit · profile v"+person.profileVersion+" · ~ indicates an estimate";
    }
    if(fitStatus && appState.personal.runnerAvailable && appState.personal.profileEvidence){
      const evidence=appState.personal.profileEvidence, coverage=appState.personal.matchingCoverage;
      fitStatus.textContent += " · "+(evidence.hasCV?"Saved CV":"No CV document")+" · "+evidence.documentedRoles+" documented roles";
      if(evidence.linkedinSyncedAt)fitStatus.textContent+=" · LinkedIn synced "+formatDate(evidence.linkedinSyncedAt);
      if(coverage)fitStatus.textContent+=" · "+coverage.complete+" current / "+coverage.pending+" queued / "+coverage.not_assessable+" missing description";
    }
    const tableName = name === "collected" ? "collected postings" : "open postings";
    const shown = start + visible.length;
    const matches = sorted.length < collection.length ? ` (${collection.length.toLocaleString()} total)` : "";
    status.textContent = `Showing ${sorted.length ? (start + 1).toLocaleString() : "0"}–${shown.toLocaleString()} of ${sorted.length.toLocaleString()} ${tableName}${matches} · sorted by ${current.sortKey === "relevance" ? "relevance" : TABLE_COLUMNS.find((column) => column.key === current.sortKey)?.label ?? current.sortKey}`;
    if (inventoryPartial) status.textContent += " · Partial inventory, loading remaining postings and full-text coverage";
    if (current.filters.verifiedFullOnly) status.textContent += ` · ${result.excluded.toLocaleString()} excluded without verified full text`;
    const more = document.querySelector(`#${name}-show-more`);
    if (more) more.hidden = shown >= sorted.length;
    const previous = document.querySelector(`#${name}-prev`);
    if (previous) previous.disabled = current.page === 0;
    const compactSort = document.querySelector(`#${name}-compact-sort`);
    if (compactSort) compactSort.value = `${current.sortKey}:${current.direction}`;
    document.querySelectorAll(`button[data-sort-key][data-view="${name}"]`).forEach((button) => {
      const header = button.closest("th");
      const active = button.dataset.sortKey === current.sortKey;
      header?.setAttribute("aria-sort", active ? (current.direction === "asc" ? "ascending" : "descending") : "none");
      const indicator = button.querySelector(".sort-indicator");
      if (indicator) indicator.textContent = active ? (current.direction === "asc" ? "↑" : "↓") : "↕";
    });
  }

  fetchExchangeRates().then(rates => {
    rateData = rates;
    rateStatuses.forEach(rateStatus => {
      rateStatus.textContent = rates.date
        ? `Latest reference rates: ${rates.date}${rates.stale ? " (cached; refresh unavailable)" : ""}. Converted amounts are approximate.`
        : "Reference rates unavailable; non-EUR conversions are not shown.";
    });
    renderAll();
  });
  const scoreFile = document.querySelector("#private-match-file");
  const scoreStatus = document.querySelector("#private-match-status");
  if (scoreFile) scoreFile.disabled = true;
  scoreFile?.addEventListener("change", async () => {
    const file = scoreFile.files?.[0];
    if (!file) return;
    try {
      if (file.size > 1_000_000) throw new Error("Score file is too large.");
      const local = document.querySelector('meta[name="career-profile-backend"]')?.content === "local";
      const fingerprint = local || !document.querySelector("#profile-tab") ? null
        : await (await import("./profile-browser.mjs")).browserProfileFingerprint();
      const scores = await scoresForJobs(JSON.parse(await file.text()), appState.discovery, fingerprint,
        job => job.__lazyDescription && discoveryClient ? hydrate(job.id) : job);
      if (scoreFile.files?.[0] !== file) return;
      appState.scores = scores;
      scoreStatus.textContent = scores.size
        ? `Loaded ${scores.size} scores for the current listings.`
        : "This file has no scores for the current listings.";
    } catch (error) {
      if (scoreFile.files?.[0] !== file) return;
      appState.scores = null;
      scoreStatus.textContent = error.message || "Could not read the private score file.";
    }
    renderTable("shortlist");
  });
  window.addEventListener("focus",()=>{if(appState.data)void loadPersonalAssessments(true);});
  window.setInterval(()=>{if(appState.data&&!document.hidden)void loadPersonalAssessments(true);},120000);
  const profile = new URLSearchParams(location.search).has("discoveryProfile") ? {} : null;
  const record = (stage, ms) => {
    if (!profile) return;
    const entry = profile[stage] ??= { count: 0, ms: 0 };
    entry.count++; entry.ms += ms;
    window.__radarProfile = profile;
  };
  function activateInventory(data, partial = false, binding = null) {
      inventoryPartial = partial;
      if (!partial) {
        bindIntelligence(binding);
        recommendationIndex = null;
        recommendationCatalog = data.collectedJobs;
        recommendationBinding = binding;
      }
      const indexing = performance.now();
      if (!validatePublicData(data)) throw new Error("public data failed schema validation");
      data = prepareDashboardSnapshot(dashboardInventory(data), true);
      appState.data = data;
      renderTracker();
      if (!partial) for (const refresh of refreshDigests) refresh();
      appState.discovery = completeJobs(data, discoveryJobs(data));
      if (!partial && selectedJobs.size) {
        const availableIds = new Set(completeJobs(data).map(job => job.id));
        selectedJobs = new Set([...selectedJobs].filter(id => availableIds.has(id)));
      }
      if (!partial) saveSelection();
      if (scoreFile) scoreFile.disabled = false;
      populateFilters(data);
      record("indexing", performance.now() - indexing);
      const rendering = performance.now();
      renderTable("shortlist");
      renderTable("collected");
      record("initialRender", performance.now() - rendering);
      if (partial) {
        const status = document.querySelector("#shortlist-load-status");
        if (status) status.textContent += " · Loading remaining postings and full-text index…";
      } else void loadPersonalAssessments();
  }
  const load = async () => {
    if (typeof Worker !== "undefined") {
      try {
        discoveryClient = createDiscoveryClient(document.baseURI, data => {
          try { activateInventory(data, true); return appState.discovery.length; }
          catch { return 0; /* Wait for the complete validated snapshot. */ }
        }, record);
        const data = await discoveryClient.ready;
        if (!data.collectedJobs.some(job => job.__lazyDescription)) {
          discoveryClient.close(); discoveryClient = null;
        }
        activateInventory(data, false, discoveryClient.binding);
        window.__discoveryReady = true;
        return;
      } catch {
        discoveryClient?.close(); discoveryClient = null;
        textResults.clear(); hydrated.clear();
      }
    }
    let binding = null;
    const data = await loadPublicInventory(document.baseURI, fetch, record, {
      manifest: manifest => {
        binding = { generatedAt: manifest.document.generatedAt, parts: manifest.parts.map(p => p.hash).join("\n") };
      }
    });
    activateInventory(data, false, binding);
  };
  void load()
    .catch(() => {
      publication.textContent = "Last updated: unavailable";
      publication.dataset.verified="false";
      for (const name of Object.keys(views)) {
        const status = document.querySelector(`#${name}-load-status`);
        const tbody = document.querySelector(`#${name}-job-rows`);
        if (status) status.textContent = "Validated job data is currently unavailable.";
        const empty = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = TABLE_COLUMNS.length + 3;
        cell.textContent = "The public data file could not be loaded or did not pass validation.";
        empty.append(cell);
        tbody?.replaceChildren(empty);
      }
    });
}

if (typeof document !== "undefined") initialize();



