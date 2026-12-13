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
          "relative w-[84px] h-full flex-shrink-0 flex flex-col items-center justify-between py-4 z-30",
          "bg-[#0B0D12]/92 backdrop-blur-xl border-r border-white/[0.08]",
          className,
        )}
      >
        <div className="flex flex-col items-center gap-3 w-full">
          {/* Brand Emblem */}
          <button
            type="button"
            onClick={() => handleSelect("play")}
            aria-label="Vapour Client Home"
            className="group relative w-12 h-12 rounded-lg flex items-center justify-center transition-transform duration-150 hover:scale-105 active:scale-95"
            style={{
              background:
                "linear-gradient(155deg, rgba(56,189,248,0.16), rgba(129,140,248,0.12))",
              border: "1px solid rgba(56,189,248,0.32)",
              boxShadow: "0 6px 20px -10px rgba(56,189,248,0.55)",
            }}
          >
            <img
              src="/vapour-logo.svg"
              alt="Vapour Client"
              className="w-7 h-7 object-contain drop-shadow-[0_0_8px_rgba(56,189,248,0.5)]"
            />
          </button>

          <div className="w-10 h-px bg-white/10 my-0.5" />

          {/* Main Navigation Buttons (NoRisk proportions + Vapour glow) */}
          <nav className="flex flex-col items-center gap-2 w-full px-2">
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
                    "group relative w-full py-2.5 px-1 rounded-lg flex flex-col items-center justify-center gap-1 transition-all duration-150 border",
                    isSelected
                      ? "text-white border-[#38BDF8]/45 border-b-2 border-b-[#38BDF8]"
                      : "text-slate-400 border-transparent hover:text-white hover:bg-white/[0.05] hover:border-white/[0.08]",
                    item.disabled && "opacity-40 cursor-not-allowed",
                  )}
                >
                  {isSelected && (
                    <motion.div
                      layoutId="vapour-nav-active"
                      transition={{ type: "spring", stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-lg pointer-events-none"
                      style={{
                        background:
                          "linear-gradient(180deg, rgba(56,189,248,0.18) 0%, rgba(129,140,248,0.12) 100%)",
                      }}
                    />
                  )}

                  <Icon
                    icon={item.icon}
                    className={cn(
                      "relative z-10 w-5 h-5 transition-transform duration-150 group-hover:scale-105",
                      isSelected ? "text-[#38BDF8]" : "text-current",
                    )}
                  />
                  <span
                    className={cn(
                      "relative z-10 font-smallcaps text-[11px] leading-none tracking-wider",
                      isSelected ? "text-white" : "text-slate-400 group-hover:text-slate-200",
                    )}
                  >
                    {item.label}
                  </span>

                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="absolute top-1.5 right-1.5 z-20 min-w-[16px] h-4 px-1 rounded-full bg-[#38BDF8] text-[#0B0D12] text-[10px] font-bold flex items-center justify-center">
                      {item.badge > 9 ? "9+" : item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Utility Actions */}
        <div className="flex flex-col items-center gap-2 w-full px-2">
          <div className="w-10 h-px bg-white/10 mb-0.5" />

          <button
            type="button"
            onClick={() => onItemClick("settings")}
            className={cn(
              "group w-full py-2 px-1 rounded-lg flex flex-col items-center justify-center gap-1 border transition-colors",
              active === "settings"
                ? "text-white bg-[#38BDF8]/15 border-[#38BDF8]/40"
                : "text-slate-400 border-transparent hover:text-white hover:bg-white/[0.05]",
            )}
          >
            <Icon
              icon="solar:settings-bold"
              className="w-5 h-5 transition-transform duration-200 group-hover:rotate-45"
            />
            <span className="font-smallcaps text-[10px] leading-none tracking-wider">
              Settings
            </span>
          </button>

          <button
            type="button"
            onClick={() => setIsCreditsOpen(true)}
            title="About & GPL-3.0 Credits"
            className="w-full py-1.5 px-1 rounded-lg flex items-center justify-center gap-1 text-slate-500 hover:text-slate-200 hover:bg-white/[0.05] transition-colors"
          >
            <Icon icon="solar:info-circle-bold" className="w-4 h-4" />
            <span className="font-smallcaps text-[10px] leading-none">About</span>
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
