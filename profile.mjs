import { compareCandidateMatches, evaluateProfilePreferences, profileCountries, safeApplicationUrl } from "./app.mjs";

const form = document.querySelector("#profile-form");
const input = document.querySelector("#profile-cv");
const drop = document.querySelector("#profile-drop");
const filename = document.querySelector("#profile-filename");
const status = document.querySelector("#profile-status");
const submit = document.querySelector("#profile-submit");
const qualificationsReview = document.querySelector("#candidate-qualifications-review");
const qualificationsJson = document.querySelector("#candidate-qualifications-json");
const candidateSelectorBox = document.querySelector("#candidate-profile-selector");
const candidateSelect = document.querySelector("#candidate-profile-select");
const candidateCreate = document.querySelector("#candidate-profile-create");
const link = document.querySelector("#profile-linkedin");
const manualText = document.querySelector("#profile-manual-text");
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
const linkedinSyncState = document.querySelector("#linkedin-sync-state");
const profileHistoryPanel = document.querySelector("#profile-history-panel");
const profileHistory = document.querySelector("#profile-history");
const linkedinRecoveryDialog = document.querySelector("#linkedin-recovery-dialog");
const linkedinRecoveryMessage = document.querySelector("#linkedin-recovery-message");
document.querySelector("#linkedin-recovery-close").addEventListener("click", () => linkedinRecoveryDialog.close());

const localBackend = document.querySelector('meta[name="career-profile-backend"]')?.content === "local";
const profileCloud = await import("./supabase-profile.mjs");
const signInForm = document.querySelector("#profile-cloud-signin");
const cloudStatus = document.querySelector("#profile-cloud-status");
const RUNNER_API = "http://127.0.0.1:8765/api";
const supabaseConfig = window.CAREER_RADAR_SUPABASE_CONFIG;
const cloudConfigured = Boolean(supabaseConfig?.url && supabaseConfig?.anonKey);
const candidateProfilesEnabled = cloudConfigured && profileCloud.candidateProfilesEnabled();
const cloudSignedIn = () => cloudConfigured && profileCloud.profileSignedIn();
const loadCloudProfile = (profileId = null) => candidateProfilesEnabled
  ? profileCloud.loadRemoteProfile(profileId) : profileCloud.loadLegacyProfile();
const loadCloudProfileHistory = (profileId = null) => candidateProfilesEnabled
  ? profileCloud.loadRemoteProfileHistory(profileId) : profileCloud.loadLegacyProfileHistory();
const saveCloudProfile = (record, file, previousPath = null) => candidateProfilesEnabled
  ? profileCloud.saveRemoteProfile(record, file, previousPath) : profileCloud.saveLegacyProfile(record, file, previousPath);
