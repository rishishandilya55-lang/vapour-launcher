import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Icon } from "@iconify/react";
import { toast } from "react-hot-toast";
import { cn } from "../../lib/utils";
import { useProfileStore } from "../../store/profile-store";
import { useMinecraftAuthStore } from "../../store/minecraft-auth-store";
import { useLaunchStateStore, LaunchState } from "../../store/launch-state-store";
import { useProfileLaunch } from "../../hooks/useProfileLaunch";
import { useThemeStore } from "../../store/useThemeStore";
import {
  getVapourCdnStatus,
  syncVapourClientMods,
  type VapourCdnStatus,
} from "../../services/vapour-service";
import { PlayerRig, PLAY_RIG_OUTLINE } from "../launcher/PlayerRig";
import { RetroGridEffect } from "../effects/RetroGridEffect";
import { VapourCdnStatusBadge } from "../vapour/VapourCdnStatusBadge";
import { VapourQuickCards } from "../vapour/VapourQuickCards";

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

  const [cdnStatus, setCdnStatus] = useState<VapourCdnStatus | null>(null);
  const [checkingCdn, setCheckingCdn] = useState(true);
  const [syncingMods, setSyncingMods] = useState(false);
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

  const { handleLaunch, isLaunching, statusMessage, launchState } =
    useProfileLaunch({
      profileId,
      onLaunchSuccess: () => {
        // Launch state updates via backend events
      },
    });

  const liveProfileState = useLaunchStateStore((s) =>
    profileId ? s.profiles[profileId] : undefined,
  );

  const fetchCdnStatus = useCallback(async () => {
    setCheckingCdn(true);
    try {
      const next = await getVapourCdnStatus();
      setCdnStatus(next);
    } catch (error) {
      console.error("Failed to check Vapour R2 CDN status:", error);
    } finally {
      setCheckingCdn(false);
    }
  }, []);

  useEffect(() => {
    void fetchCdnStatus();
  }, [fetchCdnStatus]);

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

  const handleSyncMods = async () => {
    if (!activeProfile) return;
    if (!isVapourSupported) {
      toast(
        "Vapour Client currently only supports Minecraft 1.21.4 (Fabric). More versions coming soon.",
      );
      return;
    }
    setSyncingMods(true);
    try {
      const syncedFiles = await syncVapourClientMods(activeProfile.id);
      toast.success(
        syncedFiles.length > 0
          ? `Synced ${syncedFiles.length} JARs to ${activeProfile.name}`
          : "Client JAR & Modrinth dependencies are up to date",
      );
      await fetchCdnStatus();
    } catch (error) {
      console.error("Failed to sync Vapour mods:", error);
      toast.error(
        `Sync failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      setSyncingMods(false);
    }
  };

  const progressPct = useMemo(() => {
    const p = liveProfileState?.launchProgress ?? 0;
    if (p <= 0) return 0;
    return p <= 1 ? Math.round(p * 100) : Math.min(100, Math.round(p));
  }, [liveProfileState?.launchProgress]);

  const isRunning = launchState === LaunchState.RUNNING;
  const isBusy = isLaunching || launchState === LaunchState.LAUNCHING;
  const activeStepLabel =
    statusMessage ||
    liveProfileState?.currentStep ||
    (isRunning
      ? "Minecraft instance is currently active"
      : isVapourSupported
        ? "Auto-syncs vapour-1.21.4.jar, fabric-api & owo-lib on launch"
        : activeProfile
          ? "Vapour Client only supports 1.21.4 Fabric right now — more coming soon"
          : "Select a profile to launch");

  const playerName =
    activeAccount?.minecraft_username || activeAccount?.username || "Steve";

  return (
    <div className="flex-1 w-full max-w-6xl mx-auto px-6 py-5 flex flex-col justify-between gap-5">
      {/* Top Wide Hero Launch Banner (Lunar Banner Geometry + Vapour/NoRisk Play Stage) */}
      <section className="relative rounded-xl border border-white/[0.11] bg-[#0D0E12] overflow-hidden shadow-[0_24px_55px_-26px_rgba(0,0,0,0.95)]">
        {/* Monochrome horizon perspective grid inside Hero Banner */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-0 opacity-35"
        >
          <RetroGridEffect
            renderMode="both"
            isAnimationEnabled={!staticBackground}
            customGridLineColor="rgba(255, 255, 255, 0.16)"
          />
        </div>

        {/* Soft monochrome spotlight */}
        <div
          aria-hidden
          className="pointer-events-none absolute -top-24 left-1/3 w-[440px] h-[300px] rounded-full blur-[95px] opacity-20"
          style={{
            background:
              "radial-gradient(circle, rgba(255,255,255,0.45) 0%, transparent 72%)",
          }}
        />

        <div className="relative z-10 p-5 md:px-7 md:py-5 flex flex-col gap-4">
          {/* Banner Top Strip: Live R2 CDN Status + Skin Shortcut */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <VapourCdnStatusBadge
              status={cdnStatus}
              loading={checkingCdn}
              syncing={syncingMods}
              onRefresh={() => void fetchCdnStatus()}
              onSyncNow={() => void handleSyncMods()}
              canSync={isVapourSupported}
            />

            <div className="flex items-center gap-2">
              <span className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-full bg-white/[0.05] border border-white/10 text-[11px] font-medium text-zinc-300">
                1.21.4 Fabric Only • More Coming Soon
              </span>
              <button
                type="button"
                onClick={() => navigate("/skins")}
                className="no-radius inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/12 text-xs font-medium text-zinc-200 transition-colors"
              >
                <Icon icon="solar:user-circle-bold" className="w-3.5 h-3.5 text-white" />
                <span>Skins</span>
              </button>
            </div>
          </div>

          {/* Banner Main Content: Centered/Left Launch Action Bar + Unclipped 3D PlayerRig */}
          <div className="grid grid-cols-1 lg:grid-cols-12 items-center gap-6">
            <div className="lg:col-span-8 flex flex-col items-start gap-4 py-2">
              <div>
                <h2 className="font-smallcaps text-3xl sm:text-4xl font-bold tracking-wider vapour-gradient-text leading-none">
                  Vapour Client
                </h2>
                <p className="mt-2 text-sm text-zinc-400 max-w-lg">
                  {isVapourSupported
                    ? "Monochrome Fabric 1.21.4 client environment with automatic R2 build checks and Modrinth dependency verification."
                    : "Non-1.21.4 profiles launch normally without injecting the Vapour 1.21.4 client JAR."}
                </p>
              </div>

              {/* Profile selector pill + Single-Line High-Contrast Split Launch Button */}
              <div className="w-full max-w-[420px] flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div ref={profileDropdownRef} className="relative">
                    <button
                      type="button"
                      onClick={() => setIsProfileMenuOpen((v) => !v)}
                      className="no-radius inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-xs font-medium text-zinc-200 transition-colors"
                    >
                      <Icon
                        icon="solar:layers-minimalistic-bold"
                        className="w-3.5 h-3.5 text-white"
                      />
                      <span className="max-w-[180px] truncate">
                        {activeProfile
                          ? activeProfile.name
                          : profilesLoading
                            ? "Loading..."
                            : "Select Profile"}
                      </span>
                      {activeProfile && (
                        <span className="px-1.5 py-0.5 rounded bg-black/40 text-[10px] font-mono text-zinc-300">
                          {activeProfile.game_version}
                        </span>
                      )}
                      <Icon
                        icon="solar:alt-arrow-down-bold"
                        className={cn(
                          "w-3 h-3 text-zinc-400 transition-transform",
                          isProfileMenuOpen && "rotate-180",
                        )}
                      />
                    </button>

                    {isProfileMenuOpen && profiles.length > 0 && (
                      <div className="vapour-glass absolute left-0 mt-2 w-72 rounded-xl p-1.5 z-50">
                        <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                          Switch Profile
                        </div>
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
                                    ? "bg-white text-[#090A0D] font-semibold"
                                    : "text-zinc-300 hover:bg-white/[0.08]",
                                )}
                              >
                                <span className="truncate">{profile.name}</span>
                                <span
                                  className={cn(
                                    "ml-2 px-1.5 py-0.5 rounded text-[10px] font-mono flex-shrink-0",
                                    selected
                                      ? "bg-black/15 text-[#090A0D]"
                                      : "bg-black/40 text-zinc-400",
                                  )}
                                >
                                  {profile.game_version} • {profile.loader}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Split Launch Bar (Zero text wrapping!) */}
                <div className="w-full launch-split flex items-stretch">
                  <button
                    type="button"
                    disabled={!activeProfile || profilesLoading}
                    onClick={() => void handleLaunch()}
                    className={cn(
                      "relative flex-1 h-14 px-5 border-2 border-b-4 rounded-l-lg flex items-center justify-center gap-3 transition-all duration-150 disabled:opacity-45 disabled:cursor-not-allowed active:translate-y-[2px] active:border-b-2",
                      isRunning
                        ? "bg-zinc-900 hover:bg-zinc-800 border-white/40 border-b-zinc-600 text-white"
                        : "vapour-gradient-btn border-white border-b-zinc-400",
                    )}
                  >
                    {isBusy ? (
                      <Icon icon="svg-spinners:ring-resize" className="w-5 h-5" />
                    ) : isRunning ? (
                      <Icon icon="solar:stop-circle-bold" className="w-5 h-5" />
                    ) : (
                      <Icon icon="solar:play-bold" className="w-5 h-5" />
                    )}
                    <span className="font-smallcaps text-xl tracking-wider whitespace-nowrap leading-none">
                      {isBusy
                        ? "Launching..."
                        : isRunning
                          ? "Stop Game"
                          : isVapourSupported
                            ? "Launch 1.21.4"
                            : "Launch Profile"}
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
                    className="w-14 h-14 border-2 border-b-4 border-l-0 rounded-r-lg flex items-center justify-center bg-[#18191F] hover:bg-[#23252E] border-white/25 border-b-zinc-600 text-white transition-all active:translate-y-[2px] active:border-b-2 disabled:opacity-45"
                  >
                    <Icon icon="solar:tuning-2-bold" className="w-5 h-5" />
                  </button>
                </div>

                <div className="space-y-1">
                  {isBusy && (
                    <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className={cn(
                          "h-full rounded-full bg-white transition-all duration-300",
                          progressPct === 0 && "w-1/3 animate-indeterminate",
                        )}
                        style={progressPct > 0 ? { width: `${progressPct}%` } : undefined}
                      />
                    </div>
                  )}
                  <p className="text-[11px] text-zinc-400 truncate">
                    {activeStepLabel}
                  </p>
                </div>
              </div>
            </div>

            {/* Right 4 Columns: Unclipped 3D PlayerRig */}
            <div className="lg:col-span-4 flex items-center justify-center relative min-h-[280px]">
              <img
                src="/vapour-logo.svg"
                alt=""
                aria-hidden
                className="pointer-events-none absolute w-40 h-40 object-contain opacity-[0.12]"
              />
              <div className="relative z-10 flex items-center justify-center">
                <PlayerRig
                  playerName={playerName}
                  playerId={activeAccount?.id}
                  outline={PLAY_RIG_OUTLINE}
                  scale={0.60}
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Bottom 2-Region Monochrome Dashboard */}
      <VapourQuickCards
        activeProfile={activeProfile}
        isVapourSupported={isVapourSupported}
        onSyncMods={handleSyncMods}
        syncingMods={syncingMods}
      />
    </div>
  );
}
