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
// Product-facing platform identity, never an employer-specific board label.
export const ATS_PROVIDERS = new Set(["greenhouse","lever","ashby","smartrecruiters","workable","personio"]);
export const SOURCE_GROUPS = [
  {id:"greenhouse",label:"Greenhouse",members:BOARDS.slice(0,2).map(([id])=>id)},
  {id:"lever",label:"Lever",members:BOARDS.slice(2,4).map(([id])=>id)},
  {id:"ashby",label:"Ashby",members:BOARDS.slice(4,6).map(([id])=>id)},
  {id:"smartrecruiters",label:"SmartRecruiters",members:[]},
  {id:"workable",label:"Workable",members:[]},
  {id:"personio",label:"Personio",members:[]},
  {id:"remote_rocketship",label:"Remote Rocketship",members:["remote_rocketship/daily"]},
  {id:"nofluffjobs",label:"No Fluff Jobs",members:["nofluffjobs/hu"]},
  {id:"wellfound",label:"Wellfound",members:["wellfound/public"]},
];
const SEVERITY = ["blocked","unavailable","rate_limited","degraded","running","stale","unknown","healthy"];
const DEFAULT_ROSTER=BOARDS.map(([id])=>id);
function groupsFor(roster) {
  return SOURCE_GROUPS.map(group=>({...group,members:roster.filter(id=>id.startsWith(group.id+"/"))})).filter(group=>group.members.length);
}
export function groupHealth(rows, roster=DEFAULT_ROSTER) {
  return groupsFor(roster).map(group => {
    const children=group.members.map(id=>rows.find(row=>row.id===id) ?? {id,status:"unknown"});
    const states=children.map(row=>STATES.has(row.status)?row.status:"unknown");
    const active=states.filter(status=>status!=="disabled");
    let status=SEVERITY.find(value=>active.includes(value)) ?? "disabled";
    if(status==="healthy" && active.length!==states.length) status="degraded";
    const healthy=states.filter(value=>value==="healthy").length;
    const records=children.map(row=>row.record).filter(Boolean);
    const reasons=[...new Set(records.map(rec=>rec.reason).filter(reason=>typeof reason==="string"))];
    const aggregate={reason:reasons.join(" · ") || "No verified result"};
    const times=records.map(rec=>rec.checkedAt).filter(value=>typeof value==="string"&&Number.isFinite(Date.parse(value)));
    if(times.length===children.length) aggregate.checkedAt=times.sort((a,b)=>Date.parse(a)-Date.parse(b))[0];
    for(const field of ["attempted","succeeded","failed","rateLimited","jobCount"]) {
      if(records.length===children.length&&records.every(rec=>Number.isSafeInteger(rec[field]))) aggregate[field]=records.reduce((sum,rec)=>sum+rec[field],0);
    }
    return {id:group.id,label:group.label,status,healthy,total:children.length,record:aggregate};
  });
}
export function platformHistory(events, roster=DEFAULT_ROSTER) {
  const valid=(Array.isArray(events)?events:[]).filter(e=>e&&typeof e.id==="string"&&STATES.has(e.status)&&typeof e.at==="string"&&Number.isFinite(Date.parse(e.at)));
  const current=new Map(), transitions=[];
  // A truncated history starts unknown; never infer platform health from one healthy child.
  for(const event of valid) {
    const group=groupsFor(roster).find(g=>g.members.includes(event.id));
    if(group) {
      const before=groupHealth([...current.values()],roster).find(g=>g.id===group.id).status;
      current.set(event.id,{id:event.id,status:event.status});
      const after=groupHealth([...current.values()],roster).find(g=>g.id===group.id).status;
      if(before!==after) transitions.push({label:group.label,status:after,at:event.at});
    } else {
      const label={runner:"Windows runner",collection:"Collection",matching:"Candidate matching"}[event.id];
      if(label&&current.get(event.id)?.status!==event.status) {
        current.set(event.id,event); transitions.push({label,status:event.status,at:event.at});
      }
    }
  }
  return transitions.slice(-12).reverse();
}
const FEED = "https://raw.githubusercontent.com/leweex95/career-radar-pages/refs/heads/health/health.json";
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
  const roster=feed.configuredBoards===undefined?DEFAULT_ROSTER:feed.configuredBoards;
  if(!Array.isArray(roster)||!roster.length||new Set(roster.map(id=>typeof id==="string"?id.toLowerCase():id)).size!==roster.length||
     roster.some(id=>typeof id!=="string"||(!/^(greenhouse|lever|ashby|smartrecruiters|workable|personio)\/[A-Za-z0-9_-]{1,120}$/.test(id)&&!DEFAULT_ROSTER.slice(6).includes(id)))) throw Error("Invalid board roster");
  const rows = roster.map(id => {
    const label=BOARDS.find(([key])=>key===id)?.[1]??(SOURCE_GROUPS.find(g=>id.startsWith(g.id+"/")).label+" · "+id.split("/")[1]);
    const row = feed.boards.find(item => item && item.id === id);
    return {id,label,status:stale ? "stale" : effectiveStatus(row,now,30*60*60_000),record:row};
  });
  const services = ["runner","collection","matching"].map(id => ({
    id,label:{runner:"Windows runner",collection:"Collection",matching:"Candidate matching"}[id],
    status:stale ? "stale" : effectiveStatus(feed[id],now,id==="runner"?40*60_000: id==="matching"?60*60_000:30*60*60_000),record:feed[id]
  }));
  return {rows,services,stale,roster};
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
  const pill=textNode("span",row.label+": "+LABELS[row.status],"health-state health-"+row.status);
  const parts=[];
  if(row.total>1) parts.push(row.healthy+"/"+row.total+" monitored endpoints healthy");
  parts.push(typeof rec?.reason==="string"?rec.reason.slice(0,360):"No verified result");
  parts.push(elapsed(rec?.checkedAt));
  const explanation=parts.join(" · ");
  pill.title=explanation;
  pill.tabIndex=0;
  pill.setAttribute("aria-label",pill.textContent+". "+explanation);
  pill.dataset.tooltip=explanation;
  li.append(pill);
  if(!technical) li.append(textNode("span", parts.join(" · "), "health-detail"));
  if(technical && Number.isSafeInteger(rec?.attempted)&&Number.isSafeInteger(rec?.succeeded)) {
    li.append(textNode("span",rec.succeeded+"/"+rec.attempted+" HTTP requests succeeded","health-detail"));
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
      const {rows,services:system,stale,roster=DEFAULT_ROSTER}=previous?normalizeHealth(previous):{rows:unknownRows,services:unknownServices,stale:false};
      const grouped=groupHealth(rows,roster);
      const healthy=grouped.filter(x=>x.status==="healthy").length;
      monitor.textContent=failed?"Feed unavailable":stale?"Stale feed":"Updated "+elapsed(previous?.generatedAt);
      summary.textContent=!previous?"No verified health data. Retrying automatically.":
        (failed?"Refresh failed; last received data. ":stale?"Monitor is stale. ":"")+healthy+"/"+grouped.length+" platforms healthy";
      const configured = new Set(grouped.map(row=>row.id));
      const unconfigured = SOURCE_GROUPS.filter(group=>ATS_PROVIDERS.has(group.id)&&!configured.has(group.id))
        .map(group=>({id:group.id,label:group.label,status:"disabled",record:{reason:"No authorized boards configured"}}));
      boards.replaceChildren(...[...grouped.filter(row=>ATS_PROVIDERS.has(row.id)), ...unconfigured].map(row=>item(row)));
      panel.querySelector("#health-other-boards").replaceChildren(...grouped.filter(row=>!ATS_PROVIDERS.has(row.id)).map(row=>item(row)));
      services.replaceChildren(...system.map(row=>item(row)));
      technical.replaceChildren(...grouped.map(row=>item(row,true)));
      const history=panel.querySelector("#health-history");
      if(history) {
        const events=platformHistory(previous?.history,roster);
        history.replaceChildren(...(events.length?events.map(e=>textNode("li",e.label+" → "+LABELS[e.status]+" · "+elapsed(e.at))):[textNode("li","No recorded platform changes")]));
      }
    } finally {pending=false;}
  }
  const recheck=panel.querySelector("#health-recheck"), recheckStatus=panel.querySelector("#health-recheck-status");
  const workflow="https://github.com/leweex95/career-radar/actions/workflows/career-radar-daily.yml";
  const pair=panel.querySelector("#health-pair");
  const local=document.querySelector('meta[name="career-profile-backend"]')?.content==="local";
  if(pair){pair.hidden=local;pair.addEventListener("click",async()=>{
    const token=window.prompt("Enter the local Career Radar profile app launch token (the value after #profile=). It stays in this browser session and is sent only to localhost.");
    if(!token)return;
    pair.disabled=true;
    try{
      const response=await fetch("http://127.0.0.1:8765/api/bridge",{headers:{"X-Career-Profile-Token":token},cache:"no-store",signal:AbortSignal.timeout(6000)});
      if(!response.ok||(await response.json()).ownerAuthorized!==true)throw Error("Local token rejected");
      sessionStorage.setItem("career-profile-token",token);
      recheckStatus.textContent="Local runner paired for this session. Re-check now dispatches directly.";
      pair.textContent="Re-pair local runner";
    }catch{recheckStatus.textContent="Could not pair. Start the private profile app, verify its launch token and allow localhost access.";}finally{pair.disabled=false;}
  });}
  recheck?.addEventListener("click",async()=>{
    // GitHub Pages cannot dispatch a private workflow with anonymous credentials.
    // Use the explicitly authenticated local profile app when available.
    const token=sessionStorage.getItem("career-profile-token");
    if(!token){
      recheckStatus.textContent="Open Run workflow in GitHub to launch all provider checks.";
      window.open(workflow,"_blank","noopener,noreferrer");void refresh();return;
    }
    recheck.disabled=true;
    recheckStatus.textContent="Requesting production re-check…";
    try{
      const local=document.querySelector('meta[name="career-profile-backend"]')?.content==="local";
      const response=await fetch((local?"":"http://127.0.0.1:8765")+"/api/health/recheck",{method:"POST",headers:{"Content-Type":"application/json","X-Career-Profile-Token":token},body:"{}",signal:AbortSignal.timeout(20000)});
      const value=await response.json();
      if(!response.ok||value.queued!==true)throw Error(value.error||"Re-check not dispatched");
      recheckStatus.textContent="Collection requested. The health feed will update after verified results.";
    }catch{
      recheckStatus.replaceChildren(document.createTextNode("Direct re-check unavailable. "));
      const link=document.createElement("a");link.href=workflow;link.target="_blank";link.rel="noopener noreferrer";link.textContent="Run workflow in GitHub";recheckStatus.append(link);
    }finally{recheck.disabled=false;void refresh();}
  });
  refresh(); setInterval(refresh,30000);
  document.addEventListener("visibilitychange",()=>{if(!document.hidden) refresh();});
}
if(typeof document!=="undefined") initialize();
