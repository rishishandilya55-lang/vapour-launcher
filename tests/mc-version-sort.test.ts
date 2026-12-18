import test from "node:test";
import assert from "node:assert/strict";
import {
  compareMcVersionsDesc,
  isValidMcVersionId,
  parseMcVersionParts,
} from "../src/utils/mc-version-sort.ts";

test("validates Minecraft version IDs strictly", () => {
  assert.equal(isValidMcVersionId("1.21.11"), true);
  assert.equal(isValidMcVersionId("1.21.4"), true);
  assert.equal(isValidMcVersionId("1.21"), true);
  assert.equal(isValidMcVersionId("../1.21.4"), false);
  assert.equal(isValidMcVersionId("vapour-1.21.4"), false);
  assert.equal(isValidMcVersionId(""), false);
});

test("sorts Minecraft versions semantically descending, never alphabetically", () => {
  const input = ["1.21", "1.21.11", "1.21.1", "1.20.6", "1.21.4"];
  const sorted = [...input].sort(compareMcVersionsDesc);
  assert.deepEqual(sorted, ["1.21.11", "1.21.4", "1.21.1", "1.21", "1.20.6"]);
  assert.deepEqual(parseMcVersionParts("1.21.11"), [1, 21, 11]);
});
