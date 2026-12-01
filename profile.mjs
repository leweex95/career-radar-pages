import { evaluateProfilePreferences, profileCountries, safeApplicationUrl } from "./app.mjs";

const form = document.querySelector("#profile-form");
const input = document.querySelector("#profile-cv");
const drop = document.querySelector("#profile-drop");
const filename = document.querySelector("#profile-filename");
const status = document.querySelector("#profile-status");
const submit = document.querySelector("#profile-submit");
const link = document.querySelector("#profile-linkedin");
const linkedinPdf = document.querySelector("#profile-linkedin-pdf");
const linkedinNote = document.querySelector("#profile-linkedin-note");
const removeLinkedin = document.querySelector("#profile-remove-linkedin");
const targets = document.querySelector("#profile-targets");
const ai = document.querySelector("#profile-ai");
const report = document.querySelector("#profile-report");
const download = document.querySelector("#profile-download");
const qualifications = document.querySelector("#profile-export-qualifications");
const matchCount = document.querySelector("#profile-match-count");
const list = document.querySelector("#profile-matches");
const more = document.querySelector("#profile-show-more");

const localBackend = document.querySelector('meta[name="career-profile-backend"]')?.content === "local";
if (localBackend) {
  ai.closest("label").hidden = false;
  document.querySelector("#profile-private-scoring").hidden = false;
  document.querySelector("#profile-storage-note").textContent = "Your CV and LinkedIn details are saved on this computer.";
}
if (!localBackend) {
  qualifications.hidden = false;
  document.querySelector("#profile-export-note").hidden = false;
}
const launchToken = localBackend && new URLSearchParams(location.hash.slice(1)).get("profile");
if (launchToken) {
  sessionStorage.setItem("career-profile-token", launchToken);
  history.replaceState(null, "", location.pathname + location.search);
}
const token = localBackend ? sessionStorage.getItem("career-profile-token") : null;
let cv = null;
let state = null;
let visible = 20;

const preferenceForm = document.querySelector("#profile-preferences");
const country = document.querySelector("#profile-country");
const arrangement = document.querySelector("#profile-arrangement");
const minimumPay = document.querySelector("#profile-minimum-pay");
const preferenceStatus = document.querySelector("#profile-preference-status");
let preferences = { country: "", arrangement: "remote", minimumPay: 0 };
for (const [code, name] of profileCountries()) country.add(new Option(name, code));
try {
  const saved = JSON.parse(localStorage.getItem("career-radar-job-preferences"));
  if (saved && [...country.options].some(option => option.value === saved.country)
      && [...arrangement.options].some(option => option.value === saved.arrangement)
      && Number.isInteger(saved.minimumPay) && saved.minimumPay >= 0 && saved.minimumPay <= 2_000_000) {
    preferences = saved;
  }
} catch {
  // Default preferences remain usable when browser storage is unavailable.
}
country.value = preferences.country;
arrangement.value = preferences.arrangement;
minimumPay.value = preferences.minimumPay || "";
preferenceForm.addEventListener("submit", (event) => {
  event.preventDefault();
  preferences = { country: country.value, arrangement: arrangement.value, minimumPay: Number(minimumPay.value) };
  try {
    localStorage.setItem("career-radar-job-preferences", JSON.stringify(preferences));
    preferenceStatus.textContent = "Job preferences saved.";
  } catch {
    preferenceStatus.textContent = "Preferences apply for this visit.";
  }
  visible = 20;
  renderMatches();
});

function append(parent, tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  parent.append(element);
  return element;
}

function renderMarkdown(markdown) {
  report.replaceChildren();
  let bullets = null;
  for (const raw of markdown.split("\n")) {
    const line = raw.trim();
    const text = line.replace(/&(?:amp|lt|gt|quot|#x27);/g, (entity) => ({
      "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#x27;": "'",
    })[entity]);
    const heading = /^(#{1,6})\s+(.+)$/.exec(text);
    if (text.startsWith("- ") || text.startsWith("* ")) {
      if (!bullets) {
        bullets = document.createElement("ul");
        report.append(bullets);
      }
      append(bullets, "li", text.slice(2).replaceAll("**", ""));
    } else {
      bullets = null;
      if (heading) append(report, `h${Math.min(heading[1].length + 2, 6)}`, heading[2]);
      else if (text) append(report, "p", text.replaceAll("**", ""));
    }
  }
}

