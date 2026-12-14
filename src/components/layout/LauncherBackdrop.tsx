import type { CSSProperties } from "react";
import { useThemeStore } from "../../store/useThemeStore";
import { BackgroundEffect } from "../effects/BackgroundEffect";

export const LAUNCHER_BASE_COLOR = "#08090B";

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
        "radial-gradient(65% 45% at 20% 0%, rgba(255, 255, 255, 0.04) 0%, transparent 72%), radial-gradient(50% 45% at 85% 100%, rgba(255, 255, 255, 0.03) 0%, transparent 75%)",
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
      {/* Subtle monochrome top illumination */}
      <div
        className="absolute -top-40 left-1/4 w-[580px] h-[580px] rounded-full opacity-20 blur-[120px]"
        style={{
          background:
            "radial-gradient(circle, rgba(255, 255, 255, 0.22) 0%, rgba(255, 255, 255, 0) 70%)",
        }}
      />

      {/* Subtle architectural dot matrix */}
      <div
        className="absolute inset-0 opacity-[0.12]"
        style={{
          backgroundImage:
            "radial-gradient(rgba(255, 255, 255, 0.28) 1px, transparent 1px)",
          backgroundSize: "24px 24px",
        }}
      />

      {/* Crisp top hairline shimmer */}
      <div
        className="absolute inset-x-0 top-0 h-px opacity-30"
        style={{
          background:
            "linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.45) 50%, transparent 100%)",
        }}
      />

      {showEffects && (
        <div className="absolute inset-0 opacity-50 grayscale">
          <BackgroundEffect />
        </div>
      )}
    </div>
  );
}
