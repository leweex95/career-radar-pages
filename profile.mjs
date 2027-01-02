import { compareCandidateMatches, evaluateProfilePreferences, profileCountries, safeApplicationUrl, isDisplayableCandidateMatch } from "./app.mjs";
import { readTracked } from "./job-tracker.mjs";
import { validateCandidateProfile } from "./candidate-intelligence.mjs";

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
const candidateDelete = document.querySelector("#candidate-profile-delete");
const candidateCreate = document.querySelector("#candidate-profile-create");
const link = document.querySelector("#profile-linkedin");
const manualText = document.querySelector("#profile-manual-text");
const linkedinNote = document.querySelector("#profile-linkedin-note");
const removeLinkedin = document.querySelector("#profile-remove-linkedin");
const targets = document.querySelector("#profile-targets");
const requireTargetTitle = document.querySelector("#profile-require-target-title") ?? { checked: false };
const ai = document.querySelector("#profile-ai");
const report = document.querySelector("#profile-report");
const download = document.querySelector("#profile-download");
const qualifications = document.querySelector("#profile-export-qualifications");
const exportStatus = document.querySelector("#profile-export-status");
const reviewSave = document.querySelector("#profile-review-save");
const evidenceWarning = document.querySelector("#profile-evidence-warning");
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
const RUNNER_API = "http://127.0.0.1:8765/api";
// Reachability and the selected profile's storage are different facts.
let bridgeConnected = false;
let runnerAvailable = false;
const storageNote = document.querySelector("#profile-storage-note");
const syncButton = document.querySelector("#profile-runner-sync");
const useRunnerButton = document.querySelector("#profile-use-runner");
const pairButton = document.querySelector("#profile-pair-pages");
const PAGES = "https://leweex95.github.io/career-radar-pages/";

if (localBackend) {
  ai.closest("label").hidden = false;
  document.querySelector("#profile-private-scoring").hidden = false;
  document.querySelector("#profile-storage-note").textContent =
    "Your CV and LinkedIn details are stored in the private Career Radar runner state. After you save a LinkedIn URL, the scheduled private workflow refreshes it and reranks open postings.";
} else if (!localBackend) {
  document.querySelector("#profile-storage-note").textContent =
    "Your profile stays in this browser unless you connect the private Windows runner. Cross-device encrypted sync is not configured yet.";
}
const launchToken = localBackend && new URLSearchParams(location.hash.slice(1)).get("profile");
if (launchToken) {
  sessionStorage.setItem("career-profile-token", launchToken);
  history.replaceState(null, "", location.pathname + location.search);
}
const token = localBackend ? sessionStorage.getItem("career-profile-token") : null;

