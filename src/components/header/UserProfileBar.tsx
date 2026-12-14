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
              ? "bg-[rgba(var(--accent-rgb),0.08)] hover:bg-[rgba(var(--accent-rgb),0.15)] border border-[rgba(var(--accent-rgb),0.22)] hover:border-[rgba(var(--accent-rgb),0.48)] text-white"
              : "bg-[var(--accent)] text-[var(--accent-contrast)] hover:opacity-90 border border-[var(--accent-light)] font-semibold",
          )}
        >
          {activeAccount ? (
            <div className="relative flex-shrink-0 w-6 h-6 rounded overflow-hidden ring-1 ring-[rgba(var(--accent-rgb),0.35)]">
              <PlayerHead
                uuid={activeAccount.id}
                username={displayName}
                size={24}
              />
            </div>
          ) : (
            <div className="w-6 h-6 rounded bg-black/15 flex items-center justify-center">
              <Icon icon="solar:user-bold" className="w-3.5 h-3.5" />
            </div>
          )}

          <div className="flex items-center gap-1.5 max-w-[165px]">
            {activeAccount && (
              <span
                className={cn(
                  "w-1.5 h-1.5 rounded-full flex-shrink-0",
                  activeAccount.auth_flow === "Offline"
                    ? "border border-[var(--accent-light)] bg-transparent"
                    : "bg-[var(--accent)] shadow-[0_0_6px_var(--accent)]",
                )}
                title={
                  activeAccount.auth_flow === "Offline"
                    ? "Offline account"
                    : "Microsoft account"
                }
              />
            )}
            <span className="text-xs font-medium tracking-wide truncate">
              {displayName}
            </span>
            {activeAccount?.auth_flow === "Offline" && (
              <span className="text-[10px] uppercase tracking-wider text-zinc-400 flex-shrink-0">
                Offline
              </span>
            )}
          </div>

          <Icon
            icon="solar:alt-arrow-down-bold"
            className={cn(
              "w-3.5 h-3.5 transition-transform duration-150",
              activeAccount ? "text-zinc-300" : "opacity-80",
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
