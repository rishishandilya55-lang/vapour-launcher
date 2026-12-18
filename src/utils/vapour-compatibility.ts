import type { UnifiedVersion } from "../types/unified";
import { useVapourVersionsStore } from "../store/vapour-versions-store";

export const VAPOUR_SUPPORTED_LOADER = "fabric";

export function getDiscoveredVapourVersionIds(): string[] {
  return useVapourVersionsStore.getState().versions.map((v) => v.id);
}

export function isVapourSupportedTarget(
  gameVersion?: string | null,
  loader?: string | null,
  supportedVersions?: string[],
): boolean {
  if (!gameVersion) return false;
  if ((loader ?? "").toLowerCase() !== VAPOUR_SUPPORTED_LOADER) return false;
  const list = supportedVersions ?? getDiscoveredVapourVersionIds();
  return list.includes(gameVersion);
}

export function isUnifiedVersionVapourSupported(
  version?: Partial<UnifiedVersion> | null,
  supportedVersions?: string[],
): boolean {
  if (!version) return false;
  const list = supportedVersions ?? getDiscoveredVapourVersionIds();
  const hasMc = Array.isArray(version.game_versions)
    ? version.game_versions.some((gv) => list.includes(gv))
    : false;
  const hasLoader = Array.isArray(version.loaders)
    ? version.loaders.some((l) => l.toLowerCase() === VAPOUR_SUPPORTED_LOADER)
    : false;
  return hasMc && hasLoader;
}
