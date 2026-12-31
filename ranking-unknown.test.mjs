import test from 'node:test';
import assert from 'node:assert/strict';
import {compareCandidateMatches as compare} from './app.mjs';

test('unassessed relevance precedes unknown counts while hard failures remain lower', () => {
  const strong = {id:'strong',retrievalScore:0.9,constraints:{country:{status:'unknown'}}};
  const weak = {id:'weak',retrievalScore:0.1,constraints:{country:{status:'satisfied'}}};
  const failed = {id:'failed',retrievalScore:1,constraints:{country:{status:'unsatisfied'}}};
  const mandatory = {id:'mandatory',retrievalScore:1,mandatoryAssessment:'unsatisfied'};
  assert.deepEqual([failed,weak,mandatory,strong].sort(compare),[strong,weak,failed,mandatory]);
  assert.equal(strong.constraints.country.status,'unknown');
});
