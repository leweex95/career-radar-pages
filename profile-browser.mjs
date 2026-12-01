import { careerEligibility, sortJobs, validatePublicData } from "./app.mjs";

const MAX_TEXT = 80_000;
const MAX_FILE = 8_000_000;
const OPEN_STATUSES = new Set(["active", "pending_absence"]);
const ENTRY = "current";
const RANK_VERSION = 3;
const PRODUCT_FAMILIES = new Set(["AI product management", "Product management"]);
const DESIGN_TITLE = /\b(?:product design|design manager|ux design|user research)\b/i;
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

async function storedProfile() {
  const db = await openStorage();
  return new Promise((resolve, reject) => {
    const request = db.transaction("profiles").objectStore("profiles").get(ENTRY);
    request.onsuccess = () => resolve(request.result ?? null);
    request.onerror = () => reject(new Error("Your saved career profile could not be opened."));
  });
}

async function store(record) {
  const db = await openStorage();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("profiles", "readwrite");
    transaction.objectStore("profiles").put(record, ENTRY);
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(new Error("The browser could not save your profile. Check your site storage settings."));
  });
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
          pages.push(content.items.map(item => (item.str ?? "") + (item.hasEOL ? "\n" : " ")).join(""));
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

function describeProfile(profile, { skills, roles, sections }) {
  const evidence = `${profile.cv_text}\n${profile.linkedin_text}`;
  const found = new Set(skills.filter(([, pattern]) => pattern.test(evidence)).map(([name]) => name));
  const history = roles.filter(([, pattern]) => pattern.test(evidence));
  const targets = roles.filter(([, pattern]) => pattern.test(profile.targets));
  const rolePatterns = targets.length ? targets : history;
  const escape = value => String(value).replace(/[&<>]/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[character]);
  const lines = [
    "# Career qualifications analysis", "", "## Career direction", "",
    profile.targets ? `- Target roles: ${escape(profile.targets)}`
      : `- Role families suggested by your experience: ${rolePatterns.map(([name]) => name).join(", ") || "No clear role family detected."}`,
    "", "## Professional strengths detected", "",
    ...Array.from(found).sort().map(name => `- **${name}**`),
  ];
  if (!found.size) lines.push("- No recognized skill patterns found. Your original evidence is shown below.");
  lines.push("", "## Documented outcomes", "");
  const outcomes = evidence.split("\n").filter(line =>
    /\b(?:led|built|launched|reduced|increased|delivered|improved|scaled|managed)\b/i.test(line)
    && /\d+\s*(?:%|x\b|users\b|customers\b|people\b|teams\b|months\b)/i.test(line));
  lines.push(...(outcomes.length ? [...new Set(outcomes)].map(line => `- ${escape(line.trim())}`)
    : ["- No quantified outcome lines were detected in the supplied text."]));

  function evidenceSections(text) {
    let heading = "Profile and other evidence";
    const groups = new Map();
    for (const raw of text.split("\n")) {
      const line = raw.trim();
      if (!line) continue;
      const label = line.replace(/^[#: ]+|[#: ]+$/g, "").toLowerCase();
      if (Object.hasOwn(sections, label)) {
        heading = sections[label];
      } else {
        if (!groups.has(heading)) groups.set(heading, []);
        groups.get(heading).push(`- ${escape(line.replace(/^[•\- ]+/, ""))}`);
      }
    }
    for (const [section, items] of groups) lines.push(`### ${section}`, ...items, "");
  }

  lines.push("", "## CV evidence", "");
  evidenceSections(profile.cv_text);
  lines.push("## LinkedIn evidence", "");
  if (profile.linkedin_url) lines.push(`- Profile reference: ${profile.linkedin_url}`, "");
  if (profile.linkedin_text) evidenceSections(profile.linkedin_text);
  else lines.push(profile.linkedin_url ? "- The saved link is a reference. No LinkedIn profile text was provided."
    : "- No LinkedIn information was supplied.", "");
  lines.push("## Matching and evidence gaps", "",
    "- Rankings use detected skills and role alignment. Review the matched signals and missing listing keywords for each role.",
    "- Skill mentions do not establish years of experience, seniority, proficiency, or work authorization.",
    "- Listings with limited source text can have incomplete matches. Check the original requirements.");
  return { markdown: lines.join("\n") + "\n", found, rolePatterns };
}

export function rank(data, profile, skills, found, rolePatterns, { includeIneligible = false } = {}) {
  const companies = new Map(data.companies.map(company => [company.id, company.name]));
  const targets = profile.targets.toLowerCase().split(/[,;\n]+/).map(x => x.trim()).filter(Boolean);
  const roleWeight = targets.length ? 55 : 40;
  const open = data.collectedJobs.filter(job => OPEN_STATUSES.has(job.status));
  const eligible = open.filter(job => careerEligibility(job) !== "excluded");
  const pool = includeIneligible ? open : eligible;
  const payOrder = new Map(sortJobs(data, pool, "salary", "desc").map((job, index) => [job.id, index]));
  const matches = pool.map(job => {
    const evidence = `${job.title}\n${job.descriptionText}`;
    const required = skills.filter(([, pattern]) => pattern.test(evidence)).map(([name]) => name);
    const matched = required.filter(name => found.has(name));
    const roleMatches = rolePatterns.filter(([name, pattern]) => pattern.test(job.title)
      && !(PRODUCT_FAMILIES.has(name) && DESIGN_TITLE.test(job.title))).map(([name]) => name);
    const hasRole = roleMatches.length || targets.some(target => job.title.toLowerCase().includes(target));
    return {
      id: job.id, title: job.title, company: companies.get(job.companyId), url: job.jobUrl || job.applyUrl,
      eligibility: careerEligibility(job), geographyDecision: job.geographyDecision, location: job.locationOriginal,
      workplace: job.workplace, payOrder: payOrder.get(job.id), source: job.source, salary: job.salaryOriginal, matched: [...new Set([...matched, ...roleMatches])].sort(),
      gaps: required.filter(name => !found.has(name)).sort(),
      score: Math.round((100 - roleWeight) * matched.length / Math.max(3, required.length) + (hasRole ? roleWeight : 0)),
    };
  }).sort((a, b) => a.eligibility.localeCompare(b.eligibility) || b.score - a.score || payOrder.get(a.id) - payOrder.get(b.id));
  return { matches, openCount: open.length, excluded: open.length - eligible.length };
}

function view(record, notice = "") {
  if (!record) return { profile: null, matches: [], notice };
  const { cv_text: _privateText, ...profile } = record.profile;
  return { profile, markdown: record.markdown, matches: record.matches, snapshot: record.snapshot, openCount: record.openCount, excluded: record.excluded, notice };
}

async function fingerprint(profile) {
  const values = [profile.cv_text, profile.linkedin_url, profile.linkedin_text, profile.targets];
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(values)));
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
  const record = { profile, markdown, matches: [], snapshot: null, version: RANK_VERSION };
  await store(record);
  return refreshRanking(record, false);
}