function renderMatches() {
  list.replaceChildren();
  if (!state?.profile) {
    matchCount.textContent = "";
    more.hidden = true;
    return;
  }
  if (!state.snapshot) {
    matchCount.textContent = "Ranking pending.";
    more.hidden = true;
    return;
  }
  const snapshot = new Date(state.snapshot);
  const day = Number.isNaN(snapshot.valueOf()) ? "" : ` · listings from ${snapshot.toLocaleDateString()}`;
  const count = state.openCount ?? state.matches.length;
  const matches = state.matches.map(match => ({ ...match, preference: evaluateProfilePreferences(match, preferences) }))
    .filter(match => match.preference.status !== "excluded")
    .sort((a, b) => a.preference.status.localeCompare(b.preference.status) || b.score - a.score
      || (a.payOrder ?? Number(!a.salary)) - (b.payOrder ?? Number(!b.salary)));
  const excluded = count - matches.length;
  matchCount.textContent = `${count.toLocaleString()} open postings checked · ${excluded.toLocaleString()} outside preferences · local fit out of 100${day}`;
  let group;
  for (const match of matches.slice(0, visible)) {
    if (group !== match.preference.status) {
      group = match.preference.status;
      append(list, "li", group === "eligible" ? "Matches preferences" : "Preferences to verify", "profile-note");
    }
    const row = append(list, "li", "", "profile-match");
    const header = append(row, "div", "", "profile-match-head");
    const url = safeApplicationUrl(match.url);
    const title = append(header, url ? "a" : "span", match.title, "job-title-link");
    if (url) {
      title.href = url;
      title.target = "_blank";
      title.rel = "noopener noreferrer";
    }
    append(header, "strong", `${match.score}/100`, "profile-score");
    const source = match.source === "remote_rocketship" ? "Remote Rocketship" : match.source.toUpperCase();
    append(row, "p", [match.company, source, match.salary || "Salary not listed"].join(" · "), "profile-note");
    append(row, "p", match.preference.criteria.map(item => item.label).join(" · "), "profile-note");
    if (match.matched.length) append(row, "p", `Matched: ${match.matched.join(", ")}`);
    if (match.gaps.length) append(row, "p", `Signals to review: ${match.gaps.join(", ")}`, "profile-note");
  }
  if (!matches.length) append(list, "li", "No open postings fit these preferences.", "profile-note");
  more.hidden = visible >= matches.length;
}

function render(next) {
  state = next;
  visible = 20;
  if (state.profile) {
    link.value = state.profile.linkedin_url;
    const hasLinkedinDetails = Boolean(state.profile.linkedin_text);
    linkedinNote.textContent = hasLinkedinDetails
      ? "Saved LinkedIn details are included in your analysis."
      : "The URL is saved as a reference.";
    removeLinkedin.closest("label").hidden = !hasLinkedinDetails;
    targets.value = state.profile.targets;
    filename.textContent = state.profile.filename ? `Saved CV: ${state.profile.filename}` : "No CV saved.";
    if (state.markdown) renderMarkdown(state.markdown);
    else report.textContent = "Your profile is saved. The analysis is pending.";
    download.disabled = !state.markdown;
    qualifications.disabled = false;
  }
  if (state.notice) status.textContent = state.notice;
  renderMatches();
}

function selectFile(file) {
  if (!file) return;
  if (file.size > 8_000_000) {
    status.textContent = "Choose a CV file up to 8 MB.";
    return;
  }
  cv = file;
  filename.textContent = `Selected CV: ${file.name}`;
  status.textContent = "";
}

async function request(payload, endpoint = "./api/profile") {
  const headers = { "X-Career-Profile-Token": token || "" };
  if (payload) headers["Content-Type"] = "application/json";
  const response = await fetch(endpoint, {
    method: payload ? "POST" : "GET",
    headers,
    body: payload ? JSON.stringify(payload) : undefined,
    cache: "no-store",
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

function encodeFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(reader.result.split(",", 2)[1]));
    reader.addEventListener("error", () => reject(new Error("Could not read the selected CV.")));
    reader.readAsDataURL(file);
  });
}

