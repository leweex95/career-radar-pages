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
export async function loadRemoteProfile() {
  const rows = await authorizedFetch("/rest/v1/career_profiles?select=profile,analysis_markdown,cv_object_path,profile_updated_at,linkedin_synced_at,linkedin_sync_status&limit=1");
  return rows?.[0] || null;
}
export async function loadRemoteProfileHistory() {
  return authorizedFetch("/rest/v1/career_profile_versions?select=id,saved_at,profile,cv_object_path&order=saved_at.desc&limit=25");
}
export async function saveRemoteProfile(record, file, previousPath = null) {
  const { anonKey, url } = requireConfig();
  if (!session()?.access_token) throw new Error("Sign in before saving your career profile.");
  const userResponse = await authorizedFetch("/auth/v1/user");
  const current = session();
  let objectPath = previousPath;
  if (file) {
    objectPath = `${userResponse.id}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    const extensionType = ({ pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", txt: "text/plain", md: "text/markdown" })[file.name.split(".").pop().toLowerCase()];
    const upload = await fetch(`${url}/storage/v1/object/career-cvs/${objectPath}`, {
      method: "POST", headers: { apikey: anonKey, Authorization: `Bearer ${current.access_token}`, "Content-Type": file.type || extensionType || "application/octet-stream", "x-upsert": "false" },
      body: file,
    });
    if (!upload.ok) throw new Error("The private CV upload failed. Check the Supabase storage bucket migration and try again.");
  }
  const payload = [{ user_id: userResponse.id, profile: record.profile, cv_object_path: objectPath,
    analysis_markdown: record.analysis_markdown, profile_updated_at: new Date().toISOString() }];
  await authorizedFetch("/rest/v1/career_profiles?on_conflict=user_id", {
    method: "POST", headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(payload),
  });
  return objectPath;
}
