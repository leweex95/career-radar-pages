import { careerEligibility, compareCandidateMatches, profileCountries, validatePublicData } from "./app.mjs";
import { extractCandidateProfile, renderCandidateReport, validateCandidateProfile } from "./candidate-intelligence.mjs";

const MAX_TEXT = 80_000;
const MAX_FILE = 8_000_000;
const OPEN_STATUSES = new Set(["active", "pending_absence"]);
const ENTRY = "current";
const ACTIVE_KEY = "__active_candidate_profile__";
const RANK_VERSION = 4;
const COUNTRY_OPTIONS = profileCountries();
let database;
let rulePromise;

function openStorage() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("career-radar-profile", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("profiles");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error("Browser storage is unavailable. Allow site data to save your profile."));
    request.onblocked = () => reject(new Error("Close other Career Radar tabs and reload to use browser storage."));
  });
  return database;
}

function getValue(transaction, key) {
  return new Promise((resolve, reject) => {
    const request = transaction.objectStore("profiles").get(key);
    request.onsuccess = () => resolve(request.result ?? null);
    request.onerror = () => reject(new Error("Your saved career profile could not be opened."));
  });
}

async function activeProfileKey() {
  const db = await openStorage();
  const readonly = db.transaction("profiles");
  const [current, legacy] = await Promise.all([getValue(readonly, ACTIVE_KEY), getValue(readonly, ENTRY)]);
  if (typeof current === "string" && current) return current;
  if (!legacy) return null;
  const profile = legacy.profile || {};
  const candidate = profile.candidate_profile || extractCandidateProfile({
    cvText: profile.cv_text || "", linkedinText: [profile.linkedin_text, profile.linkedin_api_text].filter(Boolean).join("\n"),
    manualText: profile.manual_text || "",
    targets: profile.targets || "", filename: profile.filename || "CV",
  });
  const id = candidate.profile_id;
  const write = db.transaction("profiles", "readwrite");
  const objects = write.objectStore("profiles");
  objects.put({ ...legacy, profile: { ...profile, candidate_profile: candidate } }, id);
  objects.put(id, ACTIVE_KEY);
  objects.delete(ENTRY);
  await new Promise((resolve, reject) => {
    write.oncomplete = resolve;
    write.onabort = () => reject(new Error("The browser could not migrate your saved profile."));
  });
  return id;
}

async function storedProfile() {
  const db = await openStorage();
  const key = await activeProfileKey();
  if (!key) return null;
  return getValue(db.transaction("profiles"), key);
}

async function store(record, key = null) {
  const db = await openStorage();
  key ||= await activeProfileKey() || record.profile?.candidate_profile?.profile_id || ENTRY;
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("profiles", "readwrite");
    const objects = transaction.objectStore("profiles");
    objects.put(record, key);
    if (key !== ENTRY) objects.put(key, ACTIVE_KEY);
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(new Error("The browser could not save your profile. Check your site storage settings."));
  });
}

export async function listBrowserProfiles() {
  const db = await openStorage();
  const active = await activeProfileKey();
  const transaction = db.transaction("profiles");
  const objects = transaction.objectStore("profiles");
  const rows = await Promise.all(["getAllKeys", "getAll"].map(method => new Promise((resolve, reject) => {
    const request = objects[method]();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error("Saved candidate profiles could not be listed."));
  })));
  const [keys, records] = rows;
  return keys.flatMap((key, index) => {
    const record = records[index];
    const candidate = record?.profile?.candidate_profile;
    if (key === ACTIVE_KEY || key === ENTRY || !candidate) return [];
    return [{ id: key, name: candidate.profile_name || "Candidate profile", profileVersion: candidate.profile_version || 1, active: key === active }];
  }).sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
}

export async function createBrowserProfile() {
  const id = crypto.randomUUID();
  const db = await openStorage();
  await new Promise((resolve, reject) => {
    const transaction = db.transaction("profiles", "readwrite");
    transaction.objectStore("profiles").put(id, ACTIVE_KEY);
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(new Error("A new candidate profile could not be started."));
  });
  return id;
}

export async function setActiveBrowserProfile(id) {
  if (typeof id !== "string" || !id) throw new Error("Select a valid candidate profile.");
  const db = await openStorage();
  await new Promise((resolve, reject) => {
    const transaction = db.transaction("profiles", "readwrite");
    transaction.objectStore("profiles").put(id, ACTIVE_KEY);
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(new Error("The selected profile could not be activated."));
  });
}

export async function activateBrowserProfile(id) {
  const db = await openStorage();
  const value = await getValue(db.transaction("profiles"), id);
  if (!value) throw new Error("That saved candidate profile is unavailable in this browser.");
  await setActiveBrowserProfile(id);
  return readBrowserProfile();
}

