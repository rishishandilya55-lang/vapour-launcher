import { useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { cn } from "../../lib/utils";
import { useMinecraftAuthStore } from "../../store/minecraft-auth-store";
import { RunningInstancesIndicator } from "../process/RunningInstancesIndicator";
import { PlayerHead } from "../common/PlayerHead";
import { Dropdown } from "../ui/dropdown/Dropdown";
import { MinecraftAccountManager } from "../account/MinecraftAccountManager";

interface UserProfileBarProps {
  className?: string;
}

export function UserProfileBar({ className }: UserProfileBarProps) {
  const { activeAccount } = useMinecraftAuthStore();
  const [isAccountDropdownOpen, setIsAccountDropdownOpen] = useState(false);
  const accountTriggerRef = useRef<HTMLButtonElement>(null);

  const displayName =
    activeAccount?.minecraft_username || activeAccount?.username || "Sign In";

  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <RunningInstancesIndicator />

      <div className="relative">
        <button
          ref={accountTriggerRef}
          type="button"
          onClick={() => setIsAccountDropdownOpen((prev) => !prev)}
          className={cn(
            "no-radius group flex items-center gap-2.5 h-9 pl-1.5 pr-3 rounded-lg transition-all duration-150",
            activeAccount
              ? "bg-white/[0.07] hover:bg-white/[0.12] border border-white/15 hover:border-white/30 text-white"
              : "bg-white text-[#090A0D] hover:bg-zinc-200 border border-white font-semibold",
          )}
        >
          {activeAccount ? (
            <div className="relative flex-shrink-0 w-6 h-6 rounded overflow-hidden ring-1 ring-white/25">
              <PlayerHead
                uuid={activeAccount.id}
                username={displayName}
                size={24}
              />
            </div>
          ) : (
            <div className="w-6 h-6 rounded bg-black/10 flex items-center justify-center">
              <Icon icon="solar:user-bold" className="w-3.5 h-3.5 text-[#090A0D]" />
            </div>
          )}

          <div className="flex items-center gap-1.5 max-w-[140px]">
            {activeAccount && (
              <span className="w-1.5 h-1.5 rounded-full bg-white flex-shrink-0" />
            )}
            <span className="text-xs font-medium tracking-wide truncate">
              {displayName}
            </span>
          </div>

          <Icon
            icon="solar:alt-arrow-down-bold"
            className={cn(
              "w-3.5 h-3.5 transition-transform duration-150",
              activeAccount ? "text-zinc-400" : "text-zinc-700",
              isAccountDropdownOpen && "rotate-180",
            )}
          />
        </button>

        <Dropdown
          isOpen={isAccountDropdownOpen}
          onClose={() => setIsAccountDropdownOpen(false)}
          triggerRef={accountTriggerRef}
          width={320}
        >
          <MinecraftAccountManager
            onClose={() => setIsAccountDropdownOpen(false)}
            isInDropdown
          />
        </Dropdown>
      </div>
    </div>
  );
}
