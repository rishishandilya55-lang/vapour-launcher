import { Icon } from "@iconify/react";
import { toast } from "react-hot-toast";
import { openExternalUrl } from "../../services/tauri-service";
import { PARTNER_SERVERS, VAPOUR_BRAND } from "../../config/vapour-brand";
import { PartnerServerCard } from "./PartnerServerCard";
import { cn } from "../../lib/utils";

interface DashboardRailProps {
  className?: string;
  onJoinServer?: (address: string) => void;
  joinDisabled?: boolean;
}

/** Right column of the dashboard: community links and partner servers. */
export function DashboardRail({ className }: DashboardRailProps) {
  const open = async (url: string) => {
    try {
      await openExternalUrl(url);
    } catch (error) {
      console.error("[DashboardRail] Could not open link:", error);
      toast.error("Could not open the link");
    }
  };

  return (
    <aside className={cn("flex flex-col gap-5", className)} aria-label="Community and partners">
      {/* Community links */}
      <div className="flex flex-col gap-1.5">
        <button
          type="button"
          onClick={() => void open(VAPOUR_BRAND.discordUrl)}
          className="group vapour-card vapour-round-xl flex items-center gap-3 px-3.5 py-3 text-left"
        >
          <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center vapour-round-lg bg-white/[0.07] text-zinc-100">
            <Icon icon="simple-icons:discord" className="h-[18px] w-[18px]" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-semibold text-white">Discord</span>
            <span className="block truncate text-[11px] text-zinc-500">
              Join the community
            </span>
          </span>
          <Icon
            icon="solar:arrow-right-up-linear"
            className="h-4 w-4 flex-shrink-0 text-zinc-600 transition-colors group-hover:text-zinc-200"
          />
        </button>

        <button
          type="button"
          onClick={() => void open(VAPOUR_BRAND.storeUrl)}
          className="group vapour-card vapour-round-xl flex items-center gap-3 px-3.5 py-3 text-left"
        >
          <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center vapour-round-lg bg-white/[0.07] text-zinc-100">
            <Icon icon="solar:shop-2-bold" className="h-[18px] w-[18px]" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-semibold text-white">Vapour Webstore</span>
            <span className="block truncate text-[11px] text-zinc-500">
              Capes and cosmetics
            </span>
          </span>
          <Icon
            icon="solar:arrow-right-up-linear"
            className="h-4 w-4 flex-shrink-0 text-zinc-600 transition-colors group-hover:text-zinc-200"
          />
        </button>
      </div>

      {/* Partner servers */}
      <section>
        <div className="mb-2.5 flex items-center justify-between px-0.5">
          <h2 className="text-[15px] font-semibold tracking-tight text-white">
            Partner servers
          </h2>
          <button
            type="button"
            onClick={() => void open(VAPOUR_BRAND.siteUrl)}
            className="text-[12px] font-medium text-zinc-400 hover:text-white transition-colors"
          >
            View all
          </button>
        </div>

        <div className="flex flex-col gap-1">
          {PARTNER_SERVERS.map((server) => (
            <PartnerServerCard key={server.id} server={server} compact />
          ))}
        </div>
      </section>
    </aside>
  );
}
