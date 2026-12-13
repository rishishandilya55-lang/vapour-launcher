import type { CSSProperties } from "react";
import { useThemeStore } from "../../store/useThemeStore";
import { BackgroundEffect } from "../effects/BackgroundEffect";

export const LAUNCHER_BASE_COLOR = "#0B0D12";

export function useLauncherSurface(_activeTab: string): {
  style: CSSProperties;
  shouldShowEffects: boolean;
} {
  const staticBackground = useThemeStore((s) => s.staticBackground);
  const isBackgroundAnimationEnabled = useThemeStore(
    (s) => s.isBackgroundAnimationEnabled,
  );

  return {
    style: {
      backgroundColor: LAUNCHER_BASE_COLOR,
      backgroundImage:
        "radial-gradient(60% 45% at 15% 0%, rgba(56, 189, 248, 0.08) 0%, transparent 70%), radial-gradient(55% 50% at 90% 100%, rgba(129, 140, 248, 0.07) 0%, transparent 75%)",
    },
    shouldShowEffects: !staticBackground && isBackgroundAnimationEnabled,
  };
}

export function LauncherBackdrop({
  activeTab: _activeTab,
  showEffects,
}: {
  activeTab: string;
  showEffects: boolean;
}) {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 overflow-hidden select-none z-0"
    >
      {/* Primary cyan mist bloom */}
      <div
        className="absolute -top-36 -left-24 w-[520px] h-[520px] rounded-full opacity-25 blur-[110px]"
        style={{
          background:
            "radial-gradient(circle, rgba(56, 189, 248, 0.36) 0%, rgba(56, 189, 248, 0) 72%)",
        }}
      />

      {/* Secondary indigo-violet mist bloom */}
      <div
        className="absolute -bottom-44 -right-20 w-[560px] h-[560px] rounded-full opacity-25 blur-[120px]"
        style={{
          background:
            "radial-gradient(circle, rgba(129, 140, 248, 0.32) 0%, rgba(129, 140, 248, 0) 72%)",
        }}
      />

      {/* Subtle dot lattice for depth */}
      <div
        className="absolute inset-0 opacity-[0.14]"
        style={{
          backgroundImage:
            "radial-gradient(rgba(148, 163, 184, 0.28) 1px, transparent 1px)",
          backgroundSize: "24px 24px",
        }}
      />

      {/* Subtle top edge highlight */}
      <div
        className="absolute inset-x-0 top-0 h-px opacity-40"
        style={{
          background:
            "linear-gradient(90deg, transparent 0%, rgba(56,189,248,0.45) 35%, rgba(129,140,248,0.45) 65%, transparent 100%)",
        }}
      />

      {showEffects && (
        <div className="absolute inset-0 opacity-60">
          <BackgroundEffect />
        </div>
      )}
    </div>
  );
}
