import { useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import { cn } from "../../lib/utils";
import { useServerPingStore } from "../../store/server-ping-store";
import type { ServerPingInfo } from "../../types/minecraft";
import type { PartnerServer } from "../../config/vapour-brand";

interface PartnerServerCardProps {
  server: PartnerServer;
  compact?: boolean;
}

/** Shows one partner server with its live player count from the backend ping. */
export function PartnerServerCard({ server, compact = false }: PartnerServerCardProps) {
  const [info, setInfo] = useState<ServerPingInfo | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    const cached = useServerPingStore.getState().getPing(server.address);
    if (cached) setInfo(cached);

    const unsubscribe = useServerPingStore.getState().subscribe(server.address, (next) => {
      if (!active) return;
      setInfo(next);
      setFailed(false);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [server.address]);

  useEffect(() => {
    if (info || failed) return;
    const timer = setTimeout(() => setFailed(true), 12000);
    return () => clearTimeout(timer);
  }, [info, failed]);

  const online = info?.players_online ?? null;

  return (
    <div
      className={cn(
        "group flex items-center gap-3 rounded-lg border border-white/[0.07] bg-white/[0.02] transition-colors hover:border-[#FFFFFF]/40 hover:bg-[#FFFFFF]/[0.06]",
        compact ? "px-2.5 py-2" : "px-3 py-2.5",
      )}
    >
      <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center overflow-hidden rounded-md border border-white/10 bg-black/40">
        {info?.favicon_base64 ? (
          <img
            src={`data:image/png;base64,${info.favicon_base64}`}
            alt=""
            className="h-full w-full object-cover"
            style={{ imageRendering: "pixelated" }}
          />
        ) : (
          <span className="font-smallcaps text-sm text-zinc-300">{server.mark}</span>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium text-zinc-100">{server.name}</p>
        <p className="truncate text-[11px] text-zinc-500">
          {info?.description ? stripColors(info.description) : server.address}
        </p>
      </div>

      <div className="flex flex-shrink-0 items-center gap-1.5">
        <span
          className={cn(
            "h-1.5 w-1.5 rounded-full",
            online === null ? "bg-zinc-600" : online > 0 ? "bg-[#FFFFFF]" : "bg-zinc-500",
          )}
        />
        <span className="w-12 text-right font-mono text-[11px] text-zinc-300">
          {online === null ? "—" : online.toLocaleString()}
        </span>
        <Icon
          icon="solar:arrow-right-up-linear"
          className="h-3.5 w-3.5 text-zinc-600 transition-colors group-hover:text-[#FFFFFF]"
        />
      </div>
    </div>
  );
}

/** Removes the legacy Minecraft colour codes that servers add to MOTDs. */
function stripColors(text: string): string {
  return text.replace(/§./g, "").trim();
}
