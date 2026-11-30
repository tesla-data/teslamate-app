import { expect, test } from 'bun:test';
import { stateSegments } from '../src/lib/state-history.ts';

test('state timeline clips to its window, overlays activities, resumes the base state and keeps gaps', () => {
  expect(stateSegments({from: 10, to: 100, intervals: [
    {state:'online', start:0, end:70},
    {state:'driving', start:20, end:30},
    {state:'charging', start:35, end:50},
    {state:'updating', start:40, end:45},
    {state:'asleep', start:80, end:110}
  ]})).toEqual([
    {state:'online', start:10, end:20},
    {state:'driving', start:20, end:30},
    {state:'online', start:30, end:35},
    {state:'charging', start:35, end:40},
    {state:'updating', start:40, end:45},
    {state:'charging', start:45, end:50},
    {state:'online', start:50, end:70},
    {state:'', start:70, end:80},
    {state:'asleep', start:80, end:100}
  ]);
});
