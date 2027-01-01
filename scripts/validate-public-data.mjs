import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { validWorkplaceEligibility } from "../app.mjs";

const TOP_KEYS = ["collectedJobs", "companies", "generatedAt", "jobs", "lastSuccessfulPublicationAt", "schemaVersion", "sources"];
const V3_JOB_KEYS = ["applyUrl", "boardId", "closureReason", "companyId", "descriptionText", "geographyDecision", "geographyEvidence", "geographyReason", "id", "jobUrl", "locationOriginal", "roleFamily", "roleFit", "roleFitEvidence", "roleFitReason", "salaryOriginal", "source", "sourceIsRemote", "sourceWorkplaceType", "status", "title", "workplace", "workplaceEvidence"];
const V4_EXTRA_KEYS = ["sourceJobId", "canonicalUrl", "employmentType", "contractType", "salaryMin", "salaryMax", "salaryCurrency", "salaryPeriod", "salaryBasis", "annualEurMin", "annualEurMax", "salaryDisclosureStatus", "firstSeenAt", "lastSeenAt", "publishedAt", "contentHash", "postingSchemaVersion", "sourceProvenance"];
const PUBLIC_SOURCES = new Set(["greenhouse", "lever", "ashby", "personio", "remote_rocketship", "nofluffjobs", "wellfound", "jobicy", "remoteok", "arbeitnow", "euro_remote", "stapply", "cloudjobs"]);
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const exactKeys = (value, expected) => isRecord(value)
  && JSON.stringify(Object.keys(value).sort()) === JSON.stringify([...expected].sort());
const nonempty = (value) => typeof value === "string" && Boolean(value.trim());
const safeHttps = (value) => {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && Boolean(url.hostname) && !url.username && !url.password;
  } catch { return false; }
};
const validJobicyUrl = (value) => typeof value === "string" && /^https:\/\/jobicy\.com\/jobs\/[A-Za-z0-9_-]+\/?$/.test(value);
const validJobicyBoard = (source, board) => source !== "jobicy" || board === "licensed-remote-jobs";
const validFeedBoard = (source, board) => validJobicyBoard(source, board)
  && (source !== "remoteok" || board === "licensed-public-api")
  && (source !== "arbeitnow" || board === "public-job-board-api")
  && (source !== "euro_remote" || board === "licensed-public-api")
  && (source !== "cloudjobs" || board === "cc-by-live-dataset")
  && (source !== "stapply" || /^cc0-metadata(?:-[a-z0-9_]{1,60})?$/.test(board));
const validFeedUrl = (source, value) => {
  if (source === "stapply") {
    if (!safeHttps(value)) return false;
    const url = new URL(value);
    return url.hostname.includes(".") && /^[a-z0-9.-]+$/.test(url.hostname)
      && !/(^|\.)\d+(\.\d+)*$/.test(url.hostname)
      && !/\.(local|localhost|internal)$/.test(url.hostname)
      && (!url.port || url.port === "443") && !url.hash
      && ![...url.searchParams.keys()].some((key) => /token|secret|password|signature|api.?key|credential|auth/i.test(key));
  }
  if (source === "jobicy") return validJobicyUrl(value);
  if (source === "remoteok") return typeof value === "string" && /^https:\/\/remoteok\.com\/remote-jobs\/[a-z0-9][a-z0-9-]*-[1-9][0-9]*$/.test(value);
  if (source === "euro_remote") return typeof value === "string" && value.length <= 500 && /^https:\/\/euroremotetalent\.com\/remote-jobs\/remote-[a-z0-9][a-z0-9-]*$/.test(value);
  if (source === "arbeitnow") return typeof value === "string" && /^https:\/\/www\.arbeitnow\.(?:com|fr|ch|co\.uk)\/jobs\/companies\/[a-z0-9-]+\/[a-z0-9][a-z0-9-]*-[0-9]+$/.test(value);
  if (source === "cloudjobs") return typeof value === "string" && /^https:\/\/cloudjobs\.io\/job\/[a-z0-9][a-z0-9-]*--[A-Za-z0-9][A-Za-z0-9_-]{0,150}$/.test(value);
  return true;
};
const validFeedId = (source, url, id) => source === "remoteok" ? url?.endsWith("-" + id)
  : source === "cloudjobs" ? url?.endsWith("--" + id)
  : source === "arbeitnow" || source === "euro_remote" ? url?.endsWith("/" + id) : true;
const validTimestamp = (value, optional = false) => optional && value === null
  || typeof value === "string" && Number.isFinite(Date.parse(value)) && /(?:Z|[+-]\d\d:\d\d)$/i.test(value);
const optionalText = (value) => value === null || typeof value === "string";
const validJobKeys = (version) => version === 4 ? [...V3_JOB_KEYS, ...V4_EXTRA_KEYS] : V3_JOB_KEYS;

