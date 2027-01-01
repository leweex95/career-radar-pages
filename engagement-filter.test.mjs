import test from 'node:test';
import assert from 'node:assert/strict';
import {filterJobs} from './app.mjs';

test('engagement filters use explicit employment and contract fields only', () => {
  const base = {title:'Engineer',companyId:'c',source:'example',boardId:'b',
    descriptionText:'B2B software',salaryOriginal:null};
  const jobs = [
    {...base,id:'a',employmentType:'Full-Time',contractType:'B2B'},
    {...base,id:'b',employmentType:'Part Time'},
    {...base,id:'c',salaryBasis:'b2b'},
    {...base,id:'d',contractType:'Unrecognized label'}
  ];
  const data = {schemaVersion:4,jobs,collectedJobs:[],companies:[],sources:[]};
  assert.deepEqual(filterJobs(data,{engagement:'b2b'}),[jobs[0]]);
  assert.deepEqual(filterJobs(data,{engagement:'full-time'}),[jobs[0]]);
  assert.deepEqual(filterJobs(data,{engagement:'part-time'}),[jobs[1]]);
  assert.deepEqual(filterJobs(data,{engagement:'unknown'}),[jobs[1],jobs[2],jobs[3]]);
  assert.deepEqual(filterJobs(data,{engagement:'contract'}),[]);
});

test('explicit freelance combinations match contract without inferring B2B', () => {
  const base = {title:'Engineer',companyId:'c',source:'example',boardId:'b',descriptionText:'',salaryOriginal:null};
  const jobs = ['Freelance-Remote','Freelance Contract','Remote','B2B customer context'].map((employmentType,id) => ({...base,id:String(id),employmentType}));
  const data = {schemaVersion:4,jobs,collectedJobs:[],companies:[],sources:[]};
  assert.deepEqual(filterJobs(data,{engagement:'contract'}),jobs.slice(0,2));
  assert.deepEqual(filterJobs(data,{engagement:'b2b'}),[]);
});
