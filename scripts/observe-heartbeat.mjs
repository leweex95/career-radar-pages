/** Independent public observer. No private repository access or credentials. */
import {writeFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";
import {makeObservation} from "./autonomy-observation.mjs";
const HEALTH = "https://raw.githubusercontent.com/leweex95/career-radar-pages/health/health.json";
const MAX_AGE_MS = 60 * 60 * 1000;

export function assessHeartbeat(feed, now = Date.now()) {
  const reported = typeof feed?.generatedAt === "string" ? Date.parse(feed.generatedAt) : NaN;
  if (feed?.schemaVersion !== 1 || !Number.isFinite(reported) || reported > now + 60_000) {
    return {schemaVersion:1, observedAt:new Date(now).toISOString(),
      status:"unknown", lastReportAt:null, reason:"invalid_or_unavailable_feed"};
  }
  return {schemaVersion:1, observedAt:new Date(now).toISOString(),
    status: now - reported > MAX_AGE_MS ? "stale" : "recent",
    lastReportAt:new Date(reported).toISOString(),
    reason: now - reported > MAX_AGE_MS ? "report_older_than_60_minutes" : "recent_public_report"};
}

async function readFeed(now, fetcher) {
  try {
    const response = await fetcher(HEALTH + "?observer=" + Math.floor(now/60_000),
      {cache:"no-store", signal:AbortSignal.timeout(15_000)});
    if (!response.ok) return null;
    const raw = await response.text();
    return raw.length <= 200_000 ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function observe(now = Date.now(), fetcher = fetch) {
  return assessHeartbeat(await readFeed(now, fetcher), now);
}

async function main() {
  const now = Date.now();
  const feed = await readFeed(now, fetch);
  const result = assessHeartbeat(feed, now);
  const destination = process.argv[2];
  if (!destination) throw new Error("Provide output path");
  await writeFile(destination, JSON.stringify(result) + "\n");
  if (process.argv[3]) await writeFile(process.argv[3], JSON.stringify(makeObservation(feed,result,now)) + "\n");
  console.log(JSON.stringify(result));
  // Stale telemetry proves missing recent reports, not a confirmed runner outage.
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
