import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Icon } from "@iconify/react";
import { cn } from "../../lib/utils";
import { useProfileStore } from "../../store/profile-store";
import { useMinecraftAuthStore } from "../../store/minecraft-auth-store";
import { useLaunchStateStore, LaunchState } from "../../store/launch-state-store";
import { useVapourVersionsStore } from "../../store/vapour-versions-store";
import { isVapourSupportedTarget } from "../../utils/vapour-compatibility";
import { useProfileLaunch } from "../../hooks/useProfileLaunch";
import { PlayerRig, PLAY_RIG_OUTLINE } from "../launcher/PlayerRig";
import { DashboardBottom } from "../dashboard/DashboardBottom";
import { DashboardRail } from "../dashboard/DashboardRail";
import { PARTNER_SERVERS } from "../../config/vapour-brand";
import { PlayerHead } from "../common/PlayerHead";
import type { Profile } from "../../types/profile";

function formatSizeMb(bytes: number | null | undefined): string | null {
  if (!bytes || bytes <= 0) return null;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatLastPlayed(value: string | null | undefined): string {
  if (!value) return "Not played yet";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not played yet";
  const diff = Date.now() - date.getTime();
  if (diff < 60_000) return "just now";
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.floor(months / 12)}y ago`;
}

function formatPlaytime(seconds: number | undefined): string {
  if (!seconds || seconds <= 0) return "0h played";
  const hours = seconds / 3600;
  if (hours < 1) return `${Math.max(1, Math.round(seconds / 60))}m played`;
  return `${hours.toFixed(hours < 10 ? 1 : 0)}h played`;
}

export function PlayTab() {
  const navigate = useNavigate();
  const {
    profiles,
    selectedProfile,
    setSelectedProfile,
    loading: profilesLoading,
  } = useProfileStore();
  const activeAccount = useMinecraftAuthStore((s) => s.activeAccount);

  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const profileDropdownRef = useRef<HTMLDivElement>(null);

  const {
    versions: discoveredVersions,
    installingVersion,
    online: discoveryOnline,
    loading: discoveryLoading,
    refreshFromWorker: refreshDiscoveredVersions,
    installVersion: installDiscoveredVersion,
  } = useVapourVersionsStore();

  const discoveredIds = useMemo(
    () => discoveredVersions.map((v) => v.id),
    [discoveredVersions],
  );

  useEffect(() => {
    if (!selectedProfile && profiles.length > 0) {
      const latestDiscoveredId = discoveredVersions[0]?.profileId;
      const preferred =
        (latestDiscoveredId && profiles.find((p) => p.id === latestDiscoveredId)) ||
        profiles.find((p) => p.norisk_information?.is_main_version) ||
        profiles.find((p) => isVapourSupportedTarget(p.game_version, p.loader, discoveredIds)) ||
        profiles[0];
      if (preferred) {
        setSelectedProfile(preferred);
      }
    }
  }, [profiles, selectedProfile, setSelectedProfile, discoveredVersions, discoveredIds]);

  const activeProfile = selectedProfile ?? profiles[0] ?? null;
  const profileId = activeProfile?.id ?? "";
  const isVapourSupported = Boolean(
    activeProfile &&
    isVapourSupportedTarget(activeProfile.game_version, activeProfile.loader, discoveredIds),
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

  const quickProfiles = profiles.slice(0, 3);
  const serverFill = PARTNER_SERVERS.slice(0, Math.max(0, 3 - quickProfiles.length));

  const handleProfileQuickCard = (profile: Profile) => {
    if (profile.id !== activeProfile?.id) {
      setSelectedProfile(profile);
      return;
    }
    if (!isBusy && !isRunning) void handleLaunch();
  };

  return (
    <div className="flex-1 min-h-0 h-full overflow-y-auto custom-scrollbar">
      <div className="min-h-full w-full max-w-[1400px] mx-auto px-7 py-5 flex flex-col gap-6">
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_310px] gap-6 items-start">
          <div className="min-w-0 flex flex-col gap-4">
            {/* Hero */}
            <section className="vapour-hero vapour-round-2xl relative overflow-hidden min-h-[350px] lg:min-h-[380px] flex flex-col">
              <img
                src="/images/hero-bg.png"
                alt=""
                aria-hidden
                className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-55"
              />
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    "linear-gradient(100deg, rgba(8,9,12,0.94) 0%, rgba(8,9,12,0.74) 42%, rgba(8,9,12,0.38) 100%)",
                }}
              />

              <div className="relative z-10 flex flex-1 flex-col justify-center px-7 py-6 gap-4">
                {/* Main hero body: character left, content right */}
                <div className="flex flex-1 items-center gap-4 lg:gap-7">
                  <div className="flex-shrink-0 flex items-center justify-center">
                    <PlayerRig
                      playerName={playerName}
                      outline={PLAY_RIG_OUTLINE}
                      scale={0.6}
                    />
                  </div>

                  <div className="min-w-0 flex-1 flex flex-col items-start gap-3.5">
                    <h2 className="font-smallcaps text-4xl sm:text-5xl lg:text-[56px] font-bold tracking-tight text-white leading-[0.95] drop-shadow-[0_4px_18px_rgba(0,0,0,0.6)]">
                      {playerName}
                    </h2>

                    {/* Stats row */}
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[12px] text-zinc-200">
                      <span className="inline-flex items-center gap-1.5">
                        <Icon icon="solar:box-minimalistic-bold" className="w-4 h-4 text-zinc-400" />
                        {activeProfile
                          ? `${activeProfile.game_version} · ${activeProfile.loader}`
                          : discoveredVersions[0]
                            ? `${discoveredVersions[0].id} · fabric`
                            : "Select version"}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Icon icon="solar:layers-bold" className="w-4 h-4 text-zinc-400" />
                        {activeProfile?.mod_count ?? activeProfile?.mods?.length ?? 0} mods
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Icon icon="solar:clock-circle-bold" className="w-4 h-4 text-zinc-400" />
                        {formatPlaytime(activeProfile?.playtime_seconds)}
                      </span>
                    </div>

                    {/* Launch split button */}
                    <div ref={profileDropdownRef} className="relative w-full max-w-[440px] flex flex-col gap-2.5">
                      <div className="vapour-launch-split flex items-stretch overflow-hidden vapour-round-xl">
                        <button
                          type="button"
                          disabled={!activeProfile || profilesLoading}
                          onClick={() => void handleLaunch()}
                          className={cn(
                            "relative flex-1 min-h-[64px] px-5 flex items-center gap-3.5 text-left transition-all duration-150 disabled:opacity-45 disabled:cursor-not-allowed",
                            isRunning
                              ? "bg-zinc-900 hover:bg-zinc-800 text-white"
                              : "vapour-gradient-btn",
                          )}
                        >
                          <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center">
                            {isBusy ? (
                              <Icon icon="svg-spinners:ring-resize" className="w-5 h-5" />
                            ) : isRunning ? (
                              <Icon icon="solar:stop-circle-bold" className="w-6 h-6" />
                            ) : (
                              <Icon icon="solar:play-bold" className="w-5 h-5" />
                            )}
                          </span>
                          <span className="min-w-0 flex flex-col">
                            <span className="text-[18px] font-bold leading-tight tracking-wide">
                              {isBusy
                                ? "Launching..."
                                : isRunning
                                  ? "Stop Game"
                                  : activeProfile
                                    ? `Play ${activeProfile.game_version}`
                                    : "Play"}
                            </span>
                            <span
                              className={cn(
                                "text-[11px] font-medium leading-tight truncate",
                                isRunning ? "text-zinc-400" : "text-black/60",
                              )}
                            >
                              {activeProfile ? activeProfile.name : "Vapour Performance"}
                            </span>
                          </span>
                        </button>

                        <button
                          type="button"
                          disabled={!activeProfile || profilesLoading}
                          onClick={() => setIsProfileMenuOpen((v) => !v)}
                          title="Choose profile"
                          aria-label="Choose profile"
                          className={cn(
                            "w-[54px] flex-shrink-0 flex items-center justify-center border-l transition-all duration-150 disabled:opacity-45",
                            isRunning
                              ? "bg-zinc-900 hover:bg-zinc-800 border-white/10 text-white"
                              : "vapour-gradient-btn border-black/20",
                          )}
                        >
                          <Icon
                            icon="solar:alt-arrow-down-bold"
                            className={cn(
                              "w-4 h-4 transition-transform",
                              isProfileMenuOpen && "rotate-180",
                            )}
                          />
                        </button>
                      </div>

                      {isProfileMenuOpen && (profiles.length > 0 || discoveredVersions.length > 0) && (
                        <div className="vapour-glass vapour-round-xl absolute left-0 top-[72px] w-80 p-2 z-50 space-y-2">
                          {discoveredVersions.length > 0 && (
                            <div>
                              <div className="flex items-center justify-between px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                                <span>Vapour Versions ({discoveryOnline ? "CDN" : "Cached"})</span>
                                <button
                                  type="button"
                                  onClick={() => void refreshDiscoveredVersions(true)}
                                  disabled={discoveryLoading}
                                  className="text-zinc-400 hover:text-white transition-colors disabled:opacity-40"
                                  title="Refresh versions from CDN"
                                >
                                  <Icon
                                    icon={discoveryLoading ? "svg-spinners:ring-resize" : "solar:refresh-bold"}
                                    className="w-3 h-3"
                                  />
                                </button>
                              </div>
                              <div className="max-h-36 overflow-y-auto custom-scrollbar space-y-1">
                                {discoveredVersions.map((ver) => {
                                  const matchedProfile = ver.profileId
                                    ? profiles.find((p) => p.id === ver.profileId)
                                    : profiles.find(
                                      (p) =>
                                        p.game_version === ver.id &&
                                        p.loader === "fabric" &&
                                        Boolean(p.source_standard_profile_id),
                                    );
                                  const isSelected = Boolean(matchedProfile && matchedProfile.id === activeProfile?.id);
                                  const isInstallingThis = installingVersion === ver.id;
                                  const sizeText = formatSizeMb(ver.size);
                                  const statusLabel = isInstallingThis
                                    ? "Installing..."
                                    : ver.updateAvailable
                                      ? "Update"
                                      : ver.installed || ver.cached
                                        ? "Installed"
                                        : sizeText ?? "Available";

                                  return (
                                    <button
                                      key={ver.id}
                                      type="button"
                                      disabled={Boolean(installingVersion)}
                                      onClick={() => {
                                        if (matchedProfile && (ver.installed || ver.cached) && !ver.updateAvailable) {
                                          setSelectedProfile(matchedProfile);
                                          setIsProfileMenuOpen(false);
                                        } else {
                                          void installDiscoveredVersion(ver.id).then((newId) => {
                                            if (newId) setIsProfileMenuOpen(false);
                                          });
                                        }
                                      }}
                                      className={cn(
                                        "w-full flex items-center justify-between px-2.5 py-1.5 text-left text-xs transition-colors vapour-round-lg disabled:opacity-50",
                                        isSelected
                                          ? "bg-[var(--accent)] text-[var(--accent-contrast)] font-semibold"
                                          : "text-zinc-200 hover:bg-white/[0.08]",
                                      )}
                                    >
                                      <span className="truncate font-mono">
                                        {ver.id} <span className="opacity-70 font-sans">Fabric</span>
                                      </span>
                                      <span
                                        className={cn(
                                          "ml-2 px-1.5 py-0.5 text-[10px] font-mono flex-shrink-0 vapour-round-sm",
                                          isSelected
                                            ? "bg-black/15 text-[var(--accent-contrast)]"
                                            : ver.installed || ver.cached
                                              ? "bg-emerald-500/15 text-emerald-300"
                                              : "bg-white/[0.08] text-zinc-300",
                                        )}
                                      >
                                        {statusLabel}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {profiles.length > 0 && (
                            <div className={cn(discoveredVersions.length > 0 && "pt-1.5 border-t border-white/10")}>
                              <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                                Profiles
                              </div>
                              <div className="max-h-40 overflow-y-auto custom-scrollbar space-y-1">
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
                                        "w-full flex items-center justify-between px-2.5 py-2 text-left text-xs transition-colors vapour-round-lg",
                                        selected
                                          ? "bg-[var(--accent)] text-[var(--accent-contrast)] font-semibold"
                                          : "text-zinc-300 hover:bg-white/[0.08]",
                                      )}
                                    >
                                      <span className="truncate">{profile.name}</span>
                                      <span
                                        className={cn(
                                          "ml-2 px-1.5 py-0.5 text-[10px] font-mono flex-shrink-0 vapour-round-sm",
                                          selected
                                            ? "bg-black/15 text-[var(--accent-contrast)]"
                                            : "bg-white/[0.06] text-zinc-400",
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
                      )}

                      {/* Progress only while launching/running */}
                      {(isBusy || isRunning) && (
                        <div className="space-y-1">
                          {isBusy && (
                            <div className="w-full h-1.5 vapour-round-full bg-white/10 overflow-hidden">
                              <div
                                className={cn(
                                  "h-full vapour-round-full bg-[var(--accent)] transition-all duration-300",
                                  progressPct === 0 && "w-1/3 animate-indeterminate",
                                )}
                                style={
                                  progressPct > 0 ? { width: `${progressPct}%` } : undefined
                                }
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

                      <div className="flex items-center justify-between gap-3">
                        <p className="text-[11px] text-zinc-400">
                          Last played {formatLastPlayed(activeProfile?.last_played)}
                        </p>
                        <button
                          type="button"
                          disabled={!activeProfile}
                          onClick={() =>
                            activeProfile
                              ? navigate(`/profilesv2/${activeProfile.id}`)
                              : navigate("/profiles")
                          }
                          className="text-[11px] font-medium text-zinc-300 hover:text-white transition-colors disabled:opacity-45"
                        >
                          Instance settings
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Quick cards row */}
            <section className="grid grid-cols-1 sm:grid-cols-3 gap-3" aria-label="Quick launch">
              {quickProfiles.map((profile) => (
                <button
                  key={profile.id}
                  type="button"
                  disabled={profilesLoading}
                  onClick={() => handleProfileQuickCard(profile)}
                  title={
                    profile.id === activeProfile?.id
                      ? `Launch ${profile.name}`
                      : `Select ${profile.name}`
                  }
                  className="group vapour-card vapour-round-xl flex items-center gap-3 px-3.5 py-3 text-left disabled:opacity-50"
                >
                  <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center overflow-hidden vapour-round-lg bg-white/[0.06]">
                    {activeAccount ? (
                      <PlayerHead
                        uuid={activeAccount.id}
                        username={playerName}
                        size={40}
                      />
                    ) : (
                      <img
                        src="/vapour-logo.png"
                        alt=""
                        className="h-6 w-6 object-contain"
                      />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold text-white">
                      {profile.name}
                    </span>
                    <span className="block truncate text-[11px] text-zinc-400">
                      {formatLastPlayed(profile.last_played)}
                    </span>
                  </span>
                  <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center vapour-round-lg bg-white/[0.08] text-zinc-200 transition-colors group-hover:bg-[var(--accent)] group-hover:text-[var(--accent-contrast)]">
                    <Icon icon="solar:play-bold" className="w-3.5 h-3.5" />
                  </span>
                </button>
              ))}

              {serverFill.map((server) => (
                <button
                  key={server.id}
                  type="button"
                  disabled={!activeProfile || profilesLoading || isBusy || isRunning}
                  onClick={() => void handleQuickPlayLaunch(undefined, server.address)}
                  title={`Join ${server.name}`}
                  className="group vapour-card vapour-round-xl flex items-center gap-3 px-3.5 py-3 text-left disabled:opacity-50"
                >
                  <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center overflow-hidden vapour-round-lg bg-white/[0.06]">
                    <img
                      src="/vapour-logo.png"
                      alt=""
                      className="h-6 w-6 object-contain"
                    />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold text-white">
                      {server.name}
                    </span>
                    <span className="block truncate text-[11px] text-zinc-400">
                      {server.address}
                    </span>
                  </span>
                  <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center vapour-round-lg bg-white/[0.08] text-zinc-200 transition-colors group-hover:bg-[var(--accent)] group-hover:text-[var(--accent-contrast)]">
                    <Icon icon="solar:play-bold" className="w-3.5 h-3.5" />
                  </span>
                </button>
              ))}
            </section>
          </div>

          <DashboardRail
            onJoinServer={(address) => void handleQuickPlayLaunch(undefined, address)}
            joinDisabled={!activeProfile || profilesLoading || isBusy || isRunning}
          />
        </div>

        <DashboardBottom />
      </div>
    </div>
  );
}
