import test from 'node:test';
import assert from 'node:assert/strict';
import {filterJobs} from './app.mjs';
import {browserConstraintOutcomes} from './profile-browser.mjs';

test('B2B customer context does not imply B2B contract engagement', () => {
  const industry = {id:'industry', title:'Account Manager', companyId:'c', source:'example',
    boardId:'b', descriptionText:'Sell B2B software to enterprise customers.', salaryOriginal:null};
  const contractor = {...industry, id:'contractor', descriptionText:'Build internal tools.',
    contractType:'B2B'};
  const data = {schemaVersion:4, jobs:[industry,contractor], collectedJobs:[], companies:[], sources:[]};
  assert.deepEqual(filterJobs(data, {query:'B2B'}), [industry,contractor]);
  const status = job => browserConstraintOutcomes(job,
    {contract_preferences:['b2b']}).contract.status;
  assert.equal(status(industry), 'unknown');
  assert.equal(status(contractor), 'satisfied');
  assert.equal(status({...industry, employmentType:'Full-time'}), 'unsatisfied');
});
