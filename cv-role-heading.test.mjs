import test from "node:test";
import assert from "node:assert/strict";
import { extractCandidateProfile, validateCandidateProfile } from "./candidate-intelligence.mjs";

test("separate dated role headings preserve titles, employers and duties", () => {
  const profile = extractCandidateProfile({ cvText:
    "Experience\nFinancial Analyst at Example Bank\n2019 – 2022\n- Prepared forecasts and budgets.\n" +
    "Product Designer | Studio A\n2021 – 2024\n- Led usability testing.\n" +
    "Senior Product Manager | Studio B\n2018 – 2021\n- Owned quarterly planning.\nSkills\nExcel, SQL"
  });
  assert.deepEqual(profile.experience.map(r => [r.title, r.employer, r.start_year, r.end_year]),
    [["Financial Analyst", "Example Bank", 2019, 2022], ["Product Designer", "Studio A", 2021, 2024],
     ["Senior Product Manager", "Studio B", 2018, 2021]]);
  assert.deepEqual(profile.experience.map(r => r.responsibilities.map(c => c.statement)),
    [["Prepared forecasts and budgets."], ["Led usability testing."], ["Owned quarterly planning."]]);
  assert.equal(profile.experience[0].evidence[0].quote, "Financial Analyst at Example Bank");
  assert.deepEqual(validateCandidateProfile(profile), profile);
});

test("duty sentences do not become role headings", () => {
  const profile = extractCandidateProfile({ cvText:
    "Experience\nProduct Manager\n2020 – 2023\n- Led planning at Example Bank.\n- Managed a team."
  });
  assert.equal(profile.experience.length, 1);
  assert.equal(profile.experience[0].title, "Product Manager");
  assert.deepEqual(profile.experience[0].responsibilities.map(c => c.statement),
    ["Led planning at Example Bank.", "Managed a team."]);
});
