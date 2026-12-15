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

  return (
    <div className="flex flex-col gap-3.5 rounded-xl border border-[rgba(var(--accent-rgb),0.2)] bg-black/35 p-4">
      {/* Server Header */}
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[rgba(var(--accent-rgb),0.28)] bg-black/55">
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
              className="h-7 w-7 object-contain"
            />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="truncate font-smallcaps text-base font-bold tracking-wider text-white">
              {server.name}
            </h3>
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium",
                isOnline
                  ? "bg-emerald-500/15 text-emerald-300 border border-emerald-400/30"
                  : isOffline
                    ? "bg-zinc-800 text-zinc-400 border border-white/10"
                    : "bg-amber-500/15 text-amber-200 border border-amber-400/30",
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  isOnline
                    ? "bg-emerald-400"
                    : isOffline
                      ? "bg-zinc-500"
                      : "bg-amber-400 animate-pulse",
                )}
              />
              {isOnline ? "Online" : isOffline ? "Offline" : "Pinging"}
            </span>
          </div>
          <p className="truncate font-mono text-[11px] text-zinc-400">
            {server.address}
          </p>
        </div>

        <button
          type="button"
          onClick={handleRefresh}
          disabled={isPinging}
          title="Ping server now"
          className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-zinc-400 transition-colors hover:border-white/25 hover:text-white disabled:opacity-50"
        >
          <Icon
            icon="solar:refresh-bold"
            className={cn("h-3.5 w-3.5", isPinging && "animate-spin")}
          />
        </button>
      </div>

      {/* Live MOTD / Tagline */}
      <p className="line-clamp-2 min-h-[2rem] text-xs leading-relaxed text-zinc-300">
        {info?.description ? stripColors(info.description) : server.tagline}
      </p>

      {/* Auto-Ping Telemetry Row */}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg border border-white/[0.07] bg-white/[0.03] px-2.5 py-2">
          <span className="block text-[10px] uppercase tracking-wider text-zinc-500">
            Players
          </span>
          <span className="mt-0.5 block font-mono text-xs font-semibold text-white">
            {online !== null
              ? maxPlayers !== null
                ? `${online.toLocaleString()} / ${maxPlayers.toLocaleString()}`
                : online.toLocaleString()
              : isOffline
                ? "0"
                : "..."}
          </span>
        </div>

        <div className="rounded-lg border border-white/[0.07] bg-white/[0.03] px-2.5 py-2">
          <span className="block text-[10px] uppercase tracking-wider text-zinc-500">
            Ping
          </span>
          <span className="mt-0.5 block font-mono text-xs font-semibold text-white">
            {latency !== null ? `${latency} ms` : isOffline ? "Timeout" : "..."}
          </span>
        </div>
      </div>

      {info?.version_name && (
        <div className="flex items-center justify-between text-[11px] text-zinc-400 px-0.5">
          <span>Server Version</span>
          <span className="font-mono text-zinc-200 truncate max-w-[140px]">
            {stripColors(info.version_name)}
          </span>
        </div>
      )}

      {/* Actions: Quick Join + Copy IP */}
      <div className="flex items-center gap-2 pt-1">
        {onJoin && (
          <button
            type="button"
            disabled={joinDisabled}
            onClick={() => onJoin(server.address)}
            className="vapour-gradient-btn flex-1 h-9 px-3 rounded-lg border border-b-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all active:translate-y-[1px] disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Icon icon="solar:play-bold" className="w-3.5 h-3.5" />
            <span>Join Server</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => void handleCopyIp()}
          title="Copy server IP"
          className={cn(
            "h-9 px-3 rounded-lg border border-white/15 bg-white/[0.05] hover:bg-white/[0.1] text-xs font-medium text-zinc-200 inline-flex items-center justify-center gap-1.5 transition-colors",
            !onJoin && "flex-1",
          )}
        >
          <Icon icon="solar:copy-bold" className="w-3.5 h-3.5" />
          <span>Copy IP</span>
        </button>
      </div>
    </div>
  );
}

/** Removes the legacy Minecraft colour codes that servers add to MOTDs. */
function stripColors(text: string): string {
  return text.replace(/§./g, "").trim();
}
