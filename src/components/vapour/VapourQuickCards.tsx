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
    <div className="flex flex-col gap-3.5">
      {/* Panel 1: Mods & Client Stack */}
      <div className="vapour-card rounded-lg p-4 flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
              <Icon icon="solar:box-bold-duotone" className="w-4 h-4 text-[#38BDF8]" />
              <span>Mods & Stack</span>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              {isVapourSupported
                ? `Managed 1.21.4 core + ${extraModCount} profile ${extraModCount === 1 ? "mod" : "mods"}`
                : activeProfile
                  ? `${activeProfile.game_version} (${activeProfile.loader}) • ${extraModCount} ${extraModCount === 1 ? "mod" : "mods"}`
                  : "No profile selected"}
            </p>
          </div>

          <button
            type="button"
            onClick={() => openSettings()}
            title="Launcher Settings"
            className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-slate-300 hover:text-white transition-colors"
          >
            <Icon icon="solar:settings-bold" className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {isVapourSupported ? (
            ["vapour-1.21.4.jar", "fabric-api", "owo-lib"].map((pkg) => (
              <span
                key={pkg}
                className="px-2 py-0.5 rounded bg-white/[0.04] border border-white/[0.08] text-[11px] font-mono text-slate-300"
              >
                {pkg}
              </span>
            ))
          ) : (
            <span className="px-2 py-1 rounded bg-amber-500/10 border border-amber-400/25 text-[11px] text-amber-200/90">
              Client JAR: 1.21.4 Fabric only • More coming soon
            </span>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => navigate("/mods")}
            className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg bg-white/[0.04] hover:bg-[#38BDF8]/15 border border-white/[0.08] hover:border-[#38BDF8]/40 text-xs font-medium text-slate-200 transition-colors"
          >
            <Icon icon="solar:widget-add-bold" className="w-3.5 h-3.5 text-[#38BDF8]" />
            <span>Mods</span>
          </button>

          <button
            type="button"
            onClick={handleOpenFolder}
            disabled={!activeProfile}
            className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-medium text-slate-200 transition-colors disabled:opacity-40"
          >
            <Icon icon="solar:folder-open-bold" className="w-3.5 h-3.5 text-slate-300" />
            <span>Folder</span>
          </button>

          <button
            type="button"
            onClick={() => void onSyncMods()}
            disabled={!activeProfile || !isVapourSupported || syncingMods}
            title={
              isVapourSupported
                ? "Verify & sync 1.21.4 client JAR + dependencies"
                : "Vapour Client currently only supports 1.21.4 Fabric"
            }
            className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg bg-[#818CF8]/15 hover:bg-[#818CF8]/25 border border-[#818CF8]/35 text-xs font-medium text-indigo-200 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Icon
              icon={syncingMods ? "svg-spinners:ring-resize" : "solar:refresh-circle-bold"}
              className="w-3.5 h-3.5"
            />
            <span>{syncingMods ? "Sync" : "Verify"}</span>
          </button>
        </div>
      </div>

      {/* Panel 2: Memory Allocation */}
      <div className="vapour-card rounded-lg p-4 flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
              <Icon icon="solar:cpu-bolt-bold" className="w-4 h-4 text-[#38BDF8]" />
              <span>Memory Allocation</span>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-400">
              {usesGlobalMemory ? "Global Standard Heap" : "Profile Heap"}
            </p>
          </div>

          <div className="text-right font-mono">
            <span className="text-lg font-bold text-white">
              {(ramMb / 1024).toFixed(1)}
            </span>
            <span className="ml-1 text-xs font-semibold text-[#38BDF8]">GB</span>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="relative flex items-center">
            <div className="w-full h-2 rounded-full bg-white/[0.07] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#38BDF8] to-[#818CF8] transition-all duration-150"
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

          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>2 GB</span>
            <span className="font-mono text-slate-300">
              {savingRam ? "Saving..." : `${ramMb} MB`}
            </span>
            <span>{(maxSliderMb / 1024).toFixed(0)} GB</span>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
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
                    "flex-1 py-1.5 rounded-lg text-xs font-medium border transition-colors",
                    selected
                      ? "bg-[#38BDF8]/15 border-[#38BDF8]/45 text-[#7DD3FC]"
                      : "bg-white/[0.03] border-white/[0.08] text-slate-400 hover:text-white hover:bg-white/[0.06]",
                  )}
                >
                  {preset / 1024} GB
                </button>
              );
            })}
        </div>
      </div>

      {/* Panel 3: Account Switcher */}
      <div className="vapour-card rounded-lg p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
            <Icon icon="solar:user-id-bold" className="w-4 h-4 text-[#818CF8]" />
            <span>Minecraft Account</span>
          </div>

          <button
            type="button"
            onClick={() => void startLogin()}
            disabled={authLoading}
            className="no-radius inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-[#38BDF8]/15 border border-white/[0.08] hover:border-[#38BDF8]/35 text-[11px] font-medium text-slate-200 transition-colors disabled:opacity-50"
          >
            <Icon icon="solar:add-circle-bold" className="w-3.5 h-3.5 text-[#38BDF8]" />
            <span>Add</span>
          </button>
        </div>

        {activeAccount ? (
          <div className="flex items-center gap-3 p-2.5 rounded-lg bg-white/[0.03] border border-white/[0.08]">
            <div className="w-8 h-8 rounded overflow-hidden ring-1 ring-[#38BDF8]/30 flex-shrink-0">
              <PlayerHead
                uuid={activeAccount.id}
                username={activeAccount.minecraft_username || activeAccount.username}
                size={32}
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <p className="text-sm font-semibold text-white truncate">
                  {activeAccount.minecraft_username || activeAccount.username}
                </p>
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 flex-shrink-0" />
              </div>
              <p className="text-[11px] text-slate-400">Active Microsoft Session</p>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => void startLogin()}
            className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-[#38BDF8]/15 hover:bg-[#38BDF8]/25 border border-[#38BDF8]/40 text-xs font-medium text-[#7DD3FC] transition-colors"
          >
            <Icon icon="simple-icons:microsoft" className="w-4 h-4" />
            <span>Sign in with Microsoft</span>
          </button>
        )}

        {accounts.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto custom-scrollbar pb-0.5">
            {accounts.slice(0, 4).map((account) => {
              const isCurrent = activeAccount?.id === account.id;
              const name = account.minecraft_username || account.username;
              return (
                <button
                  key={account.id}
                  type="button"
                  disabled={authLoading || isCurrent}
                  onClick={() => void setActiveAccount(account.id)}
                  title={`Switch to ${name}`}
                  className={cn(
                    "flex items-center gap-1.5 px-2 py-1 rounded text-[11px] font-medium border flex-shrink-0 transition-colors",
                    isCurrent
                      ? "bg-[#818CF8]/20 border-[#818CF8]/45 text-indigo-200"
                      : "bg-white/[0.03] border-white/[0.08] text-slate-400 hover:text-white hover:bg-white/[0.06]",
                  )}
                >
                  <PlayerHead uuid={account.id} username={name} size={16} />
                  <span className="max-w-[76px] truncate">{name}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
