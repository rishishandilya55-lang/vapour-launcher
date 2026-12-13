import { invoke } from "@tauri-apps/api/core";

export interface VapourCdnStatus {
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

export const VAPOUR_CDN_URL = "https://vapourclient.bond";
export const VAPOUR_JAR_CDN_URL = "https://cdn.vapourclient.bond/vapour-1.21.4.jar";

export async function getVapourCdnStatus(): Promise<VapourCdnStatus> {
  return invoke<VapourCdnStatus>("get_vapour_cdn_status");
}

export async function syncVapourClientMods(profileId: string): Promise<string[]> {
  return invoke<string[]>("sync_vapour_client_mods", { profileId });
}
