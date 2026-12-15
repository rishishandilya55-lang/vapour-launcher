import { useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "react-hot-toast";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { cn } from "../../lib/utils";
import { useServerPingStore } from "../../store/server-ping-store";
import type { ServerPingInfo } from "../../types/minecraft";
import type { PartnerServer } from "../../config/vapour-brand";

interface PartnerServerCardProps {
  server: PartnerServer;
  compact?: boolean;
  onJoin?: (address: string) => void;
  joinDisabled?: boolean;
}

const AUTO_PING_INTERVAL_MS = 30_000;

/** Shows a partnered server with live auto-pinging player count, latency, MOTD, and quick-join. */
export function PartnerServerCard({
  server,
  compact = false,
  onJoin,
  joinDisabled = false,
}: PartnerServerCardProps) {
  const [info, setInfo] = useState<ServerPingInfo | null>(null);
  const isPinging = useServerPingStore((s) => s.pinging.has(server.address));
  const failedAt = useServerPingStore((s) => s.failed[server.address]);

  useEffect(() => {
    let active = true;
    const store = useServerPingStore.getState();
    const cached = store.getPing(server.address);
    if (cached) setInfo(cached);

    const unsubscribe = store.subscribe(server.address, (next) => {
      if (!active) return;
      setInfo(next);
    });

    const interval = setInterval(() => {
      useServerPingStore.getState().triggerBackgroundPing(server.address);
    }, AUTO_PING_INTERVAL_MS);

    return () => {
      active = false;
      unsubscribe();
      clearInterval(interval);
    };
  }, [server.address]);

  const handleRefresh = () => {
    useServerPingStore.getState().triggerBackgroundPing(server.address);
  };

  const handleCopyIp = async () => {
    try {
      await writeText(server.address);
      toast.success(`Copied ${server.address}`);
    } catch {
      await navigator.clipboard?.writeText(server.address).catch(() => {});
      toast.success(`Copied ${server.address}`);
    }
  };

  const online = info?.players_online ?? null;
  const maxPlayers = info?.players_max ?? null;
  const latency = info?.latency_ms ?? null;
  const isOnline = online !== null;
  const isOffline = !isOnline && Boolean(failedAt) && !isPinging;

  if (compact) {
    return (
      <div className="group flex items-center gap-3 rounded-lg border border-white/[0.08] bg-white/[0.025] px-2.5 py-2 transition-colors hover:border-[rgba(var(--accent-rgb),0.45)] hover:bg-[rgba(var(--accent-rgb),0.08)]">
        <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center overflow-hidden rounded-md border border-white/10 bg-black/40">
          {info?.favicon_base64 ? (
            <img
              src={`data:image/png;base64,${info.favicon_base64}`}
              alt={server.name}
              className="h-full w-full object-cover"
              style={{ imageRendering: "pixelated" }}
            />
          ) : (
            <img
              src="/vapour-logo.png"
              alt={server.name}
              className="h-5 w-5 object-contain"
            />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium text-zinc-100">{server.name}</p>
          <p className="truncate text-[11px] text-zinc-400">
            {info?.description ? stripColors(info.description) : server.address}
          </p>
        </div>

        <div className="flex flex-shrink-0 items-center gap-1.5">
          <span
            className={cn(
              "h-1.5 w-1.5 rounded-full",
              isOnline
                ? "bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.75)]"
                : isOffline
                  ? "bg-zinc-600"
                  : "bg-amber-400 animate-pulse",
            )}
          />
          <span className="w-12 text-right font-mono text-[11px] text-zinc-200">
            {online === null ? "—" : online.toLocaleString()}
          </span>
        </div>
      </div>
    );
  }

  const subtitle = info?.description
    ? stripColors(info.description)
    : server.tagline || server.address;

  const statusTooltip = [
    server.address,
    isOnline && maxPlayers !== null ? `${online?.toLocaleString()} / ${maxPlayers.toLocaleString()} players` : null,
    latency !== null ? `${latency} ms` : isOffline ? "Offline (click to retry)" : "Pinging...",
  ]
    .filter(Boolean)
    .join(" • ");

  return (
    <div
      className="group flex items-center gap-3 rounded-xl px-1.5 py-1.5 transition-colors hover:bg-white/[0.04]"
      title={statusTooltip}
    >
      {/* Server Icon */}
      <button
        type="button"
        onClick={() => void handleCopyIp()}
        title={`Copy ${server.address}`}
        className="flex h-11 w-11 flex-shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-black/50 transition-transform group-hover:scale-[1.03]"
      >
        {info?.favicon_base64 ? (
          <img
            src={`data:image/png;base64,${info.favicon_base64}`}
            alt={server.name}
            className="h-full w-full object-cover"
            style={{ imageRendering: "pixelated" }}
          />
        ) : (
          <img
            src="/vapour-logo.png"
            alt={server.name}
            className="h-6 w-6 object-contain"
          />
        )}
      </button>

      {/* Server Title + 1-line Subtitle */}
      <button
        type="button"
        onClick={() => void handleCopyIp()}
        title={`Copy ${server.address}`}
        className="min-w-0 flex-1 text-left"
      >
        <p className="truncate text-[14px] font-semibold leading-tight text-white">
          {server.name}
        </p>
        <p className="mt-0.5 truncate text-xs leading-tight text-zinc-400">
          {subtitle}
        </p>
      </button>

      {/* Status Dot + Online Count + Arrow Launch Button */}
      <div className="flex flex-shrink-0 items-center gap-2.5">
        <button
          type="button"
          onClick={handleRefresh}
          disabled={isPinging}
          title={statusTooltip}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-200 hover:text-white transition-colors disabled:opacity-60"
        >
          <span
            className={cn(
              "h-2 w-2 rounded-full transition-colors",
              isOnline
                ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]"
                : isOffline
                  ? "bg-zinc-500"
                  : "bg-amber-400 animate-pulse",
            )}
          />
          <span className="tabular-nums text-[13px] font-semibold text-white">
            {online !== null ? online.toLocaleString() : isOffline ? "0" : "..."}
          </span>
        </button>

        {onJoin && (
          <button
            type="button"
            disabled={joinDisabled}
            onClick={() => onJoin(server.address)}
            title={`Join ${server.address}`}
            aria-label={`Join ${server.name}`}
            className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-white/[0.08] text-white/85 transition-colors hover:bg-[rgba(var(--accent-rgb),0.25)] hover:text-white active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Icon icon="solar:arrow-right-linear" className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}

/** Removes the legacy Minecraft colour codes that servers add to MOTDs. */
function stripColors(text: string): string {
  return text.replace(/§./g, "").trim();
}
