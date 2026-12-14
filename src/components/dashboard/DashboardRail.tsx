import { Icon } from "@iconify/react";
import { toast } from "react-hot-toast";
import { openExternalUrl } from "../../services/tauri-service";
import { PARTNER_SERVERS, VAPOUR_BRAND } from "../../config/vapour-brand";
import { PartnerServerCard } from "./PartnerServerCard";

/** Right column of the dashboard: community links and partner servers. */
export function DashboardRail({ className }: { className?: string }) {
  const open = async (url: string) => {
    try {
      await openExternalUrl(url);
    } catch (error) {
      console.error("[DashboardRail] Could not open link:", error);
      toast.error("Could not open the link");
    }
  };

  return (
    <aside className={className} aria-label="Community and partners">
      <div className="flex flex-col gap-3">
        {/* Discord */}
        <button
          type="button"
          onClick={() => void open(VAPOUR_BRAND.discordUrl)}
          className="group relative flex items-center gap-3 overflow-hidden rounded-xl border border-[#FFFFFF]/25 bg-gradient-to-br from-[#FFFFFF]/20 via-[#FFFFFF]/[0.07] to-transparent px-3.5 py-3 text-left transition-colors hover:border-[#FFFFFF]/60"
        >
          <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-[#FFFFFF]/20 text-[#E4E4E7]">
            <Icon icon="simple-icons:discord" className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-semibold text-white">Discord</span>
            <span className="block truncate text-[11px] text-zinc-400">Join the community</span>
          </span>
          <Icon
            icon="solar:arrow-right-up-linear"
            className="h-4 w-4 flex-shrink-0 text-zinc-500 transition-colors group-hover:text-[#E4E4E7]"
          />
        </button>

        {/* Webstore */}
        <button
          type="button"
          onClick={() => void open(VAPOUR_BRAND.storeUrl)}
          className="group flex items-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.025] px-3.5 py-3 text-left transition-colors hover:border-[#FFFFFF]/40 hover:bg-[#FFFFFF]/[0.06]"
        >
          <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-white/[0.06] text-zinc-200">
            <Icon icon="solar:shop-2-bold" className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-semibold text-white">Vapour Webstore</span>
            <span className="block truncate text-[11px] text-zinc-500">Capes and cosmetics</span>
          </span>
          <Icon
            icon="solar:arrow-right-up-linear"
            className="h-4 w-4 flex-shrink-0 text-zinc-600 transition-colors group-hover:text-[#E4E4E7]"
          />
        </button>
      </div>

      {/* Partner servers */}
      <div className="mt-4 flex items-center px-0.5">
        <h2 className="font-smallcaps text-[11px] tracking-[0.16em] text-zinc-400">
          Partnered Servers
        </h2>
      </div>

      <div className="mt-2 flex flex-col gap-1.5">
        {PARTNER_SERVERS.slice(0, 5).map((server) => (
          <PartnerServerCard key={server.id} server={server} compact />
        ))}
      </div>
    </aside>
  );
}
