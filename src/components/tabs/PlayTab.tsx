import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Icon } from "@iconify/react";
import { cn } from "../../lib/utils";
import { useProfileStore } from "../../store/profile-store";
import { useMinecraftAuthStore } from "../../store/minecraft-auth-store";
import { useLaunchStateStore, LaunchState } from "../../store/launch-state-store";
import { useProfileLaunch } from "../../hooks/useProfileLaunch";
import { useThemeStore } from "../../store/useThemeStore";
import { PlayerRig, PLAY_RIG_OUTLINE } from "../launcher/PlayerRig";
import { RetroGridEffect } from "../effects/RetroGridEffect";
import { DashboardBottom } from "../dashboard/DashboardBottom";
import { PartnerServerCard } from "../dashboard/PartnerServerCard";
import { PARTNER_SERVERS } from "../../config/vapour-brand";

const DEFAULT_VAPOUR_PROFILE_ID = "01950000-7661-706f-7572-313231340001";

export function PlayTab() {
  const navigate = useNavigate();
  const {
    profiles,
    selectedProfile,
    setSelectedProfile,
    loading: profilesLoading,
  } = useProfileStore();
  const activeAccount = useMinecraftAuthStore((s) => s.activeAccount);
  const staticBackground = useThemeStore((s) => s.staticBackground);
  const accentColor = useThemeStore((s) => s.accentColor);

  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const profileDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!selectedProfile && profiles.length > 0) {
      const preferred =
        profiles.find((p) => p.id === DEFAULT_VAPOUR_PROFILE_ID) ||
        profiles.find((p) => p.norisk_information?.is_main_version) ||
        profiles.find((p) => p.game_version === "1.21.4") ||
        profiles[0];
      if (preferred) {
        setSelectedProfile(preferred);
      }
    }
  }, [profiles, selectedProfile, setSelectedProfile]);

  const activeProfile = selectedProfile ?? profiles[0] ?? null;
  const profileId = activeProfile?.id ?? "";
  const isVapourSupported = Boolean(
    activeProfile &&
    activeProfile.game_version === "1.21.4" &&
    activeProfile.loader === "fabric",
  );

  const { handleLaunch, handleQuickPlayLaunch, isLaunching, statusMessage, launchState } =
    useProfileLaunch({
      profileId,
      onLaunchSuccess: () => {
        // Launch state updates via backend events
      },
    });

  const liveProfileState = useLaunchStateStore((s) =>
    profileId ? s.profiles[profileId] : undefined,
  );

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (
        profileDropdownRef.current &&
        !profileDropdownRef.current.contains(event.target as Node)
      ) {
        setIsProfileMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, []);

  const progressPct = useMemo(() => {
    const p = liveProfileState?.launchProgress ?? 0;
    if (p <= 0) return 0;
    return p <= 1 ? Math.round(p * 100) : Math.min(100, Math.round(p));
  }, [liveProfileState?.launchProgress]);

  const isRunning = launchState === LaunchState.RUNNING;
  const isBusy = isLaunching || launchState === LaunchState.LAUNCHING;
  const activeStepLabel = statusMessage || liveProfileState?.currentStep || "";

  const playerName =
    activeAccount?.minecraft_username || activeAccount?.username || "Steve";

  return (
    <div className="flex-1 min-h-0 h-full overflow-y-auto custom-scrollbar">
      <div className="min-h-full w-full max-w-6xl mx-auto px-6 py-5 flex flex-col gap-5">
        {/* Large Global-Themed Hero Launch Pad + Partnered Server Side Panel */}
        <div className="flex-1 min-h-[340px] flex flex-col lg:flex-row gap-5 items-stretch">
        <section className="vapour-launch-hero relative flex-1 min-w-0 min-h-[340px] rounded-2xl overflow-hidden flex flex-col">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 z-0 opacity-40"
          >
            <RetroGridEffect
              renderMode="both"
              isAnimationEnabled={!staticBackground}
              customGridLineColor={`${accentColor.value}2e`}
            />
          </div>

          <div
            aria-hidden
            className="pointer-events-none absolute -top-28 left-1/3 w-[520px] h-[340px] rounded-full blur-[110px] opacity-25"
            style={{
              background:
                "radial-gradient(circle, rgba(var(--accent-rgb), 0.55) 0%, transparent 72%)",
            }}
          />

          <div className="relative z-10 flex-1 px-8 py-6 flex flex-col justify-between gap-4">
            {/* Clean Top Bar: Profile Selector */}
            <div className="flex items-center justify-between gap-3">
              <div ref={profileDropdownRef} className="relative">
                <button
                  type="button"
                  onClick={() => setIsProfileMenuOpen((v) => !v)}
                  className="no-radius inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[rgba(var(--accent-rgb),0.1)] hover:bg-[rgba(var(--accent-rgb),0.18)] border border-[rgba(var(--accent-rgb),0.26)] hover:border-[rgba(var(--accent-rgb),0.5)] text-xs font-medium text-zinc-100 transition-colors"
                >
                  <Icon
                    icon="solar:layers-minimalistic-bold"
                    className="w-3.5 h-3.5 text-[var(--accent-light)]"
                  />
                  <span className="max-w-[200px] truncate">
                    {activeProfile
                      ? activeProfile.name
                      : profilesLoading
                        ? "Loading..."
                        : "Select Profile"}
                  </span>
                  <Icon
                    icon="solar:alt-arrow-down-bold"
                    className={cn(
                      "w-3 h-3 text-zinc-300 transition-transform",
                      isProfileMenuOpen && "rotate-180",
                    )}
                  />
                </button>

                {isProfileMenuOpen && profiles.length > 0 && (
                  <div className="vapour-glass absolute left-0 mt-2 w-72 rounded-xl p-1.5 z-50">
                    <div className="max-h-56 overflow-y-auto custom-scrollbar space-y-1">
                      {profiles.map((profile) => {
                        const selected = profile.id === activeProfile?.id;
                        return (
                          <button
                            key={profile.id}
                            type="button"
                            onClick={() => {
                              setSelectedProfile(profile);
                              setIsProfileMenuOpen(false);
                            }}
                            className={cn(
                              "w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-left text-xs transition-colors",
                              selected
                                ? "bg-[var(--accent)] text-[var(--accent-contrast)] font-semibold"
                                : "text-zinc-300 hover:bg-[rgba(var(--accent-rgb),0.12)]",
                            )}
                          >
                            <span className="truncate">{profile.name}</span>
                            <span
                              className={cn(
                                "ml-2 px-1.5 py-0.5 rounded text-[10px] font-mono flex-shrink-0",
                                selected
                                  ? "bg-black/20 text-[var(--accent-contrast)]"
                                  : "bg-black/40 text-zinc-400",
                              )}
                            >
                              {profile.game_version}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Spacious Hero Content */}
            <div className="grid grid-cols-1 lg:grid-cols-12 items-center gap-8 my-auto py-2">
              <div className="lg:col-span-7 flex flex-col items-start gap-5">
                <div className="flex flex-wrap items-center gap-3.5">
                  <h2 className="font-smallcaps text-5xl sm:text-6xl font-bold tracking-wider vapour-gradient-text leading-none">
                    Vapour
                  </h2>
                  <span className="px-3 py-1 rounded-full bg-[rgba(var(--accent-rgb),0.12)] border border-[rgba(var(--accent-rgb),0.28)] text-xs font-mono text-zinc-100">
                    {activeProfile ? `${activeProfile.game_version} ${activeProfile.loader}` : "1.21.4"}
                  </span>
                </div>

                {/* Prominent Split Launch Button */}
                <div className="w-full max-w-[440px] flex flex-col gap-3">
                  <div className="w-full launch-split flex items-stretch">
                    <button
                      type="button"
                      disabled={!activeProfile || profilesLoading}
                      onClick={() => void handleLaunch()}
                      className={cn(
                        "relative flex-1 h-[60px] px-6 border-2 border-b-4 rounded-l-xl flex items-center justify-center gap-3 transition-all duration-150 disabled:opacity-45 disabled:cursor-not-allowed active:translate-y-[2px] active:border-b-2",
                        isRunning
                          ? "bg-zinc-900 hover:bg-zinc-800 border-white/40 border-b-zinc-600 text-white"
                          : "vapour-gradient-btn",
                      )}
                    >
                      {isBusy ? (
                        <Icon icon="svg-spinners:ring-resize" className="w-5 h-5" />
                      ) : isRunning ? (
                        <Icon icon="solar:stop-circle-bold" className="w-5 h-5" />
                      ) : (
                        <Icon icon="solar:play-bold" className="w-5 h-5" />
                      )}
                      <span className="font-smallcaps text-2xl tracking-wider whitespace-nowrap leading-none">
                        {isBusy
                          ? "Launching..."
                          : isRunning
                            ? "Stop Game"
                            : isVapourSupported
                              ? "Launch 1.21.4"
                              : "Launch"}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={!activeProfile}
                      onClick={() =>
                        activeProfile
                          ? navigate(`/profilesv2/${activeProfile.id}`)
                          : navigate("/profiles")
                      }
                      title="Instance settings & mods"
                      className="w-[60px] h-[60px] border-2 border-b-4 border-l-0 rounded-r-xl flex items-center justify-center bg-[rgba(var(--accent-rgb),0.12)] hover:bg-[rgba(var(--accent-rgb),0.22)] border-[rgba(var(--accent-rgb),0.3)] border-b-[rgba(var(--accent-rgb),0.55)] text-white transition-all active:translate-y-[2px] active:border-b-2 disabled:opacity-45"
                    >
                      <Icon icon="solar:tuning-2-bold" className="w-5 h-5" />
                    </button>
                  </div>

                  {/* Progress shown only while launching or running */}
                  {(isBusy || isRunning) && (
                    <div className="space-y-1">
                      {isBusy && (
                        <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                          <div
                            className={cn(
                              "h-full rounded-full bg-[var(--accent)] transition-all duration-300",
                              progressPct === 0 && "w-1/3 animate-indeterminate",
                            )}
                            style={progressPct > 0 ? { width: `${progressPct}%` } : undefined}
                          />
                        </div>
                      )}
                      {activeStepLabel && (
                        <p className="text-[11px] text-zinc-300 truncate">
                          {activeStepLabel}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Right: Larger 3D PlayerRig */}
              <div className="lg:col-span-5 flex items-center justify-center relative min-h-[290px]">
                <img
                  src="/vapour-logo.png"
                  alt=""
                  aria-hidden
                  className="pointer-events-none absolute w-44 h-44 object-contain opacity-[0.1]"
                />
                <div className="relative z-10 flex flex-col items-center gap-2">
                  <div className="inline-flex items-center gap-2 rounded-full border border-[rgba(var(--accent-rgb),0.28)] bg-black/55 px-3.5 py-1 backdrop-blur-sm">
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)] shadow-[0_0_6px_var(--accent)]" />
                    <span className="max-w-[150px] truncate text-xs font-medium text-white">
                      {playerName}
                    </span>
                  </div>
                  <PlayerRig
                    playerName={playerName}
                    outline={PLAY_RIG_OUTLINE}
                    scale={0.72}
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        <aside
          className="w-full lg:w-[290px] flex-shrink-0 flex flex-col"
          aria-label="Partnered Servers"
        >
          <div className="vapour-card flex-1 rounded-2xl p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between px-0.5">
              <h2 className="font-smallcaps text-xs tracking-[0.18em] text-zinc-200">
                Partnered Servers
              </h2>
              <span className="inline-flex items-center gap-1 text-[10px] font-mono text-zinc-400">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Auto Ping
              </span>
            </div>

            <div className="flex-1 flex flex-col justify-center gap-3">
              {PARTNER_SERVERS.map((server) => (
                <PartnerServerCard
                  key={server.id}
                  server={server}
                  joinDisabled={!activeProfile || profilesLoading || isBusy || isRunning}
                  onJoin={(address) => void handleQuickPlayLaunch(undefined, address)}
                />
              ))}
            </div>
          </div>
        </aside>
        </div>

        {/* Bottom: Larger Image-Ready News Section */}
        <DashboardBottom />
      </div>
    </div>
  );
}
