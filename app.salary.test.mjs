import test from "node:test";
import assert from "node:assert/strict";
import { convertedSalaryRange, formatConvertedSalary, filterSalaryRange } from "./app.mjs";

const hourly = { salaryOriginal: "€27 – €36 / hour", salaryMin: 27, salaryMax: 36, salaryCurrency: "EUR", salaryPeriod: "hour" };
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);

test("hourly source rates become monthly full-time estimates", () => {
  const range = convertedSalaryRange(hourly);
  close(range.min, 4680);
  close(range.max, 6240);
  assert.equal(range.period, "month");
  assert.equal(range.estimated, true);
  assert.match(formatConvertedSalary(hourly), /month \(est\.\)/);
  assert.equal(hourly.salaryPeriod, "hour");
});

test("daily, weekly and annual rates convert consistently", () => {
  for (const [period, value] of [["day", 240], ["week", 1200], ["year", 62400], ["month", 5200]]) {
    const range = convertedSalaryRange({ salaryMin: value, salaryCurrency: "EUR", salaryPeriod: period });
    close(range.min, 5200);
    assert.equal(range.estimated, ["day", "week"].includes(period));
  }
});

test("filters compare amounts in the selected period", () => {
  assert.deepEqual(filterSalaryRange([hourly], { salaryPeriod: "month", salaryMinimum: 6000 }), [hourly]);
  assert.deepEqual(filterSalaryRange([hourly], { salaryPeriod: "year", salaryMinimum: 130000 }), []);
  assert.equal(convertedSalaryRange(hourly, "EUR", {}, "year").min, 56160);
});

test("currency conversion, open bounds and missing data remain safe", () => {
  const range = convertedSalaryRange({ salaryMax: 100, salaryCurrency: "USD", salaryPeriod: "day" }, "EUR", { EUR: 1, USD: 1.25 });
  assert.equal(range.min, null);
  close(range.max, 100 * 260 / 12 / 1.25);
  assert.equal(convertedSalaryRange(hourly, "USD", {}), null);
  assert.equal(convertedSalaryRange({ salaryMin: 10, salaryCurrency: "EUR" }), null);
});
