import {expect, test} from 'bun:test';
import {recentTimeline} from '../src/lib/ui/activity-timeline.ts';
import type {Charge, DriveHistoryRow} from '../src/lib/types.ts';

const drive = {id:1, start:100, day:'1970-01-01', distance:3} as DriveHistoryRow;
const charge = {id:1, start:200, energy:5} as Charge;
const older = {...charge, id:2, start:50};

test('recent records interleave types and defer charges older than an incomplete drive page', () => {
  const rows = recentTimeline([drive], [older, charge], true);
  expect(rows.map(row => [row.kind, row.id])).toEqual([['charge',1], ['drive',1]]);
  expect(recentTimeline([drive], [older, charge], false).map(row => row.start)).toEqual([200,100,50]);
});

test('charges appear when there are no drives', () => {
  expect(recentTimeline([], [older, charge], false).map(row => row.id)).toEqual([1,2]);
});
