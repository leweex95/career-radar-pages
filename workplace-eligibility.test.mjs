import test from "node:test";
import assert from "node:assert/strict";
import { filterJobs, hiringCountryStatus, scopedEuStatus, validWorkplaceEligibility, eligibilityPresentation } from "./app.mjs";
import { browserConstraintOutcomes } from "./profile-browser.mjs";

const scopes = [
  { workplace: "remote", countries: ["CY", "BE"], regions: [], excludedCountries: [] },
  { workplace: "onsite", countries: ["PL"], regions: [], excludedCountries: [] },
];
const job = { id: "example", title: "Engineer", companyId: "c", source: "greenhouse", boardId: "b",
  status: "active", salaryOriginal: null, descriptionText: "Ohio based, London-founded startup. Remote in Cyprus and Belgium or in person in Poland.",
  workplace: "unknown", geographyDecision: "uncertain", workplaceEligibility: scopes };
const data = { schemaVersion: 4, jobs: [job], collectedJobs: [job], companies: [], sources: [] };

test("work arrangement and country stay bound to the same alternative", () => {
  assert.equal(validWorkplaceEligibility(scopes), true);
  assert.equal(hiringCountryStatus(job, "CY", "remote"), "listed");
  assert.equal(hiringCountryStatus(job, "BE", "remote"), "listed");
  assert.equal(hiringCountryStatus(job, "PL", "onsite"), "listed");
  assert.equal(hiringCountryStatus(job, "PL", "remote"), "unknown");
  assert.equal(hiringCountryStatus(job, "US"), "unknown");
  assert.equal(hiringCountryStatus(job, "GB"), "unknown");
  assert.equal(scopedEuStatus(job, "remote"), "match");
  assert.equal(eligibilityPresentation(job, "remote"), "EU match · verify Hungary");
  assert.equal(eligibilityPresentation(job, "hybrid"), "Uncertain · verify Hungary");
  assert.deepEqual(filterJobs(data, { workplace: "remote", hiringCountry: "PL", geography: "match" }), []);
  assert.deepEqual(filterJobs(data, { workplace: "onsite", hiringCountry: "PL", geography: "match" }), [job]);
  assert.deepEqual(filterJobs(data, { workplace: "remote", hiringCountry: "CY", geography: "match" }), [job]);
  assert.equal(browserConstraintOutcomes(job, { workplace_arrangements: ["remote"], remote_eligibility: ["Poland"] }).remote_eligibility.status, "unknown");
});

test("explicit exclusions override regional coverage and malformed scopes fail closed", () => {
  const regional = { workplaceEligibility: [{ workplace: "hybrid", countries: [], regions: ["EU"], excludedCountries: ["DE"] }] };
  assert.equal(hiringCountryStatus(regional, "DE", "hybrid"), "excluded");
  assert.equal(hiringCountryStatus(regional, "FR", "hybrid"), "regional");
  assert.equal(hiringCountryStatus(regional, "GB", "hybrid"), "unknown");
  assert.equal(validWorkplaceEligibility([{ ...scopes[0], countries: ["XX"] }]), false);
  assert.equal(validWorkplaceEligibility([{ ...scopes[0], countries: ["BE"], excludedCountries: ["BE"] }]), false);
  const flexible = { workplaceEligibility: [{ ...scopes[0], countries: [], regions: [] }] };
  assert.equal(validWorkplaceEligibility(flexible.workplaceEligibility), true);
  assert.equal(hiringCountryStatus(flexible, "DE", "remote"), "unknown");
  assert.equal(scopedEuStatus(flexible), "uncertain");
  const locationOnly = { workplaceEligibility: [{ workplace: "unknown", countries: ["FR"], regions: [], excludedCountries: [] }] };
  assert.equal(hiringCountryStatus(locationOnly, "FR"), "listed");
  assert.equal(hiringCountryStatus(locationOnly, "FR", "remote"), "unknown");
});

test("regional scope is distinguished from country listing and source conflicts", () => {
  const regional = { workplaceEligibility: [{ workplace: "remote", countries: [], regions: ["EU"], excludedCountries: [] }] };
  assert.equal(hiringCountryStatus(regional, "HU", "remote"), "regional");
  assert.equal(eligibilityPresentation(regional, "remote"), "EU match · verify Hungary");
  const uk = { ...regional, locationOriginal: "UK - Remote" };
  assert.equal(hiringCountryStatus(uk, "HU", "remote"), "conflict");
  assert.equal(eligibilityPresentation(uk, "remote"), "Conflicting location · verify Hungary");
  const markets = { ...regional, locationOriginal: "Bulgaria, France, Germany, Italy, Poland, Romania, Spain" };
  assert.equal(hiringCountryStatus(markets, "HU", "remote"), "conflict");
  assert.equal(hiringCountryStatus(markets, "DE", "remote"), "regional");
  const explicit = { ...regional, locationOriginal: "Hungary - Remote",
    workplaceEligibility: [{ workplace: "remote", countries: ["HU"], regions: [], excludedCountries: [] }] };
  assert.equal(hiringCountryStatus(explicit, "HU", "remote"), "listed");
  assert.equal(eligibilityPresentation(explicit, "remote"), "Hungary listed");
  const data = { schemaVersion: 4, jobs: [{ ...job, ...uk }], collectedJobs: [{ ...job, ...uk }], companies: [], sources: [] };
  assert.deepEqual(filterJobs(data, { workplace: "remote", hiringCountry: "HU" }), []);
  assert.equal(filterJobs(data, { workplace: "remote", hiringCountry: "HU", includeCountryUnknown: true }).length, 1);
  assert.equal(browserConstraintOutcomes(uk, { workplace_arrangements: ["remote"], remote_eligibility: ["Hungary"] }).remote_eligibility.status, "unknown");
});