let runnerAvailable = false;
if (localBackend) {
  ai.closest("label").hidden = false;
  document.querySelector("#profile-private-scoring").hidden = false;
  document.querySelector("#profile-storage-note").textContent =
    "Your CV and LinkedIn details are stored in the private Career Radar runner state. After you save a LinkedIn URL, the scheduled private workflow refreshes it and reranks open postings.";
} else if (cloudConfigured) {
  document.querySelector("#profile-private-app-link").hidden = true;
  document.querySelector("#profile-storage-note").textContent = candidateProfilesEnabled
    ? "Sign in with the same email from any device. Your CV is kept in private cloud storage and your extracted profile is protected by account access."
    : "The cloud profile upgrade is off. Career Radar uses the existing single-profile storage path until the database migration is verified.";
  candidateSelectorBox.hidden = !candidateProfilesEnabled;
  if (candidateProfilesEnabled) {
    qualifications.hidden = false;
    document.querySelector("#profile-export-note").hidden = false;
  }
} else if (!localBackend) {
  qualifications.hidden = false;
  document.querySelector("#profile-export-note").hidden = false;
  document.querySelector("#profile-storage-note").textContent =
    "Your profile stays in this browser unless you connect the private Windows runner. Cross-device cloud storage is not configured.";
  document.querySelector("#profile-private-app-link").hidden = false;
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
let pendingReview = false;
let pendingSignature = "";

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
preferenceForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  preferences = { country: country.value, arrangement: arrangement.value, minimumPay: Number(minimumPay.value) };
  try {
    localStorage.setItem("career-radar-job-preferences", JSON.stringify(preferences));
    preferenceStatus.textContent = "Job preferences saved.";
  } catch {
    preferenceStatus.textContent = "Preferences apply for this visit.";
  }
  try {
    if (state?.profile?.candidate_profile) {
      const candidate = structuredClone(state.profile.candidate_profile);
      const constraints = candidate.constraints;
      constraints.locations = country.value ? [country.value] : [];
      constraints.workplace_arrangements = arrangement.value === "remote-hybrid" ? ["remote", "hybrid"]
        : arrangement.value === "any" ? [] : [arrangement.value];
      constraints.minimum_salary = minimumPay.value ? String(Number(minimumPay.value)) : null;
      constraints.salary_currency = minimumPay.value ? "EUR" : null;
      const payload = { linkedin_url: state.profile.linkedin_url, manual_text: manualText.value,
        targets: targets.value, ai: false, candidate_profile: candidate };
      const { saveBrowserProfile, exportBrowserProfileRecord } = await import("./profile-browser.mjs");
      render(await saveBrowserProfile(payload, null));
      if (localBackend) render(await request(payload));
      else if (runnerAvailable) render(await requestRunner(payload));
      else if (cloudSignedIn()) {
        const record = await exportBrowserProfileRecord();
        await saveCloudProfile(record, null, remoteProfile?.cv_object_path || null);
        remoteProfile = await loadCloudProfile(candidate.profile_id);
      }
    }
    preferenceStatus.textContent = "Preferences saved separately from your qualifications.";
  } catch (error) {
    preferenceStatus.textContent = error.message || "Preferences could not be saved to your profile.";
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

function renderLinkedinSyncStatus(syncStatus) {
  if ((!localBackend && !runnerAvailable && !cloudSignedIn()) || !syncStatus) {
    linkedinSyncState.hidden = true;
    return;
  }
  linkedinSyncState.hidden = false;
  linkedinSyncState.textContent = `${syncStatus.message}${syncStatus.checkedAt ? ` · checked ${new Date(syncStatus.checkedAt).toLocaleString()}` : ""}`;
  if (syncStatus.status === "authorization_error" && linkedinRecoveryDialog?.showModal) {
    const marker = syncStatus.checkedAt || syncStatus.status;
    if (sessionStorage.getItem("linkedin-auth-error-shown") !== marker) {
      sessionStorage.setItem("linkedin-auth-error-shown", marker);
      linkedinRecoveryMessage.textContent = syncStatus.message;
      linkedinRecoveryDialog.showModal();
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
    .sort(compareCandidateMatches);
  const excluded = matches.filter(match => match.preference.status === "excluded").length;
  matchCount.textContent = `${count.toLocaleString()} open postings retrieved · ${excluded.toLocaleString()} outside saved constraints · qualification and career preference scores are independent${day}`;
  let group;
  for (const match of matches.slice(0, visible)) {
    if (group !== match.preference.status) {
      group = match.preference.status;
      append(list, "li", group === "eligible" ? "Matches preferences"
        : group === "uncertain" ? "Preferences to verify" : "Does not meet saved constraints", "profile-note");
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
    append(header, "strong", match.assessmentFreshness === "stale"
      ? "Stale assessment · refresh pending"
      : match.assessmentStatus === "complete" ? `${match.qualificationScore}/100 qualification` : "Not assessed", "profile-score");
    const source = ({ remote_rocketship: "Remote Rocketship", nofluffjobs: "No Fluff Jobs", wellfound: "Wellfound" })[match.source] || match.source.toUpperCase();
    append(row, "p", [match.company, source, match.salary || "Salary not listed"].join(" · "), "profile-note");
    if (match.listingFreshness === "stale") append(row, "p", "Listing details are from the last successful refresh.", "profile-note");
    if (match.assessmentStatus === "complete") {
      append(row, "p", `${match.preferenceScore}/100 career preference · ${match.confidence} assessment confidence`);
      append(row, "p", `Responsibilities: ${match.responsibilityAlignment} · Technical/domain: ${match.technicalDomainAlignment} · Leadership: ${match.leadershipAlignment} · Mandatory: ${match.mandatoryAssessment}`, "profile-note");
      if (match.explanation) append(row, "p", match.explanation, "profile-note");
    } else if (Number.isFinite(match.retrievalScore)) {
      append(row, "p", `Broad retrieval score ${Math.round(match.retrievalScore * 100)} · full qualification assessment not run`, "profile-note");
    }
    append(row, "p", match.preference.criteria.map(item => item.label).join(" · "), "profile-note");
    if (match.matched.length) append(row, "p", `Matched: ${match.matched.join(", ")}`);
    if (match.gaps.length) append(row, "p", `Confirmed gaps: ${match.gaps.join(", ")}`, "profile-note");
    if (match.unknown?.length) append(row, "p", `Not documented or unclear: ${match.unknown.join(", ")}`, "profile-note");
    if (match.transferableStrengths?.length) append(row, "p", `Transferable strengths: ${match.transferableStrengths.join("; ")}`, "profile-note");
  }
  if (!matches.length) append(list, "li", "No open postings fit these preferences.", "profile-note");
  more.hidden = visible >= matches.length;
}

function render(next) {
  state = next;
  visible = 20;
  renderLinkedinSyncStatus(state.linkedinSyncStatus);
  const versions = (localBackend || runnerAvailable || cloudSignedIn()) && Array.isArray(state.profileVersions) ? state.profileVersions : [];
  profileHistoryPanel.hidden = versions.length === 0;
  profileHistory.replaceChildren();
  for (const version of versions) {
    const item = document.createElement("li");
    const time = new Date(version.savedAt);
    const saved = Number.isNaN(time.valueOf()) ? "Saved profile" : `Saved ${time.toLocaleString()}`;
    item.textContent = [saved, version.filename, version.targetRoles].filter(Boolean).join(" · ");
    profileHistory.append(item);
  }
  if (state.profile) {
    link.value = state.profile.linkedin_url;
    manualText.value = state.profile.manual_text || "";
    const constraints = state.profile.candidate_profile?.constraints;
    if (constraints) {
      const savedCountry = constraints.locations?.find(value => [...country.options].some(option => option.value === value)) || "";
      const arrangements = constraints.workplace_arrangements || [];
      const savedArrangement = arrangements.includes("remote") && arrangements.includes("hybrid") ? "remote-hybrid"
        : arrangements.includes("remote") ? "remote" : arrangements.length ? "any" : "any";
      const salary = Number(constraints.minimum_salary || 0);
      preferences = { country: savedCountry, arrangement: savedArrangement,
        minimumPay: Number.isInteger(salary) && salary >= 0 ? salary : 0 };
      country.value = preferences.country;
      arrangement.value = preferences.arrangement;
      minimumPay.value = preferences.minimumPay || "";
      try { localStorage.setItem("career-radar-job-preferences", JSON.stringify(preferences)); } catch { /* in-memory only */ }
    }
    const hasLinkedinDetails = Boolean(state.profile.linkedin_text || state.profile.linkedin_api_text);
    linkedinNote.textContent = hasLinkedinDetails
      ? (state.linkedinSyncedAt
        ? `LinkedIn profile synced ${new Date(state.linkedinSyncedAt).toLocaleString()}; details are included in your analysis.`
        : "Saved LinkedIn details are included in your analysis.")
      : ((localBackend || cloudSignedIn()) && state.profile.linkedin_url
        ? "The URL is saved. The private workflow will fetch your profile after its access token is configured."
        : "The URL is saved as a reference.");
    removeLinkedin.closest("label").hidden = !hasLinkedinDetails;
    targets.value = state.profile.targets;
    filename.textContent = state.profile.filename ? `Saved CV: ${state.profile.filename}` : "No CV saved.";
    if (state.markdown) renderMarkdown(state.markdown);
    else report.textContent = "Your profile is saved. The analysis is pending.";
    download.disabled = !state.markdown;
    qualifications.disabled = false;
    if (state.profile.candidate_profile && !pendingReview) {
      qualificationsJson.value = JSON.stringify(state.profile.candidate_profile, null, 2);
      qualificationsReview.hidden = false;
    }
  }
  if (state.notice) status.textContent = state.notice;
  renderMatches();
  refreshCandidateProfileOptions();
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

async function requestRunner(payload, path = "/profile") {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8_000);
  try {
    const response = await fetch(`${RUNNER_API}${path}`, {
      method: payload ? "POST" : "GET",
      headers: payload ? { "Content-Type": "application/json" } : {},
      body: payload ? JSON.stringify(payload) : undefined,
      cache: "no-store",
      signal: controller.signal,
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "The private runner rejected the request.");
    return result;
  } finally {
    window.clearTimeout(timeout);
  }
}

async function connectRunner() {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 2_500);
  try {
    const response = await fetch(`${RUNNER_API}/bridge`, { cache: "no-store", signal: controller.signal });
    runnerAvailable = response.ok && (await response.json()).available === true;
  } catch {
    runnerAvailable = false;
  } finally {
    window.clearTimeout(timeout);
  }
  if (!localBackend) {
    document.querySelector("#profile-storage-note").textContent = runnerAvailable
      ? "Connected to your private Windows runner. Submissions are stored there and picked up automatically by LinkedIn sync."
      : "Private runner not detected. Start the Career Radar profile app on your Windows runner, then reload this page here. Without it, submissions stay in this browser only.";
  }
  return runnerAvailable;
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
  status.textContent = pendingReview ? "Saving your reviewed profile and ranking open postings…" : "Extracting supported qualifications for your review…";
  try {
    const payload = { linkedin_url: link.value, manual_text: manualText.value, targets: targets.value, ai: ai.checked };
    if (removeLinkedin.checked) payload.linkedin_text = "";
    const signature = JSON.stringify({ linkedin: link.value, manual: manualText.value, targets: targets.value,
      cv: cv ? [cv.name, cv.size, cv.lastModified] : null, removeLinkedin: removeLinkedin.checked });
    if (!pendingReview || signature !== pendingSignature) {
      const { previewBrowserProfile } = await import("./profile-browser.mjs");
      const preview = await previewBrowserProfile(payload, cv);
      pendingReview = true;
      pendingSignature = signature;
      qualificationsJson.value = JSON.stringify(preview.candidate_profile, null, 2);
      qualificationsReview.hidden = false;
      qualificationsReview.open = true;
      submit.textContent = "Save reviewed profile";
      status.textContent = "Review and correct the extracted evidence before it affects your career matches.";
      return;
    }
    const { validateCandidateProfile } = await import("./candidate-intelligence.mjs");
    payload.candidate_profile = validateCandidateProfile(
      JSON.parse(qualificationsJson.value), state?.profile?.candidate_profile?.profile_id || null,
    );
    if (!localBackend && cloudConfigured) {
      if (!cloudSignedIn()) throw new Error("Open your email sign-in link above before saving this profile.");
      const { saveBrowserProfile, exportBrowserProfileRecord } = await import("./profile-browser.mjs");
      render(await saveBrowserProfile(payload, cv));
      const record = await exportBrowserProfileRecord();
      const cvPath = await saveCloudProfile(record, cv, remoteProfile?.cv_object_path || null);
      remoteProfile = await loadCloudProfile(record.profile.candidate_profile.profile_id);
      if (remoteProfile) remoteProfile.cv_object_path = cvPath;
      const savedProfile = remoteProfile || {
        profile: record.profile, cv_object_path: cvPath, profile_updated_at: new Date().toISOString(),
      };
      const history = await loadCloudProfileHistory(record.profile.candidate_profile.profile_id);
      render({ ...state, profileVersions: [
        { savedAt: savedProfile.profile_updated_at, filename: record.profile.filename, targetRoles: record.profile.targets },
        ...history.map(item => ({ savedAt: item.saved_at, filename: item.profile?.filename, targetRoles: item.profile?.targets })),
      ] });
      cloudStatus.textContent = "Saved securely. Sign in with this email on another device to restore your profile.";
    } else if (localBackend) {
      if (cv) payload.cv = { filename: cv.name, content: await encodeFile(cv) };
      render(await request(payload));
    } else {
      if (runnerAvailable) {
        if (cv) payload.cv = { filename: cv.name, content: await encodeFile(cv) };
        render(await requestRunner(payload));
        status.textContent = "Saved to private runner storage. LinkedIn sync will pick it up automatically.";
      } else {
        const { saveBrowserProfile } = await import("./profile-browser.mjs");
        render(await saveBrowserProfile(payload, cv));
        document.querySelector("#profile-storage-note").textContent =
          "This profile was saved in this browser only. For automatic LinkedIn sync, open this dashboard on your Windows runner while its Career Radar app is running, then submit again.";
      }
    }
    cv = null;
    input.value = "";
    removeLinkedin.checked = false;
    ai.checked = false;
    pendingReview = false;
    pendingSignature = "";
    submit.textContent = "Review qualifications";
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
  scoreStatus.textContent = "Running private profile matching across the collected job inventory…";
  try {
    scoreResult = await request({ qualifications: null }, "./api/score");
    scoreStatus.textContent = `${scoreResult.jobs.length} roles checked · ${scoreResult.counts.assessed} assessed · ${scoreResult.counts.reused} reused · ${scoreResult.counts.unassessed} left unassessed.`;
    for (const job of scoreResult.jobs) append(scoreList, "li", `${job.title} · ${job.status === "complete" ? `${job.qualificationScore}/100 qualification, ${job.preferenceScore}/100 preference` : job.status}`);
    scoreDownload.disabled = false;
  } catch (error) {
    scoreStatus.textContent = error.message || "Private scoring could not finish.";
  } finally {
    scoreStart.disabled = false;
  }
});
scoreDownload.addEventListener("click", () => downloadFile(
  JSON.stringify(scoreResult.document, null, 2), "private-candidate-assessments.json", "application/json",
));

const profileTab = document.querySelector("#profile-tab");
let remoteProfile = null;
let profileOptionsLoading = false;

async function refreshCandidateProfileOptions() {
  if (profileOptionsLoading) return;
  if (!localBackend && cloudConfigured && !candidateProfilesEnabled) {
    candidateSelectorBox.hidden = true;
    return;
  }
  profileOptionsLoading = true;
  try {
    let rows = [];
    if (localBackend || runnerAvailable) {
      const result = await requestRunner(undefined, "/profiles");
      rows = result.profiles || [];
    } else if (cloudSignedIn()) {
      rows = await profileCloud.loadRemoteCandidateProfiles();
    } else {
      const { listBrowserProfiles } = await import("./profile-browser.mjs");
      rows = await listBrowserProfiles();
    }
    candidateSelect.replaceChildren();
    for (const row of rows) candidateSelect.add(new Option(row.profile_name || row.name, row.profile_id || row.id));
    const activeId = state?.profile?.candidate_profile?.profile_id;
    if (activeId && [...candidateSelect.options].some(option => option.value === activeId)) candidateSelect.value = activeId;
    candidateSelectorBox.hidden = rows.length === 0;
  } catch (error) {
    candidateSelectorBox.hidden = true;
    if (cloudSignedIn()) cloudStatus.textContent = error.message || "Saved profiles could not be loaded.";
  } finally {
    profileOptionsLoading = false;
  }
}

candidateSelect.addEventListener("change", async () => {
  const id = candidateSelect.value;
  submit.disabled = true;
  try {
    if (localBackend || runnerAvailable) {
      const next = await requestRunner({ action: "activate", profile_id: id }, "/profiles");
      await (await import("./profile-browser.mjs")).setActiveBrowserProfile(id);
      render(next);
    } else if (cloudSignedIn() && candidateProfilesEnabled) {
      await profileCloud.activateRemoteProfile(id);
      remoteProfile = await profileCloud.loadRemoteProfile(id);
      await (await import("./profile-browser.mjs")).setActiveBrowserProfile(id);
      const next = await (await import("./profile-browser.mjs")).saveImportedProfile(remoteProfile.profile, remoteProfile.analysis_markdown);
      next.linkedinSyncedAt = remoteProfile.linkedin_synced_at;
      next.linkedinSyncStatus = remoteProfile.linkedin_sync_status;
      const versions = await loadCloudProfileHistory(id);
      next.profileVersions = versions.map(item => ({ savedAt: item.saved_at, filename: item.profile?.filename, targetRoles: item.profile?.targets }));
      render(next);
    } else {
      state = await (await import("./profile-browser.mjs")).activateBrowserProfile(id);
      render(state);
    }
    pendingReview = false;
    pendingSignature = "";
  } catch (error) {
    status.textContent = error.message || "The selected profile could not be opened.";
  } finally {
    submit.disabled = false;
  }
});

candidateCreate.addEventListener("click", async () => {
  try {
    let id;
    if (localBackend || runnerAvailable) {
      const created = await requestRunner({ action: "create" }, "/profiles");
      id = created.profile_id;
      await (await import("./profile-browser.mjs")).setActiveBrowserProfile(id);
    } else if (cloudSignedIn() && candidateProfilesEnabled) {
      id = crypto.randomUUID();
      await (await import("./profile-browser.mjs")).setActiveBrowserProfile(id);
    } else {
      id = await (await import("./profile-browser.mjs")).createBrowserProfile();
    }
    state = null;
    cv = null;
    input.value = "";
    link.value = "";
    manualText.value = "";
    targets.value = "";
    filename.textContent = "No CV saved.";
    qualificationsJson.value = "";
    qualificationsReview.hidden = true;
    qualificationsReview.open = false;
    pendingReview = false;
    pendingSignature = "";
    submit.textContent = "Review qualifications";
    cloudStatus.textContent = "";
    candidateSelect.add(new Option("New candidate profile", id));
    candidateSelect.value = id;
    candidateSelectorBox.hidden = false;
    report.textContent = "Add a CV and review the extracted qualifications before saving this profile.";
    status.textContent = "Started a new private candidate profile. Your existing profiles remain saved.";
  } catch (error) {
    status.textContent = error.message || "A new candidate profile could not be created.";
  }
});

const cameFromProfileMagicLink = location.hash.includes("access_token=");
if (cloudConfigured) profileCloud.acceptProfileMagicLink();
signInForm.hidden = localBackend || !cloudConfigured || cloudSignedIn();
signInForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = document.querySelector("#profile-signin");
  button.disabled = true;
  try {
    await profileCloud?.sendProfileSignIn(document.querySelector("#profile-email").value);
    cloudStatus.textContent = "Check your inbox and open the one-time Career Radar sign-in link. Then return to this tab.";
  } catch (error) {
    cloudStatus.textContent = error.message || "Could not send the sign-in link.";
  } finally { button.disabled = false; }
});
profileTab.addEventListener("click", async () => {
  if (state) return;
  try {
    const initial = localBackend
      ? await request()
      : cloudSignedIn()
        ? await (async () => {
          signInForm.hidden = true;
          if (candidateProfilesEnabled) {
            const remoteProfiles = await profileCloud.loadRemoteCandidateProfiles();
            remoteProfile = remoteProfiles.find(row => row.active_profile) || remoteProfiles[0] || null;
          } else {
            remoteProfile = await profileCloud.loadLegacyProfile();
          }
          cloudStatus.textContent = "Signed in. Your private profile is available on this device.";
          if (!remoteProfile) return (await import("./profile-browser.mjs")).readBrowserProfile();
          const remoteProfileId = remoteProfile.profile_id || remoteProfile.profile?.candidate_profile?.profile_id;
          if (remoteProfileId) await (await import("./profile-browser.mjs")).setActiveBrowserProfile(remoteProfileId);
          const restored = await (await import("./profile-browser.mjs")).saveImportedProfile(remoteProfile.profile, remoteProfile.analysis_markdown);
          restored.linkedinSyncedAt = remoteProfile.linkedin_synced_at;
          restored.linkedinSyncStatus = remoteProfile.linkedin_sync_status;
          const history = await loadCloudProfileHistory(remoteProfileId);
          restored.profileVersions = [
            { savedAt: remoteProfile.profile_updated_at, filename: remoteProfile.profile.filename, targetRoles: remoteProfile.profile.targets },
            ...history.map(item => ({ savedAt: item.saved_at, filename: item.profile?.filename, targetRoles: item.profile?.targets })),
          ];
          return restored;
        })()
      : await connectRunner()
        ? await requestRunner()
        : await (await import("./profile-browser.mjs")).readBrowserProfile();
    render(initial);
    if (localBackend && initial.activeProfileId) {
      await (await import("./profile-browser.mjs")).setActiveBrowserProfile(initial.activeProfileId);
      await refreshCandidateProfileOptions();
    }
    submit.disabled = false;
  } catch (error) {
    status.textContent = error.message || "Browser storage is unavailable.";
  }
});
if (localBackend || location.hash === "#career-profile" || cameFromProfileMagicLink) profileTab.click();
{
  window.setInterval(async () => {
    if (!state?.profile) return;
    try {
      if (!localBackend && !runnerAvailable && !cloudSignedIn()) return;
      if (!localBackend && !runnerAvailable) {
        const remote = await loadCloudProfile();
        const syncedAt = remote?.linkedin_synced_at || "";
        if (syncedAt && syncedAt !== state.linkedinSyncedAt && remote?.profile) {
          remoteProfile = remote;
          const current = await (await import("./profile-browser.mjs")).saveImportedProfile(remote.profile, remote.analysis_markdown);
          current.linkedinSyncedAt = syncedAt;
          current.linkedinSyncStatus = remote.linkedin_sync_status;
          render(current);
        } else {
          state.linkedinSyncStatus = remote?.linkedin_sync_status;
          renderLinkedinSyncStatus(remote?.linkedin_sync_status);
        }
        return;
      }
      const current = localBackend ? await request() : await requestRunner();
      const profileChanged = current.linkedinSyncedAt && current.linkedinSyncedAt !== state.linkedinSyncedAt;
      if (profileChanged) render(current);
      else {
        state.linkedinSyncStatus = current.linkedinSyncStatus;
        renderLinkedinSyncStatus(current.linkedinSyncStatus);
      }
    } catch {
      // The page remains usable if the runner has a temporary network or app restart.
    }
  }, 300_000);
}
