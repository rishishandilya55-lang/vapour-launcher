import type { UnifiedVersion } from "../types/unified";

export interface ModpackVersionFilter {
  gameVersions?: string[];
  loaders?: string[];
  releaseType?: string;
  searchQuery?: string;
}

export function sortVersionsNewestFirst<T extends { date_published?: string }>(
  versions: readonly T[],
): T[] {
  return [...versions].sort((a, b) => {
    const aTime = a.date_published ? new Date(a.date_published).getTime() : 0;
    const bTime = b.date_published ? new Date(b.date_published).getTime() : 0;
    return bTime - aTime;
  });
}

export function filterModpackVersions(
  versions: readonly UnifiedVersion[],
  filter: ModpackVersionFilter = {},
): UnifiedVersion[] {
  const gameVersions = (filter.gameVersions ?? []).filter((v) => v && v !== "all");
  const loaders = (filter.loaders ?? [])
    .filter((l) => l && l !== "all")
    .map((l) => l.toLowerCase());
  const releaseType = filter.releaseType && filter.releaseType !== "all" ? filter.releaseType : null;
  const query = (filter.searchQuery ?? "").trim().toLowerCase();

  return sortVersionsNewestFirst(versions).filter((v) => {
    if (releaseType && v.release_type !== releaseType) {
      return false;
    }
    if (gameVersions.length > 0) {
      const hasGameVersion = v.game_versions?.some((gv) => gameVersions.includes(gv));
      if (!hasGameVersion) return false;
    }
    if (loaders.length > 0) {
      const versionLoaders = (v.loaders ?? []).map((l) => l.toLowerCase());
      if (!loaders.some((l) => versionLoaders.includes(l))) return false;
    }
    if (query) {
      const haystack = `${v.version_number ?? ""} ${v.name ?? ""} ${(v.game_versions ?? []).join(" ")}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });
}

export function pickPreferredModpackVersion(
  versions: readonly UnifiedVersion[],
  filter: { gameVersions?: string[]; loaders?: string[] } = {},
): UnifiedVersion | null {
  const matching = filterModpackVersions(versions, filter);
  if (matching.length === 0) return null;
  return matching.find((v) => v.release_type === "release") ?? matching[0];
}

export function extractAvailableGameVersions(versions: readonly UnifiedVersion[]): string[] {
  const set = new Set<string>();
  for (const v of versions) {
    for (const gv of v.game_versions ?? []) {
      set.add(gv);
    }
  }
  return Array.from(set).sort((a, b) =>
    b.localeCompare(a, undefined, { numeric: true, sensitivity: "base" }),
  );
}

export function extractAvailableLoaders(versions: readonly UnifiedVersion[]): string[] {
  const set = new Set<string>();
  for (const v of versions) {
    for (const loader of v.loaders ?? []) {
      if (loader) set.add(loader.toLowerCase());
    }
  }
  return Array.from(set).sort();
}
