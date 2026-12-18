import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Icon } from "@iconify/react";
import { toast } from "react-hot-toast";
import { cn } from "../../lib/utils";
import type { Profile } from "../../types/profile";
import * as ConfigService from "../../services/launcher-config-service";
import * as ProfileService from "../../services/profile-service";
import { useProfileStore } from "../../store/profile-store";
import { useMinecraftAuthStore } from "../../store/minecraft-auth-store";
import { useSettingsModalStore } from "../../store/settings-modal-store";
import { useAddMinecraftAccount } from "../../hooks/useAddMinecraftAccount";
import { PlayerHead } from "../common/PlayerHead";

interface VapourQuickCardsProps {
  activeProfile: Profile | null;
  isVapourSupported: boolean;
  onSyncMods: () => Promise<void>;
  syncingMods: boolean;
}

const MIN_RAM_MB = 2048;
const STEP_RAM_MB = 512;

export function VapourQuickCards({
  activeProfile,
  isVapourSupported,
  onSyncMods,
  syncingMods,
}: VapourQuickCardsProps) {
  const navigate = useNavigate();
  const refreshSingleProfileInStore = useProfileStore(
    (s) => s.refreshSingleProfileInStore,
  );
  const {
    accounts,
    activeAccount,
    setActiveAccount,
    isLoading: authLoading,
  } = useMinecraftAuthStore();
  const { startLogin } = useAddMinecraftAccount();
  const openSettings = useSettingsModalStore((s) => s.open);

  const [systemRamMb, setSystemRamMb] = useState<number>(16384);
  const [ramMb, setRamMb] = useState<number>(4096);
  const [savingRam, setSavingRam] = useState(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const usesGlobalMemory = activeProfile?.is_standard_version ?? true;

  useEffect(() => {
    let cancelled = false;
    ProfileService.getSystemRamMb()
      .then((total) => {
        if (!cancelled && total > 0) setSystemRamMb(total);
      })
      .catch(() => {
        // Fallback already 16384 MB
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (usesGlobalMemory) {
      ConfigService.getGlobalMemorySettings()
        .then((mem) => {
          if (!cancelled && mem?.max) setRamMb(mem.max);
        })
        .catch(() => {
          // Ignore outside Tauri
        });
    } else if (activeProfile?.settings?.memory?.max) {
      setRamMb(activeProfile.settings.memory.max);
    }
    return () => {
      cancelled = true;
    };
  }, [activeProfile?.id, activeProfile?.settings?.memory?.max, usesGlobalMemory]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, []);

  const maxSliderMb = useMemo(() => {
    const safeHostCap = Math.max(
      4096,
      Math.floor((systemRamMb * 0.8) / STEP_RAM_MB) * STEP_RAM_MB,
    );
    return Math.min(24576, safeHostCap);
  }, [systemRamMb]);

  const commitMemory = async (nextMaxMb: number) => {
    const nextMinMb = Math.min(nextMaxMb, Math.max(1024, Math.min(2048, nextMaxMb)));
    setSavingRam(true);
    try {
      if (usesGlobalMemory || !activeProfile) {
        await ConfigService.setGlobalMemorySettings({
          min: nextMinMb,
          max: nextMaxMb,
        });
      } else {
        const updated = await ProfileService.patchProfile(activeProfile.id, {
          settings: {
            memory: {
              min: nextMinMb,
              max: nextMaxMb,
            },
          },
        });
        refreshSingleProfileInStore(updated);
      }
    } catch (error) {
      console.error("Failed to save memory allocation:", error);
      toast.error("Failed to save RAM allocation");
    } finally {
      setSavingRam(false);
    }
  };

  const handleRamChange = (nextVal: number) => {
    const clamped = Math.max(MIN_RAM_MB, Math.min(maxSliderMb, nextVal));
    setRamMb(clamped);
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      void commitMemory(clamped);
    }, 350);
  };

  const ramPercentage = Math.max(
    0,
    Math.min(100, ((ramMb - MIN_RAM_MB) / Math.max(1, maxSliderMb - MIN_RAM_MB)) * 100),
  );

  const handleOpenFolder = async () => {
    if (!activeProfile) return;
    try {
      await ProfileService.openProfileFolder(activeProfile.id);
    } catch (error) {
      console.error("Failed to open profile folder:", error);
      toast.error("Could not open profile folder");
    }
  };

  const extraModCount =
    activeProfile?.mod_count ?? activeProfile?.mods?.length ?? 0;

  return (
    <section
      aria-label="Launcher Overview and Controls"
      className="grid grid-cols-1 lg:grid-cols-12 gap-5"
    >
      {/* Left 8 Columns: Two Clean Cards (Lunar News-area proportions) */}
      <div className="lg:col-span-8 flex flex-col gap-3">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="font-smallcaps text-sm tracking-widest text-zinc-200">
            Client Controls
          </h2>
          <button
            type="button"
            onClick={() => openSettings()}
            className="text-xs text-zinc-400 hover:text-white transition-colors"
          >
            All Settings &rarr;
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 flex-1">
          {/* Card 1: Memory Allocation */}
          <div className="vapour-card rounded-xl p-5 flex flex-col justify-between gap-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-300">
                  <Icon icon="solar:cpu-bolt-bold" className="w-4 h-4 text-white" />
                  <span>Memory Allocation</span>
                </div>
                <p className="mt-1 text-xs text-zinc-500">
                  {usesGlobalMemory ? "Global Standard JVM Heap" : "Profile JVM Heap"}
                </p>
              </div>

              <div className="text-right font-mono">
                <span className="text-2xl font-bold text-white">
                  {(ramMb / 1024).toFixed(1)}
                </span>
                <span className="ml-1 text-xs font-semibold text-zinc-400">GB</span>
              </div>
            </div>

            <div className="space-y-2">
              <div className="relative flex items-center">
                <div className="w-full h-2 rounded-full bg-white/[0.08] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-zinc-300 to-white transition-all duration-150"
                    style={{ width: `${ramPercentage}%` }}
                  />
                </div>
                <input
                  type="range"
                  min={MIN_RAM_MB}
                  max={maxSliderMb}
                  step={STEP_RAM_MB}
                  value={Math.min(maxSliderMb, Math.max(MIN_RAM_MB, ramMb))}
                  onChange={(e) => handleRamChange(Number(e.target.value))}
                  aria-label="Maximum RAM Allocation in Megabytes"
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                />
              </div>

              <div className="flex items-center justify-between text-[11px] text-zinc-500">
                <span>2 GB</span>
                <span className="font-mono text-zinc-300">
                  {savingRam ? "Saving..." : `${ramMb} MB`}
                </span>
                <span>{(maxSliderMb / 1024).toFixed(0)} GB cap</span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {[4096, 6144, 8192]
                .filter((preset) => preset <= maxSliderMb)
                .map((preset) => {
                  const selected = ramMb === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => handleRamChange(preset)}
                      className={cn(
                        "flex-1 py-1.5 rounded-lg text-xs font-semibold border transition-colors",
                        selected
                          ? "bg-white text-[#090A0D] border-white"
                          : "bg-white/[0.04] border-white/10 text-zinc-400 hover:text-white hover:bg-white/[0.08]",
                      )}
                    >
                      {preset / 1024} GB
                    </button>
                  );
                })}
            </div>
          </div>

          {/* Card 2: Mods & 1.21.4 Stack */}
          <div className="vapour-card rounded-xl p-5 flex flex-col justify-between gap-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-300">
                  <Icon icon="solar:box-bold-duotone" className="w-4 h-4 text-white" />
                  <span>Mods & Stack</span>
                </div>
                <p className="mt-1 text-xs text-zinc-400">
                  {isVapourSupported && activeProfile
                    ? `${activeProfile.game_version} core + ${extraModCount} profile ${extraModCount === 1 ? "mod" : "mods"}`
                    : activeProfile
                      ? `${activeProfile.game_version} (${activeProfile.loader}) • ${extraModCount} ${extraModCount === 1 ? "mod" : "mods"}`
                      : "Select a profile"}
                </p>
              </div>

              <button
                type="button"
                onClick={() => openSettings()}
                title="Launcher Settings"
                className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] border border-white/10 text-zinc-300 hover:text-white transition-colors"
              >
                <Icon icon="solar:settings-bold" className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {isVapourSupported && activeProfile ? (
                [`vapour-${activeProfile.game_version}.jar`, "fabric-api", "owo-lib"].map((pkg) => (
                  <span
                    key={pkg}
                    className="px-2.5 py-1 rounded-md bg-white/[0.05] border border-white/10 text-[11px] font-mono text-zinc-200"
                  >
                    {pkg}
                  </span>
                ))
              ) : (
                <span className="px-2.5 py-1 rounded-md bg-white/[0.05] border border-white/15 text-[11px] text-zinc-300">
                  Select a discovered Vapour Fabric version
                </span>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => navigate("/mods")}
                className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg bg-white/[0.05] hover:bg-white/[0.11] border border-white/10 text-xs font-medium text-zinc-200 transition-colors"
              >
                <Icon icon="solar:widget-add-bold" className="w-3.5 h-3.5 text-white" />
                <span>Mods</span>
              </button>

              <button
                type="button"
                onClick={handleOpenFolder}
                disabled={!activeProfile}
                className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg bg-white/[0.05] hover:bg-white/[0.11] border border-white/10 text-xs font-medium text-zinc-200 transition-colors disabled:opacity-40"
              >
                <Icon icon="solar:folder-open-bold" className="w-3.5 h-3.5 text-zinc-300" />
                <span>Folder</span>
              </button>

              <button
                type="button"
                onClick={() => void onSyncMods()}
                disabled={!activeProfile || !isVapourSupported || syncingMods}
                title={
                  isVapourSupported && activeProfile
                    ? `Verify & sync ${activeProfile.game_version} client JAR + dependencies`
                    : "Select a discovered Vapour Fabric profile"
                }
                className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg bg-white text-[#090A0D] hover:bg-zinc-200 border border-white text-xs font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Icon
                  icon={syncingMods ? "svg-spinners:ring-resize" : "solar:refresh-circle-bold"}
                  className="w-3.5 h-3.5"
                />
                <span>{syncingMods ? "Sync" : "Verify"}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Right 4 Columns: Accounts & Profiles List (Lunar Friends-panel composition) */}
      <div className="lg:col-span-4 flex flex-col gap-3">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="font-smallcaps text-sm tracking-widest text-zinc-200">
            Accounts
          </h2>
          <button
            type="button"
            onClick={() => void startLogin()}
            disabled={authLoading}
            className="text-xs text-zinc-400 hover:text-white transition-colors disabled:opacity-50"
          >
            + Add Account
          </button>
        </div>

        <div className="vapour-card rounded-xl p-4 flex flex-col justify-between gap-3 flex-1">
          {activeAccount ? (
            <div className="flex items-center gap-3 p-2.5 rounded-lg bg-white/[0.06] border border-white/15">
              <div className="w-9 h-9 rounded overflow-hidden ring-1 ring-white/25 flex-shrink-0">
                <PlayerHead
                  uuid={activeAccount.id}
                  username={activeAccount.minecraft_username || activeAccount.username}
                  size={36}
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="text-sm font-semibold text-white truncate">
                    {activeAccount.minecraft_username || activeAccount.username}
                  </p>
                  <span className="w-1.5 h-1.5 rounded-full bg-white flex-shrink-0" />
                </div>
                <p className="text-[11px] text-zinc-400">Active Session</p>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void startLogin()}
              disabled={authLoading}
              className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-white text-[#090A0D] hover:bg-zinc-200 font-semibold text-xs transition-colors disabled:opacity-50"
            >
              <Icon icon="simple-icons:microsoft" className="w-4 h-4" />
              <span>Sign in with Microsoft</span>
            </button>
          )}

          {/* Clean account list rows */}
          <div className="space-y-1.5 max-h-[112px] overflow-y-auto custom-scrollbar">
            {accounts.length > 0 ? (
              accounts.map((account) => {
                const isCurrent = activeAccount?.id === account.id;
                const name = account.minecraft_username || account.username;
                return (
                  <button
                    key={account.id}
                    type="button"
                    disabled={authLoading || isCurrent}
                    onClick={() => void setActiveAccount(account.id)}
                    className={cn(
                      "w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors border",
                      isCurrent
                        ? "bg-white/10 border-white/25 text-white"
                        : "bg-white/[0.02] border-transparent text-zinc-400 hover:text-white hover:bg-white/[0.05]",
                    )}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <PlayerHead uuid={account.id} username={name} size={18} />
                      <span className="truncate font-medium">{name}</span>
                    </div>
                    <span className="text-[10px] font-mono text-zinc-500">
                      {isCurrent ? "ACTIVE" : "SWITCH"}
                    </span>
                  </button>
                );
              })
            ) : (
              <p className="text-xs text-zinc-500 py-2 text-center">
                No saved Microsoft accounts yet
              </p>
            )}
          </div>

          {/* Profile summary footer */}
          <div className="pt-2 border-t border-white/[0.08] flex items-center justify-between text-xs">
            <span className="text-zinc-400 truncate">
              {activeProfile ? `${activeProfile.name}` : "Vapour Client"}
            </span>
            <button
              type="button"
              onClick={() => navigate("/profiles")}
              className="text-white hover:underline font-medium flex-shrink-0 ml-2"
            >
              Profiles &rarr;
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
