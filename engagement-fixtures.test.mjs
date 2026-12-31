import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {engagementTypes} from './app.mjs';

const fixtures = JSON.parse(readFileSync(new URL('./engagement-fixtures.json', import.meta.url)));
test('shared explicit engagement fixtures', () => {
  for (const {job, types} of fixtures) assert.deepEqual(engagementTypes(job), types);
});
