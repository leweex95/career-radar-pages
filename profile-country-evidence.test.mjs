import test from 'node:test';
import assert from 'node:assert/strict';
import {browserConstraintOutcomes} from './profile-browser.mjs';

test('profile eligibility uses explicit published hiring countries only', () => {
  const job = {source:'euro_remote', geographyReason:'source_hiring_countries',
    geographyEvidence:'HU, DE', locationOriginal:'Remote'};
  const check = (row, country) => browserConstraintOutcomes(row,
    {remote_eligibility:[country]}).remote_eligibility.status;
  assert.equal(check(job, 'Hungary'), 'satisfied');
  assert.equal(check(job, 'Germany'), 'satisfied');
  assert.equal(check(job, 'France'), 'unsatisfied');
  assert.equal(check({...job, source:'greenhouse'}, 'Hungary'), 'unknown');
  assert.equal(check({...job, geographyReason:'location'}, 'Hungary'), 'unknown');
});
