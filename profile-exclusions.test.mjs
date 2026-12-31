import test from 'node:test';
import assert from 'node:assert/strict';
import {isDisplayableCandidateMatch as show} from './app.mjs';
test('profile results hide explicit failures and retain unknowns', () => {
  assert.equal(show({constraints:{country:{status:'unsatisfied'}}}),false);
  assert.equal(show({eligibility:'excluded'}),false);
  assert.equal(show({preference:{status:'excluded'}}),false);
  assert.equal(show({mandatoryAssessment:'unsatisfied'}),false);
  assert.equal(show({constraints:{country:{status:'unknown'}}}),true);
  assert.equal(show({constraints:{country:{status:'satisfied'}}}),true);
});
