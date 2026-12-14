import { useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import { motion } from "framer-motion";
import { cn } from "../../lib/utils";
import { CreditsModal } from "../modals/CreditsModal";

export interface NavItem {
  id: string;
  label: string;
  icon: string;
  badge?: number;
  disabled?: boolean;
}

interface VerticalNavbarProps {
  items: NavItem[];
  activeItem?: string;
  onItemClick: (id: string) => void;
  className?: string;
}

export function VerticalNavbar({
  items,
  activeItem,
  onItemClick,
  className,
}: VerticalNavbarProps) {
  const [active, setActive] = useState(activeItem || items[0]?.id);
  const [isCreditsOpen, setIsCreditsOpen] = useState(false);

  useEffect(() => {
    if (activeItem) {
      setActive(activeItem);
    }
  }, [activeItem]);

  const handleSelect = (id: string) => {
    setActive(id);
    onItemClick(id);
  };

  return (
    <>
      <aside
        aria-label="Primary Navigation"
        className={cn(
          "relative w-[76px] h-full flex-shrink-0 flex flex-col items-center justify-between py-3.5 z-30",
          "bg-[#08090B]/95 border-r border-[rgba(var(--accent-rgb),0.16)]",
          className,
        )}
      >
        <div className="flex flex-col items-center gap-3 w-full">
          {/* Brand Emblem */}
          <button
            type="button"
            onClick={() => handleSelect("play")}
            aria-label="Vapour Client Home"
            className="group relative w-11 h-11 rounded-lg flex items-center justify-center transition-all duration-150 hover:scale-105 active:scale-95 bg-[rgba(var(--accent-rgb),0.08)] border border-[rgba(var(--accent-rgb),0.24)] hover:border-[rgba(var(--accent-rgb),0.55)]"
          >
            <img
              src="/vapour-logo.png"
              alt="Vapour Client"
              className="w-7 h-7 object-contain"
            />
          </button>

          <div className="w-8 h-px bg-[rgba(var(--accent-rgb),0.18)]" />

          {/* Primary Navigation Icons */}
          <nav className="flex flex-col items-center gap-1.5 w-full px-2">
            {items.map((item) => {
              const isSelected = active === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={item.disabled}
                  onClick={() => !item.disabled && handleSelect(item.id)}
                  aria-current={isSelected ? "page" : undefined}
                  className={cn(
                    "group relative w-full py-2 px-1 rounded-lg flex flex-col items-center justify-center gap-1 transition-all duration-150 border",
                    isSelected
                      ? "text-white border-[rgba(var(--accent-rgb),0.45)] bg-[rgba(var(--accent-rgb),0.15)]"
                      : "text-zinc-500 border-transparent hover:text-zinc-200 hover:bg-[rgba(var(--accent-rgb),0.06)]",
                    item.disabled && "opacity-40 cursor-not-allowed",
                  )}
                >
                  {isSelected && (
                    <motion.div
                      layoutId="vapour-mono-active-bar"
                      transition={{ type: "spring", stiffness: 420, damping: 32 }}
                      className="absolute -left-2 top-2 bottom-2 w-[3px] rounded-r-full bg-[var(--accent)] shadow-[0_0_10px_var(--accent-shadow)]"
                    />
                  )}

                  <Icon
                    icon={item.icon}
                    className={cn(
                      "w-[19px] h-[19px] transition-transform duration-150 group-hover:scale-105",
                      isSelected ? "text-[var(--accent-light)]" : "text-current",
                    )}
                  />
                  <span
                    className={cn(
                      "font-smallcaps text-[10px] leading-none tracking-wider",
                      isSelected ? "text-white" : "text-zinc-500 group-hover:text-zinc-300",
                    )}
                  >
                    {item.label}
                  </span>

                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="absolute top-1 right-1 min-w-[15px] h-[15px] px-1 rounded-full bg-[var(--accent)] text-[var(--accent-contrast)] text-[9px] font-bold flex items-center justify-center">
                      {item.badge > 9 ? "9+" : item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Utility Actions */}
        <div className="flex flex-col items-center gap-1.5 w-full px-2">
          <div className="w-8 h-px bg-[rgba(var(--accent-rgb),0.18)] mb-0.5" />

          <button
            type="button"
            onClick={() => onItemClick("settings")}
            aria-label="Settings"
            className={cn(
              "group w-full py-2 px-1 rounded-lg flex flex-col items-center justify-center gap-1 border transition-colors",
              active === "settings"
                ? "text-white bg-[rgba(var(--accent-rgb),0.15)] border-[rgba(var(--accent-rgb),0.45)]"
                : "text-zinc-500 border-transparent hover:text-zinc-200 hover:bg-[rgba(var(--accent-rgb),0.06)]",
            )}
          >
            <Icon
              icon="solar:settings-bold"
              className="w-[18px] h-[18px] transition-transform duration-200 group-hover:rotate-45"
            />
            <span className="font-smallcaps text-[10px] leading-none tracking-wider">
              Settings
            </span>
          </button>

          <button
            type="button"
            onClick={() => setIsCreditsOpen(true)}
            title="About & GPL-3.0 Credits"
            className="w-full py-1.5 px-1 rounded-lg flex flex-col items-center justify-center gap-0.5 text-zinc-600 hover:text-zinc-300 hover:bg-white/[0.04] transition-colors"
          >
            <Icon icon="solar:info-circle-bold" className="w-4 h-4" />
            <span className="font-smallcaps text-[9px] leading-none tracking-wide">
              About
            </span>
          </button>
        </div>
      </aside>

      <CreditsModal
        isOpen={isCreditsOpen}
        onClose={() => setIsCreditsOpen(false)}
      />
    </>
  );
}
