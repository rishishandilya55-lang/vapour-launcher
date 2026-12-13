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

  const indicatorTone = loading
    ? "bg-[#38BDF8] animate-pulse"
    : !status
      ? "bg-slate-400"
      : !isOnline
        ? isCached
          ? "bg-amber-400"
          : "bg-rose-400"
        : hasUpdate
          ? "bg-[#818CF8] shadow-[0_0_10px_#818CF8]"
          : "bg-emerald-400 shadow-[0_0_10px_#34d399]";

  const statusText = loading
    ? "Checking R2 CDN..."
    : !status
      ? "Status unavailable"
      : !isOnline
        ? isCached
          ? "Offline (Cached)"
          : "CDN Unreachable"
        : hasUpdate
          ? "Update Ready"
          : isCached
            ? "Synced with R2"
            : "CDN Online";

  const etagShort = status?.etag
    ? status.etag.replace(/"/g, "").slice(0, 10)
    : null;

  return (
    <div className="no-radius inline-flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-full bg-[#111520]/85 backdrop-blur-xl border border-white/[0.09] shadow-lg">
      <div className="flex items-center gap-2">
        <span className={cn("w-2 h-2 rounded-full flex-shrink-0", indicatorTone)} />
        <span className="text-xs font-semibold tracking-wide text-slate-100">
          {statusText}
        </span>
      </div>

      <span className="text-white/15">|</span>

      <span
        className="text-[11px] font-mono text-[#7DD3FC]/90 truncate max-w-[200px]"
        title={status?.jarUrl || VAPOUR_CDN_URL}
      >
        {VAPOUR_CDN_URL.replace("https://", "")}
      </span>

      {(sizeLabel || etagShort) && (
        <span className="hidden sm:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-white/[0.05] text-[10px] font-mono text-slate-300">
          {sizeLabel && <span>{sizeLabel}</span>}
          {sizeLabel && etagShort && <span className="text-white/25">•</span>}
          {etagShort && <span>#{etagShort}</span>}
        </span>
      )}

      <div className="flex items-center gap-1 pl-1">
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          title="Recheck Cloudflare R2 headers (ETag / Content-Length)"
          className="no-radius p-1 rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition-colors disabled:opacity-40"
        >
          <Icon
            icon={loading ? "svg-spinners:ring-resize" : "solar:refresh-bold"}
            className="w-3.5 h-3.5"
          />
        </button>

        {onSyncNow && canSync && (
          <button
            type="button"
            onClick={onSyncNow}
            disabled={syncing}
            title="Sync vapour-1.21.4.jar + fabric-api + owo-lib now"
            className={cn(
              "no-radius inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium transition-colors disabled:opacity-50",
              hasUpdate
                ? "bg-[#818CF8]/25 text-indigo-200 border border-[#818CF8]/40 hover:bg-[#818CF8]/35"
                : "bg-[#38BDF8]/15 text-[#7DD3FC] border border-[#38BDF8]/30 hover:bg-[#38BDF8]/25",
            )}
          >
            <Icon
              icon={syncing ? "svg-spinners:ring-resize" : "solar:download-minimalistic-bold"}
              className="w-3 h-3"
            />
            <span>{syncing ? "Syncing" : "Sync"}</span>
          </button>
        )}
      </div>
    </div>
  );
}