function exclusive(action) {
  return globalThis.navigator?.locks ? navigator.locks.request("career-radar-profile", action) : action();
}

function linkedinUrl(raw) {
  const value = raw.trim();
  if (!value) return "";
  try {
    const parsed = new URL(value.includes("://") ? value : `https://${value}`);
    if (parsed.protocol === "https:" && /^(?:[a-z]{2,3}\.)?linkedin\.com$/.test(parsed.hostname)
        && !parsed.port && !parsed.username && !parsed.password && /^\/in\/[^/]+\/?$/.test(parsed.pathname)) {
      return `https://www.linkedin.com${parsed.pathname.replace(/\/$/, "")}/`;
    }
  } catch {
    // Invalid input is reported consistently below.
  }
  throw new Error("Enter a LinkedIn personal profile URL such as linkedin.com/in/name.");
}

// PDF.js sometimes omits hasEOL, especially in positioned CV layouts.
// Preserve source order (not a global column re-sort); restore physical line
// breaks when successive baselines differ. Never join separate date rows.
export function pdfTextLines(items) {
  let text = "", previous = null;
  for (const item of items) {
    if (typeof item.str !== "string") continue;
    const position = Array.isArray(item.transform) ? item.transform : null;
    const y = position?.[5];
    const height = Math.abs(item.height || position?.[3] || 10);
    if (previous && Number.isFinite(y) && Number.isFinite(previous.y)
        && Math.abs(y - previous.y) > Math.max(2, Math.min(height, previous.height) * .55)
        && !text.endsWith("\n")) text = text.trimEnd() + "\n";
    text += item.str + (item.hasEOL ? "\n" : " ");
    if (item.str.trim()) previous = { y, height };
  }
  return text;
}

async function extract(file) {
  if (!file.size || file.size > MAX_FILE) throw new Error("Choose a nonempty CV up to 8 MB.");
  const suffix = file.name.split(".").pop().toLowerCase();
  let text = "";
  try {
    if (suffix === "pdf") {
      const { GlobalWorkerOptions, getDocument } = await import("./vendor/pdf.mjs");
      GlobalWorkerOptions.workerSrc = new URL("./vendor/pdf.worker.mjs", import.meta.url).href;
      const task = getDocument({
        data: await file.arrayBuffer(), isEvalSupported: false, useWasm: false, disableFontFace: true,
      });
      try {
        const document = await task.promise;
        if (document.numPages > 40) throw new Error("Use a PDF with at most 40 pages.");
        const pages = [];
        for (let index = 1; index <= document.numPages; index++) {
          const page = await document.getPage(index);
          const content = await page.getTextContent();
          pages.push(pdfTextLines(content.items));
        }
        text = pages.join("\n");
      } finally {
        await task.destroy();
      }
    } else if (suffix === "docx") {
      const { unzipSync, strFromU8 } = await import("./vendor/fflate.mjs");
      const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
        filter: item => item.name === "word/document.xml" && item.originalSize <= 4_000_000,
      });
      const entry = entries["word/document.xml"];
      if (!entry) throw new Error("Could not read the DOCX document content.");
      const xml = new DOMParser().parseFromString(strFromU8(entry), "application/xml");
      const ns = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
      text = Array.from(xml.getElementsByTagNameNS(ns, "p"), paragraph =>
        Array.from(paragraph.getElementsByTagNameNS(ns, "t"), node => node.textContent).join("")).join("\n");
    } else if (suffix === "txt" || suffix === "md") {
      text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
    } else {
      throw new Error("Supported CV formats are PDF, DOCX, TXT, and Markdown.");
    }
  } catch (error) {
    if (error.name === "PasswordException") throw new Error("Choose an unencrypted PDF.");
    if (/Supported CV|at most 40|DOCX document content/.test(error.message)) throw error;
    throw new Error("Could not read the CV. Try a text-based PDF, DOCX, or TXT.");
  }
  text = text.trim().replace(/\r\n/g, "\n").replaceAll("\0", "");
  if (!text) throw new Error("The CV contains no readable text. Use an OCR-exported PDF, DOCX, or TXT.");
  if (text.length > MAX_TEXT) throw new Error("The extracted CV text is too long.");
  return text;
}

async function currentJobs() {
  const response = await fetch("./data/jobs.json", { cache: "no-cache" });
  if (!response.ok) throw new Error("Job listings are temporarily unavailable.");
  const data = await response.json();
  if (!validatePublicData(data)) throw new Error("The dashboard returned invalid job listings.");
  return data;
}

