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
  { key: "source", label: "Source board" },
  { key: "location", label: "Location" },
  { key: "workplace", label: "Work style" },
  { key: "geography", label: "EU eligibility" },
  { key: "rating", label: "Glassdoor" },
  { key: "status", label: "Status" },
  { key: "sourceFreshness", label: "Source last succeeded" },
];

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

export function validatePublicData(data) {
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

function mapsFor(data) {
  return {
    companies: new Map(data.companies.map((company) => [company.id, company])),
    sources: new Map(data.sources.map((source) => [`${source.ats}:${source.boardId}`, source])),
  };
}

export function columnValue(job, maps, key) {
  const company = maps.companies.get(job.companyId);
  const source = maps.sources.get(`${job.source}:${job.boardId}`);
  switch (key) {
    case "company": return company?.name ?? "";
    case "title": return job.title ?? "";
    case "source": return `${job.source ?? ""}:${job.boardId ?? ""}`;
    case "location": return job.locationOriginal ?? "";
    case "workplace": return job.workplace ?? "unknown";
    case "geography": return job.geographyDecision ?? "uncertain";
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

export function filterJobs(data, filters = {}, collection = data?.jobs) {
  if (!validatePublicData(data)) return [];
  if (!Array.isArray(collection)) return [];
  const maps = mapsFor(data);
  const query = String(filters.query ?? "").trim().toLocaleLowerCase();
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
    if (filters.workplace && job.workplace !== filters.workplace) return false;
    if (filters.geography && job.geographyDecision !== filters.geography) return false;
    if (filters.status && job.status !== filters.status) return false;
    if (filters.roleFit && job.roleFit !== filters.roleFit) return false;
    if (filters.rating === "known" && rating == null) return false;
    if (filters.rating === "unknown" && rating != null) return false;
    if (minimumRating != null && (!Number.isFinite(minimumRating) || rating == null || rating < minimumRating)) return false;
    if (filters.paidOnly && isUnknown(job.salaryOriginal)) return false;
    if (filters.keywords && !matchesKeywords(job, filters.keywords)) return false;
    if (salaryQuery && !String(job.salaryOriginal ?? "").toLocaleLowerCase().includes(salaryQuery)) return false;
    if (query) {
      const searchable = [
        company?.name, job.title, job.descriptionText, job.locationOriginal,
        job.salaryOriginal, job.workplace, job.geographyDecision, job.status,
        job.roleFit, job.roleFitReason, ...(Array.isArray(job.roleFitEvidence) ? job.roleFitEvidence : []),
        job.source, job.boardId, company?.ratingEvidence, company?.identityEvidence,
      ].filter((value) => typeof value === "string").join(" ").toLocaleLowerCase();
      if (!searchable.includes(query)) return false;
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
  return data.collectedJobs.filter(job => ["active", "pending_absence"].includes(job.status));
}

// Retained for the optional legacy browser-only matcher; public discovery does
// not apply candidate geography/workplace assumptions.
export function careerEligibility(job) {
  if (job.geographyDecision === "excluded" || ["onsite", "hybrid"].includes(job.workplace)) return "excluded";
  return job.geographyDecision === "match" ? "eligible" : "uncertain";
}

export function coverageCounts(data) {
  const buckets = new Map([["All sources", [0, 0, 0, 0, 0]]]);
  for (const job of data.collectedJobs) {
    const source = job.source;
    if (!buckets.has(source)) buckets.set(source, [0, 0, 0, 0, 0]);
    const stages = [true, ["active", "pending_absence"].includes(job.status),
      Boolean(job.descriptionText?.trim()), Boolean(job.salaryOriginal?.trim()), Boolean(job.locationOriginal?.trim())];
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

export async function scoresForJobs(document, jobs, profileFingerprint = null) {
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
  const verified = await Promise.all(jobs.map(async (job) => {
    const item = scores.get(job.id);
    return item?.fingerprint === await matchFingerprint(job) ? [job.id, item.score] : null;
  }));
  return new Map(verified.filter(Boolean));
}

function matchesKeywords(job, query) {
  const content = new Set([...words(job.title), ...words(job.descriptionText)]);
  return words(query).every(word => content.has(word) || content.has(`${word}s`));
}

const CURRENCIES = { "€": "EUR", "£": "GBP", "$": "$", "US$": "USD", "CA$": "CAD", "C$": "CAD", "A$": "AUD" };
const SALARY_AMOUNT = /^(?:((?:US|CA|C|A)?\$|€|£|[A-Z]{3})\s*)?(\d{1,3}(?:[., \u00a0\u202f]\d{3})+|\d+(?:[.,]\d+)?)\s*([kKmM])?(?:\s*([A-Z]{3}|€|£|\$)\b|\s*([€£$]))?(?=$|[\s–—+/-])/u;

function salaryRank(text) {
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

export function annualEurLowerBound(salary) {
  const parsed = salaryRank(salary);
  const annual = /(?:\bper\s+year\b|\/\s*(?:year|yr)\b|\bannual(?:ly)?\b|\byearly\b|\bp\.a\.)/i.test(salary ?? "");
  return parsed?.currency === "EUR" && parsed.period === "annual" && annual ? parsed.amount : null;
}

const EUROPE_COUNTRIES = "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE GB IS LI NO CH".split(" ");
const countryNames = new Intl.DisplayNames(["en"], { type: "region" });

export function profileCountries() {
  return EUROPE_COUNTRIES.map(code => [code, countryNames.of(code)]).sort((a, b) => a[1].localeCompare(b[1]));
}

export function evaluateProfilePreferences(job, preferences) {
  const criteria = [];
  const arrangement = job.workplace ?? "unknown";
  const location = String(job.location ?? "").toLowerCase().replace(/\bremote\b/g, "").replace(/^[\s,–—-]+|[\s,–—-]+$/g, "");
  const country = preferences.country;
  if (country) {
    const name = countryNames.of(country);
    const listed = EUROPE_COUNTRIES.find(code => countryNames.of(code).toLowerCase() === location);
    const status = listed === country ? "met" : listed || job.geographyDecision === "excluded" ? "excluded" : "uncertain";
    criteria.push({ status, label: status === "met" ? `${name} listed`
      : listed ? `${countryNames.of(listed)} listed`
      : status === "excluded" ? "Outside target geography" : `Hiring in ${name} needs checking` });
  } else {
    const geography = job.geographyDecision ?? "uncertain";
    criteria.push({ status: geography === "match" ? "met" : geography,
      label: geography === "match" ? "Europe eligible" : geography === "excluded" ? "Outside target geography" : "Europe eligibility to verify" });
  }
  if (preferences.arrangement !== "any") {
    const met = arrangement === "remote" || (preferences.arrangement === "remote-hybrid" && arrangement === "hybrid");
    criteria.push({ status: met ? "met" : arrangement === "unknown" ? "uncertain" : "excluded",
      label: arrangement === "unknown" ? "Work arrangement to verify" : `${arrangement[0].toUpperCase()}${arrangement.slice(1)} listed` });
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

export function sortJobs(data, jobs, sortKey = "title", direction = "asc") {
  if (!validatePublicData(data)) return [];
  const maps = mapsFor(data);
  const multiplier = direction === "desc" ? -1 : 1;
  const ranks = sortKey === "salary" ? new Map(jobs.map((job) => [job, salaryRank(job.salaryOriginal)])) : null;
  return [...jobs].sort((left, right) => {
    if (ranks) {
      const first = ranks.get(left);
      const second = ranks.get(right);
      if (Boolean(first) !== Boolean(second)) return first ? -1 : 1;
      if (first && second) {
        const comparison = first.group.localeCompare(second.group) || (first.amount - second.amount) * multiplier;
        if (comparison) return comparison;
      }
    }
    const leftValue = columnValue(left, maps, sortKey);
    const rightValue = columnValue(right, maps, sortKey);
    const leftUnknown = isUnknown(leftValue);
    const rightUnknown = isUnknown(rightValue);
    if (leftUnknown !== rightUnknown) return leftUnknown ? 1 : -1;
    if (!ranks && !leftUnknown) {
      const comparison = typeof leftValue === "number" && typeof rightValue === "number"
        ? leftValue - rightValue
        : String(leftValue).localeCompare(String(rightValue), undefined, { numeric: true, sensitivity: "base" });
      if (comparison !== 0) return comparison * multiplier;
    }
    return String(left.title).localeCompare(String(right.title), undefined, { sensitivity: "base" })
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

function sourceLabel(source, board) {
  if (source === "remote_rocketship") return ({ test: "Remote Rocketship · Test", manual: "Remote Rocketship · Manual" })[board] ?? "Remote Rocketship";
  if (source === "nofluffjobs") return "No Fluff Jobs";
  if (source === "wellfound") return "Wellfound";
  if (source === "All sources") return source;
  return `${source.toUpperCase()} · ${board}`;
}

function formatColumn(job, maps, key) {
  const company = maps.companies.get(job.companyId);
  const value = columnValue(job, maps, key);
  switch (key) {
    case "workplace": return WORKPLACE_LABELS[job.workplace] ?? WORKPLACE_LABELS.unknown;
    case "source": return sourceLabel(job.source, job.boardId);
    case "geography": return GEOGRAPHY_LABELS[job.geographyDecision] ?? "Uncertain";
    case "salary": return job.salaryOriginal || "Not listed";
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

function renderSourceChecks(sources) {
  const list = document.querySelector("#source-list");
  if (!list) return;
  const rows = sources.map((source) => {
    const item = document.createElement("li");
    const label = sourceLabel(source.ats, source.boardId);
    let status;
    if (source.complete && source.lastSuccessfulAt) {
      status = `Complete ? ${source.jobCount ?? "?"} source postings ? ${formatDate(source.lastSuccessfulAt)}`;
    } else if (source.lastSuccessfulAt) {
      status = `Latest attempt incomplete ? last complete success ${formatDate(source.lastSuccessfulAt)}`;
    } else {
      status = "No complete successful observation";
    }
    item.textContent = `${label}: ${status}`;
    return item;
  });
  list.replaceChildren(...rows);
}

function addDetailField(parent, label, value) {
  const item = document.createElement("div");
  item.className = "detail-field";
  appendText(item, "dt", label);
  appendText(item, "dd", value || "Not provided");
  parent.append(item);
}

function renderDetails(job, company, source) {
  const content = document.createElement("div");
  content.className = "detail-content";
  const grid = document.createElement("dl");
  grid.className = "detail-grid";
  addDetailField(grid, "Job ID", job.id);
  addDetailField(grid, "External source ID", job.sourceJobId);
  addDetailField(grid, "Employment / contract type", [job.employmentType, job.contractType].filter(Boolean).join(" · ") || null);
  addDetailField(grid, "Location as listed", job.locationOriginal);
  addDetailField(grid, "Source workplace label", job.sourceWorkplaceType);
  addDetailField(grid, "Source remote flag", job.sourceIsRemote === null ? null : String(job.sourceIsRemote));
  addDetailField(grid, "Interpreted work style", WORKPLACE_LABELS[job.workplace] ?? "Unspecified");
  addDetailField(grid, "Workplace evidence", job.workplaceEvidence);
  addDetailField(grid, "EU eligibility", GEOGRAPHY_LABELS[job.geographyDecision] ?? "Uncertain");
  addDetailField(grid, "Eligibility evidence", job.geographyEvidence);
  addDetailField(grid, "Geography decision basis", job.geographyReason);
  addDetailField(grid, "Salary as published", job.salaryOriginal);
  const normalizedSalary = job.annualEurMin === null || job.annualEurMin === undefined
    ? null
    : `${new Intl.NumberFormat(undefined, { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(job.annualEurMin)}${job.annualEurMax && job.annualEurMax !== job.annualEurMin ? ` – ${new Intl.NumberFormat(undefined, { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(job.annualEurMax)}` : ""} / year`;
  addDetailField(grid, "Normalized annual EUR gross (only when source says gross)", normalizedSalary);
  addDetailField(grid, "Salary basis", job.salaryBasis ?? "unknown");
  addDetailField(grid, "Salary disclosure", job.salaryDisclosureStatus?.replaceAll("_", " "));
  addDetailField(grid, "First seen", job.firstSeenAt ? formatDate(job.firstSeenAt) : null);
  addDetailField(grid, "Last seen", job.lastSeenAt ? formatDate(job.lastSeenAt) : null);
  addDetailField(grid, "Status", ({ active: "Active", pending_absence: "Pending review", closed: "Closed" })[job.status] ?? "Unknown");
  addDetailField(grid, "Closure reason", job.closureReason);
  addDetailField(grid, "Source", sourceLabel(job.source, job.boardId));
  if (Array.isArray(job.sourceProvenance) && job.sourceProvenance.length > 1) {
    addDetailField(grid, "Also found on", job.sourceProvenance
      .filter((item) => item.source !== job.source || item.boardId !== job.boardId)
      .map((item) => sourceLabel(item.source, item.boardId)).join(", "));
  }
  addDetailField(grid, "Last complete source observation", source?.lastSuccessfulAt ? formatDate(source.lastSuccessfulAt) : null);
  addDetailField(grid, "Career Radar fit", ({ strong: "Strong match", adjacent: "Product-adjacent", not_relevant: "Not a match", not_screened: "Not screened" })[job.roleFit] ?? "Not screened");
  addDetailField(grid, "Role family", job.roleFamily?.replaceAll("_", " "));
  addDetailField(grid, "Fit rationale", job.roleFitReason);
  addDetailField(grid, "Fit evidence", Array.isArray(job.roleFitEvidence) ? job.roleFitEvidence.join("\n\n") : null);
  content.append(grid);

  const description = document.createElement("section");
  description.className = "detail-description";
  const rocketship = job.source === "remote_rocketship";
  appendText(description, "h3", rocketship ? "Listing notes" : "Full description");
  appendText(description, "p", job.descriptionText, "description-text");
  content.append(description);

  const links = document.createElement("div");
  links.className = "detail-links";
  appendSafeLink(links, job.applyUrl, rocketship ? "Open Remote Rocketship listing" : "Open application", "primary-link");
  if (!rocketship) appendSafeLink(links, job.jobUrl, "Open source posting", "secondary-link");
  appendSafeLink(links, company?.website, "Company website", "secondary-link");
  appendSafeLink(links, company?.glassdoorProfileUrl, "Glassdoor profile", "secondary-link");
  content.append(links);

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
    content.append(rating);
  }
  return content;
}

function initialize() {
  const publication = document.querySelector("#publication-time");
  if (!publication) return;
  const filterNames = ["keywords", "paidOnly", "query", "company", "source", "workplace", "geography", "status", "salary", "rating", "minimumRating", "showClosed"];
  const defaultFilters = () => ({ query: "", company: "", source: "", workplace: "", geography: "", status: "", salary: "", rating: "", minimumRating: "", showClosed: false });
  const pageSize = 50;
  const views = {
    shortlist: { collection: "discovery", filters: defaultFilters(), sortKey: "salary", direction: "desc", expanded: new Set(), limit: pageSize },
    collected: { collection: "collectedJobs", filters: { ...defaultFilters(), showClosed: true }, sortKey: "title", direction: "asc", expanded: new Set(), limit: pageSize },
  };
  const controls = Object.fromEntries(Object.keys(views).map((name) => [name, Object.fromEntries(
    filterNames.map((key) => [key, document.querySelector(`#${name}-${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`)]),
  )]));

  function updateFilters(name) {
    views[name].limit = pageSize;
    for (const key of filterNames) {
      const control = controls[name][key];
      if (control) views[name].filters[key] = control.type === "checkbox" ? control.checked : control.value;
    }
    renderTable(name);
  }

  document.querySelectorAll("[data-keywords]").forEach((button) => {
    button.addEventListener("click", () => {
      controls.shortlist.keywords.value = button.dataset.keywords;
      updateFilters("shortlist");
    });
  });

  for (const name of Object.keys(views)) {
    for (const control of Object.values(controls[name])) {
      control?.addEventListener(control.matches("select, [type=checkbox]") ? "change" : "input", () => updateFilters(name));
    }
    document.querySelector(`#${name}-clear-filters`)?.addEventListener("click", () => {
      for (const control of Object.values(controls[name])) {
        if (!control) continue;
        if (control.type === "checkbox") control.checked = control.defaultChecked;
        else control.value = "";
      }
      updateFilters(name);
    });
    const tbody = document.querySelector(`#${name}-job-rows`);
    const sortControl = document.querySelector(`#${name}-compact-sort`);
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
      views[name].limit = pageSize;
      renderTable(name);
    });
    document.querySelector(`#${name}-show-more`)?.addEventListener("click", () => {
      const firstNewRow = views[name].limit;
      views[name].limit += pageSize;
      renderTable(name);
      tbody.querySelectorAll("tr[data-job-id]")[firstNewRow]?.querySelector("a, button")?.focus();
    });
    tbody?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-open-job]");
      if (!button) return;
      const id = button.dataset.openJob;
      if (views[name].expanded.has(id)) views[name].expanded.delete(id);
      else views[name].expanded.add(id);
      renderTable(name);
      [...tbody.querySelectorAll("[data-open-job]")].find((item) => item.dataset.openJob === id)?.focus();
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
      current.limit = pageSize;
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
    });
  });

  function populateFilters(data) {
    for (const name of Object.keys(views)) {
      const companyFilter = controls[name].company;
      const sourceFilter = controls[name].source;
      for (const company of [...data.companies].sort((a, b) => a.name.localeCompare(b.name))) {
        const option = document.createElement("option");
        option.value = company.id;
        option.textContent = company.name;
        companyFilter?.append(option);
      }
      if (name === "shortlist") {
        const providers = [...new Set(data.sources.map((source) => source.ats))].sort();
        for (const provider of providers) {
          const option = document.createElement("option");
          option.value = provider;
          option.textContent = sourceLabel(provider, "");
          sourceFilter?.append(option);
        }
      }
      for (const source of data.sources) {
        const option = document.createElement("option");
        option.value = `${source.ats}:${source.boardId}`;
        option.textContent = source.ats === "remote_rocketship" && source.boardId === "daily" && name === "shortlist"
          ? "Remote Rocketship · Daily collection" : sourceLabel(source.ats, source.boardId);
        sourceFilter?.append(option);
      }
    }
    renderSourceChecks(data.sources);
    const coverage = document.querySelector("#coverage-rows");
    if (coverage) {
      coverage.replaceChildren();
      for (const [source, counts] of coverageCounts(data)) {
        const row = appendText(coverage, "tr", "");
        const header = appendText(row, "th", sourceLabel(source, ""));
        header.scope = "row";
        counts.forEach(count => appendText(row, "td", count.toLocaleString()));
      }
    }
    if (data.sources.some((source) => source.ats === "remote_rocketship" && source.boardId === "test")) {
      const notice = document.querySelector("#testing-notice");
      if (notice) notice.hidden = false;
    }
    publication.textContent = formatDate(data.lastSuccessfulPublicationAt) === "Not recorded"
      ? "No successful publication recorded."
      : `Last successful publication: ${formatDate(data.lastSuccessfulPublicationAt)}`;
    const collectedCount = document.querySelector("#collected-count");
    if (collectedCount) collectedCount.textContent = `${data.collectedJobs.length.toLocaleString()} collected postings`;
  }

  function renderTable(name) {
    const data = appState.data;
    const current = views[name];
    const tbody = document.querySelector(`#${name}-job-rows`);
    const status = document.querySelector(`#${name}-load-status`);
    if (!data || !current || !tbody || !status) return;
    const maps = mapsFor(data);
    const collection = current.collection === "discovery" ? appState.discovery : data[current.collection];
    const filtered = filterJobs(data, current.filters, collection);
    const sorted = sortJobs(data, filtered, current.sortKey, current.direction);
    const rows = [];
    for (const job of sorted.slice(0, current.limit)) {
      const row = document.createElement("tr");
      row.dataset.jobId = job.id;
      row.setAttribute("role", "row");
      for (const column of TABLE_COLUMNS) {
        const cell = document.createElement("td");
        cell.setAttribute("role", "cell");
        cell.dataset.column = column.key;
        const value = formatColumn(job, maps, column.key);
        if (column.key === "rating") cell.className = value === "Not rated" ? "muted-cell" : "rating-cell";
        if (column.key === "status") cell.className = `status-cell status-${job.status}`;
        if (column.key === "geography") cell.className = `geo-cell geo-${job.geographyDecision}`;
        if (column.key === "title") cell.className = "title-cell";
        if (column.key === "rating" && value !== "Not rated") {
          renderGlassdoorRating(cell, maps.companies.get(job.companyId), columnValue(job, maps, "rating"));
        } else {
          cell.textContent = value;
          if (column.key === "title") {
            const link = appendSafeLink(cell, job.jobUrl ?? job.applyUrl, value, "job-title-link");
            if (link) cell.replaceChildren(link);
            if (name === "shortlist" && appState.scores !== null) {
              const score = appState.scores.get(job.id);
              appendText(cell, "span", score === undefined ? "Match score unavailable" : `Qualification match ${score}/100`, "match-score");
            }
          }
        }
        row.append(cell);
      }
      const actionCell = document.createElement("td");
      actionCell.className = "details-action";
      actionCell.setAttribute("role", "cell");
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
        cell.colSpan = TABLE_COLUMNS.length + 1;
        cell.append(renderDetails(job, maps.companies.get(job.companyId), maps.sources.get(`${job.source}:${job.boardId}`)));
        detailRow.append(cell);
        rows.push(detailRow);
      }
    }
    if (!sorted.length) {
      const empty = document.createElement("tr");
      empty.className = "empty-row";
      const cell = document.createElement("td");
      cell.colSpan = TABLE_COLUMNS.length + 1;
      cell.textContent = collection.length === 0
        ? (name === "collected" ? "No postings have been collected from the configured boards yet." : "No open postings are available in this snapshot. Browse all collected postings or adjust your filters.")
        : "No positions match these filters. Choose Clear filters to reset this table.";
      empty.append(cell);
      rows.push(empty);
    }
    tbody.replaceChildren(...rows);
    const tableName = name === "collected" ? "collected postings" : "open postings";
    const shown = Math.min(current.limit, sorted.length);
    const matches = sorted.length < collection.length ? ` (${collection.length.toLocaleString()} total)` : "";
    status.textContent = `Showing ${shown.toLocaleString()} of ${sorted.length.toLocaleString()} ${tableName}${matches} · sorted by ${TABLE_COLUMNS.find((column) => column.key === current.sortKey)?.label ?? current.sortKey} (${current.direction === "asc" ? "ascending" : "descending"})`;
    const more = document.querySelector(`#${name}-show-more`);
    if (more) more.hidden = shown >= sorted.length;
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

  const appState = { data: null, discovery: [], scores: null };
  const scoreFile = document.querySelector("#private-match-file");
  const scoreStatus = document.querySelector("#private-match-status");
  if (scoreFile) scoreFile.disabled = true;
  const clearPrivateScores = () => {
    if (!scoreFile?.value && !appState.scores) return;
    scoreFile.value = "";
    appState.scores = null;
    scoreStatus.textContent = "Profile changed. Import scores for your current qualifications.";
    renderTable("shortlist");
  };
  window.addEventListener("career-profile-changed", clearPrivateScores);
  if (typeof BroadcastChannel !== "undefined") {
    const profileChannel = new BroadcastChannel("career-radar-profile");
    profileChannel.addEventListener("message", clearPrivateScores);
  }
  scoreFile?.addEventListener("change", async () => {
    const file = scoreFile.files?.[0];
    if (!file) return;
    try {
      if (file.size > 1_000_000) throw new Error("Score file is too large.");
      const local = document.querySelector('meta[name="career-profile-backend"]')?.content === "local";
      const fingerprint = local || !document.querySelector("#profile-tab") ? null
        : await (await import("./profile-browser.mjs")).browserProfileFingerprint();
      const scores = await scoresForJobs(JSON.parse(await file.text()), appState.discovery, fingerprint);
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
  const url = new URL("./data/jobs.json", document.baseURI);
  fetch(url, { headers: { Accept: "application/json" } })
    .then((response) => {
      if (!response.ok) throw new Error("public data unavailable");
      return response.json();
    })
    .then((data) => {
      if (!validatePublicData(data)) throw new Error("public data failed schema validation");
      appState.data = data;
      appState.discovery = discoveryJobs(data);
      if (scoreFile) scoreFile.disabled = false;
      populateFilters(data);
      renderTable("shortlist");
      renderTable("collected");
    })
    .catch(() => {
      publication.textContent = "No successful publication recorded.";
      for (const name of Object.keys(views)) {
        const status = document.querySelector(`#${name}-load-status`);
        const tbody = document.querySelector(`#${name}-job-rows`);
        if (status) status.textContent = "Validated job data is currently unavailable.";
        const empty = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = TABLE_COLUMNS.length + 1;
        cell.textContent = "The public data file could not be loaded or did not pass validation.";
        empty.append(cell);
        tbody?.replaceChildren(empty);
      }
    });
}

if (typeof document !== "undefined") initialize();