export async function exportBrowserQualifications() {
  const record = await storedProfile();
  if (!record) throw new Error("Save a career profile first.");
  const { found, rolePatterns } = describeProfile(record.profile, await readRules());
  return {
    schemaVersion: 1, profileFingerprint: await fingerprint(record.profile),
    qualifications: { strengths: [...found].sort(), role_signals: rolePatterns.map(([name]) => name) },
  };
}

async function refreshRanking(record, updated) {
  try {
    if (!record.markdown) {
      record = { ...record, markdown: describeProfile(record.profile, await readRules()).markdown };
      await store(record);
    }
    const data = await currentJobs();
    if (record.snapshot === data.generatedAt && record.version === RANK_VERSION) {
      return view(record, updated ? "Profile is unchanged. Existing rankings reused." : "");
    }
    const rules = await readRules();
    const { markdown, found, rolePatterns } = describeProfile(record.profile, rules);
    const result = rank(data, record.profile, rules.skills, found, rolePatterns, { includeIneligible: true });
    const next = { ...record, ...result, markdown, snapshot: data.generatedAt, version: RANK_VERSION };
    await store(next);
    return view(next, updated ? "Profile saved and all open postings ranked." : "Open postings ranked against your saved profile.");
  } catch {
    const note = record.snapshot && record.version === RANK_VERSION
      ? "Using your last saved ranking. The latest listings could not be loaded."
      : "Profile saved. Ranking will resume when listings and analysis rules are available.";
    return view(record.version === RANK_VERSION ? record : { ...record, matches: [], snapshot: null }, note);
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
    const profile = {
      cv_text: file ? await extract(file) : previous?.profile.cv_text ?? "",
      filename: file ? file.name : previous?.profile.filename ?? "",
      linkedin_url: linkedinUrl(payload.linkedin_url),
      linkedin_text: (payload.linkedin_text ?? previous?.profile.linkedin_text ?? "").trim().replace(/\r\n/g, "\n"),
      targets: payload.targets.trim(),
    };
    if (!profile.cv_text && !profile.linkedin_text) throw new Error("Add a CV before submitting.");
    if (profile.linkedin_text.length > MAX_TEXT || profile.targets.length > 400) throw new Error("The profile text is too long.");
    const changed = !previous || ["cv_text", "linkedin_url", "linkedin_text", "targets"].some(key => previous.profile[key] !== profile[key]);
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
