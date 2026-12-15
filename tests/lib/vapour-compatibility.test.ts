import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isUnifiedVersionVapourSupported,
  isVapourSupportedTarget,
} from "../../src/utils/vapour-compatibility.ts";

test("only 1.21.4 + fabric (case-insensitive) is supported by Vapour Client", () => {
  assert.equal(isVapourSupportedTarget("1.21.4", "fabric"), true);
  assert.equal(isVapourSupportedTarget("1.21.4", "Fabric"), true);
  assert.equal(isVapourSupportedTarget("1.21.4", "forge"), false);
  assert.equal(isVapourSupportedTarget("1.21.4", "neoforge"), false);
  assert.equal(isVapourSupportedTarget("1.21.1", "fabric"), false);
  assert.equal(isVapourSupportedTarget(null, "fabric"), false);
  assert.equal(isVapourSupportedTarget("1.21.4", null), false);
});

test("modpack version compatibility checks both game_versions and loaders", () => {
  assert.equal(
    isUnifiedVersionVapourSupported({
      game_versions: ["1.21.3", "1.21.4"],
      loaders: ["fabric", "quilt"],
    }),
    true,
  );
  assert.equal(
    isUnifiedVersionVapourSupported({
      game_versions: ["1.21.4"],
      loaders: ["neoforge"],
    }),
    false,
  );
  assert.equal(
    isUnifiedVersionVapourSupported({
      game_versions: ["1.20.1"],
      loaders: ["fabric"],
    }),
    false,
  );
  assert.equal(isUnifiedVersionVapourSupported(null), false);
});
