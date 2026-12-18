export const DEFAULT_R2_PREFIX = "launcher/versions/";
export const DEFAULT_CDN_BASE_URL = "https://cdn.vapourclient.bond";

const VAPOUR_JAR_FILENAME_RE =
  /^vapour-((?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){1,3})\.jar$/;

export interface DiscoveredJarVersion {
  id: string;
  filename: string;
  url: string;
  size: number;
  etag?: string;
  sha256?: string;
  md5?: string;
  uploaded?: string;
}

export interface VersionsApiResponse {
  versions: DiscoveredJarVersion[];
  prefix: string;
  generatedAt: string;
}

export interface R2ListObjectLike {
  key: string;
  size: number;
  etag?: string;
  httpEtag?: string;
  uploaded?: Date | string;
  customMetadata?: Record<string, string>;
  checksums?: {
    md5?: ArrayBuffer;
    sha256?: ArrayBuffer;
  };
}

export interface R2ListPageLike {
  objects: R2ListObjectLike[];
  truncated: boolean;
  cursor?: string;
}

export interface R2BucketLike {
  list(options: {
    prefix?: string;
    cursor?: string;
    include?: Array<"httpMetadata" | "customMetadata">;
  }): Promise<R2ListPageLike>;
}

export function normalizeR2Prefix(rawPrefix?: string): string {
  const cleaned = (rawPrefix ?? DEFAULT_R2_PREFIX).trim().replace(/^\/+/, "");
  if (!cleaned) return DEFAULT_R2_PREFIX;
  if (cleaned.includes("..") || cleaned.includes("\\")) {
    throw new Error("Invalid R2 prefix");
  }
  return cleaned.endsWith("/") ? cleaned : `${cleaned}/`;
}

export function normalizeCdnBaseUrl(rawUrl?: string): string {
  const parsed = new URL((rawUrl ?? DEFAULT_CDN_BASE_URL).trim());
  if (parsed.protocol !== "https:") {
    throw new Error("CDN_BASE_URL must use HTTPS");
  }
  return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "");
}

export function parseVapourJarKey(
  key: string,
  prefix: string,
): { id: string; filename: string } | null {
  if (!key.startsWith(prefix)) return null;
  const filename = key.slice(prefix.length);
  if (
    !filename ||
    filename.includes("/") ||
    filename.includes("\\") ||
    filename.includes("..")
  ) {
    return null;
  }
  const match = VAPOUR_JAR_FILENAME_RE.exec(filename);
  if (!match) return null;
  return { id: match[1], filename };
}

export function parseMcVersionParts(version: string): number[] | null {
  if (!/^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){1,3}$/.test(version)) {
    return null;
  }
  return version.split(".").map((part) => Number.parseInt(part, 10));
}

export function compareMcVersionsDesc(a: string, b: string): number {
  const partsA = parseMcVersionParts(a);
  const partsB = parseMcVersionParts(b);
  if (!partsA && !partsB) return b.localeCompare(a);
  if (!partsA) return 1;
  if (!partsB) return -1;

  const maxLen = Math.max(partsA.length, partsB.length);
  for (let i = 0; i < maxLen; i += 1) {
    const segA = partsA[i] ?? 0;
    const segB = partsB[i] ?? 0;
    if (segA !== segB) {
      return segB - segA;
    }
  }
  return partsB.length - partsA.length;
}

