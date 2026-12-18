const MC_VERSION_REGEX = /^\d+(?:\.\d+){1,3}$/;

export function isValidMcVersionId(version: string | null | undefined): boolean {
  if (!version) return false;
  return MC_VERSION_REGEX.test(version.trim());
}

export function parseMcVersionParts(version: string | null | undefined): number[] | null {
  if (!version) return null;
  const trimmed = version.trim();
  if (!MC_VERSION_REGEX.test(trimmed)) return null;
  return trimmed.split(".").map((part) => Number.parseInt(part, 10));
}

export function compareMcVersionsDesc(a: string, b: string): number {
  const pa = parseMcVersionParts(a);
  const pb = parseMcVersionParts(b);
  if (pa && pb) {
    const maxLen = Math.max(pa.length, pb.length);
    for (let i = 0; i < maxLen; i += 1) {
      const va = pa[i] ?? 0;
      const vb = pb[i] ?? 0;
      if (va !== vb) {
        return vb - va;
      }
    }
    return b.localeCompare(a);
  }
  if (pa) return -1;
  if (pb) return 1;
  return b.localeCompare(a);
}
