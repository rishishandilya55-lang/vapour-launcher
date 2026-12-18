import { Icon } from "@iconify/react";
import { cn } from "../../lib/utils";
import {
  VAPOUR_CDN_URL,
  type VapourCdnStatus,
} from "../../services/vapour-service";

interface VapourCdnStatusBadgeProps {
  status: VapourCdnStatus | null;
  loading: boolean;
  syncing: boolean;
  onRefresh: () => void;
  onSyncNow?: () => void;
  canSync?: boolean;
}

function formatBytes(bytes: number | null | undefined): string | null {
  if (!bytes || bytes <= 0) return null;
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function VapourCdnStatusBadge({
  status,
  loading,
  syncing,
  onRefresh,
  onSyncNow,
  canSync,
}: VapourCdnStatusBadgeProps) {
  const isOnline = status?.online ?? false;
  const hasUpdate = Boolean(status?.updateAvailable);
  const isCached = Boolean(status?.localCached);
  const sizeLabel = formatBytes(status?.contentLength ?? status?.localSize);
  const etagShort = status?.etag ? status.etag.replace(/"/g, "").slice(0, 8) : null;

  const indicatorTone = loading
    ? "bg-white animate-pulse"
    : !status
      ? "bg-zinc-500"
      : !isOnline
        ? isCached
          ? "bg-zinc-400"
          : "bg-zinc-600"
        : hasUpdate
          ? "bg-white shadow-[0_0_8px_rgba(255,255,255,0.85)] animate-pulse"
          : "bg-white shadow-[0_0_8px_rgba(255,255,255,0.65)]";

  const statusText = loading
    ? "Checking..."
    : !status
      ? "Offline"
      : !isOnline
        ? isCached
          ? "Cached"
          : "Offline"
        : hasUpdate
          ? "Update Ready"
          : "Ready";

  const tooltip = [
    VAPOUR_CDN_URL.replace("https://", ""),
    sizeLabel,
    etagShort ? `#${etagShort}` : null,
  ]
    .filter(Boolean)
    .join(" • ");

  return (
    <div
      title={tooltip}
      className="no-radius inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-[#111216]/90 backdrop-blur-md border border-white/12"
    >
      <span className={cn("w-1.5 h-1.5 rounded-full flex-shrink-0", indicatorTone)} />
      <span className="text-[11px] font-medium text-zinc-200">{statusText}</span>

      <button
        type="button"
        onClick={onRefresh}
        disabled={loading}
        title="Check for updates"
        className="no-radius p-0.5 rounded-full text-zinc-500 hover:text-white transition-colors disabled:opacity-40"
      >
        <Icon
          icon={loading ? "svg-spinners:ring-resize" : "solar:refresh-bold"}
          className="w-3 h-3"
        />
      </button>

      {onSyncNow && canSync && (
        <button
          type="button"
          onClick={onSyncNow}
          disabled={syncing}
          title="Sync Vapour client JAR & mods"
          className={cn(
            "no-radius inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold transition-colors disabled:opacity-50",
            hasUpdate
              ? "bg-white text-[#090A0D] hover:bg-zinc-200"
              : "bg-white/10 text-zinc-200 hover:bg-white/20",
          )}
        >
          <Icon
            icon={syncing ? "svg-spinners:ring-resize" : "solar:download-minimalistic-bold"}
            className="w-2.5 h-2.5"
          />
          <span>{syncing ? "Syncing" : "Sync"}</span>
        </button>
      )}
    </div>
  );
}