function bufferToHex(buf?: ArrayBuffer): string | undefined {
  if (!buf || buf.byteLength === 0) return undefined;
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function cleanEtag(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim().replace(/^W\//, "").replace(/^"+|"+$/g, "");
  return trimmed || undefined;
}

function extractSha256Hex(obj: R2ListObjectLike): string | undefined {
  const fromChecksum = bufferToHex(obj.checksums?.sha256);
  if (fromChecksum && /^[0-9a-f]{64}$/i.test(fromChecksum)) {
    return fromChecksum.toLowerCase();
  }
  const metaSha = obj.customMetadata?.sha256 ?? obj.customMetadata?.SHA256;
  if (metaSha && /^[0-9a-f]{64}$/i.test(metaSha.trim())) {
    return metaSha.trim().toLowerCase();
  }
  return undefined;
}

function extractMd5Hex(obj: R2ListObjectLike, etag?: string): string | undefined {
  const fromChecksum = bufferToHex(obj.checksums?.md5);
  if (fromChecksum && /^[0-9a-f]{32}$/i.test(fromChecksum)) {
    return fromChecksum.toLowerCase();
  }
  if (etag && /^[0-9a-f]{32}$/i.test(etag)) {
    return etag.toLowerCase();
  }
  return undefined;
}

function uploadedIso(value?: Date | string): string | undefined {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export async function discoverVersionsFromR2(
  bucket: R2BucketLike,
  options: {
    prefix?: string;
    cdnBaseUrl?: string;
    now?: Date;
  } = {},
): Promise<VersionsApiResponse> {
  const prefix = normalizeR2Prefix(options.prefix);
  const cdnBaseUrl = normalizeCdnBaseUrl(options.cdnBaseUrl);
  const byVersion = new Map<string, DiscoveredJarVersion>();

  let cursor: string | undefined;
  do {
    const page = await bucket.list({
      prefix,
      cursor,
      include: ["customMetadata"],
    });

    for (const obj of page.objects) {
      const parsed = parseVapourJarKey(obj.key, prefix);
      if (!parsed) continue;
      if (!Number.isFinite(obj.size) || obj.size < 0) continue;

      const etag = cleanEtag(obj.etag ?? obj.httpEtag);
      const sha256 = extractSha256Hex(obj);
      const md5 = extractMd5Hex(obj, etag);
      const uploaded = uploadedIso(obj.uploaded);

      const entry: DiscoveredJarVersion = {
        id: parsed.id,
        filename: parsed.filename,
        url: `${cdnBaseUrl}/${prefix}${parsed.filename}`,
        size: obj.size,
        ...(etag ? { etag } : {}),
        ...(sha256 ? { sha256 } : {}),
        ...(md5 ? { md5 } : {}),
        ...(uploaded ? { uploaded } : {}),
      };

      const existing = byVersion.get(parsed.id);
      if (!existing) {
        byVersion.set(parsed.id, entry);
      } else if (
        uploaded &&
        (!existing.uploaded || uploaded > existing.uploaded)
      ) {
        byVersion.set(parsed.id, entry);
      }
    }

    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);

  const versions = Array.from(byVersion.values()).sort((a, b) =>
    compareMcVersionsDesc(a.id, b.id),
  );

  return {
    versions,
    prefix,
    generatedAt: (options.now ?? new Date()).toISOString(),
  };
}

interface RateBucket {
  count: number;
  resetAt: number;
}

export class MemoryRateLimiter {
  private buckets = new Map<string, RateBucket>();

  check(
    key: string,
    maxRequests: number,
    windowMs: number,
    nowMs = Date.now(),
  ): { allowed: boolean; remaining: number; resetAt: number } {
    if (this.buckets.size > 4096) {
      for (const [k, entry] of this.buckets) {
        if (entry.resetAt <= nowMs) this.buckets.delete(k);
      }
    }

    const existing = this.buckets.get(key);
    if (!existing || existing.resetAt <= nowMs) {
      const next: RateBucket = { count: 1, resetAt: nowMs + windowMs };
      this.buckets.set(key, next);
      return {
        allowed: true,
        remaining: Math.max(0, maxRequests - 1),
        resetAt: next.resetAt,
      };
    }

    if (existing.count >= maxRequests) {
      return { allowed: false, remaining: 0, resetAt: existing.resetAt };
    }

    existing.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - existing.count),
      resetAt: existing.resetAt,
    };
  }
}
