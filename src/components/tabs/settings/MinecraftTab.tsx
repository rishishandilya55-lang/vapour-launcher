import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Icon } from "@iconify/react";
import { ToggleSwitch } from "../../ui/ToggleSwitch";
import { SettingsSection } from "../../ui/settings/SettingsSection";
import { SettingRow } from "../../ui/settings/SettingRow";
import { useSettingsConfig, useSettingsKeywords } from "./settings-context";
import { VAPOUR_BRAND } from "../../../config/vapour-brand";

interface JavaInfo {
  version?: string;
  path?: string;
  vendor?: string;
  is_valid?: boolean;
}

/** Minecraft runtime options that the backend already stores in the launcher config. */
export function MinecraftTab() {
  const kw = useSettingsKeywords();
  const { tempConfig, setTempConfig, saving } = useSettingsConfig();
  const [javaInfo, setJavaInfo] = useState<JavaInfo | null>(null);

  useEffect(() => {
    let cancelled = false;
    invoke<JavaInfo>("get_java_info_command")
      .then((info) => {
        if (!cancelled) setJavaInfo(info);
      })
      .catch(() => {
        if (!cancelled) setJavaInfo(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="space-y-6">
      <SettingsSection
        id="settings-section-game-version"
        title="Game Version"
        icon="solar:gamepad-bold"
        keywords={kw("version", "minecraft", "1.21.4", "fabric", "loader")}
        description="Vapour Client supports one in-game version right now."
      >
        <div className="flex items-center gap-3 py-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#FFFFFF]/30 bg-[#FFFFFF]/10">
            <Icon icon="solar:box-bold" className="h-5 w-5 text-[#E4E4E7]" />
          </div>
          <div>
            <p className="text-sm font-semibold text-white">
              Minecraft {VAPOUR_BRAND.supportedGameVersion} · {VAPOUR_BRAND.supportedLoader}
            </p>
            <p className="text-xs text-zinc-400">
              The client JAR is synced for this version only. Other versions launch without it.
            </p>
          </div>
        </div>
        {javaInfo?.version && (
          <SettingRow label="Detected Java" searchKeywords={kw("java", "runtime", "jre", "version")}>
            <span className="font-mono text-xs text-zinc-300">{javaInfo.version}</span>
          </SettingRow>
        )}
      </SettingsSection>

      <SettingsSection
        id="settings-section-game-behaviour"
        title="Behaviour"
        icon="solar:tuning-2-bold"
        keywords={kw("logs", "window", "launch", "behaviour")}
      >
        <SettingRow
          label="Open logs after launch"
          description="Show the Minecraft log window when the game starts."
          searchKeywords={kw("logs", "log", "window")}
          disabled={saving}
        >
          <ToggleSwitch
            checked={tempConfig?.open_logs_after_starting || false}
            onChange={(checked) =>
              tempConfig && setTempConfig({ ...tempConfig, open_logs_after_starting: checked })
            }
            disabled={saving}
            size="md"
          />
        </SettingRow>

        <SettingRow
          label="Hide launcher while playing"
          description="Minimise the launcher when the game starts."
          searchKeywords={kw("hide", "window", "minimise", "minimize")}
          disabled={saving}
        >
          <ToggleSwitch
            checked={tempConfig?.hide_on_process_start || false}
            onChange={(checked) =>
              tempConfig && setTempConfig({ ...tempConfig, hide_on_process_start: checked })
            }
            disabled={saving}
            size="md"
          />
        </SettingRow>

        <SettingRow
          label="Keep running in the tray"
          description="The close button hides the launcher instead of quitting."
          searchKeywords={kw("tray", "close", "background")}
          disabled={saving}
        >
          <ToggleSwitch
            checked={tempConfig?.close_to_tray || false}
            onChange={(checked) =>
              tempConfig && setTempConfig({ ...tempConfig, close_to_tray: checked })
            }
            disabled={saving}
            size="md"
          />
        </SettingRow>
      </SettingsSection>
    </div>
  );
}
