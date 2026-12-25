import { mkdirSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { validatePublicDocument } from "./validate-public-data.mjs";

export const PR = 9;
export const COMMIT = "306d077008cfc4d50c47595ad2ad74950a3d8a9a";

const FILES = [
  "index.html", "styles.css", "app.mjs", "health.mjs", "profile.mjs",
  "profile-browser.mjs", "candidate-intelligence.mjs", "profile-rules.json",
  "assets/career-radar-logo.png", "data/jobs.json",
  "vendor/pdf.mjs", "vendor/pdf.worker.mjs", "vendor/fflate.mjs",
  "vendor/pdfjs-LICENSE", "vendor/fflate-LICENSE",
];
const KEYS = ["career-radar-exchange-rates-v1", "career-radar-selected-job-ids",
  "career-profile-token", "career-radar-profile", "career-radar-job-preferences", "linkedin-auth-error-shown"];

export function isolateSource(name, source, pr = PR) {
  const namespace = "career-radar-staging-pr-" + pr;
  if (name === "index.html") {
    if (!source.includes("connect-src 'self' https://api.frankfurter.dev")
        && !source.includes('http://127.0.0.1:8765 https://api.frankfurter.dev')) throw Error("Unexpected preview CSP");
    return source.replace("http://127.0.0.1:8765 https://api.frankfurter.dev", "https://api.frankfurter.dev")
      .replace("<title>", '<meta name="robots" content="noindex,nofollow"><title>STAGING · ')
      .replace('<span>Career Radar</span>', '<span>Career Radar <small class="preview-label">STAGING · PR #' + pr + '</small></span>')
      .replace('href="http://127.0.0.1:8765/#career-profile"', 'href="#career-profile"')
      .replace('<button id="health-recheck"', '<button id="health-recheck"')
      .replace('title="Launch a new check of all production providers"', 'title="Preview: reload the read-only health feed"')
      .replace('aria-label="Re-check production providers"', 'aria-label="Refresh staging health display"');
  }
  if (name === "styles.css") return source + "\n.preview-label { display:inline-block; margin-left:.6rem; padding:.2rem .4rem; border:1px solid #e6c17c; border-radius:4px; color:#e6c17c; font-size:.65rem; letter-spacing:.06em; white-space:nowrap; }\n";
  if (!["app.mjs","profile.mjs","profile-browser.mjs","health.mjs"].includes(name)) return source;
  for (const key of KEYS) source = source.replaceAll('"' + key + '"', '"' + namespace + ':' + key + '"');
  if (name === "app.mjs") {
    source = source.replace('    const controller = new AbortController();\n    const timer = setTimeout(() => controller.abort(), timeoutMs);',
      '    throw new Error("Local runner is disabled in this staging preview.");\n    const controller = new AbortController();\n    const timer = setTimeout(() => controller.abort(), timeoutMs);');
  }
  if (name === "profile.mjs") {
    source = source.replace("async function connectRunner() {", "async function connectRunner() { return false;");
    source = source.replace('Private runner not detected. Start the Career Radar profile app on your Windows runner, then reload this page here. Without it, submissions stay in this browser only.',
      'Staging preview: profile data stays in separate test browser storage. The production runner is disabled.');
  }
  if (name === "health.mjs") {
    const start = source.indexOf('  const recheck=panel.querySelector("#health-recheck")');
    const end = source.indexOf("  refresh(); setInterval(refresh,30000);", start);
    if (start < 0 || end < 0) throw Error("Unexpected preview health controller");
    source = source.slice(0,start) + 
      '  const recheck=panel.querySelector("#health-recheck"), recheckStatus=panel.querySelector("#health-recheck-status");\n' +
      '  recheck?.addEventListener("click",async()=>{recheck.disabled=true;try{await refresh();recheckStatus.textContent="Staging: read-only health feed reloaded. No production workflow launched.";}finally{recheck.disabled=false;}});\n' +
      source.slice(end);
  }
  return source;
}

export function buildPreview(source, output, pr = PR, commit = COMMIT) {
  if (!Number.isSafeInteger(pr) || pr < 1 || !/^[a-f0-9]{40}$/.test(commit)) throw Error('Invalid pinned preview identity');
  for (const name of FILES) {
    const input=join(source,name), destination=join(output,name);
    mkdirSync(dirname(destination), {recursive:true});
    if (name==="data/jobs.json") {
      const data=validatePublicDocument(JSON.parse(readFileSync(input,"utf8")));
      // Only preview metadata is stamped; the pinned inventory is unchanged.
      data.lastSuccessfulPublicationAt=new Date().toISOString();
      writeFileSync(destination, JSON.stringify(data));
    } else if (["index.html","styles.css","app.mjs","profile.mjs","profile-browser.mjs","health.mjs"].includes(name)) {
      writeFileSync(destination,isolateSource(name,readFileSync(input,"utf8"),pr));
    } else copyFileSync(input,destination);
  }
  writeFileSync(join(output,"preview.json"),JSON.stringify({pr,commit,mode:"read-only-production-preview"}));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv[2] || !process.argv[3]) throw Error("Usage: build-staging-preview.mjs source output");
  buildPreview(process.argv[2],process.argv[3],process.argv[4]===undefined?PR:Number(process.argv[4]),process.argv[5]??COMMIT);
}

