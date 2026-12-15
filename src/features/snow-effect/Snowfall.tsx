import { useEffect, useMemo, useRef } from "react";
import { isMobile } from "../../lib/platform";
import { useQualitySettingsStore } from "../../store/quality-settings-store";
import { useSnowEffectStore } from "../../store/snow-effect-store";
import { createSnowflakes, snowflakeCount } from "./snowflakes";
import "./snowfall.css";

interface SnowfallProps {
  className?: string;
  alwaysOn?: boolean;
}

interface FlakeParticle {
  xFrac: number;
  y: number;
  size: number;
  opacity: number;
  speed: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  angle: number;
  rotSpeed: number;
  icy: boolean;
}

function drawCrystal(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  angle: number,
  opacity: number,
  icy: boolean,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.globalAlpha = opacity;

  const rgb = icy ? "210, 238, 255" : "255, 255, 255";
  ctx.strokeStyle = `rgb(${rgb})`;
  ctx.lineCap = "round";
  ctx.lineWidth = Math.max(1, radius * 0.12);

  if (radius >= 8) {
    ctx.shadowColor = `rgba(${rgb}, 0.55)`;
    ctx.shadowBlur = Math.min(8, radius * 0.45);
  }

  for (let arm = 0; arm < 6; arm++) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -radius);

    if (radius >= 6) {
      const b1 = -radius * 0.56;
      const bLen = radius * 0.28;
      ctx.moveTo(0, b1);
      ctx.lineTo(-bLen * 0.7, b1 - bLen * 0.65);
      ctx.moveTo(0, b1);
      ctx.lineTo(bLen * 0.7, b1 - bLen * 0.65);
    }

    ctx.stroke();
    ctx.rotate(Math.PI / 3);
  }

  ctx.beginPath();
  ctx.arc(0, 0, Math.max(1, radius * 0.14), 0, Math.PI * 2);
  ctx.fillStyle = `rgb(${rgb})`;
  ctx.fill();
  ctx.restore();
}

export function Snowfall({ className = "", alwaysOn = false }: SnowfallProps) {
  const isEnabled = useSnowEffectStore((s) => s.isEnabled);
  const qualityLevel = useQualitySettingsStore((s) => s.qualityLevel);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const flakes = useMemo(
    () => createSnowflakes(snowflakeCount(qualityLevel, isMobile), Math.random),
    [qualityLevel],
  );

  const active = isEnabled || alwaysOn;

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const particles: FlakeParticle[] = flakes.map((f, idx) => {
      const startFrac = Math.abs(f.delay / f.duration) % 1;
      return {
        xFrac: f.x / 100,
        y: startFrac * (height + f.size * 2) - f.size,
        size: f.size,
        opacity: f.opacity,
        speed: Math.max(38, 920 / f.duration),
        swayAmp: 10 + (f.size / 34) * 16,
        swayFreq: (Math.PI * 2) / Math.max(2.5, f.swayDuration),
        phase: idx * 0.73,
        angle: (idx * 0.9) % (Math.PI * 2),
        rotSpeed: (idx % 2 === 0 ? 1 : -1) * (0.35 + (f.size / 34) * 0.55),
        icy: idx % 4 === 0,
      };
    });

    let rafId = 0;
    let lastTime = performance.now();
    let elapsed = 0;

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      elapsed += dt;

      ctx.clearRect(0, 0, width, height);

      for (const p of particles) {
        p.y += p.speed * dt;
        p.angle += p.rotSpeed * dt;

        if (p.y > height + p.size) {
          p.y = -p.size;
        }

        const x = p.xFrac * width + Math.sin(elapsed * p.swayFreq + p.phase) * p.swayAmp;
        drawCrystal(ctx, x, p.y, p.size * 0.45, p.angle, p.opacity, p.icy);
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
    };
  }, [active, flakes]);

  if (!active) return null;

  return (
    <div
      className={`snowfall pointer-events-none fixed inset-0 z-40 overflow-hidden ${className}`}
      aria-hidden
    >
      <canvas ref={canvasRef} className="block w-full h-full" />
    </div>
  );
}
