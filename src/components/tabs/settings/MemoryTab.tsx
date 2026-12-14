import { useEffect, useState } from "react";
import { SettingsSection } from "../../ui/settings/SettingsSection";
import { SettingRow } from "../../ui/settings/SettingRow";
import { RangeSlider } from "../../ui/RangeSlider";
import { useSettingsConfig, useSettingsKeywords } from "./settings-context";
import { getSystemRamMb } from "../../../services/profile-service";

const MIN_RAM_MB = 2048;
const STEP_RAM_MB = 512;

/** Global memory allocation for standard profiles. Saved through the launcher config. */
export function MemoryTab() {
  const kw = useSettingsKeywords();
  const { tempConfig, setTempConfig, saving } = useSettingsConfig();
  const [systemRamMb, setSystemRamMb] = useState(16384);

  useEffect(() => {
    let cancelled = false;
    getSystemRamMb()
      .then((total) => {
        if (!cancelled && total > 0) setSystemRamMb(total);
      })
      .catch(() => {
        // Keep the fallback value when the backend is not available.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const memory = tempConfig?.global_memory_settings ?? { min: 2048, max: 4096 };
  const maxAllowed = Math.min(
    24576,
    Math.max(4096, Math.floor((systemRamMb * 0.8) / STEP_RAM_MB) * STEP_RAM_MB),
  );

  const updateMemory = (next: { min?: number; max?: number }) => {
    if (!tempConfig) return;
    const max = next.max ?? memory.max;
    const min = Math.min(next.min ?? memory.min, max);
    setTempConfig({ ...tempConfig, global_memory_settings: { min, max } });
  };

  return (
    <div className="space-y-6">
      <SettingsSection
        id="settings-section-memory"
        title="Memory"
        icon="solar:cpu-bolt-bold"
        keywords={kw("memory", "ram", "heap", "allocation")}
        description="Applies to standard profiles. Custom profiles keep their own memory settings."
      >
        <SettingRow
          label="Maximum memory"
          description={`${(memory.max / 1024).toFixed(1)} GB of ${(maxAllowed / 1024).toFixed(0)} GB allowed`}
          searchKeywords={kw("ram", "memory", "max", "heap")}
          disabled={saving}
          vertical
        >
          <RangeSlider
            value={Math.min(maxAllowed, Math.max(MIN_RAM_MB, memory.max))}
            onChange={(value) => updateMemory({ max: value })}
            min={MIN_RAM_MB}
            max={maxAllowed}
            step={STEP_RAM_MB}
            disabled={saving}
            variant="flat"
            size="sm"
            minLabel="2 GB"
            maxLabel={`${(maxAllowed / 1024).toFixed(0)} GB`}
          />
        </SettingRow>

        <SettingRow
          label="Minimum memory"
          description={`Starts the game with ${(memory.min / 1024).toFixed(1)} GB`}
          searchKeywords={kw("ram", "memory", "min")}
          disabled={saving}
          vertical
        >
          <RangeSlider
            value={Math.min(memory.max, Math.max(512, memory.min))}
            onChange={(value) => updateMemory({ min: value })}
            min={512}
            max={memory.max}
            step={STEP_RAM_MB}
            disabled={saving}
            variant="flat"
            size="sm"
            minLabel="512 MB"
            maxLabel={`${(memory.max / 1024).toFixed(1)} GB`}
          />
        </SettingRow>

        <div className="py-2 text-[11px] text-zinc-500">
          System memory detected: {(systemRamMb / 1024).toFixed(1)} GB
        </div>
      </SettingsSection>
    </div>
  );
}
