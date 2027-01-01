import test from 'node:test';
import assert from 'node:assert/strict';
import { browserConstraintOutcomes } from './profile-browser.mjs';

const status = job => browserConstraintOutcomes(job, {remote_eligibility: ['Germany']}).remote_eligibility.status;

test('explicit hiring country remains satisfied', () => {
  assert.equal(status({hiringCountries: ['DE']}), 'satisfied');
  assert.equal(status({hiringEligibility: ['Hiring in Germany']}), 'satisfied');
});

test('qualified hiring evidence cannot establish authorization', () => {
  for (const evidence of ['Not Germany', 'Europe except Germany', 'Germany only if approved', 'Germany subject to restrictions']) {
    assert.equal(status({hiringEligibility: [evidence]}), 'unknown', evidence);
  }
  assert.equal(status({hiringCountries: ['DE'], hiringEligibility: ['Germany excluded for this role']}), 'unknown');
});

test('location alone is not hiring authorization', () => {
  const result = browserConstraintOutcomes({locationOriginal: 'Germany'}, {
    locations: ['Germany'], remote_eligibility: ['Germany']
  });
  assert.equal(result.geography.status, 'satisfied');
  assert.equal(result.remote_eligibility.status, 'unknown');
  assert.equal(status({hiringCountries: ['US']}), 'unsatisfied');
});

test('disjoint country fixtures preserve explicit and qualified scope', () => {
  const fixtures = [
    [['France'], [], 'France', 'satisfied'],
    [['Netherlands'], [], 'Belgium', 'unsatisfied'],
    [[], ['Hiring in Spain'], 'Spain', 'satisfied'],
    [[], ['Italy is excluded'], 'Italy', 'unknown'],
    [['Portugal'], ['Portugal subject to restrictions'], 'Portugal', 'unknown'],
    [[], ['Europe'], 'Sweden', 'unknown'],
    [[], [], 'Denmark', 'unknown'],
  ];
  for (const [hiringCountries, hiringEligibility, country, expected] of fixtures) {
    const outcome = browserConstraintOutcomes({hiringCountries, hiringEligibility}, {remote_eligibility: [country]});
    assert.equal(outcome.remote_eligibility.status, expected, country);
  }
});

test('location constraints preserve qualified uncertainty', () => {
  for (const [locationOriginal, expected] of [
    ['Germany', 'satisfied'], ['Not Germany', 'unknown'],
    ['Europe except Germany', 'unknown'], ['Germany subject to restrictions', 'unknown'],
    ['France', 'unsatisfied'], ['Europe', 'unknown'],
  ]) {
    const result = browserConstraintOutcomes({locationOriginal}, {locations: ['Germany']});
    assert.equal(result.geography.status, expected, locationOriginal);
  }
});

test('generic remote does not establish a country exclusion', () => {
  for (const [locationOriginal, expected] of [
    ['Remote', 'unknown'], ['Fully Remote', 'unknown'], ['Remote — France', 'unsatisfied'],
    ['Remote except Germany', 'unknown'],
  ]) {
    const result = browserConstraintOutcomes({locationOriginal}, {locations: ['Germany']});
    assert.equal(result.geography.status, expected, locationOriginal);
  }
  assert.equal(status({hiringCountries: ['US']}), 'unsatisfied');
  assert.equal(status({hiringEligibility: ['Remote except Germany']}), 'unknown');
});

test('advertised markets are evaluated independently for region preferences', () => {
  for (const [region, hiringCountries, expected] of [
    ['Europe', ['Germany', 'United States'], 'satisfied'],
    ['EU', ['United Kingdom', 'Germany'], 'satisfied'],
    ['EU', ['United Kingdom', 'United States'], 'unsatisfied'],
    ['EU', ['GB', 'DE'], 'satisfied'],
    ['Hungary', ['Europe excluding Hungary'], 'unknown'],
    ['Europe', [], 'unknown'],
  ]) {
    assert.equal(browserConstraintOutcomes({ hiringCountries }, { remote_eligibility: [region] })
      .remote_eligibility.status, expected, JSON.stringify([region, hiringCountries]));
  }
});