function readRules() {
  rulePromise ??= fetch("./profile-rules.json").then(async (response) => {
    if (!response.ok) throw new Error("Career analysis rules could not be loaded.");
    const rules = await response.json();
    const patterns = (items) => Object.entries(items).map(([name, expression]) => [name, new RegExp(expression, "i")]);
    return { skills: patterns(rules.skills), roles: patterns(rules.roles), sections: rules.sections };
  }).catch(error => {
    rulePromise = undefined;
    throw error;
  });
  return rulePromise;
}

function describeProfile(profile, { skills, roles }) {
  const structured = validateCandidateProfile(profile.candidate_profile);
  const evidence = structured.technical_skills.flatMap(item => item.evidence.map(proof => proof.quote)).join("\n");
  const found = new Set(skills.filter(([, pattern]) => pattern.test(evidence)).map(([name]) => name));
  const duties = structured.experience.flatMap(role => role.responsibilities).map(item => item.statement).join("\n");
  const rolePatterns = roles.filter(([, pattern]) => pattern.test(duties));
  const targetPatterns = roles.filter(([, pattern]) => pattern.test(profile.targets));
  const markdown = renderCandidateReport(structured) + "\n## Matching and evidence gaps\n\n"
    + "- Qualifications come from supported claims; preferences and employment constraints are separate.\n"
    + "- Confirm unknowns, dates, and inferred competencies before relying on them for a match.\n"
    + "- Listings with limited source text can have incomplete matches. Check the original requirements.\n";
  return { markdown, found, rolePatterns, targetPatterns };
}

export function browserConstraintOutcomes(job, constraints = {}) {
  const result = {};
  const contains = (value, actual) => new RegExp(`(^|[^\\p{L}\\p{N}])${String(value).replace(/[.*+?^${}()|[\\]\\\\]/g, "\\$&")}($|[^\\p{L}\\p{N}])`, "iu").test(actual);
  const checkLocation = (expected, actual) => expected.some(value => {
    const target = String(value).trim().toLowerCase();
    if (contains(target, actual)) return true;
    if (["europe", "european"].includes(target)
        && COUNTRY_OPTIONS.some(([code, name]) => contains(code.toLowerCase(), actual) || contains(name.toLowerCase(), actual))) return true;
    return COUNTRY_OPTIONS.some(([code, name]) =>
      (target === code.toLowerCase() || target === name.toLowerCase())
      && (contains(code.toLowerCase(), actual) || contains(name.toLowerCase(), actual)));
  });
  const broadLocation = actual => !actual.trim() || /\b(?:eu|europe|emea|worldwide|global|anywhere)\b/i.test(actual);
  if (constraints.locations?.length) {
    const location = String(job.locationOriginal ?? "").toLowerCase();
    result.geography = { status: checkLocation(constraints.locations, location) ? "satisfied" : broadLocation(location) ? "unknown" : "unsatisfied" };
  }
  if (constraints.workplace_arrangements?.length) {
    const workplace = job.sourceWorkplaceType ?? job.workplace ?? (job.sourceIsRemote ? "remote" : "unknown");
    result.workplace = { status: workplace === "unknown" ? "unknown" : constraints.workplace_arrangements.includes(workplace) ? "satisfied" : "unsatisfied" };
  }
  if (constraints.minimum_salary) {
    const rawMinimum = String(constraints.minimum_salary).match(/\d[\d,.]*/)?.[0];
    let normalizedMinimum = rawMinimum ?? "";
    if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(normalizedMinimum)) normalizedMinimum = normalizedMinimum.replaceAll(",", "");
    else if (/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(normalizedMinimum)) normalizedMinimum = normalizedMinimum.replaceAll(".", "").replace(",", ".");
    else if (normalizedMinimum.includes(",") && !normalizedMinimum.includes(".") && /,\d{3}$/.test(normalizedMinimum)) normalizedMinimum = normalizedMinimum.replaceAll(",", "");
    else if (normalizedMinimum.includes(",") && !normalizedMinimum.includes(".")) normalizedMinimum = normalizedMinimum.replace(",", ".");
    else normalizedMinimum = normalizedMinimum.replaceAll(",", "");
    const minimum = normalizedMinimum ? Number(normalizedMinimum) : NaN;
    const currency = String(constraints.salary_currency ?? "").toUpperCase();
    let salary = null;
    let salaryCurrency = String(job.salaryCurrency ?? "").toUpperCase();
    if (currency === "EUR" && Number.isFinite(job.salaryAnnualEurMin)) {
      salary = job.salaryAnnualEurMin;
      salaryCurrency = "EUR";
    } else if (["year", "yearly", "annual", "annually", "per year"].includes(String(job.salaryPeriod ?? "").toLowerCase())) {
      salary = job.salaryMin;
    }
    const comparable = Number.isFinite(minimum) && Number.isFinite(salary) && currency
      && salaryCurrency === currency && job.salaryBasis === "gross";
    result.salary = { status: !comparable ? "unknown" : salary >= minimum ? "satisfied" : "unsatisfied" };
  }
  if (constraints.remote_eligibility?.length) {
    const evidence = [...(job.hiringCountries ?? []), ...(job.hiringEligibility ?? [])].join(" ").toLowerCase();
    result.remote_eligibility = { status: checkLocation(constraints.remote_eligibility, evidence) ? "satisfied" : broadLocation(evidence) ? "unknown" : "unsatisfied" };
  }
  if (constraints.contract_preferences?.length) {
    const contract = `${job.contractType ?? ""} ${job.employmentType ?? ""}`.toLowerCase();
    result.contract = { status: !contract.trim() ? "unknown" : constraints.contract_preferences.some(value => contract.includes(value.toLowerCase())) ? "satisfied" : "unsatisfied" };
  }
  return result;
}

