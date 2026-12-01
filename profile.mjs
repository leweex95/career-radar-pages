import { safeApplicationUrl } from "./app.mjs";

const form = document.querySelector("#profile-form");
const input = document.querySelector("#profile-cv");
const drop = document.querySelector("#profile-drop");
const filename = document.querySelector("#profile-filename");
const status = document.querySelector("#profile-status");
const submit = document.querySelector("#profile-submit");
const link = document.querySelector("#profile-linkedin");
const linkedText = document.querySelector("#profile-linkedin-text");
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
  const excluded = state.excluded ? ` · ${state.excluded.toLocaleString()} excluded by eligibility` : "";
  matchCount.textContent = `${count.toLocaleString()} open postings checked${excluded} · local fit out of 100${day}`;
  let group;
  for (const match of state.matches.slice(0, visible)) {
    if (match.eligibility && group !== match.eligibility) {
      group = match.eligibility;
      append(list, "li", group === "eligible" ? "Europe-eligible matches" : "Eligibility to verify", "profile-note");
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
    if (match.matched.length) append(row, "p", `Matched: ${match.matched.join(", ")}`);
    if (match.gaps.length) append(row, "p", `Signals to review: ${match.gaps.join(", ")}`, "profile-note");
  }
  more.hidden = visible >= state.matches.length;
}

function render(next) {
  state = next;
  visible = 20;
  if (state.profile) {
    link.value = state.profile.linkedin_url;
    linkedText.value = state.profile.linkedin_text;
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

async function request(payload) {
  const headers = { "X-Career-Profile-Token": token || "" };
  if (payload) headers["Content-Type"] = "application/json";
  const response = await fetch("./api/profile", {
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
    const payload = {
      linkedin_url: link.value, linkedin_text: linkedText.value, targets: targets.value, ai: ai.checked,
    };
    if (localBackend) {
      if (cv) payload.cv = { filename: cv.name, content: await encodeFile(cv) };
      render(await request(payload));
    } else {
      const { saveBrowserProfile } = await import("./profile-browser.mjs");
      render(await saveBrowserProfile(payload, cv));
    }
    cv = null;
    input.value = "";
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