function validateJob(job, version, companyIds, seenIds) {
  const keys = validJobKeys(version);
  if (version === 4 && isRecord(job) && Object.hasOwn(job, "directSourceVerification")) keys.push("directSourceVerification");
  if (version === 4 && isRecord(job) && Object.hasOwn(job, "verifiedFullDescription")) keys.push("verifiedFullDescription");
  if (version === 4 && isRecord(job) && Object.hasOwn(job, "workplaceEligibility")) keys.push("workplaceEligibility");
  if (isRecord(job) && Object.hasOwn(job, "workplaceEligibility")
      && (version !== 4 || !nonempty(job.descriptionText) || !validWorkplaceEligibility(job.workplaceEligibility)
        || ["euro_remote", "arbeitnow", "cloudjobs"].includes(job.source))) {
    throw new Error("Public posting has invalid workplace eligibility.");
  }
  if (isRecord(job) && Object.hasOwn(job, "verifiedFullDescription") &&
      (version !== 4 || job.verifiedFullDescription !== true || !nonempty(job.descriptionText)
       || ["euro_remote", "arbeitnow", "cloudjobs"].includes(job.source))) {
    throw new Error("Public posting has invalid verified full description.");
  }
  if (!exactKeys(job, keys) || !nonempty(job.id) || seenIds.has(job.id)
    || !nonempty(job.companyId) || !companyIds.has(job.companyId)
    || !PUBLIC_SOURCES.has(job.source) || !nonempty(job.boardId) || !nonempty(job.title)
    || typeof job.descriptionText !== "string" || (version === 3 && !job.descriptionText.trim())
    || !safeHttps(job.applyUrl) || (job.jobUrl !== null && !safeHttps(job.jobUrl))
    || !["remote", "hybrid", "onsite", "unknown"].includes(job.workplace)
    || !["match", "excluded", "uncertain"].includes(job.geographyDecision)
    || !["active", "pending_absence", "closed"].includes(job.status)
    || !["strong", "adjacent", "not_relevant", "not_screened"].includes(job.roleFit)
    || !["ai_product_management", "product_leadership", "product_adjacent", "other"].includes(job.roleFamily)
    || !Array.isArray(job.roleFitEvidence)
    || job.roleFitEvidence.some((quote) => typeof quote !== "string" || !quote.trim() || quote.length > 300
      || !`${job.title}\n${job.descriptionText}`.toLocaleLowerCase().includes(quote.toLocaleLowerCase()))
    || (["strong", "adjacent"].includes(job.roleFit) && !job.roleFitEvidence.length)) {
    throw new Error("Public posting is malformed or has ungrounded fit evidence.");
  }
  if ((["remoteok", "euro_remote", "stapply", "cloudjobs"].includes(job.source) && version !== 4)
    || !validFeedBoard(job.source, job.boardId)
    || (["jobicy", "remoteok", "arbeitnow", "euro_remote", "stapply", "cloudjobs"].includes(job.source) &&
      (!validFeedUrl(job.source, job.jobUrl) || job.applyUrl !== job.jobUrl || (version === 4 && job.canonicalUrl !== job.jobUrl)))
    || (job.source === "euro_remote" && job.descriptionText.length > 240)
    || (["arbeitnow", "cloudjobs"].includes(job.source) && job.descriptionText)
    || (["arbeitnow", "stapply", "cloudjobs"].includes(job.source) && (job.roleFitReason || job.roleFitEvidence.length))
    || (job.source === "stapply" && !/^[a-f0-9]{64}$/.test(job.sourceJobId))) {
    throw new Error("Public feed posting has invalid board, canonical URL or description.");
  }

  for (const field of ["salaryOriginal", "locationOriginal", "geographyEvidence", "geographyReason", "workplaceEvidence", "closureReason", "sourceWorkplaceType", "roleFitReason"]) {
    if (!optionalText(job[field])) throw new Error(`Public posting field ${field} must be text or null.`);
  }
  if (job.sourceIsRemote !== null && typeof job.sourceIsRemote !== "boolean") throw new Error("sourceIsRemote must be boolean or null.");

  if (version === 4) {
    if (Object.hasOwn(job, "directSourceVerification")) {
      const evidence = job.directSourceVerification;
      if (!exactKeys(evidence, ["source", "boardId", "sourceJobId", "status", "lastCheckedAt", "lastConfirmedOpenAt"])
        || !(["greenhouse", "lever", "ashby", "smartrecruiters"].includes(evidence.source)
          || (job.source === "personio" && evidence.source === "personio"))
        || !nonempty(evidence.boardId) || !nonempty(evidence.sourceJobId)
        || (!["stapply", "cloudjobs", "jobicy"].includes(job.source)
          && ["source", "boardId", "sourceJobId"].some((key) => evidence[key] !== job[key]))
        || !["open", "closed", "absent", "inaccessible", "inconclusive"].includes(evidence.status)
        || !validTimestamp(evidence.lastCheckedAt) || !validTimestamp(evidence.lastConfirmedOpenAt, true)) {
        throw new Error("Public posting has invalid direct source verification.");
      }
    }
    if (!nonempty(job.sourceJobId) || !validFeedId(job.source, job.jobUrl, job.sourceJobId) || !safeHttps(job.canonicalUrl)
      || !["gross", "net", "unknown"].includes(job.salaryBasis)
      || !["not_disclosed", "disclosed_unparsed", "disclosed"].includes(job.salaryDisclosureStatus)
      || !/^[a-f0-9]{64}$/.test(job.contentHash)
      || !Number.isInteger(job.postingSchemaVersion) || job.postingSchemaVersion < 1
      || !Array.isArray(job.sourceProvenance) || !job.sourceProvenance.length) {
      throw new Error("Public posting has invalid schema v4 source or compensation metadata.");
    }
    for (const field of ["employmentType", "contractType", "salaryCurrency", "salaryPeriod"]) {
      if (!optionalText(job[field])) throw new Error(`Public posting field ${field} must be text or null.`);
    }
    for (const field of ["salaryMin", "salaryMax", "annualEurMin", "annualEurMax"]) {
      if (job[field] !== null && (typeof job[field] !== "number" || !Number.isFinite(job[field]) || job[field] < 0)) {
        throw new Error(`Public posting field ${field} must be a finite non-negative number or null.`);
      }
    }
    for (const field of ["firstSeenAt", "lastSeenAt", "publishedAt"]) {
      if (!validTimestamp(job[field], true)) throw new Error(`Public posting field ${field} has an invalid timestamp.`);
    }
    for (const origin of job.sourceProvenance) {
      if (!exactKeys(origin, ["source", "boardId", "sourceJobId", "canonicalUrl"])
        || !PUBLIC_SOURCES.has(origin.source) || !nonempty(origin.boardId) || !nonempty(origin.sourceJobId)
        || !safeHttps(origin.canonicalUrl) || !validFeedBoard(origin.source, origin.boardId)
        || !validFeedUrl(origin.source, origin.canonicalUrl) || !validFeedId(origin.source, origin.canonicalUrl, origin.sourceJobId)) throw new Error("Public posting contains invalid source provenance.");
    }
  }
  seenIds.add(job.id);
}

