import { test } from "node:test";
import assert from "node:assert/strict";
import { isWinterSeason } from "../../src/utils/winter-season.ts";

test("winter season is active from December 1 through January 31", () => {
  assert.equal(isWinterSeason(new Date(2026, 11, 1, 0, 0, 0)), true);
  assert.equal(isWinterSeason(new Date(2026, 11, 14, 19, 0, 0)), true);
  assert.equal(isWinterSeason(new Date(2026, 11, 31, 23, 59, 59)), true);
  assert.equal(isWinterSeason(new Date(2027, 0, 1, 0, 0, 0)), true);
  assert.equal(isWinterSeason(new Date(2027, 0, 31, 23, 59, 59)), true);
});

test("winter season ends automatically on February 1", () => {
  assert.equal(isWinterSeason(new Date(2027, 1, 1, 0, 0, 0)), false);
  assert.equal(isWinterSeason(new Date(2026, 10, 30, 23, 59, 59)), false);
  assert.equal(isWinterSeason(new Date(2026, 6, 15, 12, 0, 0)), false);
});
