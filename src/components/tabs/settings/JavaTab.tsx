import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { toast } from "react-hot-toast";
import { ToggleSwitch } from "../../ui/ToggleSwitch";
import { SettingsSection } from "../../ui/settings/SettingsSection";
import { SettingRow } from "../../ui/settings/SettingRow";
import { useSettingsConfig, useSettingsKeywords } from "./settings-context";

interface JavaInfo {
  version?: string;
  path?: string;
  vendor?: string;
  is_valid?: boolean;
}

/** Java runtime and global JVM arguments. Both are read from the launcher config. */
export function JavaTab() {
  const kw = useSettingsKeywords();
  const { tempConfig, setTempConfig, saving } = useSettingsConfig();
  const [javaInfo, setJavaInfo] = useState<JavaInfo | null>(null);
  const [checking, setChecking] = useState(true);

  const loadJavaInfo = () => {
    setChecking(true);
    invoke<JavaInfo>("get_java_info_command")
      .then(setJavaInfo)
      .catch((error) => {
        console.error("[JavaTab] Could not read Java info:", error);
        setJavaInfo(null);
      })
      .finally(() => setChecking(false));
  };

  useEffect(() => {
    loadJavaInfo();
  }, []);

  return (
    <div className="space-y-6">
      <SettingsSection
        id="settings-section-java-runtime"
        title="Java Runtime"
        icon="solar:cup-hot-bold"
        keywords={kw("java", "runtime", "jre", "jdk", "path")}
        description="The launcher picks a Java runtime for the selected game version."
        headerActions={
          <button
            type="button"
            onClick={loadJavaInfo}
            className="text-xs text-zinc-400 transition-colors hover:text-white"
          >
            Refresh
          </button>
        }
      >
        <SettingRow label="Version" searchKeywords={kw("java", "version")}>
          <span className="font-mono text-xs text-zinc-300">
            {checking ? "Checking..." : javaInfo?.version || "Not found"}
          </span>
        </SettingRow>
        {javaInfo?.vendor && (
          <SettingRow label="Vendor" searchKeywords={kw("java", "vendor")}>
            <span className="text-xs text-zinc-300">{javaInfo.vendor}</span>
          </SettingRow>
        )}
        <SettingRow
          label="Path"
          searchKeywords={kw("java", "path", "folder")}
          description={javaInfo?.path ? undefined : "Java was not found on this system."}
        >
          <span className="max-w-[280px] truncate font-mono text-[11px] text-zinc-400">
            {javaInfo?.path || "—"}
          </span>
        </SettingRow>
        <div className="flex justify-end py-2">
          <button
            type="button"
            onClick={() =>
              toast("Download Java 21 from Adoptium, then restart the launcher.", { duration: 6000 })
            }
            className="rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-zinc-200 transition-colors hover:border-[#FFFFFF]/40 hover:bg-[#FFFFFF]/10"
          >
            How to install Java
          </button>
        </div>
      </SettingsSection>

      <SettingsSection
        id="settings-section-jvm-args"
        title="JVM Arguments"
        icon="solar:code-bold"
        keywords={kw("jvm", "arguments", "args", "memory", "flags")}
        description="Extra arguments for every launch that does not override them."
      >
        <SettingRow
          label="Use global JVM arguments"
          description="Apply these arguments to all standard profiles."
          searchKeywords={kw("jvm", "arguments", "global")}
          disabled={saving}
        >
          <ToggleSwitch
            checked={tempConfig?.use_global_jvm_args || false}
            onChange={(checked) =>
              tempConfig && setTempConfig({ ...tempConfig, use_global_jvm_args: checked })
            }
            disabled={saving}
            size="md"
          />
        </SettingRow>

        <div className="py-3">
          <textarea
            value={tempConfig?.global_jvm_args || ""}
            onChange={(event) =>
              tempConfig && setTempConfig({ ...tempConfig, global_jvm_args: event.target.value })
            }
            placeholder="-XX:+UseG1GC -XX:+UnlockExperimentalVMOptions"
            disabled={saving || !tempConfig?.use_global_jvm_args}
            rows={3}
            className="w-full rounded-md border border-white/10 bg-black/40 p-3 font-mono text-xs text-white placeholder-white/25 focus:outline-none focus:ring-2 focus:ring-[#FFFFFF]/50 disabled:opacity-50"
          />
          <p className="mt-1.5 text-[11px] text-zinc-500">
            Use one space between arguments. Leave out -Xmx and -Xms; memory is set in the Memory tab.
          </p>
        </div>
      </SettingsSection>
    </div>
  );
}
