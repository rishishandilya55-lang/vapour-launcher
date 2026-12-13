import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Icon } from "@iconify/react";
import { toast } from "react-hot-toast";
import { cn } from "../../lib/utils";
import { useProfileStore } from "../../store/profile-store";
import { useMinecraftAuthStore } from "../../store/minecraft-auth-store";
import { useLaunchStateStore, LaunchState } from "../../store/launch-state-store";
import { useProfileLaunch } from "../../hooks/useProfileLaunch";
import {
  getVapourCdnStatus,
  syncVapourClientMods,
  type VapourCdnStatus,
} from "../../services/vapour-service";
import { PlayerRig, PLAY_RIG_OUTLINE } from "../launcher/PlayerRig";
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

  const [cdnStatus, setCdnStatus] = useState<VapourCdnStatus | null>(null);
  const [checkingCdn, setCheckingCdn] = useState(true);
  const [syncingMods, setSyncingMods] = useState(false);
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const profileDropdownRef = useRef<HTMLDivElement>(null);

  // Pick Vapour 1.21.4 as primary default if no selection is set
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
      ? "Minecraft instance is currently active"
      : isVapourSupported
        ? "Auto-syncs vapour-1.21.4.jar, fabric-api & owo-lib on launch"
        : activeProfile
          ? `Vapour Client only supports 1.21.4 Fabric (more coming soon) — launching ${activeProfile.game_version} (${activeProfile.loader}) without client JAR`
          : "Select a profile to launch");

  const playerName =
    activeAccount?.minecraft_username || activeAccount?.username || "Steve";

  return (
    <div className="flex-1 w-full max-w-6xl mx-auto px-6 py-6 flex flex-col justify-between gap-6">
      {/* Top Status & Profile Selector Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <VapourCdnStatusBadge
          status={cdnStatus}
          loading={checkingCdn}
          syncing={syncingMods}
          onRefresh={() => void fetchCdnStatus()}
          onSyncNow={() => void handleSyncMods()}
          canSync={isVapourSupported}
        />

        {/* Profile Selector Pill */}
        <div ref={profileDropdownRef} className="relative">
          <button
            type="button"
            onClick={() => setIsProfileMenuOpen((v) => !v)}
            className="no-radius flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-[#111520]/85 hover:bg-[#171D2D] border border-white/[0.09] hover:border-[#38BDF8]/35 text-xs font-medium text-slate-200 transition-colors"
          >
            <Icon icon="solar:layers-minimalistic-bold" className="w-3.5 h-3.5 text-[#38BDF8]" />
            <span className="max-w-[180px] truncate">
              {activeProfile ? activeProfile.name : profilesLoading ? "Loading profiles..." : "Select Profile"}
            </span>
            {activeProfile && (
              <span className="px-1.5 py-0.5 rounded bg-white/[0.06] text-[10px] font-mono text-slate-400">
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
            <div className="vapour-glass absolute right-0 mt-2 w-72 rounded-2xl p-1.5 z-40">
              <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Switch Instance Profile
              </div>
              <div className="max-h-60 overflow-y-auto custom-scrollbar space-y-1">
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
                        "no-radius w-full flex items-center justify-between px-3 py-2 rounded-xl text-left text-xs transition-colors",
                        selected
                          ? "bg-[#38BDF8]/15 text-white border border-[#38BDF8]/35"
                          : "text-slate-300 hover:bg-white/[0.05]",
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
              <div className="mt-1 pt-1 border-t border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => {
                    setIsProfileMenuOpen(false);
                    navigate("/profiles");
                  }}
                  className="no-radius w-full flex items-center justify-center gap-1.5 py-1.5 rounded-xl text-[11px] font-medium text-[#7DD3FC] hover:bg-white/[0.05] transition-colors"
                >
                  <Icon icon="solar:tuning-2-bold" className="w-3.5 h-3.5" />
                  <span>Manage All Profiles</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Hero Stage */}
      <section className="vapour-glass relative rounded-3xl p-6 md:p-8 overflow-hidden">
        {/* Decorative internal cyan-violet mist glow */}
        <div
          aria-hidden
          className="pointer-events-none absolute -top-24 right-10 w-80 h-80 rounded-full blur-[90px] opacity-25"
          style={{
            background:
              "radial-gradient(circle, rgba(56,189,248,0.5) 0%, rgba(129,140,248,0.35) 55%, transparent 75%)",
          }}
        />

        <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          {/* Left Hero Copy + Action Bar */}
          <div className="lg:col-span-8 flex flex-col gap-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#38BDF8]/12 border border-[#38BDF8]/30 text-[11px] font-semibold tracking-wider uppercase text-[#7DD3FC]">
                <Icon icon="solar:bolt-bold" className="w-3.5 h-3.5" />
                {isVapourSupported
                  ? "Release Channel • 1.21.4 Only"
                  : "1.21.4 Supported Now • More Soon"}
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.04] border border-white/[0.08] text-[11px] font-medium text-slate-300">
                {isVapourSupported
                  ? "Fabric + fabric-api + owo-lib"
                  : "More versions coming soon"}
              </span>
            </div>

            <div>
              <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-white leading-[1.08]">
                <span className="vapour-gradient-text">Vapour Client</span>
                <span className="block text-2xl sm:text-3xl font-semibold text-slate-200 mt-1">
                  {isVapourSupported
                    ? "Precision 1.21.4 Fabric"
                    : activeProfile
                      ? `${activeProfile.game_version} ${activeProfile.loader}`
                      : "Precision 1.21.4 Fabric"}
                </span>
              </h1>
              <p className="mt-3 text-sm text-slate-400 max-w-xl leading-relaxed">
                {isVapourSupported
                  ? "Engineered for crisp frame pacing and clean visual clarity. Launching automatically verifies your R2 build via ETag headers and keeps 1.21.4 Fabric dependencies synced."
                  : "Vapour Client currently only supports Minecraft 1.21.4 (Fabric), with more versions coming soon. Non-1.21.4 profiles launch normally without downloading the 1.21.4 client JAR."}
              </p>
            </div>

            {/* Prominent Launch Action Bar */}
            <div className="p-3 rounded-2xl bg-[#0B0D12]/80 border border-white/[0.08] shadow-inner space-y-2.5">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <button
                  type="button"
                  disabled={!activeProfile || profilesLoading}
                  onClick={() => void handleLaunch()}
                  className={cn(
                    "no-radius relative flex-1 h-14 px-6 rounded-xl font-semibold text-base tracking-wide text-white flex items-center justify-center gap-3 transition-all duration-200 disabled:opacity-45 disabled:cursor-not-allowed",
                    isRunning
                      ? "bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/50 text-rose-100"
                      : "vapour-gradient-btn hover:brightness-110 active:translate-y-[1px]",
                  )}
                >
                  {isBusy ? (
                    <>
                      <Icon icon="svg-spinners:ring-resize" className="w-5 h-5" />
                      <span>
                        {isVapourSupported
                          ? "Preparing Vapour 1.21.4..."
                          : `Preparing ${activeProfile?.name || "Profile"}...`}
                      </span>
                    </>
                  ) : isRunning ? (
                    <>
                      <Icon icon="solar:stop-circle-bold" className="w-5 h-5 text-rose-300" />
                      <span>
                        {isVapourSupported
                          ? "Stop Vapour 1.21.4"
                          : `Stop ${activeProfile?.name || "Game"}`}
                      </span>
                    </>
                  ) : (
                    <>
                      <Icon icon="solar:play-bold" className="w-5 h-5" />
                      <span>
                        {isVapourSupported
                          ? "Launch Vapour 1.21.4"
                          : `Launch ${activeProfile?.name || "Profile"}`}
                      </span>
                    </>
                  )}
                </button>

                {activeProfile && (
                  <button
                    type="button"
                    onClick={() => navigate(`/profilesv2/${activeProfile.id}`)}
                    title="Inspect instance mods and files"
                    className="no-radius h-14 px-4 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] flex items-center justify-center gap-2 text-xs font-medium text-slate-200 transition-colors"
                  >
                    <Icon icon="solar:tuning-2-bold" className="w-4 h-4 text-[#38BDF8]" />
                    <span>Instance</span>
                  </button>
                )}
              </div>

              {/* Live progress or readiness bar */}
              <div className="px-1 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400 truncate pr-2">
                    {activeStepLabel}
                  </span>
                  {isBusy && progressPct > 0 && (
                    <span className="font-mono text-[#7DD3FC] flex-shrink-0">
                      {progressPct}%
                    </span>
                  )}
                </div>

                {isBusy && (
                  <div className="w-full h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                    <div
                      className={cn(
                        "h-full rounded-full bg-gradient-to-r from-[#38BDF8] to-[#818CF8] transition-all duration-300",
                        progressPct === 0 && "w-1/3 animate-indeterminate",
                      )}
                      style={progressPct > 0 ? { width: `${progressPct}%` } : undefined}
                    />
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Right Character Stage */}
          <div className="lg:col-span-4 flex justify-center">
            <div className="relative w-full max-w-[260px] h-[270px] rounded-2xl bg-gradient-to-b from-white/[0.04] to-[#0B0D12]/90 border border-white/[0.08] flex flex-col items-center justify-end overflow-hidden">
              <div
                aria-hidden
                className="absolute inset-x-6 bottom-6 h-12 rounded-full blur-xl opacity-45"
                style={{
                  background:
                    "linear-gradient(90deg, rgba(56,189,248,0.45), rgba(129,140,248,0.45))",
                }}
              />

              <div className="relative z-10 -mb-6 pointer-events-auto">
                <PlayerRig
                  playerName={playerName}
                  playerId={activeAccount?.id}
                  outline={PLAY_RIG_OUTLINE}
                  scale={0.62}
                />
              </div>

              <div className="relative z-20 w-full px-3 py-2 bg-[#0B0D12]/80 backdrop-blur-md border-t border-white/[0.07] flex items-center justify-between text-[11px]">
                <span className="font-medium text-slate-200 truncate">
                  {playerName}
                </span>
                <button
                  type="button"
                  onClick={() => navigate("/skins")}
                  className="no-radius text-[#7DD3FC] hover:text-white transition-colors font-medium"
                >
                  Change Skin
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Quick-Access Bento Cards */}
      <VapourQuickCards
        activeProfile={activeProfile}
        isVapourSupported={isVapourSupported}
        onSyncMods={handleSyncMods}
        syncingMods={syncingMods}
      />
    </div>
  );
}