export function rank(data, profile, skills, found, rolePatterns, targetPatterns = [], _options = {}) {
  const companies = new Map(data.companies.map(company => [company.id, company.name]));
  const targets = profile.targets.toLowerCase().split(/[,;\n]+/).map(x => x.trim()).filter(Boolean);
  const structured = profile.candidate_profile ?? {};
  const open = data.collectedJobs.filter(job => OPEN_STATUSES.has(job.status));
  const matches = open.map(job => {
    const evidence = `${job.title}\n${job.descriptionText}`;
    const required = skills.filter(([, pattern]) => pattern.test(evidence)).map(([name]) => name);
    const matched = required.filter(name => found.has(name));
    const roleSignals = rolePatterns.filter(([, pattern]) => pattern.test(evidence)).map(([name]) => name);
    const preferred = targetPatterns.filter(([, pattern]) => pattern.test(evidence)).map(([name]) => name);
    const preferences = structured.preferences ?? {};
    const prefTerms = [...new Set([...targets, ...(preferences.role_families ?? [])])];
    const preferenceScore = prefTerms.length
      ? Math.round(100 * prefTerms.filter(term => evidence.toLowerCase().includes(term.toLowerCase())).length / prefTerms.length)
      : 50;
    const constraints = browserConstraintOutcomes(job, structured.constraints);
    return {
      id: job.id, title: job.title, company: companies.get(job.companyId), url: job.jobUrl || job.applyUrl,
      assessmentStatus: "unassessed", assessmentFreshness: "not_assessed",
      listingFreshness: "current",
      qualificationScore: null, mandatoryAssessment: "unknown", preferenceScore,
      constraints, retrievalScore: required.length ? matched.length / required.length : (roleSignals.length + preferred.length ? 0.25 : 0),
      eligibility: careerEligibility(job), geographyDecision: job.geographyDecision, location: job.locationOriginal,
      workplace: job.workplace, source: job.source, salary: job.salaryOriginal,
      matched: [...new Set(matched)].sort(), gaps: [], unknown: required.filter(name => !found.has(name)).sort(),
      transferableStrengths: [...new Set(roleSignals)].slice(0, 8),
      explanation: "Evidence-grounded qualification assessment is unavailable in browser-only storage mode.",
    };
  }).sort(compareCandidateMatches);
  const excluded = matches.filter(match => match.eligibility === "excluded"
    || Object.values(match.constraints).some(value => value.status === "unsatisfied")).length;
  return { matches, openCount: open.length, excluded };
}

function view(record, notice = "") {
  if (!record) return { profile: null, matches: [], notice };
  const { cv_text: _privateText, ...profile } = record.profile;
  return { profile, markdown: record.markdown, matches: record.matches, snapshot: record.snapshot,
    openCount: record.openCount, excluded: record.excluded,
    assessmentFreshness: record.assessmentFreshness ?? "not_assessed",
    listingFreshness: record.listingFreshness ?? "current", notice };
}

async function fingerprint(profile) {
  const { found, rolePatterns } = describeProfile(profile, await readRules());
  const qualifications = { strengths: [...found].sort(), role_signals: rolePatterns.map(([name]) => name).sort() };
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(qualifications)));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function browserProfileFingerprint() {
  const record = await storedProfile();
  return record ? fingerprint(record.profile) : null;
}

export async function exportBrowserProfileRecord() {
  const record = await storedProfile();
  if (!record) throw new Error("Save a career profile first.");
  return { profile: record.profile, analysis_markdown: record.markdown || "" };
}

export async function saveImportedProfile(profile, markdown = "") {
  if (!profile || typeof profile.cv_text !== "string") throw new Error("The saved private profile is incomplete.");
  const candidateProfile = profile.candidate_profile || extractCandidateProfile({
    cvText: profile.cv_text, linkedinText: [profile.linkedin_text, profile.linkedin_api_text].filter(Boolean).join("\n"),
    manualText: profile.manual_text || "", targets: profile.targets || "", filename: profile.filename || "CV",
  });
  validateCandidateProfile(candidateProfile);
  const record = { profile: { ...profile, candidate_profile: candidateProfile }, markdown, matches: [], snapshot: null, version: RANK_VERSION };
  await store(record);
  return refreshRanking(record, false);
}

