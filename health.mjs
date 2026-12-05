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
// Product-facing source groups; internal boards remain available in diagnostics.
export const SOURCE_GROUPS = [
  {id:"ats",label:"ATS boards",members:BOARDS.slice(0,6).map(([id])=>id)},
  {id:"rocketship",label:"Remote Rocketship",members:["remote_rocketship/daily"]},
  {id:"nofluffjobs",label:"No Fluff Jobs",members:["nofluffjobs/hu"]},
  {id:"wellfound",label:"Wellfound",members:["wellfound/public"]},
];
const SEVERITY = ["blocked","unavailable","rate_limited","degraded","running","stale","unknown","healthy"];
export function groupHealth(rows) {
  return SOURCE_GROUPS.map(group => {
    const children=group.members.map(id=>rows.find(row=>row.id===id) ?? {id,status:"unknown"});
    const states=children.map(row=>STATES.has(row.status)?row.status:"unknown");
    const active=states.filter(status=>status!=="disabled");
    let status=SEVERITY.find(value=>active.includes(value)) ?? "disabled";
    // A group with disabled members must not claim complete health.
    if(status==="healthy" && active.length!==states.length) status="degraded";
    const healthy=states.filter(value=>value==="healthy").length;
    return {id:group.id,label:group.label,status,children,healthy,total:children.length,record:children.length===1?children[0].record:null};
  });
}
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
function item(row, technical=false) {
  const li=textNode("li","","health-row");
  li.dataset.healthId=row.id;
  const rec=row.record;
  const label=LABELS[row.status];
  li.append(textNode("span",row.label+": "+label,"health-state health-"+row.status));
  const reason=typeof rec?.reason==="string" ? rec.reason.slice(0,180) : "No verified result";
  if(technical) {
    li.append(textNode("p",reason+" · "+elapsed(rec?.checkedAt),"health-detail"));
    if(Number.isSafeInteger(rec?.attempted)&&Number.isSafeInteger(rec?.succeeded))
      li.append(textNode("p",rec.succeeded+"/"+rec.attempted+" HTTP requests succeeded"+(Number.isSafeInteger(rec.jobCount)?" · "+rec.jobCount+" listings":""),"health-detail"));
  } else if(row.total>1) {
    if(row.status!=="healthy") li.append(textNode("p",row.healthy+"/"+row.total+" boards healthy · details below","health-detail"));
  } else if(row.status!=="healthy" && row.status!=="unknown" && row.status!=="stale") {
    li.append(textNode("p",reason,"health-detail"));
  } else if((row.status==="unknown"||row.status==="stale") && rec?.reason && !row.total) {
    li.append(textNode("p",reason,"health-detail"));
  }
  return li;
}
function initialize() {
  const panel=document.querySelector("#operational-health");
  if(!panel) return;
  const summary=panel.querySelector("#health-summary"), boards=panel.querySelector("#health-boards"), services=panel.querySelector("#health-services");
  const technical=panel.querySelector("#health-board-details"), monitor=panel.querySelector("#health-monitor-label");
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
      const unknownRows=BOARDS.map(([id,label])=>({id,label,status:"unknown"}));
      const unknownServices=["runner","collection","matching"].map((id,i)=>({id,label:["Windows runner","Collection","Candidate matching"][i],status:"unknown"}));
      const {rows,services:system,stale}=previous?normalizeHealth(previous):{rows:unknownRows,services:unknownServices,stale:false};
      const grouped=groupHealth(rows);
      const healthy=grouped.filter(x=>x.status==="healthy").length;
      monitor.textContent=failed?"Feed unavailable":stale?"Stale feed":"Updated "+elapsed(previous?.generatedAt);
      summary.textContent=!previous?"No verified health data. Retrying automatically.":
        (failed?"Refresh failed; last received data. ":stale?"Monitor is stale. ":"")+healthy+"/"+grouped.length+" sources healthy";
      boards.replaceChildren(...grouped.map(row=>item(row)));
      services.replaceChildren(...system.map(row=>item(row)));
      technical.replaceChildren(...rows.map(row=>item(row,true)));
      const history=panel.querySelector("#health-history");
      if(history) {
        const labels=new Map([...rows,...system].map(row=>[row.id,row.label]));
        const events=(Array.isArray(previous?.history)?previous.history:[]).slice(-12).reverse().filter(e=>e&&labels.has(e.id)&&STATES.has(e.status)&&typeof e.at==="string");
        history.replaceChildren(...(events.length?events.map(e=>textNode("li",labels.get(e.id)+" → "+LABELS[e.status]+" · "+elapsed(e.at))):[textNode("li","No recorded changes")]));
      }
    } finally {pending=false;}
  }
  refresh(); setInterval(refresh,30000);
  document.addEventListener("visibilitychange",()=>{if(!document.hidden) refresh();});
}
if(typeof document!=="undefined") initialize();
