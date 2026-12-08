/** A8 independent observation ledger: evidence, not a claim of full autonomy. */
import {readFile,writeFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";

const HOUR=3600000, DAY=24*HOUR, DAYS=14, MIN_HOURS=20;
const IDS=["greenhouse/yld","greenhouse/cloudflare","lever/swissborg","lever/weloglobal","ashby/n8n","ashby/coder","remote_rocketship/daily","nofluffjobs/hu","wellfound/public"];
const STATES=new Set(["healthy","degraded","blocked","unavailable","rate_limited","unknown","running","stale","disabled"]);
const status=(record,now,maxAge)=>{
  const at=Date.parse(record?.checkedAt);
  if(!STATES.has(record?.status)||!Number.isFinite(at)||at>now+60000)return "unknown";
  return now-at>maxAge?"stale":record.status;
};
const count=x=>Number.isSafeInteger(x)&&x>=0?x:null;
export function makeObservation(feed,heartbeat,now){
  const valid=heartbeat.status==="recent"&&feed?.schemaVersion===1;
  const rows=valid&&Array.isArray(feed.boards)?feed.boards:[];
  const boards=Object.fromEntries(IDS.map(id=>{
    const found=rows.filter(x=>x?.id===id);
    return [id,found.length===1?status(found[0],now,30*HOUR):"unknown"];
  }));
  const scopeMatches=valid&&rows.length===IDS.length&&IDS.every(id=>rows.filter(x=>x?.id===id).length===1);
  const current=valid?count(feed.matching?.currentCount):null;
  const assessable=valid?count(feed.matching?.assessableCount):null;
  return {at:new Date(now).toISOString(),heartbeat:heartbeat.status,
    boards,scopeMatches,runner:valid?status(feed.runner,now,HOUR):"unknown",
    collection:valid?status(feed.collection,now,30*HOUR):"unknown",
    matching:valid?status(feed.matching,now,HOUR):"unknown",
    matchingCurrent:current!==null&&assessable!==null&&current<=assessable?current:null,
    matchingAssessable:current!==null&&assessable!==null&&current<=assessable?assessable:null};
}

function normalize(sample){
  const at=Date.parse(sample?.at);
  if(!Number.isFinite(at)||!["recent","stale","unknown"].includes(sample?.heartbeat))throw Error("Invalid observation");
  const boards=Object.fromEntries(IDS.map(id=>[id,STATES.has(sample.boards?.[id])?sample.boards[id]:"unknown"]));
  const current=count(sample.matchingCurrent), assessable=count(sample.matchingAssessable);
  return {at:new Date(at).toISOString(),heartbeat:sample.heartbeat,boards,
    scopeMatches:sample.scopeMatches===true,
    runner:STATES.has(sample.runner)?sample.runner:"unknown",
    collection:STATES.has(sample.collection)?sample.collection:"unknown",
    matching:STATES.has(sample.matching)?sample.matching:"unknown",
    matchingCurrent:current!==null&&assessable!==null&&current<=assessable?current:null,
    matchingAssessable:current!==null&&assessable!==null&&current<=assessable?assessable:null};
}

function healthy(sample){
  return sample.heartbeat==="recent"&&sample.scopeMatches===true&&sample.runner==="healthy"
    &&sample.collection==="healthy"&&sample.matching==="healthy"
    &&IDS.every(id=>sample.boards[id]==="healthy")
    &&sample.matchingAssessable>0&&sample.matchingCurrent/sample.matchingAssessable>=.99;
}

export function record(previous,rawSample,event){
  const sample=normalize(rawSample),now=Date.parse(sample.at);
  if(previous&&previous.schemaVersion!==1)throw Error("Unsupported observation ledger schema");
  const samples=new Map();
  for(const entry of previous?.samples||[]){
    const s=normalize(entry),at=Date.parse(s.at);
    if(at<=now&&at>now-16*DAY){
      const slot=Math.floor(at/HOUR);
      // Preserve the least healthy observation in a repeated slot.
      if(!samples.has(slot)||!healthy(s))samples.set(slot,s);
    }
  }
  if(event==="schedule"){
    const slot=Math.floor(now/HOUR);
    if(!samples.has(slot)||!healthy(sample))samples.set(slot,sample);
  }
  const history=[...samples.values()].sort((a,b)=>a.at.localeCompare(b.at));
  const today=Math.floor(now/DAY)*DAY;
  const days=[];
  for(let n=DAYS;n>=1;n--){
    const start=today-n*DAY;
    const rows=history.filter(x=>Date.parse(x.at)>=start&&Date.parse(x.at)<start+DAY);
    const bad=rows.filter(x=>!healthy(x)).length;
    days.push({date:new Date(start).toISOString().slice(0,10),observedHours:rows.length,unhealthyHours:bad,
      meetsObservedHealthGate:rows.length>=MIN_HOURS&&bad===0});
  }
  const pass=days.every(x=>x.meetsObservedHealthGate);
  return {schemaVersion:1,generatedAt:sample.at,samples:history,
    operationalObservation:{status:pass?"pass":"incomplete_or_unhealthy",completeDays:days.filter(x=>x.meetsObservedHealthGate).length,
      requiredDays:DAYS,minimumScheduledHoursPerDay:MIN_HOURS,days},
    acceptance:{status:"not_certified",unmeasured:["independent discovery recall","processing latency and complete private descriptions","independent geographic precision and recall","cross-provider duplicate rate","transient failure recovery rate","manual workflow restarts","private publication and recurring cost audit"],
      note:"Scheduled public health observations are not continuous uptime or full autonomy certification."}};
}

async function main(){
  const [priorPath,samplePath,outputPath,event]=process.argv.slice(2);
  if(!priorPath||!samplePath||!outputPath||!event)throw Error("Provide prior, sample, output and workflow event");
  let previous=null;
  try{previous=JSON.parse(await readFile(priorPath,"utf8"))}catch(e){if(e.code!=="ENOENT")throw e}
  const result=record(previous,JSON.parse(await readFile(samplePath,"utf8")),event);
  await writeFile(outputPath,JSON.stringify(result)+"\n");
  console.log(JSON.stringify({operationalObservation:result.operationalObservation,acceptance:result.acceptance}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