export async function exportBrowserQualifications() {
  const record = await storedProfile();
  if (!record) throw new Error("Save a career profile first.");
  const { found, rolePatterns } = describeProfile(record.profile, await readRules());
  const qualificationValues = { strengths: [...found].sort(), role_signals: rolePatterns.map(([name]) => name).sort() };
  const profileFingerprint = await fingerprint(record.profile);
  return {
    schemaVersion: 1, profileFingerprint, qualifications: qualificationValues,
  };
}

export async function previewBrowserProfile(payload, file, runnerState = null) {
  const previous = runnerState ?? await storedProfile();
  const profileId = runnerState ? runnerState.activeProfileId ?? runnerState.profile?.candidate_profile?.profile_id : await activeProfileKey();
  const profile = {
    cv_text: file ? await extract(file) : previous?.profile?.cv_text ?? "",
    filename: file ? file.name : previous?.profile?.filename ?? "",
    linkedin_url: linkedinUrl(payload.linkedin_url),
    linkedin_text: (payload.linkedin_text ?? previous?.profile?.linkedin_text ?? "").trim().replace(/\r\n/g, "\n"),
    linkedin_api_text: previous?.profile?.linkedin_api_text ?? "",
    manual_text: (payload.manual_text ?? previous?.profile?.manual_text ?? "").trim().replace(/\r\n/g, "\n"),
    targets: payload.targets.trim(),
  };
  if (!profile.cv_text && !profile.linkedin_text && !profile.manual_text) throw new Error("Add a CV or additional career text before submitting.");
  if (profile.linkedin_text.length > MAX_TEXT || profile.manual_text.length > MAX_TEXT || profile.targets.length > 400) throw new Error("The profile text is too long.");
  const candidateProfile = extractCandidateProfile({
    cvText: profile.cv_text,
    linkedinText: [profile.linkedin_text, previous?.profile?.linkedin_api_text || ""].filter(Boolean).join("\n"),
    manualText: profile.manual_text,
    targets: profile.targets, filename: profile.filename, existing: previous?.profile?.candidate_profile,
    profileId,
  });
  return { profile, candidate_profile: candidateProfile };
}

async function refreshRanking(record, updated, force = false) {
  try {
    if (!record.profile.candidate_profile) {
      record = { ...record, profile: { ...record.profile, candidate_profile: extractCandidateProfile({
        cvText: record.profile.cv_text || "",
        linkedinText: [record.profile.linkedin_text, record.profile.linkedin_api_text].filter(Boolean).join("\n"),
        manualText: record.profile.manual_text || "",
        targets: record.profile.targets || "", filename: record.profile.filename || "CV",
      }) } };
      await store(record);
    }
    if (!record.markdown) {
      record = { ...record, markdown: describeProfile(record.profile, await readRules()).markdown };
      await store(record);
    }
    const data = await currentJobs();
    if (!force && record.snapshot === data.generatedAt && record.version === RANK_VERSION) {
      return view(record, updated ? "Profile is unchanged. Existing rankings reused." : "");
    }
    const rules = await readRules();
    const { markdown, found, rolePatterns, targetPatterns } = describeProfile(record.profile, rules);
    const result = rank(data, record.profile, rules.skills, found, rolePatterns, targetPatterns, { includeIneligible: true });
    const next = { ...record, ...result, markdown, snapshot: data.generatedAt,
      version: RANK_VERSION, assessmentFreshness: "not_assessed", listingFreshness: "current" };
    await store(next);
    return view(next, updated ? "Profile saved and all open postings ranked." : "Open postings ranked against your saved profile.");
  } catch {
    const note = record.snapshot && record.version === RANK_VERSION
      ? "Showing a stale ranking from the last available listings. Refresh when the dashboard is online."
      : "Profile saved. Ranking will resume when listings and analysis rules are available.";
    return view(record.version === RANK_VERSION
      ? { ...record, listingFreshness: "stale",
        matches: (record.matches || []).map(match => ({ ...match, listingFreshness: "stale" })) }
      : { ...record, matches: [], snapshot: null, assessmentFreshness: "not_assessed",
        listingFreshness: "not_available" }, note);
  }
}

export function readBrowserProfile() {
  return exclusive(async () => {
    const record = await storedProfile();
    return record ? refreshRanking(record, false) : view(null);
  });
}

