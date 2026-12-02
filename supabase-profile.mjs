const config = () => {
  const value = window.CAREER_RADAR_SUPABASE_CONFIG;
  return value?.url ? { ...value, url: value.url.replace(/\/$/, "") } : value;
};
const SESSION_KEY = "career-radar-supabase-session";

function saveSession(value) {
  if (value?.access_token) sessionStorage.setItem(SESSION_KEY, JSON.stringify(value));
}
function session() {
  try { return JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null"); } catch { return null; }
}
function requireConfig() {
  const value = config();
  if (!value?.url || !value?.anonKey) throw new Error("Cross-device profile storage is not configured yet. Set the SUPABASE_URL and SUPABASE_ANON_KEY repository variables after applying the supplied migration.");
  return value;
}
async function authRequest(path, body) {
  const { url, anonKey } = requireConfig();
  const response = await fetch(`${url}/auth/v1/${path}`, {
    method: "POST", headers: { apikey: anonKey, "Content-Type": "application/json" },
    body: JSON.stringify(body), cache: "no-store",
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.msg || result.message || result.error_description || "Supabase sign-in failed.");
  return result;
}
export async function sendProfileSignIn(email) {
  const redirectTo = `${location.origin}${location.pathname}`;
  await authRequest(`otp?redirect_to=${encodeURIComponent(redirectTo)}`, { email: email.trim(), create_user: true });
}
export function acceptProfileMagicLink() {
  const params = new URLSearchParams(location.hash.slice(1));
  if (params.get("access_token") && params.get("refresh_token")) {
    const accessToken = params.get("access_token");
    let expiresAt = 0;
    try {
      const payload = accessToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      expiresAt = JSON.parse(atob(payload + "=".repeat((4 - payload.length % 4) % 4))).exp || 0;
    } catch { /* refresh on demand */ }
    saveSession({ access_token: accessToken, refresh_token: params.get("refresh_token"), token_type: "bearer", expires_at: expiresAt });
    history.replaceState(null, "", location.pathname + location.search);
  }
  return Boolean(session()?.access_token);
}
async function refreshSession() {
  const current = session();
  if (!current?.refresh_token) return null;
  try {
    const updated = await authRequest("token?grant_type=refresh_token", { refresh_token: current.refresh_token });
    saveSession(updated);
    return updated;
  } catch {
    sessionStorage.removeItem(SESSION_KEY);
    return null;
  }
}
async function authorizedFetch(path, options = {}) {
  requireConfig();
  let current = session();
  if (!current?.access_token || (current.expires_at && Date.now() / 1000 > current.expires_at - 60)) current = await refreshSession();
  if (!current?.access_token) throw new Error("Sign in to your private Career Radar profile first.");
  const { url, anonKey } = config();
  const response = await fetch(`${url}${path}`, {
    ...options,
    headers: { apikey: anonKey, Authorization: `Bearer ${current.access_token}`, ...(options.headers || {}) },
    cache: "no-store",
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.message || result.msg || `Supabase request failed (${response.status}).`);
  }
  return response.status === 204 ? null : response.json();
}
export function profileSignedIn() { return Boolean(session()?.access_token); }
export function candidateProfilesEnabled() {
  return config()?.candidateProfilesEnabled === true;
}
export async function loadLegacyProfile() {
  const rows = await authorizedFetch("/rest/v1/career_profiles?select=profile,analysis_markdown,cv_object_path,profile_updated_at,linkedin_synced_at,linkedin_sync_status&limit=1");
  return rows?.[0] || null;
}
export async function loadLegacyProfileHistory() {
  return authorizedFetch("/rest/v1/career_profile_versions?select=id,saved_at,profile,cv_object_path&order=saved_at.desc&limit=25");
}
async function uploadPrivateCv(file, previousPath) {
  const { anonKey, url } = requireConfig();
  if (!session()?.access_token) throw new Error("Sign in before saving your career profile.");
  const userResponse = await authorizedFetch("/auth/v1/user");
  let objectPath = previousPath;
  if (file) {
    const current = session();
    objectPath = `${userResponse.id}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    const extensionType = ({ pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", txt: "text/plain", md: "text/markdown" })[file.name.split(".").pop().toLowerCase()];
    const upload = await fetch(`${url}/storage/v1/object/career-cvs/${objectPath}`, {
      method: "POST", headers: { apikey: anonKey, Authorization: `Bearer ${current.access_token}`, "Content-Type": file.type || extensionType || "application/octet-stream", "x-upsert": "false" },
      body: file,
    });
    if (!upload.ok) throw new Error("The private CV upload failed. Check the Supabase storage bucket migration and try again.");
  }
  return { objectPath, userId: userResponse.id };
}
export async function saveLegacyProfile(record, file, previousPath = null) {
  const { objectPath, userId } = await uploadPrivateCv(file, previousPath);
  const payload = [{ user_id: userId, profile: record.profile, cv_object_path: objectPath,
    analysis_markdown: record.analysis_markdown, profile_updated_at: new Date().toISOString() }];
  await authorizedFetch("/rest/v1/career_profiles?on_conflict=user_id", {
    method: "POST", headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(payload),
  });
  return objectPath;
}
export async function loadRemoteCandidateProfiles() {
  return authorizedFetch("/rest/v1/career_candidate_profiles?select=profile_id,profile_name,profile,analysis_markdown,cv_object_path,profile_updated_at,linkedin_synced_at,linkedin_sync_status,active_profile&order=profile_name.asc");
}
export async function loadRemoteProfile(profileId = null) {
  const filter = profileId ? `profile_id=eq.${encodeURIComponent(profileId)}&` : "active_profile=eq.true&";
  const rows = await authorizedFetch(`/rest/v1/career_candidate_profiles?${filter}select=profile_id,profile_name,profile,analysis_markdown,cv_object_path,profile_updated_at,linkedin_synced_at,linkedin_sync_status,active_profile&limit=1`);
  return rows?.[0] || null;
}
export async function loadRemoteProfileHistory(profileId) {
  return authorizedFetch(`/rest/v1/career_candidate_profile_versions?profile_id=eq.${encodeURIComponent(profileId)}&select=id,saved_at,profile,cv_object_path&order=saved_at.desc&limit=25`);
}
export async function activateRemoteProfile(profileId) {
  return authorizedFetch("/rest/v1/rpc/activate_career_candidate_profile", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ target_profile_id: profileId }),
  });
}
export async function saveRemoteProfile(record, file, previousPath = null) {
  const { objectPath, userId } = await uploadPrivateCv(file, previousPath);
  const candidate = record.profile?.candidate_profile;
  if (!candidate?.profile_id || !candidate.profile_name) throw new Error("Review the structured candidate profile before saving it.");
  const payload = [{ user_id: userId, profile_id: candidate.profile_id, profile_name: candidate.profile_name,
    profile: record.profile, cv_object_path: objectPath, analysis_markdown: record.analysis_markdown,
    profile_updated_at: new Date().toISOString(), active_profile: false }];
  await authorizedFetch("/rest/v1/career_candidate_profiles?on_conflict=user_id,profile_id", {
    method: "POST", headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(payload),
  });
  await activateRemoteProfile(candidate.profile_id);
  return objectPath;
}
