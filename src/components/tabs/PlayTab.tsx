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
        // State listener keeps running status updated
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
      ? "Minecraft instance is currently running"
      : isVapourSupported
        ? "Syncs vapour-1.21.4.jar, fabric-api & owo-lib on launch"
        : activeProfile
          ? `1.21.4 Fabric only for client JAR • More versions coming soon`
          : "Select a profile to launch");

  const playerName =
    activeAccount?.minecraft_username || activeAccount?.username || "Steve";

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
      {/* Center Play Arena (NoRisk layout feel with Vapour mist & perspective grid) */}
      <div className="relative flex-1 flex flex-col items-center justify-between px-6 py-5 overflow-hidden min-h-[520px]">
        {/* Subtle Vapour horizon perspective grid behind character */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-0 opacity-45 overflow-hidden"
        >
          <RetroGridEffect
            renderMode="both"
            isAnimationEnabled={!staticBackground}
            customGridLineColor="rgba(56, 189, 248, 0.28)"
          />
        </div>

        {/* Top Bar: R2 Live CDN Badge */}
        <div className="relative z-20 w-full flex flex-wrap items-center justify-between gap-3">
          <VapourCdnStatusBadge
            status={cdnStatus}
            loading={checkingCdn}
            syncing={syncingMods}
            onRefresh={() => void fetchCdnStatus()}
            onSyncNow={() => void handleSyncMods()}
            canSync={isVapourSupported}
          />

          <button
            type="button"
            onClick={() => navigate("/skins")}
            className="no-radius hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#111520]/80 hover:bg-[#171D2D] border border-white/[0.09] text-xs font-medium text-slate-300 hover:text-white transition-colors"
          >
            <Icon icon="solar:user-circle-bold" className="w-3.5 h-3.5 text-[#818CF8]" />
            <span>Change Skin</span>
          </button>
        </div>

        {/* Center Character + Split 3D Launch Action Bar */}
        <div className="relative z-10 flex flex-col items-center justify-center my-auto w-full max-w-md pt-2">
          {/* Glowing Vapour backdrop emblem behind player */}
          <div className="relative flex flex-col items-center justify-center w-full">
            <div
              aria-hidden
              className="pointer-events-none absolute top-10 w-56 h-56 rounded-full opacity-35 blur-3xl"
              style={{
                background:
                  "radial-gradient(circle, rgba(56,189,248,0.45) 0%, rgba(129,140,248,0.35) 55%, transparent 75%)",
              }}
            />
            <img
              src="/vapour-logo.svg"
              alt=""
              aria-hidden
              className="pointer-events-none absolute top-12 w-44 h-44 object-contain opacity-[0.16] drop-shadow-[0_0_24px_rgba(56,189,248,0.4)]"
            />

            {/* Full unclipped PlayerRig */}
            <div className="relative z-10 flex justify-center">
              <PlayerRig
                playerName={playerName}
                playerId={activeAccount?.id}
                outline={PLAY_RIG_OUTLINE}
                scale={0.92}
              />
            </div>

            {/* Version Switcher Pill + Launch Split Bar anchored cleanly below torso */}
            <div className="relative z-30 -mt-14 w-full max-w-[360px] flex flex-col items-center gap-2.5">
              {/* Profile Selector (like NoRisk toggle slot above Launch button) */}
              <div ref={profileDropdownRef} className="relative">
                <button
                  type="button"
                  onClick={() => setIsProfileMenuOpen((v) => !v)}
                  className="no-radius inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#0B0D12]/90 hover:bg-[#151A28] border border-white/[0.14] hover:border-[#38BDF8]/45 text-xs font-medium text-slate-200 shadow-lg backdrop-blur-md transition-colors"
                >
                  <Icon
                    icon="solar:layers-minimalistic-bold"
                    className="w-3.5 h-3.5 text-[#38BDF8]"
                  />
                  <span className="max-w-[180px] truncate">
                    {activeProfile
                      ? activeProfile.name
                      : profilesLoading
                        ? "Loading profiles..."
                        : "Select Profile"}
                  </span>
                  {activeProfile && (
                    <span className="px-1.5 py-0.5 rounded bg-white/[0.07] text-[10px] font-mono text-[#7DD3FC]">
                      {activeProfile.game_version}
                    </span>
                  )}
                  <Icon
                    icon="solar:alt-arrow-down-bold"
                    className={cn(
                      "w-3 h-3 text-slate-400 transition-transform",
                      isProfileMenuOpen && "rotate-180",
                    )}
                  />
                </button>

                {isProfileMenuOpen && profiles.length > 0 && (
                  <div className="vapour-glass absolute left-1/2 -translate-x-1/2 bottom-full mb-2 w-72 rounded-lg p-1.5 z-50">
                    <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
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
                              "w-full flex items-center justify-between px-2.5 py-2 rounded text-left text-xs transition-colors",
                              selected
                                ? "bg-[#38BDF8]/20 text-white border border-[#38BDF8]/40"
                                : "text-slate-300 hover:bg-white/[0.06]",
                            )}
                          >
                            <span className="font-medium truncate">{profile.name}</span>
                            <span className="ml-2 px-1.5 py-0.5 rounded bg-black/30 text-[10px] font-mono text-slate-400 flex-shrink-0">
                              {profile.game_version} • {profile.loader}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Signature Tactile 3D Split Launch Action Bar */}
              <div className="w-full launch-split flex items-stretch shadow-[0_14px_34px_-10px_rgba(56,189,248,0.55)]">
                <button
                  type="button"
                  disabled={!activeProfile || profilesLoading}
                  onClick={() => void handleLaunch()}
                  className={cn(
                    "relative flex-1 h-[68px] px-5 border-2 border-b-4 rounded-l-lg flex flex-col items-center justify-center transition-all duration-150 disabled:opacity-45 disabled:cursor-not-allowed active:translate-y-[2px] active:border-b-2",
                    isRunning
                      ? "bg-rose-600/85 hover:bg-rose-600 border-rose-400/70 border-b-rose-800 text-white"
                      : "text-white border-[#7DD3FC]/75 border-b-[#1E40AF]",
                  )}
                  style={
                    isRunning
                      ? undefined
                      : {
                          background:
                            "linear-gradient(135deg, #0EA5E9 0%, #38BDF8 35%, #6366F1 100%)",
                        }
                  }
                >
                  <div className="flex items-center gap-2.5">
                    {isBusy ? (
                      <Icon icon="svg-spinners:ring-resize" className="w-6 h-6" />
                    ) : isRunning ? (
                      <Icon icon="solar:stop-circle-bold" className="w-6 h-6" />
                    ) : (
                      <Icon icon="solar:play-bold" className="w-5 h-5" />
                    )}
                    <span className="font-smallcaps text-2xl tracking-wider leading-none">
                      {isBusy
                        ? "Launching"
                        : isRunning
                          ? "Stop"
                          : isVapourSupported
                            ? "Launch Vapour 1.21.4"
                            : "Launch"}
                    </span>
                  </div>
                  <span className="mt-1 text-[11px] font-medium text-white/90 truncate max-w-[240px]">
                    {isBusy
                      ? activeStepLabel
                      : activeProfile
                        ? `${activeProfile.name} (${activeProfile.game_version})`
                        : "Select a profile"}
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
                  className="w-14 h-[68px] border-2 border-b-4 border-l-0 rounded-r-lg flex items-center justify-center bg-[#151A28]/95 hover:bg-[#1E2538] border-[#7DD3FC]/60 border-b-[#1E40AF] text-[#7DD3FC] hover:text-white transition-all active:translate-y-[2px] active:border-b-2 disabled:opacity-45"
                >
                  <Icon icon="solar:tuning-2-bold" className="w-5 h-5" />
                </button>
              </div>

              {/* Compact launch progress / capability subtitle */}
              <div className="w-full px-1 space-y-1">
                {isBusy && (
                  <div className="w-full h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                    <div
                      className={cn(
                        "h-full rounded-full bg-gradient-to-r from-[#38BDF8] to-[#818CF8] transition-all duration-300",
                        progressPct === 0 && "w-1/3 animate-indeterminate",
                      )}
                      style={progressPct > 0 ? { width: `${progressPct}%` } : undefined}
                    />
                  </div>
                )}
                <p className="text-center text-[11px] text-slate-400 truncate">
                  {activeStepLabel}
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="h-1" />
      </div>

      {/* Right-Hand Frosted Utility Rail (replaces NoRisk News/Ads RailPanel) */}
      <aside
        aria-label="Vapour Quick Controls"
        className="relative z-20 w-full lg:w-[330px] xl:w-[350px] flex-shrink-0 border-t lg:border-t-0 lg:border-l border-white/[0.08] bg-[#0B0D12]/72 backdrop-blur-xl p-4 overflow-y-auto custom-scrollbar"
      >
        <VapourQuickCards
          activeProfile={activeProfile}
          isVapourSupported={isVapourSupported}
          onSyncMods={handleSyncMods}
          syncingMods={syncingMods}
        />
      </aside>
    </div>
  );
}