export function saveBrowserProfile(payload, file) {
  return exclusive(async () => {
    const previous = await storedProfile();
    const profileId = await activeProfileKey();
    const profile = {
      cv_text: file ? await extract(file) : previous?.profile.cv_text ?? "",
      filename: file ? file.name : previous?.profile.filename ?? "",
      linkedin_url: linkedinUrl(payload.linkedin_url),
      linkedin_text: (payload.linkedin_text ?? previous?.profile.linkedin_text ?? "").trim().replace(/\r\n/g, "\n"),
      linkedin_api_text: previous?.profile?.linkedin_api_text ?? "",
      manual_text: (payload.manual_text ?? previous?.profile.manual_text ?? "").trim().replace(/\r\n/g, "\n"),
      targets: payload.targets.trim(),
    };
    if (!profile.cv_text && !profile.linkedin_text && !profile.manual_text) throw new Error("Add a CV or additional career text before submitting.");
    if (profile.linkedin_text.length > MAX_TEXT || profile.manual_text.length > MAX_TEXT || profile.targets.length > 400) throw new Error("The profile text is too long.");
    const candidateProfile = payload.candidate_profile
      ? validateCandidateProfile(payload.candidate_profile, previous?.profile?.candidate_profile?.profile_id || null)
      : extractCandidateProfile({
        cvText: profile.cv_text, linkedinText: [profile.linkedin_text, previous?.profile?.linkedin_api_text || ""].filter(Boolean).join("\n"),
        manualText: profile.manual_text,
        targets: profile.targets, filename: profile.filename, existing: previous?.profile?.candidate_profile,
        profileId,
      });
    const sourceInputsChanged = Boolean(previous) && ["cv_text", "linkedin_url", "linkedin_text", "linkedin_api_text", "manual_text", "targets"]
      .some(key => JSON.stringify(previous.profile[key] ?? "") !== JSON.stringify(profile[key] ?? ""));
    if (previous?.profile?.candidate_profile) {
      const oldValue = structuredClone(previous.profile.candidate_profile);
      const nextValue = structuredClone(candidateProfile);
      for (const value of [oldValue, nextValue]) { delete value.profile_version; delete value.updated_at; }
      if (JSON.stringify(oldValue) === JSON.stringify(nextValue)) {
        Object.assign(candidateProfile, previous.profile.candidate_profile);
        if (sourceInputsChanged) {
          candidateProfile.profile_version = previous.profile.candidate_profile.profile_version + 1;
          candidateProfile.updated_at = new Date().toISOString();
        }
      } else {
        candidateProfile.profile_version = previous.profile.candidate_profile.profile_version + 1;
        candidateProfile.created_at = previous.profile.candidate_profile.created_at;
        candidateProfile.updated_at = new Date().toISOString();
      }
    }
    profile.candidate_profile = candidateProfile;
    const changed = !previous || ["cv_text", "linkedin_url", "linkedin_text", "linkedin_api_text", "manual_text", "targets", "candidate_profile"]
      .some(key => JSON.stringify(previous.profile[key]) !== JSON.stringify(profile[key]));
    const record = changed
      ? { profile, version: RANK_VERSION, markdown: "", matches: [], snapshot: null }
      : { ...previous, profile };
    await store(record);
    if (changed) {
      window.dispatchEvent(new Event("career-profile-changed"));
      if (typeof BroadcastChannel !== "undefined") {
        const channel = new BroadcastChannel("career-radar-profile");
        channel.postMessage("changed");
        channel.close();
      }
    }
    return refreshRanking(record, changed);
  });
}

export function recalculateBrowserProfile() {
  return exclusive(async () => {
    const record = await storedProfile();
    if (!record) throw new Error("Save a career profile first.");
    return refreshRanking(record, false, true);
  });
}

