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
          "relative w-[72px] h-full flex-shrink-0 flex flex-col items-center justify-between py-4 z-30",
          "bg-[#0B0D12]/90 backdrop-blur-2xl border-r border-white/[0.07]",
          className,
        )}
      >
        {/* Top Brand Emblem */}
        <div className="flex flex-col items-center gap-4 w-full">
          <button
            type="button"
            onClick={() => handleSelect("play")}
            aria-label="Vapour Client Home"
            className="no-radius group relative w-11 h-11 rounded-xl flex items-center justify-center transition-transform duration-200 hover:scale-105 active:scale-95"
            style={{
              background:
                "linear-gradient(145deg, rgba(56,189,248,0.16), rgba(129,140,248,0.12))",
              border: "1px solid rgba(56,189,248,0.28)",
              boxShadow: "0 8px 24px -10px rgba(56,189,248,0.5)",
            }}
          >
            <img
              src="/vapour-logo.svg"
              alt="Vapour Client"
              className="w-7 h-7 object-contain drop-shadow-[0_0_10px_rgba(56,189,248,0.45)]"
            />
          </button>

          <div className="w-7 h-px bg-gradient-to-r from-transparent via-white/15 to-transparent" />

          {/* Primary Navigation Icons */}
          <nav className="flex flex-col items-center gap-2.5 w-full px-2.5">
            {items.map((item) => {
              const isSelected = active === item.id;
              return (
                <div key={item.id} className="relative group w-full flex justify-center">
                  <button
                    type="button"
                    disabled={item.disabled}
                    onClick={() => !item.disabled && handleSelect(item.id)}
                    aria-label={item.label}
                    aria-current={isSelected ? "page" : undefined}
                    className={cn(
                      "no-radius relative w-12 h-11 rounded-xl flex items-center justify-center transition-colors duration-150",
                      isSelected
                        ? "text-white"
                        : "text-slate-400 hover:text-slate-100 hover:bg-white/[0.05]",
                      item.disabled && "opacity-40 cursor-not-allowed",
                    )}
                  >
                    {isSelected && (
                      <motion.div
                        layoutId="vapour-rail-pill"
                        transition={{ type: "spring", stiffness: 420, damping: 32 }}
                        className="absolute inset-0 rounded-xl"
                        style={{
                          background:
                            "linear-gradient(135deg, rgba(56,189,248,0.22) 0%, rgba(129,140,248,0.18) 100%)",
                          border: "1px solid rgba(56,189,248,0.4)",
                          boxShadow:
                            "0 6px 20px -8px rgba(56,189,248,0.55), inset 0 1px 0 rgba(255,255,255,0.14)",
                        }}
                      />
                    )}

                    {isSelected && (
                      <span
                        aria-hidden
                        className="absolute -left-2.5 top-2.5 bottom-2.5 w-[3px] rounded-r-full bg-gradient-to-b from-[#38BDF8] to-[#818CF8]"
                      />
                    )}

                    <Icon
                      icon={item.icon}
                      className={cn(
                        "relative z-10 w-[21px] h-[21px] transition-transform duration-150 group-hover:scale-105",
                        isSelected ? "text-[#38BDF8]" : "text-current",
                      )}
                    />

                    {item.badge !== undefined && item.badge > 0 && (
                      <span className="absolute top-1.5 right-1.5 z-20 min-w-[16px] h-4 px-1 rounded-full bg-[#38BDF8] text-[#0B0D12] text-[10px] font-bold flex items-center justify-center">
                        {item.badge > 9 ? "9+" : item.badge}
                      </span>
                    )}
                  </button>

                  {/* Floating Rail Tooltip */}
                  <div
                    role="tooltip"
                    className="pointer-events-none absolute left-full ml-3 top-1/2 -translate-y-1/2 px-2.5 py-1.5 rounded-lg bg-[#111520]/95 backdrop-blur-xl border border-white/10 text-xs font-medium text-slate-100 whitespace-nowrap opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-150 shadow-xl z-50"
                  >
                    {item.label}
                  </div>
                </div>
              );
            })}
          </nav>
        </div>

        {/* Bottom Utility Rail */}
        <div className="flex flex-col items-center gap-2.5 w-full px-2.5">
          <div className="w-7 h-px bg-gradient-to-r from-transparent via-white/10 to-transparent mb-1" />

          {/* Settings */}
          <div className="relative group w-full flex justify-center">
            <button
              type="button"
              onClick={() => onItemClick("settings")}
              aria-label="Settings"
              className={cn(
                "no-radius relative w-12 h-11 rounded-xl flex items-center justify-center transition-colors duration-150",
                active === "settings"
                  ? "text-[#38BDF8] bg-[#38BDF8]/15 border border-[#38BDF8]/35"
                  : "text-slate-400 hover:text-slate-100 hover:bg-white/[0.05]",
              )}
            >
              <Icon
                icon="solar:settings-bold"
                className="w-[21px] h-[21px] transition-transform duration-200 group-hover:rotate-45"
              />
            </button>
            <div
              role="tooltip"
              className="pointer-events-none absolute left-full ml-3 top-1/2 -translate-y-1/2 px-2.5 py-1.5 rounded-lg bg-[#111520]/95 backdrop-blur-xl border border-white/10 text-xs font-medium text-slate-100 whitespace-nowrap opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-150 shadow-xl z-50"
            >
              Settings
            </div>
          </div>

          {/* Credits & License */}
          <div className="relative group w-full flex justify-center">
            <button
              type="button"
              onClick={() => setIsCreditsOpen(true)}
              aria-label="About & GPL-3.0 Credits"
              className="no-radius w-12 h-10 rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-200 hover:bg-white/[0.05] transition-colors"
            >
              <Icon icon="solar:info-circle-bold" className="w-[19px] h-[19px]" />
            </button>
            <div
              role="tooltip"
              className="pointer-events-none absolute left-full ml-3 top-1/2 -translate-y-1/2 px-2.5 py-1.5 rounded-lg bg-[#111520]/95 backdrop-blur-xl border border-white/10 text-xs font-medium text-slate-100 whitespace-nowrap opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-150 shadow-xl z-50"
            >
              About Vapour
            </div>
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