export function validatePublicDocument(data) {
  const version = data?.schemaVersion;
  if (!exactKeys(data, TOP_KEYS) || ![3, 4].includes(version)
    || !validTimestamp(data.generatedAt) || !validTimestamp(data.lastSuccessfulPublicationAt, true)
    || !Array.isArray(data.sources) || !Array.isArray(data.companies)
    || !Array.isArray(data.jobs) || !Array.isArray(data.collectedJobs)) {
    throw new Error("Public JSON candidate failed schema v3/v4 validation.");
  }
  for (const source of data.sources) {
    if (!exactKeys(source, ["ats", "boardId", "lastSuccessfulAt", "latestAttemptAt", "complete", "jobCount"])
      || !PUBLIC_SOURCES.has(source.ats) || !validFeedBoard(source.ats, source.boardId) || !nonempty(source.boardId) || typeof source.complete !== "boolean"
      || (source.jobCount !== null && (!Number.isInteger(source.jobCount) || source.jobCount < 0))
      || !validTimestamp(source.lastSuccessfulAt, true) || !validTimestamp(source.latestAttemptAt, true)) {
      throw new Error("Public source metadata is invalid.");
    }
  }
  const companyIds = new Set();
  for (const company of data.companies) {
    if (!isRecord(company) || !nonempty(company.id) || companyIds.has(company.id) || !nonempty(company.name)) {
      throw new Error("Public company identity is invalid or duplicated.");
    }
    companyIds.add(company.id);
  }
  const seenIds = new Set();
  for (const job of data.collectedJobs) validateJob(job, version, companyIds, seenIds);
  const collectedIds = seenIds;
  const shortlistIds = new Set();
  for (const job of data.jobs) {
    validateJob(job, version, companyIds, shortlistIds);
    if (!collectedIds.has(job.id) || !["strong", "adjacent"].includes(job.roleFit)) {
      throw new Error("Shortlist must be a subset of evidence-screened collected postings.");
    }
  }
  return data;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [input, output] = process.argv.slice(2);
  if (!input || !output) throw new Error("Usage: node scripts/validate-public-data.mjs input.json output.json");
  const data = validatePublicDocument(JSON.parse(readFileSync(input, "utf8")));
  data.lastSuccessfulPublicationAt = new Date().toISOString();
  writeFileSync(output, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  process.stdout.write(`Validated public schema v${data.schemaVersion} candidate (${data.jobs.length} shortlist, ${data.collectedJobs.length} collected).\n`);
}
