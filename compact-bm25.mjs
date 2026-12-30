export const tokenize=text=>String(text??"").normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu)?.filter(t=>t.length>=2)??[];
export const FEATURE_ENABLED=false;
const VERSION="cr-compact-bm25/2";
const stop=new Set("the and for with from that this were was are have has into their our your you about will work working role team teams".split(" "));
const enc=new TextEncoder(), dec=new TextDecoder();
function put(a,n) {
  if(!Number.isSafeInteger(n)||n<0||n>0xffffffff) throw Error("Integer overflow");
  while(n>=128){a.push((n&127)|128);n=Math.floor(n/128)} a.push(n);
}
function get(a,pos) {
  let n=0,m=1,b;
  do {if(pos.i>=a.length||m>2**28) throw Error("Invalid varint");
    b=a[pos.i++]; n+=(b&127)*m;m*=128;
  } while(b&128);
  return n;
}
// Catalog order must match the public catalog used at query time.
// Only postings, vocabulary and lengths are serialized. The app owns metadata.
export function buildCompact(jobs) {
  const postings=new Map(), lengths=[];
  for(let i=0;i<jobs.length;i++){
    const ts=tokenize((jobs[i].title??"")+" "+(jobs[i].descriptionText??""));
    lengths.push(ts.length);
    const counts=new Map();
    for(const t of ts) counts.set(t,(counts.get(t)??0)+1);
    for(const [t,f] of counts){
      let p=postings.get(t);
      if(!p){p={last:0,df:0,docs:[],flags:[],freq:[]};postings.set(t,p)}
      put(p.docs,i-p.last);
      if(p.df%8===0) p.flags.push(0);
      if(f!==1){p.flags[p.flags.length-1]|=1<<(p.df%8);put(p.freq,f)}
      p.last=i;p.df++;
    }
  }
  const terms=[], sizes=[], dfs=[], docSizes=[];
  let total=0;
  for(const [t,p] of postings){
    const size=p.docs.length+p.flags.length+p.freq.length;
    terms.push(t);sizes.push(size);dfs.push(p.df);docSizes.push(p.docs.length);total+=size;
  }
  const avg=lengths.reduce((a,b)=>a+b,0)/Math.max(1,lengths.length);
  const header=enc.encode(JSON.stringify({version:VERSION,k1:1.2,b:.75,n:jobs.length,avg,terms,sizes,dfs,docSizes}));
  const out=new Uint8Array(4+header.length+4*lengths.length+total), view=new DataView(out.buffer);
  view.setUint32(0,header.length,true);out.set(header,4);
  let at=4+header.length;
  for(const l of lengths){view.setUint32(at,l,true);at+=4}
  for(const p of postings.values()){
    for(const part of [p.docs,p.flags,p.freq]){out.set(part,at);at+=part.length}
  }
  return out;
}
export function loadCompact(bytes,catalog) {
  if(!(bytes instanceof Uint8Array)) bytes=new Uint8Array(bytes);
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const hlen=v.getUint32(0,true), h=JSON.parse(dec.decode(bytes.subarray(4,4+hlen)));
  if(h.version!==VERSION||h.k1!==1.2||h.b!==.75||h.n!==catalog.length) throw Error("Index/catalog mismatch");
  let at=4+hlen;
  const lengths=new Uint32Array(h.n);
  for(let i=0;i<h.n;i++){lengths[i]=v.getUint32(at,true);at+=4}
  const terms=new Map(), count=h.dfs.reduce((a,b)=>a+b,0);
  const ids=new Uint32Array(count), freqs=new Uint32Array(count);
  let cursor=0;
  for(let j=0;j<h.terms.length;j++){
    const df=h.dfs[j], end=at+h.sizes[j];
    if(end>bytes.length) throw Error("Truncated index");
    const docEnd=at+h.docSizes[j], flagEnd=docEnd+Math.ceil(df/8);
    if(flagEnd>end) throw Error("Invalid posting block");
    const p={docs:bytes.subarray(at,docEnd),flags:bytes.subarray(docEnd,flagEnd),freq:bytes.subarray(flagEnd,end),df};
    const start=cursor;
    visit(p,(d,f)=>{ids[cursor]=d;freqs[cursor]=f;cursor++});
    terms.set(h.terms[j],{start,end:cursor,idf:Math.log(1+(h.n-df+.5)/(df+.5))});
    at=end;
  }
  if(at!==bytes.length) throw Error("Invalid index length");
  return {terms,lengths,catalog,ids,freqs,avg:h.avg,k1:h.k1,b:h.b};
}
function contribution(ix,i,f,idf){
  return idf*f*(ix.k1+1)/(f+ix.k1*(1-ix.b+ix.b*ix.lengths[i]/(ix.avg||1)));
}
function visit(p,fn){
  const dp={i:0}, fp={i:0};let d=0;
  for(let k=0;k<p.df;k++){
    d+=get(p.docs,dp);
    const f=(p.flags[k>>3]&(1<<(k&7)))?get(p.freq,fp):1;
    fn(d,f);
  }
}
export function rankCompact(ix,profile,eligibility,limit=50,explain=true) {
  if(typeof eligibility!=="function") throw Error("Eligibility policy required");
  const query=[...new Set(tokenize([profile.targets,profile.text].filter(Boolean).join(" ")))];
  const n=ix.catalog.length, scores=new Float64Array(n);
  for(const t of query){
    const p=ix.terms.get(t);if(!p) continue;
    for(let k=p.start;k<p.end;k++){
      const i=ix.ids[k];scores[i]+=contribution(ix,i,ix.freqs[k],p.idf);
    }
  }
  if(limit<=0) return [];
  // The root is the worst retained result. Equal scores prefer lower catalog indices.
  const better=(a,b)=>scores[a]>scores[b]||(scores[a]===scores[b]&&a<b);
  const heap=[], decisions=new Map();
  for(let i=0;i<n;i++){
    if(heap.length>=limit&&!better(i,heap[0])) continue;
    const doc=ix.catalog[i];
    if(!["active","pending_absence"].includes(doc.status)) continue;
    const decision=eligibility(doc,profile);
    if(decision.excluded) continue;
    decisions.set(i,decision);
    if(heap.length<limit){
      let k=heap.length;heap.push(i);
      while(k>0){const p=(k-1)>>1;if(!better(heap[p],heap[k])) break;
        [heap[p],heap[k]]=[heap[k],heap[p]];k=p}
    }else{
      decisions.delete(heap[0]);heap[0]=i;let k=0;
      while(true){let c=k*2+1;if(c>=heap.length) break;
        if(c+1<heap.length&&better(heap[c],heap[c+1])) c++;
        if(!better(heap[k],heap[c])) break;
        [heap[k],heap[c]]=[heap[c],heap[k]];k=c}
    }
  }
  heap.sort((a,b)=>scores[b]-scores[a]||a-b);
  return heap.map(i=>{
    const doc=ix.catalog[i],reasons=[];
    for(const t of explain ? query : []){
      if(stop.has(t)||/^\d+$/.test(t)) continue;
      const p=ix.terms.get(t);if(!p) continue;
      let lo=p.start,hi=p.end-1;
      while(lo<=hi){const mid=(lo+hi)>>1,d=ix.ids[mid];
        if(d<i) lo=mid+1;else if(d>i) hi=mid-1;
        else {reasons.push({term:t,value:contribution(ix,i,ix.freqs[mid],p.idf)});break}
      }
    }
    return {id:doc.id,title:doc.title,score:scores[i],eligibility:decisions.get(i),
      matchedTerms:reasons.sort((a,b)=>b.value-a.value||a.term.localeCompare(b.term)).slice(0,5).map(x=>x.term)};
  });
}
export function candidateRank(ix,profile,existingRank,eligibility) {
  if(!FEATURE_ENABLED) return existingRank();
  return rankCompact(ix,profile,eligibility);
}
