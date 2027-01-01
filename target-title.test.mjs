import test from "node:test";
import assert from "node:assert/strict";
import { targetTitleStatus } from "./profile-browser.mjs";

test("literal target titles use boundaries and only explicit targets", () => {
  for (const [title, targets, expected] of [
    ["Senior Product Manager", "Product Manager", "matched"],
    ["Product Management Lead", "Product Manager", "unmatched"],
    ["C++ Engineer", "C++ Engineer", "matched"],
    ["Développeur senior", "Développeur", "matched"],
    ["Sales Engineer", "Designer; Finance Analyst", "unmatched"],
    ["", "Designer", "unknown"], ["Designer", "", "unknown"],
    ["Product   Manager", "Product Manager", "matched"],
  ]) assert.equal(targetTitleStatus(title, targets), expected);
});
