// Public, non-personal operational telemetry. No credentials or raw logs.
export const BOARDS = [
  ["greenhouse/yld", "Greenhouse · YLD"], ["greenhouse/cloudflare", "Greenhouse · Cloudflare"],
  ["lever/swissborg", "Lever · SwissBorg"], ["lever/weloglobal", "Lever · Welo Global"],
  ["ashby/n8n", "Ashby · n8n"], ["ashby/coder", "Ashby · Coder"],
  ["remote_rocketship/daily", "Remote Rocketship"], ["nofluffjobs/hu", "No Fluff Jobs"],
  ["wellfound/public", "Wellfound"],
];
const STATES = new Set(["healthy","degraded","blocked","unavailable","rate_limited","stale","unknown","disabled","running"]);
const LABELS = {healthy:"Healthy",degraded:"Degraded",blocked:"Blocked",unavailable:"Unavailable",rate_limited:"Rate limited",stale:"Stale",unknown:"Unknown",disabled:"Disabled",running:"Running"};
const FEED = "https://raw.githubusercontent.com/leweex95/career-radar-pages/health/health.json";
const age = (value, now) => typeof value === "string" && Number.isFinite(Date.parse(value)) ? now-Date.parse(value) : Infinity;
export function effectiveStatus(record, now, maxAge) {
  if (!record || !STATES.has(record.status)) return "unknown";
  const elapsed = age(record.checkedAt, now);
  if (elapsed < -60_000 || !Number.isFinite(elapsed)) return "unknown";
  return elapsed > maxAge ? "stale" : record.status;
}
export function normalizeHealth(feed, now = Date.now()) {
  if (!feed || feed.schemaVersion !== 1 || !Array.isArray(feed.boards) || age(feed.generatedAt, now) < -60_000 || !Number.isFinite(age(feed.generatedAt, now))) throw Error("Invalid health feed");
  const stale = age(feed.generatedAt, now) > 40*60_000;
  const rows = BOARDS.map(([id,label]) => {
    const row = feed.boards.find(item => item && item.id === id);
    return {id,label,status:stale ? "stale" : effectiveStatus(row,now,30*60*60_000),record:row};
  });
  const services = ["runner","collection","matching"].map(id => ({
    id,label:{runner:"Windows runner",collection:"Collection",matching:"Candidate matching"}[id],
    status:stale ? "stale" : effectiveStatus(feed[id],now,id==="runner"?40*60_000: id==="matching"?60*60_000:30*60*60_000),record:feed[id]
  }));
  return {rows,services,stale};
}
function elapsed(value) {
  if (!value || !Number.isFinite(Date.parse(value))) return "No observation";
  const minutes = Math.max(0, Math.floor((Date.now()-Date.parse(value))/60000));
  return minutes < 1 ? "just now" : minutes < 60 ? minutes+" min ago" : Math.floor(minutes/60)+" h ago";
}
function textNode(tag,text,cls) {
  const node=document.createElement(tag); node.textContent=text; if(cls) node.className=cls; return node;
}
function item(row) {
  const li=textNode("li","","health-row");
  const top=textNode("div","","health-row-top");
  top.append(textNode("strong",row.label),textNode("span",LABELS[row.status],"health-state health-"+row.status));
  li.append(top);
  const rec=row.record;
  const reason=typeof rec?.reason==="string" ? rec.reason.slice(0,180) : "No verified result";
  li.append(textNode("p",reason+" · "+elapsed(rec?.checkedAt),"health-detail"));
  if (Number.isSafeInteger(rec?.attempted) && Number.isSafeInteger(rec?.succeeded))
    li.append(textNode("p",rec.succeeded+"/"+rec.attempted+" HTTP requests succeeded"+(Number.isSafeInteger(rec.jobCount)?" · "+rec.jobCount+" listings":""),"health-detail"));
  return li;
}
function initialize() {
  const panel=document.querySelector("#operational-health");
  if(!panel) return;
  const summary=panel.querySelector("#health-summary"), boards=panel.querySelector("#health-boards"), services=panel.querySelector("#health-services");
  let previous=null, pending=false;
  async function refresh() {
    if(pending) return; pending=true;
    let failed=false;
    try {
      const response=await fetch(FEED+"?v="+Math.floor(Date.now()/30000),{cache:"no-store",signal:AbortSignal.timeout(10000)});
      if(!response.ok) throw Error("Health feed unavailable");
      const candidate=await response.json(); normalizeHealth(candidate); previous=candidate;
    } catch { failed=true; }
    try {
      if(!previous) {
        summary.textContent="Health feed unavailable — no verified board status. Retrying automatically.";
        boards.replaceChildren(...BOARDS.map(([id,label])=>item({id,label,status:"unknown"})));
        services.replaceChildren(...["Windows runner","Collection","Candidate matching"].map(label=>item({label,status:"unknown"})));
      } else {
        const {rows,services:system,stale}=normalizeHealth(previous);
        const healthy=rows.filter(x=>x.status==="healthy").length;
        summary.textContent=(failed?"Health feed refresh failed; showing last received observations. ":stale?"Health feed is stale. ":"")+healthy+"/"+rows.length+" boards healthy · monitor "+elapsed(previous.generatedAt)+" · last collection observations, not live probes.";
        boards.replaceChildren(...rows.map(item)); services.replaceChildren(...system.map(item));
        const history=panel.querySelector("#health-history");
        if(history) history.replaceChildren(...(Array.isArray(previous.history)?previous.history:[]).slice(-12).reverse().filter(e=>e&&typeof e.id==="string"&&STATES.has(e.status)&&typeof e.at==="string").map(e=>textNode("li",e.id+" → "+LABELS[e.status]+" · "+elapsed(e.at))));
      }
    } finally {pending=false;}
  }
  refresh(); setInterval(refresh,30000);
  document.addEventListener("visibilitychange",()=>{if(!document.hidden) refresh();});
}
if(typeof document!=="undefined") initialize();
