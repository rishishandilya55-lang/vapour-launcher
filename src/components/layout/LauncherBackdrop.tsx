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
        "radial-gradient(65% 45% at 18% 0%, rgba(var(--accent-rgb), 0.11) 0%, transparent 72%), radial-gradient(50% 45% at 88% 100%, rgba(var(--accent-rgb), 0.07) 0%, transparent 75%)",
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
      {/* Accent-reactive ambient illumination */}
      <div
        className="absolute -top-40 left-1/4 w-[620px] h-[620px] rounded-full opacity-25 blur-[130px]"
        style={{
          background:
            "radial-gradient(circle, rgba(var(--accent-rgb), 0.34) 0%, rgba(var(--accent-rgb), 0) 70%)",
        }}
      />

      {/* Architectural dot matrix */}
      <div
        className="absolute inset-0 opacity-[0.14]"
        style={{
          backgroundImage:
            "radial-gradient(rgba(var(--accent-rgb), 0.28) 1px, transparent 1px)",
          backgroundSize: "24px 24px",
        }}
      />

      {/* Crisp top hairline accent glow */}
      <div
        className="absolute inset-x-0 top-0 h-px opacity-45"
        style={{
          background:
            "linear-gradient(90deg, transparent 0%, rgba(var(--accent-rgb), 0.65) 50%, transparent 100%)",
        }}
      />

      {showEffects && (
        <div className="absolute inset-0 opacity-45">
          <BackgroundEffect />
        </div>
      )}
    </div>
  );
}