const shortlistPanel = document.querySelector("#personal-shortlist");
const shortlistLoad = document.querySelector("#personal-shortlist-load");
const shortlistStatus = document.querySelector("#personal-shortlist-status");
const shortlistResults = document.querySelector("#personal-shortlist-results");
let shortlistRequest = 0;
function clearPersonalShortlist() {
  shortlistRequest++;
  shortlistResults?.replaceChildren();
  if (shortlistStatus) shortlistStatus.textContent = "";
  if (shortlistLoad) shortlistLoad.disabled = false;
}
if (localBackend && token && shortlistPanel) {
  shortlistPanel.hidden = false;
  shortlistLoad.addEventListener("click", async () => {
    clearPersonalShortlist();
    const requestId = shortlistRequest;
    shortlistLoad.disabled = true;
    shortlistStatus.textContent = "Reading current private evidence…";
    try {
      const result = await request(null, "./api/personal-shortlist");
      if (requestId !== shortlistRequest) return;
      const counts = result.counts || {};
      shortlistStatus.textContent = `${counts.supported || 0} supported · ${counts.unknown || 0} unknown · ${counts.contradicted || 0} contradicted (excluded). Showing up to 100 of ${result.totalReviewable ?? "unknown"} reviewable roles. Snapshot: ${result.snapshot || "unknown"}.`;
      for (const item of Array.isArray(result.items) ? result.items : []) {
        // Fail closed if a response includes a contradicted or unrecognized row.
        if (!["supported", "unknown"].includes(item.geography)) continue;
        const row = append(shortlistResults, "li", "", "profile-match");
        append(row, "strong", item.title || "Untitled role", "job-title-link");
        append(row, "p", [item.company, item.source || "Source unknown"].filter(Boolean).join(" · "), "profile-note");
        append(row, "p", item.geography === "supported" ? "Hungary supported" : "Hungary eligibility unknown — verify with employer", "profile-note");
        if (item.geographyEvidence) append(row, "p", String(item.geographyEvidence), "profile-note");
        if (item.roleEvidence) append(row, "p", "Role evidence: " + String(item.roleEvidence), "profile-note");
        append(row, "p", "Profile role relevance: " + (item.roleRelevanceStatus === "supported" ? "related role family (estimated)" : "unknown — review"), "profile-note");
        append(row, "p", "Seniority: " + (item.seniorityEvidence || "unknown — verify"), "profile-note");
        append(row, "p", (item.evidenceKind === "board_observed" ? "Board observation" : "Direct-open evidence") + " age: " + (Number.isFinite(item.ageHours) ? Math.round(item.ageHours) + " hours" : "unknown") + (item.evidenceAt ? " · " + item.evidenceAt : ""), "profile-note");
        const url = safeApplicationUrl(item.applyUrl || item.jobUrl);
        if (url) {
          const link = append(row, "a", "Open application", "quiet-button");
          link.href = url; link.target = "_blank"; link.rel = "noopener noreferrer";
        }
        if (typeof item.descriptionText === "string" && item.descriptionText.trim()) {
          const details = append(row, "details", "", "profile-note");
          append(details, "summary", "Read private source description");
          append(details, "p", item.descriptionText, "description-text");
        }
      }
      if (!shortlistResults.children.length) append(shortlistResults, "li", "No supported or unknown roles in this shortlist.", "profile-note");
    } catch (error) {
      if (requestId === shortlistRequest) shortlistStatus.textContent = error.message || "Private shortlist unavailable.";
    } finally {
      if (requestId === shortlistRequest) shortlistLoad.disabled = false;
    }
  });
}


// Pairing is explicitly initiated in the already authenticated local dashboard.
// The fragment is never part of an HTTP request; remove it from the visible URL.
const pairToken = !localBackend && location.origin === new URL(PAGES).origin
  && location.pathname === new URL(PAGES).pathname
  && new URLSearchParams(location.hash.slice(1)).get("runner-pair");
if (pairToken) {
  history.replaceState(null, "", location.pathname + location.search + "#career-profile");
  sessionStorage.setItem("career-profile-token", pairToken);
}
if (localBackend && token) {
  pairButton.hidden = false;
  pairButton.addEventListener("click", async () => {
    try {
      // Reuse the existing owner authorization, never a new unauthenticated grant.
      await request();
      const url = new URL(PAGES);
      url.hash = new URLSearchParams({ "runner-pair": token }).toString();
      const anchor = document.createElement("a");
      anchor.href = url.href;
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      anchor.click();
      status.textContent = "Pages pairing opened. Sync your saved profile there.";
    } catch (error) {
      status.textContent = "The local owner session is unavailable. Reopen its authorized launch link.";
    }
  });
}
let cv = null;
let state = null;
let visible = 20;
let pendingReview = false;
let pendingSignature = "";
let pendingIdentity = null;