input.addEventListener("change", () => selectFile(input.files[0]));
linkedinPdf.addEventListener("change", () => {
  if (linkedinPdf.files.length) removeLinkedin.checked = false;
});
removeLinkedin.addEventListener("change", () => {
  if (removeLinkedin.checked) linkedinPdf.value = "";
});
drop.addEventListener("dragover", (event) => {
  event.preventDefault();
  drop.classList.add("is-dragging");
});
drop.addEventListener("dragleave", () => drop.classList.remove("is-dragging"));
drop.addEventListener("drop", (event) => {
  event.preventDefault();
  drop.classList.remove("is-dragging");
  selectFile(event.dataTransfer.files[0]);
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  submit.disabled = true;
  status.textContent = "Analyzing your profile and ranking open postings…";
  try {
    const payload = { linkedin_url: link.value, targets: targets.value, ai: ai.checked };
    const profilePdf = linkedinPdf.files[0];
    if (profilePdf && (!/\.pdf$/i.test(profilePdf.name) || !profilePdf.size || profilePdf.size > 8_000_000)) {
      throw new Error("Choose a nonempty LinkedIn PDF up to 8 MB.");
    }
    if (removeLinkedin.checked) payload.linkedin_text = "";
    if (localBackend) {
      if (cv) payload.cv = { filename: cv.name, content: await encodeFile(cv) };
      if (profilePdf) payload.linkedin_pdf = { filename: profilePdf.name, content: await encodeFile(profilePdf) };
      render(await request(payload));
    } else {
      const { saveBrowserProfile } = await import("./profile-browser.mjs");
      render(await saveBrowserProfile(payload, cv, profilePdf));
    }
    cv = null;
    input.value = "";
    linkedinPdf.value = "";
    removeLinkedin.checked = false;
    ai.checked = false;
  } catch (error) {
    status.textContent = error.message || "The profile could not be saved.";
  } finally {
    submit.disabled = false;
  }
});

function downloadFile(value, name, mimeType) {
  const blob = new Blob([value], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const action = document.createElement("a");
  action.href = url;
  action.download = name;
  action.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
download.addEventListener("click", () => downloadFile(
  state.markdown, "career-qualifications-analysis.md", "text/markdown;charset=utf-8",
));
qualifications.addEventListener("click", async () => {
  try {
    const { exportBrowserQualifications } = await import("./profile-browser.mjs");
    const result = await exportBrowserQualifications();
    downloadFile(JSON.stringify(result, null, 2), "career-qualifications.json", "application/json");
  } catch (error) {
    status.textContent = error.message || "Qualifications could not be exported.";
  }
});
more.addEventListener("click", () => {
  visible += 20;
  renderMatches();
});

const scoreStart = document.querySelector("#profile-score-start");
const scoreDownload = document.querySelector("#profile-score-download");
const scoreStatus = document.querySelector("#profile-score-status");
const scoreList = document.querySelector("#profile-scores");
let scoreResult = null;
scoreStart.addEventListener("click", async () => {
  scoreStart.disabled = true;
  scoreDownload.disabled = true;
  scoreList.replaceChildren();
  scoreStatus.textContent = "TextGenHub is scoring the shortlist…";
  try {
    const file = document.querySelector("#profile-score-input").files[0];
    if (file?.size > 32_000) throw new Error("Choose a Career profile qualifications JSON export.");
    scoreResult = await request({ qualifications: file ? JSON.parse(await file.text()) : null }, "./api/score");
    scoreStatus.textContent = `${scoreResult.jobs.length} shortlisted roles scored.`;
    for (const job of scoreResult.jobs) append(scoreList, "li", `${job.title} · ${job.score}/100`);
    scoreDownload.disabled = false;
  } catch (error) {
    scoreStatus.textContent = error.message || "Private scoring could not finish.";
  } finally {
    scoreStart.disabled = false;
  }
});
scoreDownload.addEventListener("click", () => downloadFile(
  JSON.stringify(scoreResult.document, null, 2), "private-match-scores.json", "application/json",
));

const profileTab = document.querySelector("#profile-tab");
profileTab.addEventListener("click", async () => {
  if (state) return;
  try {
    const initial = localBackend ? await request() : await (await import("./profile-browser.mjs")).readBrowserProfile();
    render(initial);
    submit.disabled = false;
  } catch (error) {
    status.textContent = error.message || "Browser storage is unavailable.";
  }
});
if (localBackend || location.hash === "#career-profile") profileTab.click();
