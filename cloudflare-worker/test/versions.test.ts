import { test } from "node:test";
import assert from "node:assert/strict";
import {
  compareMcVersionsDesc,
  discoverVersionsFromR2,
  MemoryRateLimiter,
  normalizeCdnBaseUrl,
  parseVapourJarKey,
  type R2BucketLike,
  type R2ListPageLike,
} from "../src/versions.ts";

function makePagedBucket(pages: R2ListPageLike[]): R2BucketLike {
  return {
    async list({ cursor }) {
      const idx = cursor ? Number.parseInt(cursor, 10) : 0;
      return pages[idx] ?? { objects: [], truncated: false };
    },
  };
}

test("empty R2 bucket returns empty versions list", async () => {
  const bucket = makePagedBucket([{ objects: [], truncated: false }]);
  const result = await discoverVersionsFromR2(bucket);
  assert.deepEqual(result.versions, []);
  assert.equal(result.prefix, "launcher/versions/");
});

test("single JAR returns expected metadata and CDN URL", async () => {
  const shaBytes = Uint8Array.from({ length: 32 }, (_, i) => i).buffer;
  const bucket = makePagedBucket([
    {
      truncated: false,
      objects: [
        {
          key: "launcher/versions/vapour-1.21.4.jar",
          size: 4096000,
          etag: '"51a5bb6bfd1234567890abcdef123456"',
          uploaded: new Date("2026-12-15T00:00:00Z"),
          checksums: { sha256: shaBytes },
        },
      ],
    },
  ]);

  const result = await discoverVersionsFromR2(bucket);
  assert.equal(result.versions.length, 1);
  assert.equal(result.versions[0].id, "1.21.4");
  assert.equal(result.versions[0].filename, "vapour-1.21.4.jar");
  assert.equal(
    result.versions[0].url,
    "https://cdn.vapourclient.bond/launcher/versions/vapour-1.21.4.jar",
  );
  assert.equal(result.versions[0].size, 4096000);
  assert.equal(result.versions[0].etag, "51a5bb6bfd1234567890abcdef123456");
  assert.equal(
    result.versions[0].md5,
    "51a5bb6bfd1234567890abcdef123456",
  );
  assert.ok(result.versions[0].sha256 && result.versions[0].sha256.length === 64);
});

test("multiple JARs sort semantically descending (not alphabetically)", async () => {
  const bucket = makePagedBucket([
    {
      truncated: false,
      objects: [
        { key: "launcher/versions/vapour-1.21.jar", size: 100 },
        { key: "launcher/versions/vapour-1.21.4.jar", size: 101 },
        { key: "launcher/versions/vapour-1.21.11.jar", size: 102 },
        { key: "launcher/versions/vapour-1.21.1.jar", size: 103 },
        { key: "launcher/versions/vapour-1.20.6.jar", size: 104 },
      ],
    },
  ]);

  const result = await discoverVersionsFromR2(bucket);
  assert.deepEqual(
    result.versions.map((v) => v.id),
    ["1.21.11", "1.21.4", "1.21.1", "1.21", "1.20.6"],
  );
  assert.ok(compareMcVersionsDesc("1.21.11", "1.21.4") < 0);
});

test("excludes invalid filenames, path traversals, and unrelated files", async () => {
  assert.equal(parseVapourJarKey("launcher/versions/vapour-1.21.4.jar", "launcher/versions/")?.id, "1.21.4");
  assert.equal(parseVapourJarKey("launcher/versions/vapour-.jar", "launcher/versions/"), null);
  assert.equal(parseVapourJarKey("launcher/versions/vapour-1.21.4-dev.jar", "launcher/versions/"), null);
  assert.equal(parseVapourJarKey("launcher/versions/sub/vapour-1.21.4.jar", "launcher/versions/"), null);
  assert.equal(parseVapourJarKey("launcher/versions/../vapour-1.21.4.jar", "launcher/versions/"), null);
  assert.equal(parseVapourJarKey("other/vapour-1.21.4.jar", "launcher/versions/"), null);

  const bucket = makePagedBucket([
    {
      truncated: false,
      objects: [
        { key: "launcher/versions/README.md", size: 20 },
        { key: "launcher/versions/vapour-1.21.4.jar.sig", size: 64 },
        { key: "launcher/versions/nested/vapour-1.21.1.jar", size: 100 },
        { key: "launcher/versions/vapour-1.21.4.jar", size: 500 },
      ],
    },
  ]);

  const result = await discoverVersionsFromR2(bucket);
  assert.deepEqual(
    result.versions.map((v) => v.id),
    ["1.21.4"],
  );
});

test("handles R2 listing pagination and deduplicates duplicate version IDs", async () => {
  const bucket = makePagedBucket([
    {
      truncated: true,
      cursor: "1",
      objects: [
        {
          key: "launcher/versions/vapour-1.21.1.jar",
          size: 100,
          uploaded: "2026-12-01T00:00:00Z",
        },
        {
          key: "launcher/versions/vapour-1.21.4.jar",
          size: 200,
          uploaded: "2026-12-02T00:00:00Z",
        },
      ],
    },
    {
      truncated: false,
      objects: [
        {
          key: "launcher/versions/vapour-1.21.4.jar",
          size: 250,
          uploaded: "2026-12-10T00:00:00Z",
        },
        {
          key: "launcher/versions/vapour-1.21.11.jar",
          size: 300,
          uploaded: "2026-12-15T00:00:00Z",
        },
      ],
    },
  ]);

  const result = await discoverVersionsFromR2(bucket);
  assert.deepEqual(
    result.versions.map((v) => v.id),
    ["1.21.11", "1.21.4", "1.21.1"],
  );
  const v1214 = result.versions.find((v) => v.id === "1.21.4");
  assert.equal(v1214?.size, 250);
});

test("enforces HTTPS CDN base URL and rate limits clients", () => {
  assert.throws(() => normalizeCdnBaseUrl("http://cdn.vapourclient.bond"));
  assert.equal(
    normalizeCdnBaseUrl("https://cdn.vapourclient.bond/"),
    "https://cdn.vapourclient.bond",
  );

  const limiter = new MemoryRateLimiter();
  assert.equal(limiter.check("1.2.3.4", 2, 1000, 100).allowed, true);
  assert.equal(limiter.check("1.2.3.4", 2, 1000, 200).allowed, true);
  assert.equal(limiter.check("1.2.3.4", 2, 1000, 300).allowed, false);
  assert.equal(limiter.check("1.2.3.4", 2, 1000, 1200).allowed, true);
});
