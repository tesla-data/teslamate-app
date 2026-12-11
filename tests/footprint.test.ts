import {expect,test} from 'bun:test';
import {footprintOverlaps} from '../src/lib/footprint.ts';

test('footprint month selection keeps inclusive data endpoints and excludes months outside the range', () => {
  expect(footprintOverlaps({time:10,endTime:20},20,30)).toBe(true);
  expect(footprintOverlaps({time:10,endTime:20},0,10)).toBe(false);
  expect(footprintOverlaps({time:10,endTime:20},21,30)).toBe(false);
  expect(footprintOverlaps({time:null,endTime:null},0,30)).toBe(false);
  expect(footprintOverlaps({time:0,endTime:0},0,10)).toBe(true);
});
