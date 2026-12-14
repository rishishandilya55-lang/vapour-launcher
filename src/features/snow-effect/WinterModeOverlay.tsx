import { Snowfall } from "./Snowfall";
import { isWinterSeason } from "../../utils/winter-season";
import { useSnowEffectStore } from "../../store/snow-effect-store";

interface GarlandBulb {
  x: number;
  y: number;
  color: string;
  delay: string;
}

const GARLAND_BULBS: GarlandBulb[] = [
  { x: 4, y: 12, color: "#ef4444", delay: "0s" },
  { x: 11, y: 15, color: "#22c55e", delay: "0.4s" },
  { x: 18, y: 13, color: "#fbbf24", delay: "0.9s" },
  { x: 25, y: 16, color: "#7dd3fc", delay: "1.3s" },
  { x: 32, y: 13, color: "#ef4444", delay: "0.6s" },
  { x: 39, y: 15, color: "#22c55e", delay: "1.7s" },
  { x: 46, y: 12, color: "#fbbf24", delay: "0.2s" },
  { x: 54, y: 15, color: "#ef4444", delay: "1.1s" },
  { x: 61, y: 13, color: "#7dd3fc", delay: "1.9s" },
  { x: 68, y: 16, color: "#22c55e", delay: "0.5s" },
  { x: 75, y: 13, color: "#fbbf24", delay: "1.4s" },
  { x: 82, y: 15, color: "#ef4444", delay: "0.8s" },
  { x: 89, y: 12, color: "#22c55e", delay: "1.6s" },
  { x: 96, y: 15, color: "#fbbf24", delay: "0.3s" },
];

export function WinterModeOverlay() {
  const isEnabled = useSnowEffectStore((s) => s.isEnabled);
  const seasonActive = isWinterSeason();

  if (!seasonActive || !isEnabled) {
    return null;
  }

  return (
    <div
      className="winter-mode-overlay pointer-events-none fixed inset-0 z-40 overflow-hidden select-none"
      aria-hidden
    >
      {/* Subtle frost corner glow & holiday ambiance */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(60% 24% at 12% 0%, rgba(186, 230, 253, 0.08) 0%, transparent 70%), radial-gradient(55% 24% at 88% 0%, rgba(239, 68, 68, 0.05) 0%, transparent 72%), radial-gradient(70% 18% at 50% 100%, rgba(34, 197, 94, 0.04) 0%, transparent 75%)",
        }}
      />

      {/* Top holiday fairy-light strand */}
      <div className="absolute top-0 inset-x-0 h-7">
        <svg
          className="w-full h-7 overflow-visible"
          viewBox="0 0 100 22"
          preserveAspectRatio="none"
        >
          <path
            d="M 0,4 Q 12.5,18 25,6 Q 37.5,18 50,6 Q 62.5,18 75,6 Q 87.5,18 100,4"
            fill="none"
            stroke="rgba(34, 197, 94, 0.28)"
            strokeWidth="0.35"
          />
        </svg>

        {GARLAND_BULBS.map((bulb, index) => (
          <span
            key={index}
            className="winter-garland-bulb"
            style={{
              left: `${bulb.x}%`,
              top: `${bulb.y}px`,
              backgroundColor: bulb.color,
              boxShadow: `0 0 8px ${bulb.color}, 0 0 14px ${bulb.color}`,
              animationDelay: bulb.delay,
            }}
          />
        ))}
      </div>

      {/* Falling crystalline snowflakes */}
      <Snowfall alwaysOn className="z-40" />
    </div>
  );
}
