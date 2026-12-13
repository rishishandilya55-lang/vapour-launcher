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
            "no-radius group flex items-center gap-2.5 h-9 pl-1.5 pr-3 rounded-xl transition-all duration-150",
            "bg-[#111520]/85 hover:bg-[#161C2C] backdrop-blur-xl",
            "border border-white/[0.09] hover:border-[#38BDF8]/40",
            "text-slate-100 shadow-[0_8px_20px_-12px_rgba(0,0,0,0.85)]",
          )}
        >
          {activeAccount ? (
            <div className="relative flex-shrink-0 w-6 h-6 rounded-md overflow-hidden ring-1 ring-white/15">
              <PlayerHead
                uuid={activeAccount.id}
                username={displayName}
                size={24}
              />
            </div>
          ) : (
            <div className="w-6 h-6 rounded-md bg-gradient-to-tr from-[#38BDF8]/25 to-[#818CF8]/25 border border-[#38BDF8]/30 flex items-center justify-center">
              <Icon icon="solar:user-bold" className="w-3.5 h-3.5 text-[#38BDF8]" />
            </div>
          )}

          <div className="flex items-center gap-2 max-w-[140px]">
            <span
              className={cn(
                "w-1.5 h-1.5 rounded-full flex-shrink-0",
                activeAccount ? "bg-emerald-400 shadow-[0_0_8px_#34d399]" : "bg-amber-400",
              )}
            />
            <span className="text-xs font-medium tracking-wide truncate">
              {displayName}
            </span>
          </div>

          <Icon
            icon="solar:alt-arrow-down-bold"
            className={cn(
              "w-3.5 h-3.5 text-slate-400 transition-transform duration-150",
              isAccountDropdownOpen && "rotate-180 text-[#38BDF8]",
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
