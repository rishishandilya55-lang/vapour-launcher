import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Icon } from "@iconify/react";
import { toast } from "react-hot-toast";
import { ToggleSwitch } from "../../ui/ToggleSwitch";
import { RangeSlider } from "../../ui/RangeSlider";
import { SettingsSection } from "../../ui/settings/SettingsSection";
import { SettingRow } from "../../ui/settings/SettingRow";
import { useSettingsConfig, useSettingsKeywords } from "./settings-context";
import * as ConfigService from "../../../services/launcher-config-service";
import {
  checkUpdateAvailable,
  downloadAndInstallUpdate,
  getLauncherUpdate,
} from "../../../services/nrc-service";
import type { UpdateInfo } from "../../../types/updater";

/** Download and update options. All values come from the launcher config. */
export function DownloadsTab() {
  const kw = useSettingsKeywords();
  const { tempConfig, setTempConfig, saving } = useSettingsConfig();
  const [appVersion, setAppVersion] = useState("0.6.32");
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<number | null>(null);
  const [updateStatusMsg, setUpdateStatusMsg] = useState<string | null>(null);
  const [availableUpdate, setAvailableUpdate] = useState<UpdateInfo | null>(null);

  useEffect(() => {
    let mounted = true;
    ConfigService.getAppVersion()
      .then((v) => {
        if (mounted && v) setAppVersion(v);
      })
      .catch(() => {});
    getLauncherUpdate()
      .then((u) => {
        if (mounted && u) setAvailableUpdate(u);
      })
      .catch(() => {});

    const unlistenPromise = listen<{
      message: string;
      status: string;
      progress?: number;
    }>("updater_status", (event) => {
      if (!mounted) return;
      const { status, message, progress } = event.payload;
      setUpdateStatusMsg(message);
      if (status === "downloading" && typeof progress === "number") {
        setUpdateProgress(progress);
      }
      if (status === "finished" || status === "uptodate" || status === "error") {
        setInstallingUpdate(false);
      }
    });

    return () => {
      mounted = false;
      void unlistenPromise.then((u) => u()).catch(() => {});
    };
  }, []);

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    setUpdateStatusMsg(null);
    try {
      const update = await checkUpdateAvailable();
      setAvailableUpdate(update);
      if (update) {
        toast.success(`Update v${update.version} available!`);
      } else {
        setUpdateStatusMsg(`Up to date (v${appVersion})`);
        toast.success(`Vapour Launcher v${appVersion} is up to date.`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setUpdateStatusMsg(msg);
      toast.error(`Update check failed: ${msg}`);
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleInstallUpdate = async () => {
    setInstallingUpdate(true);
    setUpdateProgress(0);
    try {
      await downloadAndInstallUpdate();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setInstallingUpdate(false);
      setUpdateProgress(null);
      setUpdateStatusMsg(msg);
      toast.error(`Update failed: ${msg}`);
    }
  };

  return (
    <div className="space-y-6">
      <SettingsSection
        id="settings-section-downloads"
        title="Downloads"
        icon="solar:download-minimalistic-bold"
        keywords={kw("download", "downloads", "parallel", "io")}
        description="Speed of game, mod and asset downloads."
      >
        <SettingRow
          label="Parallel downloads"
          description="How many files the launcher fetches at the same time."
          searchKeywords={kw("download", "parallel", "concurrent")}
          disabled={saving}
          vertical
        >
          <RangeSlider
            value={tempConfig?.concurrent_downloads || 3}
            onChange={(value) =>
              tempConfig && setTempConfig({ ...tempConfig, concurrent_downloads: value })
            }
            min={1}
            max={10}
            step={1}
            disabled={saving}
            variant="flat"
            size="sm"
            minLabel="1"
            maxLabel="10"
            icon={<Icon icon="solar:multiple-forward-right-bold" className="w-3 h-3" />}
          />
        </SettingRow>

        <SettingRow
          label="Parallel disk tasks"
          description="How many files are written or verified at the same time."
          searchKeywords={kw("io", "disk", "write", "concurrent")}
          disabled={saving}
          vertical
        >
          <RangeSlider
            value={tempConfig?.concurrent_io_limit || 10}
            onChange={(value) =>
              tempConfig && setTempConfig({ ...tempConfig, concurrent_io_limit: value })
            }
            min={1}
            max={20}
            step={1}
            disabled={saving}
            variant="flat"
            size="sm"
            minLabel="1"
            maxLabel="20"
            icon={<Icon icon="solar:server-bold" className="w-3 h-3" />}
          />
        </SettingRow>

        <SettingRow
          label="Cache extracted natives"
          description="Reuse native libraries between launches. This is faster but uses disk space."
          searchKeywords={kw("natives", "cache", "libraries")}
          disabled={saving}
        >
          <ToggleSwitch
            checked={tempConfig?.cache_natives_extraction ?? true}
            onChange={(checked) =>
              tempConfig && setTempConfig({ ...tempConfig, cache_natives_extraction: checked })
            }
            disabled={saving}
            size="md"
          />
        </SettingRow>
      </SettingsSection>

      <SettingsSection
        id="settings-section-updates"
        title="Updates"
        icon="solar:refresh-circle-bold"
        keywords={kw("update", "updates", "beta", "channel")}
      >
        <SettingRow
          label="Check for launcher updates"
          description="Compares GitHub Release SHA-256 digests with cdn.vapourclient.bond on start and in the background."
          searchKeywords={kw("update", "updates", "auto", "cdn")}
          disabled={saving}
        >
          <ToggleSwitch
            checked={tempConfig?.auto_check_updates || false}
            onChange={(checked) =>
              tempConfig && setTempConfig({ ...tempConfig, auto_check_updates: checked })
            }
            disabled={saving}
            size="md"
          />
        </SettingRow>

        <SettingRow
          label="Auto-install updates"
          description="Automatically download and apply newer launcher builds when detected."
          searchKeywords={kw("update", "auto", "install", "download")}
          disabled={saving || !tempConfig?.auto_check_updates}
        >
          <ToggleSwitch
            checked={tempConfig?.auto_install_updates ?? true}
            onChange={(checked) =>
              tempConfig && setTempConfig({ ...tempConfig, auto_install_updates: checked })
            }
            disabled={saving || !tempConfig?.auto_check_updates}
            size="md"
          />
        </SettingRow>

        <SettingRow
          label="Beta channel"
          description="Receive pre-release launcher builds."
          searchKeywords={kw("beta", "channel", "update")}
          disabled={saving}
        >
          <ToggleSwitch
            checked={tempConfig?.check_beta_channel || false}
            onChange={(checked) =>
              tempConfig && setTempConfig({ ...tempConfig, check_beta_channel: checked })
            }
            disabled={saving}
            size="md"
          />
        </SettingRow>

        <div className="pt-3 border-t border-white/10 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-white/70 space-y-0.5">
              <div className="font-medium text-white">
                Current version: v{appVersion}
              </div>
              {availableUpdate?.sha256 && (
                <div className="font-mono text-[11px] text-white/50">
                  {availableUpdate.source === "cdn" ? "CDN" : "GitHub"} SHA-256:{" "}
                  {availableUpdate.sha256.slice(0, 12)}…
                </div>
              )}
              {updateStatusMsg && (
                <div className="text-white/60">{updateStatusMsg}</div>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCheckUpdate}
                disabled={checkingUpdate || installingUpdate}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/10 hover:bg-white/15 border border-white/15 text-white transition-colors disabled:opacity-50"
              >
                <Icon
                  icon={checkingUpdate ? "svg-spinners:ring-resize" : "solar:refresh-bold"}
                  className="w-3.5 h-3.5"
                />
                <span>{checkingUpdate ? "Checking..." : "Check for updates"}</span>
              </button>

              {availableUpdate && (
                <button
                  type="button"
                  onClick={handleInstallUpdate}
                  disabled={installingUpdate}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--accent)] text-[var(--accent-contrast)] hover:opacity-90 transition-opacity disabled:opacity-50"
                >
                  <Icon
                    icon={installingUpdate ? "svg-spinners:ring-resize" : "solar:download-bold"}
                    className="w-3.5 h-3.5"
                  />
                  <span>
                    {installingUpdate
                      ? updateProgress !== null
                        ? `Updating ${updateProgress}%`
                        : "Installing..."
                      : `Install v${availableUpdate.version}`}
                  </span>
                </button>
              )}
            </div>
          </div>

          {installingUpdate && updateProgress !== null && (
            <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-[var(--accent)] transition-all duration-200"
                style={{ width: `${updateProgress}%` }}
              />
            </div>
          )}
        </div>
      </SettingsSection>
    </div>
  );
}
