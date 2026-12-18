import { invoke } from "@tauri-apps/api/core";

export interface VapourCdnStatus {
  mcVersion?: string | null;
  online: boolean;
  cdnUrl: string;
  jarUrl: string;
  statusCode: number | null;
  etag: string | null;
  lastModified: string | null;
  contentLength: number | null;
  localCached: boolean;
  localSize: number | null;
  updateAvailable: boolean;
  checkedAt: string;
  error: string | null;
}

export interface DiscoveredVapourVersionItem {
  id: string;
  filename: string;
  url: string;
  size?: number | null;
  etag?: string | null;
  sha256?: string | null;
  md5?: string | null;
  uploaded?: string | null;
  cached: boolean;
  installed: boolean;
  updateAvailable: boolean;
  localSize?: number | null;
  profileId?: string | null;
}

export interface VapourVersionDiscoveryState {
  versions: DiscoveredVapourVersionItem[];
  newVersions: string[];
  fromCache: boolean;
  online: boolean;
  lastSyncedAt?: string | null;
  error?: string | null;
}

export interface InstallVapourVersionResult {
  mcVersion: string;
  profileId: string;
  installedFiles: string[];
  state: VapourVersionDiscoveryState;
}

export const VAPOUR_CDN_URL = "https://vapourclient.bond";

export async function getVapourCdnStatus(mcVersion?: string): Promise<VapourCdnStatus> {
  return invoke<VapourCdnStatus>("get_vapour_cdn_status", {
    mcVersion: mcVersion ?? null,
  });
}

export async function getCachedVapourVersions(): Promise<VapourVersionDiscoveryState> {
  return invoke<VapourVersionDiscoveryState>("get_cached_vapour_versions");
}

export async function refreshVapourVersions(): Promise<VapourVersionDiscoveryState> {
  return invoke<VapourVersionDiscoveryState>("refresh_vapour_versions");
}

export async function installVapourVersion(
  mcVersion: string,
): Promise<InstallVapourVersionResult> {
  return invoke<InstallVapourVersionResult>("install_vapour_version", { mcVersion });
}

export async function syncVapourClientMods(profileId: string): Promise<string[]> {
  return invoke<string[]>("sync_vapour_client_mods", { profileId });
}