function showEvidenceWarning(candidate) {
  const gaps = [];
  if (!candidate?.experience?.length) gaps.push("No employment records extracted.");
  if (!candidate?.experience_by_competency?.length) gaps.push("No supported competency durations extracted.");
  if (!candidate?.management_leadership?.length && !candidate?.leadership_scope?.length) gaps.push("No leadership evidence extracted.");
  evidenceWarning.hidden = gaps.length === 0;
  evidenceWarning.textContent = gaps.length ? gaps.join(" ") + " Missing evidence is unknown, not zero experience. Review or add dated career text before relying on seniority matches." : "";
}
function resetReview() {
  pendingReview = false;
  pendingSignature = "";
  pendingIdentity = null;
  reviewSave.hidden = true;
  submit.textContent = "Review qualifications";
}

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
        targets: targets.value, require_target_title: requireTargetTitle.checked, ai: false, candidate_profile: candidate };
      const { saveBrowserProfile } = await import("./profile-browser.mjs");
      render(await saveBrowserProfile(payload, null));
      if (localBackend) render(await request(payload));
      else if (runnerAvailable) render(await requestRunner(payload));
      window.dispatchEvent(new Event("career-profile-changed"));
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
  if ((!localBackend && !runnerAvailable) || !syncStatus) {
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
  const tracked = readTracked(localStorage);
  const matches = state.matches.filter(match => tracked.get(match.id)?.state !== "hidden").map(match => {
    const preference = evaluateProfilePreferences(match, preferences);
    if (localBackend && state.privateProductionGeography === true && preferences.country === "HU" &&
        ["match", "excluded", "uncertain"].includes(match.geographicPolicyDecision)) {
      const decision = match.geographicPolicyDecision;
      preference.criteria[0] = {status: decision === "match" ? "met" : decision,
        label: decision === "match" ? "Hungary hiring supported by validated geographic assessment"
          : decision === "excluded" ? "Incompatible with Hungary/no-relocation policy"
          : "Hungary eligibility requires verification"};
      preference.status = preference.criteria.some(x => x.status === "excluded") ? "excluded"
        : preference.criteria.some(x => x.status === "uncertain") ? "uncertain" : "eligible";
    }
    return { ...match, preference };
  }).sort(compareCandidateMatches);
  const excluded = matches.filter(match => match.preference.status === "excluded").length;
  const visibleMatches = matches.filter(isDisplayableCandidateMatch);
  const hidden = matches.length - visibleMatches.length;
  matchCount.textContent = `${count.toLocaleString()} open postings retrieved · ${excluded.toLocaleString()} outside saved constraints · qualification and career preference scores are independent${day}`;
  if (state.profile?.require_target_title) {
    const counts = state.targetTitleExcluded || {};
    matchCount.textContent += ` · target-title filter hid ${(counts.unmatched || 0).toLocaleString()} nonmatching and ${(counts.unknown || 0).toLocaleString()} unknown titles`;
  }
  if (hidden) matchCount.textContent += ` · ${hidden.toLocaleString()} excluded from results`;
  const descriptions = state.descriptionCoverage;
  if (descriptions) {
    matchCount.textContent += ` · ${descriptions.private_structured_candidate || 0} private structured candidates · ${descriptions.unavailable || 0} descriptions unavailable`;
  }
  let group;
  for (const match of visibleMatches.slice(0, visible)) {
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
    const trackingState = tracked.get(match.id)?.state;
    if (trackingState) append(row, "p", trackingState === "applied" ? "Applied locally" : "Saved locally", "profile-note");
    const source = ({ remote_rocketship: "Remote Rocketship", nofluffjobs: "No Fluff Jobs", wellfound: "Wellfound" })[match.source] || match.source.toUpperCase();
    append(row, "p", [match.company, source, match.salary || "Salary not listed"].join(" · "), "profile-note");
    if (match.descriptionState === "private_structured_candidate") {
      append(row, "p", "Private structured description recovered; full employer-text completeness not independently verified.", "profile-note");
      if (localBackend && token) {
        const details = append(row,"details","","profile-note");
        append(details,"summary","Read recovered private description");
        const body = append(details,"p","","description-text");
        details.addEventListener("toggle",async()=>{
          if (!details.open || details.dataset.loading === "true" || details.dataset.loaded === "true") return;
          details.dataset.loading="true"; body.textContent="Loading…";
          try {
            const result=await request(null,"./api/private-detail?job_id="+encodeURIComponent(match.id));
            body.textContent=result.description;
            details.dataset.loaded="true";
          } catch (error) { body.textContent=error.message || "Private description unavailable."; }
          finally { details.dataset.loading="false"; }
        });
      }
    }
    else if (match.descriptionState === "unavailable") append(row, "p", "Description unavailable — qualification assessment cannot be trusted.", "profile-note");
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
  if (!visibleMatches.length) append(list, "li", "No open postings fit these preferences.", "profile-note");
  more.hidden = visible >= visibleMatches.length;
}

function render(next) {
  const previous = state;
  clearPersonalShortlist();
  const profileMarker = value => value?.profile && [
    value.activeProfileId ?? value.profile.candidate_profile?.profile_id ?? "",
    value.profile.candidate_profile?.profile_version ?? "",
    value.profileUpdatedAt ?? value.profile.candidate_profile?.updated_at ?? "",
    value.linkedinSyncedAt ?? "",
  ].join("|");
  const priorMarker = profileMarker(previous);
  const nextMarker = profileMarker(next);
  state = next;
  visible = 20;
  renderLinkedinSyncStatus(state.linkedinSyncStatus);
  const versions = (localBackend || runnerAvailable) && Array.isArray(state.profileVersions) ? state.profileVersions : [];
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
      : ((localBackend || runnerAvailable) && state.profile.linkedin_url
        ? "The URL is saved. The private workflow will fetch your profile after its access token is configured."
        : "The URL is saved as a reference.");
    removeLinkedin.closest("label").hidden = !hasLinkedinDetails;
    targets.value = state.profile.targets;
    requireTargetTitle.checked = state.profile.require_target_title === true;
    filename.textContent = state.profile.filename ? `Saved CV: ${state.profile.filename}` : "No CV saved.";
    if (state.markdown) renderMarkdown(state.markdown);
    else report.textContent = "Your profile is saved. The analysis is pending.";
    download.disabled = !state.markdown;
    qualifications.disabled = !state.profile.candidate_profile;
    qualifications.textContent = "Download qualifications JSON";
    if (state.profile.candidate_profile && !pendingReview) {
      qualificationsJson.value = JSON.stringify(state.profile.candidate_profile, null, 2);
      qualificationsReview.hidden = false;
      showEvidenceWarning(state.profile.candidate_profile);
    }
  } else {
    qualifications.disabled = true;
    evidenceWarning.hidden = true;
  }
  if (state.notice) status.textContent = state.notice;
  renderMatches();
  if (localBackend) window.dispatchEvent(new Event("career-geography-profile-changed"));
  showRunnerConnection();
  refreshCandidateProfileOptions();
  if (priorMarker && nextMarker && priorMarker !== nextMarker) {
    window.dispatchEvent(new Event("career-profile-changed"));
  }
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

async function requestRunner(payload, path = "/profile", ownerToken = null, timeoutMs = payload ? 120_000 : 25_000) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${RUNNER_API}${path}`, {
      method: payload ? "POST" : "GET",
      headers: { ...(payload ? { "Content-Type": "application/json" } : {}), ...(ownerToken ? { "X-Career-Profile-Token": ownerToken } : {}) },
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

function showRunnerConnection() {
  if (localBackend) return;
  syncButton.hidden = runnerAvailable;
  syncButton.textContent = bridgeConnected && state?.profile ? "Sync saved profile to runner" : "Connect private runner";
  useRunnerButton.hidden = !bridgeConnected || runnerAvailable;
  storageNote.textContent = runnerAvailable
    ? "Saved to the private Windows runner. Automatic matching and LinkedIn refresh use this profile."
    : bridgeConnected
      ? "Your browser profile is not active on the connected runner. Sync it here without uploading your CV again, or use the runner profile."
      : "Your profile and preliminary Fit scores stay in this browser. No runner is required.";
}

async function connectRunner() {
  try {
    bridgeConnected = (await requestRunner(undefined, "/bridge", null, 2_500)).available === true;
  } catch {
    bridgeConnected = false;
  }
  return bridgeConnected;
}

function prefersBrowser(saved, runner) {
  const local = saved?.profile?.candidate_profile;
  const remote = runner?.profile?.candidate_profile;
  return Boolean(local && (!remote || runner.profileSource === "repository_summary"
    || local.profile_id !== remote.profile_id || local.profile_version > remote.profile_version));
}

async function importBrowserProfile({ allowPrompt = false } = {}) {
  const browser = await import("./profile-browser.mjs");
  const record = await browser.exportBrowserProfileRecord();
  const candidate = record.profile.candidate_profile;
  let ownerToken = sessionStorage.getItem("career-profile-token");
  if (!ownerToken && allowPrompt) {
    ownerToken = window.prompt("Pair once using your local app’s Pair with Pages button, or enter its existing owner launch token. Your CV stays on this computer.");
  }
  if (!ownerToken) throw new Error("Saved in this browser only. Use Pair with Pages in your already-open local app, then click Sync saved profile to runner.");
  const bridge = await requestRunner(undefined, "/bridge", ownerToken, 5_000);
  if (bridge.ownerAuthorized !== true) {
    sessionStorage.removeItem("career-profile-token");
    throw new Error("Runner pairing expired. Use Pair with Pages in the local app again.");
  }
  const result = await requestRunner({ action: "import_saved", record }, "/profiles", ownerToken);
  const remote = result?.profile?.candidate_profile;
  if (result.profileSource !== "browser_imported" || result.activeProfileId !== candidate.profile_id
      || remote?.profile_id !== candidate.profile_id || remote?.profile_version !== candidate.profile_version) {
    throw new Error("The runner did not confirm the exact saved profile. Your browser copy is retained.");
  }
  sessionStorage.setItem("career-profile-token", ownerToken);
  bridgeConnected = runnerAvailable = true;
  return result;
}

syncButton.addEventListener("click", async () => {
  syncButton.disabled = useRunnerButton.disabled = true;
  try {
    if (pendingReview) throw new Error("Save or finish reviewing your draft first.");
    if (!await connectRunner()) throw new Error("The private runner is not reachable from this browser.");
    const runner = await requestRunner();
    const browser = await import("./profile-browser.mjs");
    const saved = await browser.readBrowserProfile();
    if (prefersBrowser(saved, runner)) {
      const result = await importBrowserProfile({ allowPrompt: true });
      render(result);
      status.textContent = "Saved profile synchronized and activated on the private runner. Automatic matching will use it.";
      window.dispatchEvent(new Event("career-profile-changed"));
    } else {
      runnerAvailable = true;
      render(runner);
      status.textContent = "Connected to the private runner.";
    }
  } catch (error) {
    status.textContent = error.message || "Profile synchronization failed.";
  } finally {
    showRunnerConnection();
    syncButton.disabled = useRunnerButton.disabled = false;
  }
});

useRunnerButton.addEventListener("click", async () => {
  try {
    if (pendingReview) throw new Error("Save or finish reviewing your draft first.");
    const next = await requestRunner();
    if (!next.activeProfileId) throw new Error("The runner did not return an active profile.");
    // Explicit owner selection. The browser's previous profile remains saved.
    await (await import("./profile-browser.mjs")).setActiveBrowserProfile(next.activeProfileId);
    bridgeConnected = runnerAvailable = true;
    cv = null;
    input.value = "";
    render(next);
    if (!next.profile) {
      link.value = manualText.value = targets.value = "";
      filename.textContent = "No CV saved.";
      qualificationsJson.value = "";
      qualificationsReview.hidden = true;
    }
    status.textContent = "Runner profile selected. Upload your CV and LinkedIn URL here, then review and save.";
    window.dispatchEvent(new Event("career-profile-changed"));
  } catch (error) {
    status.textContent = error.message || "Runner profile could not be selected.";
  } finally { showRunnerConnection(); }
});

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
  reviewSave.disabled = true;
  status.textContent = pendingReview ? "Saving your reviewed profile…" : "Extracting supported qualifications for your review…";
  try {
    if (requireTargetTitle.checked && !targets.value.split(/[,;\n]+/).some(value => value.trim())) {
      throw new Error("Enter at least one target role to require a target title.");
    }
    const payload = { linkedin_url: link.value, manual_text: manualText.value, targets: targets.value,
      require_target_title: requireTargetTitle.checked, ai: ai.checked };
    if (removeLinkedin.checked) payload.linkedin_text = "";
    const signature = JSON.stringify({ linkedin: link.value, manual: manualText.value, targets: targets.value,
      requireTargetTitle: requireTargetTitle.checked,
      cv: cv ? [cv.name, cv.size, cv.lastModified] : null, removeLinkedin: removeLinkedin.checked });
    if (!pendingReview || signature !== pendingSignature) {
      const { previewBrowserProfile } = await import("./profile-browser.mjs");
      const preview = await previewBrowserProfile(payload, cv, (localBackend || runnerAvailable) ? state : null);
      pendingReview = true;
      pendingSignature = signature;
      pendingIdentity = preview.candidate_profile.profile_id;
      qualificationsJson.value = JSON.stringify(preview.candidate_profile, null, 2);
      qualificationsReview.hidden = false;
      qualificationsReview.open = true;
      submit.textContent = "Save reviewed profile";
      reviewSave.hidden = false;
      qualifications.disabled = false;
      qualifications.textContent = "Download draft qualifications JSON";
      exportStatus.textContent = "";
      showEvidenceWarning(preview.candidate_profile);
      status.textContent = "Draft only. Review and correct the evidence, then confirm and save your profile.";
      return;
    }
    payload.candidate_profile = validateCandidateProfile(JSON.parse(qualificationsJson.value), pendingIdentity);
    let saved;
    if (localBackend) {
      if (cv) payload.cv = { filename: cv.name, content: await encodeFile(cv) };
      saved = await request(payload);
    } else {
      if (runnerAvailable) {
        if (cv) payload.cv = { filename: cv.name, content: await encodeFile(cv) };
        saved = await requestRunner(payload);
        if (saved.activeProfileId !== pendingIdentity || saved.profile?.candidate_profile?.profile_id !== pendingIdentity) throw new Error("The runner did not confirm the reviewed candidate identity.");
        await (await import("./profile-browser.mjs")).setActiveBrowserProfile(saved.activeProfileId).catch(() => {});
      } else {
        const { saveBrowserProfile } = await import("./profile-browser.mjs");
        saved = await saveBrowserProfile(payload, cv);
        // A reviewed browser save is durable even if the bridge or pairing fails.
        if (sessionStorage.getItem("career-profile-token") && await connectRunner()) {
          try { saved = await importBrowserProfile(); }
          catch (error) { saved = { ...saved, notice: error.message || "Saved in browser only; sync is pending." }; }
        }
      }
    }
    resetReview();
    render(saved);
    if (localBackend || runnerAvailable) {
      status.textContent = "Reviewed profile saved to private runner storage.";
      window.dispatchEvent(new Event("career-profile-changed"));
    }
    cv = null;
    input.value = "";
    removeLinkedin.checked = false;
    ai.checked = false;
  } catch (error) {
    status.textContent = error.message || "The profile could not be saved.";
  } finally {
    submit.disabled = false;
    reviewSave.disabled = false;
  }
});

function downloadFile(value, name, mimeType) {
  const blob = new Blob([value], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const action = document.createElement("a");
  action.href = url;
  action.download = name;
  document.body.append(action);
  action.click();
  action.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
download.addEventListener("click", () => downloadFile(
  state.markdown, "career-qualifications-analysis.md", "text/markdown;charset=utf-8",
));
qualifications.addEventListener("click", () => {
  try {
    const result = validateCandidateProfile(
      pendingReview ? JSON.parse(qualificationsJson.value) : state?.profile?.candidate_profile,
      pendingReview ? pendingIdentity : state?.profile?.candidate_profile?.profile_id,
    );
    const name = pendingReview ? "career-qualifications-draft.json" : "career-qualifications.json";
    downloadFile(JSON.stringify(result, null, 2), name, "application/json");
    exportStatus.textContent = "Download requested: " + name + (pendingReview ? " (unsaved draft)." : " (saved profile revision " + result.profile_version + ").");
  } catch (error) {
    exportStatus.textContent = error.message || "Qualifications could not be exported.";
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
    if (!localBackend && !runnerAvailable) {
      const updated = await (await import("./profile-browser.mjs")).recalculateBrowserProfile();
      render(updated);
      scoreStatus.textContent = `${updated.matches.length} roles ranked locally in this browser.`;
      window.dispatchEvent(new Event("career-profile-changed"));
      return;
    }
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
let profileOptionsLoading = false;

async function refreshCandidateProfileOptions() {
  if (profileOptionsLoading) return;
  profileOptionsLoading = true;
  try {
    let rows = [];
    if (localBackend || runnerAvailable) {
      const result = await requestRunner(undefined, "/profiles");
      rows = result.profiles || [];
    } else {
      const { listBrowserProfiles } = await import("./profile-browser.mjs");
      rows = await listBrowserProfiles();
    }
    candidateSelect.replaceChildren();
    for (const row of rows) candidateSelect.add(new Option(row.profile_name || row.name, row.profile_id || row.id));
    const activeId = rows.find(row => row.active)?.id ?? state?.profile?.candidate_profile?.profile_id;
    if (activeId && [...candidateSelect.options].some(option => option.value === activeId)) candidateSelect.value = activeId;
    candidateSelectorBox.hidden = rows.length === 0;
    candidateDelete.hidden = localBackend || runnerAvailable || rows.length === 0;
  } catch (error) {
    candidateSelectorBox.hidden = true;
  } finally {
    profileOptionsLoading = false;
  }
}

candidateSelect.addEventListener("change", async () => {
  if (localBackend) window.dispatchEvent(new Event("career-geography-profile-changing"));
  const id = candidateSelect.value;
  submit.disabled = true;
  try {
    if (localBackend || runnerAvailable) {
      const next = await requestRunner({ action: "activate", profile_id: id }, "/profiles");
      await (await import("./profile-browser.mjs")).setActiveBrowserProfile(id);
      render(next);
    } else {
      state = await (await import("./profile-browser.mjs")).activateBrowserProfile(id);
      render(state);
    }
    resetReview();
    render(state);
    exportStatus.textContent = "";
  } catch (error) {
    status.textContent = error.message || "The selected profile could not be opened.";
  } finally {
    submit.disabled = false;
    if (localBackend) window.dispatchEvent(new Event("career-geography-profile-changed"));
  }
});

candidateDelete.addEventListener("click", async () => {
  if (localBackend || runnerAvailable || !candidateSelect.value) return;
  if (!window.confirm("Permanently delete this browser profile?")) return;
  try {
    const browser = await import("./profile-browser.mjs");
    const next = await browser.deleteBrowserProfile(candidateSelect.value);
    resetReview();
    if (next?.profile) render(next);
    else window.location.reload();
    status.textContent = "Browser profile deleted.";
  } catch (error) {
    status.textContent = error.message || "The browser profile could not be deleted.";
  }
});

candidateCreate.addEventListener("click", async () => {
  if (localBackend) window.dispatchEvent(new Event("career-geography-profile-changing"));
  try {
    let id;
    if (localBackend || runnerAvailable) {
      const created = await requestRunner({ action: "create" }, "/profiles");
      id = created.profile_id;
      await (await import("./profile-browser.mjs")).setActiveBrowserProfile(id);
    } else {
      id = await (await import("./profile-browser.mjs")).createBrowserProfile();
    }
    state = null;
    if (localBackend) window.dispatchEvent(new Event("career-geography-profile-changed"));
    cv = null;
    input.value = "";
    link.value = "";
    manualText.value = "";
    targets.value = "";
    requireTargetTitle.checked = false;
    filename.textContent = "No CV saved.";
    qualificationsJson.value = "";
    qualificationsReview.hidden = true;
    qualificationsReview.open = false;
    resetReview();
    qualifications.disabled = true;
    exportStatus.textContent = "";
    evidenceWarning.hidden = true;
    candidateSelect.add(new Option("New candidate profile", id));
    candidateSelect.value = id;
    candidateSelectorBox.hidden = false;
    report.textContent = "Add a CV and review the extracted qualifications before saving this profile.";
    status.textContent = "Started a new private candidate profile. Your existing profiles remain saved.";
  } catch (error) {
    status.textContent = error.message || "A new candidate profile could not be created.";
  } finally {
    if (localBackend) window.dispatchEvent(new Event("career-geography-profile-changed"));
  }
});

profileTab.addEventListener("click", async () => {
  if (state) return;
  try {
    let initial;
    if(localBackend) initial=await request();
    else {
      const browser=await import("./profile-browser.mjs");
      const runner=sessionStorage.getItem("career-profile-token") && await connectRunner()?await requestRunner().catch(()=>null):null;
      const saved=await browser.readBrowserProfile().catch(()=>null);
      bridgeConnected = Boolean(runner);
      runnerAvailable = bridgeConnected && !prefersBrowser(saved, runner);
      initial = runnerAvailable ? runner : saved ?? {profile:null,matches:[]};
    }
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
window.addEventListener("career-profile-imported",()=>{if(!localBackend){state=null;profileTab.click();}});
if (localBackend || location.hash === "#career-profile") profileTab.click();
{
  window.setInterval(async () => {
    if (!state?.profile) return;
    try {
      if (!localBackend && !runnerAvailable) return;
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

window.addEventListener("career-job-tracking-changed", renderMatches);
window.addEventListener("storage", event => {
  if (event.key === "career-radar-job-tracker-v1" || event.key === null) renderMatches();
});
