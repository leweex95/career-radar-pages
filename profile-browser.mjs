import { validatePublicData } from "./app.mjs";

const MAX_TEXT = 80_000;
const MAX_FILE = 8_000_000;
const OPEN_STATUSES = new Set(["active", "pending_absence"]);
const ENTRY = "current";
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

function rank(data, profile, skills, found, rolePatterns) {
  const companies = new Map(data.companies.map(company => [company.id, company.name]));
  const targets = profile.targets.toLowerCase().split(/[,;\n]+/).map(x => x.trim()).filter(Boolean);
  const roleWeight = targets.length ? 55 : 40;
  return data.collectedJobs.filter(job => OPEN_STATUSES.has(job.status)).map(job => {
    const evidence = `${job.title}\n${job.descriptionText}`;
    const required = skills.filter(([, pattern]) => pattern.test(evidence)).map(([name]) => name);
    const matched = required.filter(name => found.has(name));
    const roleMatches = rolePatterns.filter(([, pattern]) => pattern.test(job.title)).map(([name]) => name);
    const hasRole = roleMatches.length || targets.some(target => job.title.toLowerCase().includes(target));
    return {
      id: job.id, title: job.title, company: companies.get(job.companyId), url: job.jobUrl || job.applyUrl,
      source: job.source, salary: job.salaryOriginal, matched: [...new Set([...matched, ...roleMatches])].sort(),
      gaps: required.filter(name => !found.has(name)).sort(),
      score: Math.round((100 - roleWeight) * matched.length / Math.max(3, required.length) + (hasRole ? roleWeight : 0)),
    };
  }).sort((a, b) => b.score - a.score || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
}

function view(record, notice = "") {
  if (!record) return { profile: null, matches: [], notice };
  const { cv_text: _privateText, ...profile } = record.profile;
  return { profile, markdown: record.markdown, matches: record.matches, snapshot: record.snapshot, notice };
}

async function ranked(profile, data) {
  const rules = await readRules();
  const { markdown, found, rolePatterns } = describeProfile(profile, rules);
  const matches = rank(data, profile, rules.skills, found, rolePatterns);
  return { profile, markdown, matches, snapshot: data.generatedAt };
}

export function readBrowserProfile() {
  return exclusive(async () => {
    const record = await storedProfile();
    if (!record) return view(null);
    let data;
    try {
      data = await currentJobs();
    } catch {
      return view(record, "Using the last saved ranking while job listings are unavailable.");
    }
    if (record.snapshot === data.generatedAt) return view(record);
    const updated = await ranked(record.profile, data);
    await store(updated);
    return view(updated, "New listings loaded and all open postings ranked.");
  });
}

export function saveBrowserProfile(payload, file) {
  return exclusive(async () => {
    const previous = await storedProfile();
    const profile = {
      cv_text: file ? await extract(file) : previous?.profile.cv_text ?? "",
      filename: file ? file.name : previous?.profile.filename ?? "",
      linkedin_url: linkedinUrl(payload.linkedin_url),
      linkedin_text: payload.linkedin_text.trim().replace(/\r\n/g, "\n"),
      targets: payload.targets.trim(),
    };
    if (!profile.cv_text && !profile.linkedin_text) throw new Error("Add a CV or paste LinkedIn profile text before submitting.");
    if (profile.linkedin_text.length > MAX_TEXT || profile.targets.length > 400) throw new Error("The profile text is too long.");
    const changed = !previous || ["cv_text", "linkedin_url", "linkedin_text", "targets"].some(key => previous.profile[key] !== profile[key]);
    const data = await currentJobs();
    const listingsChanged = previous?.snapshot !== data.generatedAt;
    const record = changed || listingsChanged ? await ranked(profile, data) : { ...previous, profile };
    await store(record);
    return view(record, changed ? "Profile saved and all open postings ranked."
      : listingsChanged ? "New listings loaded and all open postings ranked."
        : "Profile is unchanged. Existing rankings reused.");
  });
}
