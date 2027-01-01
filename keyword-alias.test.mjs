import test from 'node:test';
import assert from 'node:assert/strict';
import {filterJobs} from './app.mjs';

test('explicit LLM queries match the spelled-out skill and retain exact search', () => {
  const base = {title:'Engineer',companyId:'c',source:'example',boardId:'b',salaryOriginal:null};
  const jobs = [
    {...base,id:'a',descriptionText:'Build large language models.'},
    {...base,id:'b',descriptionText:'Deploy LLMs.'},
    {...base,id:'c',descriptionText:'Work on language translation.'},
    {...base,id:'d',descriptionText:'Maintain LLMware.'}
  ];
  const data = {schemaVersion:4,jobs,collectedJobs:[],companies:[],sources:[]};
  assert.deepEqual(filterJobs(data,{query:'LLM'}),[jobs[0],jobs[1]]);
  assert.deepEqual(filterJobs(data,{query:'large language model'}),[jobs[0],jobs[1]]);
  assert.deepEqual(filterJobs(data,{query:'language translation'}),[jobs[2]]);
  assert.deepEqual(filterJobs(data,{query:'LLM security'}),[]);
});

test('B2B aliases work in both directions and respect boundaries', () => {
  const base = {title:'Engineer',companyId:'c',source:'example',boardId:'b',salaryOriginal:null};
  const jobs = [
    {...base,id:'a',descriptionText:'Sell business-to-business software.'},
    {...base,id:'b',descriptionText:'Build B2B services.'},
    {...base,id:'c',descriptionText:'Maintain B2Builder tools.'}
  ];
  const data = {schemaVersion:4,jobs,collectedJobs:[],companies:[],sources:[]};
  for (const query of ['B2B','business-to-business']) {
    assert.deepEqual(filterJobs(data,{query}),jobs.slice(0,2));
    assert.deepEqual(filterJobs(data,{keywords:query}),jobs.slice(0,2));
  }
});
