import type { UnifiedVersion } from "../types/unified";

export const VAPOUR_SUPPORTED_MC_VERSION = "1.21.4";
export const VAPOUR_SUPPORTED_LOADER = "fabric";

export function isVapourSupportedTarget(
  gameVersion?: string | null,
  loader?: string | null,
): boolean {
  return (
    gameVersion === VAPOUR_SUPPORTED_MC_VERSION &&
    (loader ?? "").toLowerCase() === VAPOUR_SUPPORTED_LOADER
  );
}

export function isUnifiedVersionVapourSupported(version?: Partial<UnifiedVersion> | null): boolean {
  if (!version) return false;
  const hasMc = Array.isArray(version.game_versions)
    ? version.game_versions.includes(VAPOUR_SUPPORTED_MC_VERSION)
    : false;
  const hasLoader = Array.isArray(version.loaders)
    ? version.loaders.some((l) => l.toLowerCase() === VAPOUR_SUPPORTED_LOADER)
    : false;
  return hasMc && hasLoader;
}
