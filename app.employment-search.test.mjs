import test from 'node:test';
import assert from 'node:assert/strict';
import { filterJobs } from './app.mjs';

test('all-fields search includes structured employment and contract types', () => {
  const job = {id:'test', title:'Engineer', companyId:'company', source:'greenhouse',
    boardId:'board', descriptionText:'Build systems.', salaryOriginal:null,
    employmentType:'Full-Time', contractType:'Permanent', status:'active'};
  const data = {schemaVersion:4, jobs:[job], collectedJobs:[], companies:[], sources:[]};
  assert.deepEqual(filterJobs(data, {query:'full-time'}), [job]);
  assert.deepEqual(filterJobs(data, {query:'permanent'}), [job]);
  assert.deepEqual(filterJobs(data, {query:'part-time'}), []);
});
