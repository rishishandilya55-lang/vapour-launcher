import { test } from "node:test";
import assert from "node:assert/strict";
import {
  extractAvailableGameVersions,
  filterModpackVersions,
  pickPreferredModpackVersion,
} from "../../src/utils/modpack-version-selection.ts";
import type { UnifiedVersion } from "../../src/types/unified.ts";

const makeVersion = (
  id: string,
  version_number: string,
  date_published: string,
  game_versions: string[],
  loaders: string[],
  release_type: UnifiedVersion["release_type"] = "release",
): UnifiedVersion => ({
  id,
  project_id: "pack-1",
  source: "Modrinth" as UnifiedVersion["source"],
  name: `${version_number} build`,
  version_number,
  changelog: null,
  dependencies: [],
  game_versions,
  release_type,
  loaders,
  files: [
    {
      filename: `pack-${version_number}.mrpack`,
      url: `https://example.invalid/${version_number}.mrpack`,
      primary: true,
      size: 1000,
      hashes: {},
    },
  ],
  date_published,
  downloads: 10,
});

const FIXTURES: UnifiedVersion[] = [
  makeVersion("v1", "2.0.0", "2026-12-01T00:00:00Z", ["1.21.5"], ["neoforge"]),
  makeVersion("v2", "1.9.0", "2026-11-15T00:00:00Z", ["1.21.4"], ["fabric"]),
  makeVersion("v3", "1.9.1-beta", "2026-11-20T00:00:00Z", ["1.21.4"], ["fabric"], "beta"),
  makeVersion("v4", "1.2.0", "2026-08-01T00:00:00Z", ["1.20.1"], ["forge"]),
];

test("respects game version & loader filters instead of blindly picking overall latest", () => {
  const best1214 = pickPreferredModpackVersion(FIXTURES, {
    gameVersions: ["1.21.4"],
    loaders: ["fabric"],
  });
  assert.equal(best1214?.id, "v2");

  const filtered = filterModpackVersions(FIXTURES, {
    gameVersions: ["1.20.1"],
  });
  assert.deepEqual(
    filtered.map((v) => v.id),
    ["v4"],
  );
});

test("returns null when no version matches active filters", () => {
  assert.equal(
    pickPreferredModpackVersion(FIXTURES, { gameVersions: ["1.19.2"] }),
    null,
  );
});

test("filters by search query and extracts sorted game versions", () => {
  const searched = filterModpackVersions(FIXTURES, { searchQuery: "1.9.1-beta" });
  assert.deepEqual(
    searched.map((v) => v.id),
    ["v3"],
  );
  assert.deepEqual(extractAvailableGameVersions(FIXTURES), [
    "1.21.5",
    "1.21.4",
    "1.20.1",
  ]);
});
