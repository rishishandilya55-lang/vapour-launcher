import { Icon } from "@iconify/react";
import { ToggleSwitch } from "../../ui/ToggleSwitch";
import { RangeSlider } from "../../ui/RangeSlider";
import { SettingsSection } from "../../ui/settings/SettingsSection";
import { SettingRow } from "../../ui/settings/SettingRow";
import { useSettingsConfig, useSettingsKeywords } from "./settings-context";

/** Download and update options. All values come from the launcher config. */
export function DownloadsTab() {
  const kw = useSettingsKeywords();
  const { tempConfig, setTempConfig, saving } = useSettingsConfig();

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
          description="Look for a new launcher build on start."
          searchKeywords={kw("update", "updates", "auto")}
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
      </SettingsSection>
    </div>
  );
}