// Public CV fallback keeps the dashboard usable when no browser profile exists.
// This snapshot contains only text already published in the public CV.
const PUBLIC_CV_URL = "https://leweex95.github.io/curriculum_vitae/";
const PUBLIC_CV_SNAPSHOT = "About Me\nTechnical Product Manager with 6+ years of experience building and scaling AI/ML products, grounded in hands-on engineering and MLOps. I shape product strategy, lead cross-functional teams, and drive end-to-end delivery to turn AI capabilities into measurable business outcomes.\n\nKey Highlights\n€1.5–2M Annual Savings\nContributed to estimated yearly business savings through autolabeling and VLM-assisted quality control of labeled frames.\n67% Efficiency Gain\nImproved release turnaround from 14 to 5 days while doubling AI detection performance at Continental.\nTeam Leadership\nLed 35 Data, AI, hardware, and test engineers and leads in global automotive AI projects.\nAI Expertise\n6+ years in AI/ML development across multiple industries, with expertise in MLOps, LLMOps, Generative AI, Computer Vision, and NLP.\n\nWork Experience\nTechnical Product Manager Dec 2025 - Present\nAumovio (formerly: Continental Autonomous Mobility)  Hybrid\nLeading product development: data, AI, hardware teams, and test department, totalling 35 engineers and managers, delivering AI models for autonomous parking in rapid iterative cycles and integrating them into hardware for system-level testing.\nDriving AI product strategy, introducing efficiency-focused process innovations (automated reporting, integration, dataset generation, quality control, continuous training, GPU-optimized parallelized workflows).\nDrove autolabeling and integrated VLM-assisted quality control of labeled frames, contributing to estimated annual business savings of €1.5–2M while improving dataset quality and downstream model performance.\nIntroduced efficiency-first mindset: built automated release pipelines, dataset creation, data quality checking, and end-to-end testing of hardware and AI performance, reducing release turnaround by 67% (14 to 5 days) and doubling AI detection performance.\nProduct Owner / Dual Team Lead Apr 2024 - Dec 2025\nAumovio (formerly: Continental Autonomous Mobility)  Hybrid\nLed AI and embedded development (2 teams, 15+ engineers) in delivering AI models for autonomous parking.\nAligned with customer representatives, key account managers, and business stakeholders to define product requirements and prioritize features.\nBuild PoCs to drive the adoption of MLOps initiatives to automate AI development and deployment processes.\nOwned the product backlog, safety-critical vehicle testing, and component requirements, with specific focus on ASPICE 4.0, SOTIF, ISO 26262, and EU AI Act compliance.\nSenior MLOps Engineer / MLOps Product Owner Aug 2023 - Apr 2024\nContinental Autonomous Mobility (now: Aumovio)  Hybrid\nDeveloped and productionized solutions that increased the MLOps maturity of AI projects across the company, via AI pipelines (continuous training, data/model drift), improved dependency management, and enhanced experiment tracking.\nDeveloped and led the adoption of Docker- and cluster-specific best practices (e.g., PyTorch DDP, mixed-precision training, GPU selection) to optimize GPU utilization for AI project teams on our Kubernetes cluster.\nInitiated, launched, and managed a corporation-wide MLOps knowledge center of best practices to regularly monitor and increase MLOps maturity of AI projects across the various company locations.\nManaged annual maintenance and upgrades of the company’s on-premises 100+ node Kubernetes cluster, collaborating with DevOps, infrastructure teams, and 300+ end users.\nMachine Learning Engineer  Sep 2021 - Aug 2023\nEPAM Systems  Hybrid\nWorked on the internal, machine learning tool for marketing planning of a leading fashion retailer to optimize their marketing strategy. Focus areas included developing and scheduling ETL pipelines in PySpark and Airflow, developing deep learning models for computer vision, writing data and model monitoring pipelines, and deploying and monitoring model performance.\nParticipated in MLOps activities connected to the existing machine learning workflows, such as machine learning productionalization, model versioning, CI/CD workflows on Github and Gitlab, model and data drift monitoring, and automatic retraining via Airflow.\nWorked in agile teams and cooperated with business analysts, stakeholders, PO, DS lead, and project manager to identify epics and stories, define success criterias, and estimate timelines for the various features.\nLed the company's internal machine learning mentoring program for colleagues eager to start their career in data science and machine learning.\nProduction Team Lead  Sep 2019 - Oct 2022\nInnovative Language Learning  Remote\nLed and coordinated a geographically dispersed, highly international QA team of 30+ people, overseeing proofreading of written and video content prior to publication.\nPlanned and optimized weekly workloads, developed efficiency KPIs, and produced performance reports for upper management.\nDesigned and executed onboarding and knowledge-transfer processes, updated company documentation, and enhanced transparency via biweekly QA/info sessions.\nMachine Learning Engineer  Oct 2019 - Sep 2021\nInnovative Language Learning  Remote\nBuilt a unified database of past customer interactions previously scattered across multiple sources, enabling centralized data access.\nDeveloped a semi-automated data labeling pipeline using unsupervised (K-means, DBSCAN) and semi-supervised (self-training classifier, label spreading) approaches.\nDesigned and deployed AI natural language classifier prototypes to categorize incoming customer requests by department, technicality, linguistic nature, and content sensitivity.\nLeveraged AWS machine learning stack (Transcribe, Polly, Translate) to create an automated audio error detection tool.\nImplemented continuous model training to ensure AI systems adapt and improve over time, resulting in >$70k USD annual savings and 95% reduction in manual customer support handling.\n\nSkills\nTechnical Skills\nMachine Learning\n5+ years of experience in developing and deploying ML models across industries including retail, automotive, and education. Expertise in computer vision, NLP, and predictive analytics with focus on production-ready solutions.\nGenerative AI & LLMs\nBuilt RAG systems, automated content generation pipelines, and LLM-powered customer support solutions.\nMLOps & LLMOps\nLed enterprise MLOps transformations, built automated pipelines for model training/deployment, and managed corporation-wide AI infrastructure maintenance and server upgrades.\nNatural Language Processing\nDeveloped NLP solutions including named entity recognition, text classification, and automated customer support categorization. Built systems using BERT.\nAgile Project Management\nManaged product roadmaps. Expert in agile methodologies and stakeholder management.\nLanguages\nHungarian\nNative\nNative proficiency in Hungarian, my mother tongue. I lived most of my life in Hungary.\nEnglish\nProficient\nAttended bilingual education in high school, lived in Portugal, and completed my MSc entirely in English at Erasmus University Rotterdam. English has been my sole working language ever since I graduated.\nFrench\nIntermediate\nLearned French at an advanced level during high school years and completed an advanced level state graduation exam, earning an intermediate language exam certificate at graduation.\nGerman\nBeginner\nLearned basic German (A2 level) as a hobby after returning to Hungary, focusing on conversational skills through self-study and language exchange.\nRussian\nBeginner\nWorked in a Russian-speaking environment for 2 years, developing basic communication skills (A2 level).\n\nEducation\nMScBA Master in Management  2018 - 2019\nRotterdam School of Management, Erasmus University  GPA: 4.0 / 4.0\nOne of Europe's leading business schools, renowned for its international focus and entrepreneurial spirit.\nKey skills acquired:  Strategic thinking, cross-cultural communication, financial analysis, leadership in diverse teams, and innovative problem-solving in global business contexts.\nExtracurricular activities:\nErasmus Debating Society\nSharpened public speaking, persuasion, and confidence through competitive debating, significantly enhancing communication and argumentation skills.\nExchange Semester  2018\nUniversity of Porto\nPorto, Portugal\nERASMUS international exchange program focusing on advanced engineering and business studies.\nKey skills acquired:  Finance, project management, international teamwork, and Portuguese language proficiency through intensive study (many hours per week).\nMechatronics Engineering BSc  2014 - 2018\nBudapest University of Technology and Economics  GPA: 4.0 / 4.0\nHungary's leading technical university, renowned for engineering excellence and innovation in mechanical and electrical systems.\nKey skills acquired:  Technical expertise in mechanical and electrical systems, project management, interdisciplinary collaboration, analytical thinking, and hands-on engineering problem-solving.\nExtracurricular activities:\nBME Solar Boat Team\nStarted as an electrical engineer, then transitioned to project manager, leading our university team to compete in international solar boat competitions in Monaco and Kaliningrad against other university teams.\nESTIEM (European Students of Industrial Engineering and Management)\nActive member to broaden management skills through international networking, workshops, and collaborative projects with students from across Europe.";
let publishedProfilePromise;
let publishedSnapshot;

