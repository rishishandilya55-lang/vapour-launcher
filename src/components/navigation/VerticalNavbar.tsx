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
          "relative w-[68px] h-full flex-shrink-0 flex flex-col items-center justify-between py-3.5 z-30",
          "bg-[#0B0C0F]",
          className,
        )}
      >
        {/* Floating pill rail */}
        <div className="flex flex-col items-center gap-3">
          <button
            type="button"
            onClick={() => handleSelect("play")}
            aria-label="Vapour Client Home"
            className="group relative w-11 h-11 rounded-[14px] flex items-center justify-center transition-all duration-150 hover:scale-105 active:scale-95"
          >
            <img
              src="/vapour-logo.png"
              alt="Vapour Client"
              className="w-8 h-8 object-contain"
            />
          </button>

          <nav className="flex flex-col items-center gap-1.5 p-1.5 rounded-full bg-white/[0.035] border border-white/[0.06]">
            {items.map((item) => {
              const isSelected = active === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={item.disabled}
                  onClick={() => !item.disabled && handleSelect(item.id)}
                  aria-current={isSelected ? "page" : undefined}
                  aria-label={item.label}
                  title={item.label}
                  className={cn(
                    "group relative w-10 h-10 rounded-full flex items-center justify-center transition-all duration-150",
                    isSelected
                      ? "text-white bg-white/[0.13]"
                      : "text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.06]",
                    item.disabled && "opacity-40 cursor-not-allowed",
                  )}
                >
                  {isSelected && (
                    <motion.span
                      layoutId="vapour-mono-active-pill"
                      transition={{ type: "spring", stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-full bg-white/[0.12] ring-1 ring-white/20"
                    />
                  )}
                  <Icon
                    icon={item.icon}
                    className={cn(
                      "relative w-[19px] h-[19px] transition-transform duration-150 group-hover:scale-105",
                      isSelected ? "text-white" : "text-current",
                    )}
                  />

                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full bg-[var(--accent)] text-[var(--accent-contrast)] text-[9px] font-bold flex items-center justify-center">
                      {item.badge > 9 ? "9+" : item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom utility actions */}
        <div className="flex flex-col items-center gap-1.5">
          <div className="flex flex-col items-center gap-1.5 p-1.5 rounded-full bg-white/[0.035] border border-white/[0.06]">
            <button
              type="button"
              onClick={() => onItemClick("settings")}
              aria-label="Settings"
              title="Settings"
              className={cn(
                "group relative w-10 h-10 rounded-full flex items-center justify-center transition-colors",
                active === "settings"
                  ? "text-white bg-white/[0.13]"
                  : "text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.06]",
              )}
            >
              <Icon
                icon="solar:settings-bold"
                className="w-[18px] h-[18px] transition-transform duration-200 group-hover:rotate-45"
              />
            </button>

            <button
              type="button"
              onClick={() => setIsCreditsOpen(true)}
              title="About & GPL-3.0 Credits"
              aria-label="About"
              className="w-10 h-10 rounded-full flex items-center justify-center text-zinc-600 hover:text-zinc-300 hover:bg-white/[0.06] transition-colors"
            >
              <Icon icon="solar:info-circle-bold" className="w-[18px] h-[18px]" />
            </button>
          </div>
        </div>
      </aside>

      <CreditsModal
        isOpen={isCreditsOpen}
        onClose={() => setIsCreditsOpen(false)}
      />
    </>
  );
}