export function extractPublishedCareerText(markup) {
  const document = new DOMParser().parseFromString(markup, "text/html");
  return ["about", "highlights", "experience", "skills", "education"].flatMap(id =>
    Array.from(document.querySelectorAll(`section#${id} h3, section#${id} h4, section#${id} p,
      section#${id} li, section#${id} .skill-name, section#${id} .skill-description`),
      element => element.textContent.trim()).filter(Boolean)).join("\n");
}

export function readPublishedCareerProfile(data) {
  if (publishedProfilePromise && publishedSnapshot === data.generatedAt) return publishedProfilePromise;
  publishedSnapshot = data.generatedAt;
  publishedProfilePromise = (async () => {
    let cvText = PUBLIC_CV_SNAPSHOT;
    // The CV and dashboard share the same GitHub Pages origin.
    if (globalThis.location?.origin === "https://leweex95.github.io") {
      try {
        const response = await fetch(PUBLIC_CV_URL, { signal: AbortSignal.timeout(3000) });
        if (response.ok) {
          const extracted = extractPublishedCareerText(await response.text());
          if (extracted.length > 200) cvText = extracted;
        }
      } catch { /* use the published snapshot when the CV site is unavailable */ }
    }
    const candidate = extractCandidateProfile({ cvText, filename: "Published CV", targets: "" });
    const profile = { candidate_profile: candidate, targets: "" };
    const rules = await readRules();
    const { found, rolePatterns, targetPatterns } = describeProfile(profile, rules);
    const result = rank(data, profile, rules.skills, found, rolePatterns, targetPatterns);
    return { ...result, profile, profileSource: "published_cv", snapshot: data.generatedAt,
      listingFreshness: "current", notice: "Preliminary Fit uses the public CV." };
  })().catch(error => { publishedProfilePromise = null; throw error; });
  return publishedProfilePromise;
}
