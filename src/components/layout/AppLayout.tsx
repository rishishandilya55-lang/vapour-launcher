import { type ReactNode, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Icon } from "@iconify/react";
import { toast } from "react-hot-toast";
import { VerticalNavbar, type NavItem } from "../navigation/VerticalNavbar";
import { UserProfileBar } from "../header/UserProfileBar";
import { NavigationHistory } from "../ui/NavigationHistory";
import { WindowControls } from "../ui/WindowControls";
import { LauncherBackdrop, useLauncherSurface } from "./LauncherBackdrop";
import { useSnowEffectStore } from "../../store/snow-effect-store";
import { isWinterSeason } from "../../utils/winter-season";
import { cn } from "../../lib/utils";
import * as ConfigService from "../../services/launcher-config-service";
import { downloadAndInstallUpdate, getLauncherUpdate } from "../../services/nrc-service";
import type { UpdateInfo } from "../../types/updater";
import { ProfileWizardV2Modal } from "../modals/ProfileWizardV2Modal";
import { ProfileSettingsModal } from "../modals/ProfileSettingsModal";
import { SettingsModal } from "../modals/SettingsModal";
import { ProfileDuplicateModal } from "../modals/ProfileDuplicateModal";
import { openExternalUrl } from "../../services/tauri-service";
import { VAPOUR_BRAND } from "../../config/vapour-brand";
import { useProfileStore } from "../../store/profile-store";
import { useVapourVersionsStore } from "../../store/vapour-versions-store";

interface AppLayoutProps {
  children: ReactNode;
  activeTab: string;
  onNavChange: (tabId: string) => void;
}

const VAPOUR_NAV_ITEMS: NavItem[] = [
  { id: "play", label: "Play", icon: "solar:home-2-bold" },
  { id: "profiles", label: "Profiles", icon: "solar:layers-minimalistic-bold" },
  { id: "mods", label: "Mods", icon: "solar:box-bold-duotone" },
];

export function AppLayout({
  children,
  activeTab,
  onNavChange,
}: AppLayoutProps) {
  const { style: surfaceStyle, shouldShowEffects } = useLauncherSurface(activeTab);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#0A0B0E] text-zinc-100 select-none">
      <VerticalNavbar
        items={VAPOUR_NAV_ITEMS}
        activeItem={activeTab}
        onItemClick={onNavChange}
      />

      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden relative">
        <HeaderBar activeTab={activeTab} onNavChange={onNavChange} />

        <main
          className="flex-1 min-h-0 relative flex flex-col overflow-hidden"
          style={surfaceStyle}
        >
          <LauncherBackdrop activeTab={activeTab} showEffects={shouldShowEffects} />
          <div className="relative z-10 flex-1 min-h-0 h-full flex flex-col">
            {children}
          </div>
        </main>
      </div>

      <ProfileWizardV2Modal />
      <ProfileSettingsModal />
      <SettingsModal />
      <ProfileDuplicateModal />
    </div>
  );
}

const HEADER_TITLES: Record<string, string> = {
  play: "Home",
  profiles: "Profiles",
  mods: "Mods",
  store: "Store",
  settings: "Settings",
  clips: "Clips",
};

function HeaderBar({
  activeTab,
  onNavChange,
}: {
  activeTab: string;
  onNavChange: (tabId: string) => void;
}) {
  const [appVersion, setAppVersion] = useState<string>("0.6.32");
  const [availableUpdate, setAvailableUpdate] = useState<UpdateInfo | null>(null);
  const [updating, setUpdating] = useState(false);
  const [updatePct, setUpdatePct] = useState<number | null>(null);
  const winterSeason = isWinterSeason();
  const isWinterEnabled = useSnowEffectStore((s) => s.isEnabled);
  const toggleWinterMode = useSnowEffectStore((s) => s.toggleSnowEffect);
  const selectedProfile = useProfileStore((s) => s.selectedProfile);
  const discoveredVersions = useVapourVersionsStore((s) => s.versions);

  useEffect(() => {
    let mounted = true;
    ConfigService.getAppVersion()
      .then((version) => {
        if (mounted && version) setAppVersion(version);
      })
      .catch(() => {
        // Ignore version lookup outside Tauri
      });

    getLauncherUpdate()
      .then((update) => {
        if (mounted && update) setAvailableUpdate(update);
      })
      .catch(() => {});

    const unlistenUpdate = listen<UpdateInfo>("launcher_update", (event) => {
      if (mounted && event.payload?.version) {
        setAvailableUpdate(event.payload);
      }
    });

    const unlistenStatus = listen<{ status: string; progress?: number }>(
      "updater_status",
      (event) => {
        if (!mounted) return;
        const { status, progress } = event.payload;
        if (status === "downloading" && typeof progress === "number") {
          setUpdatePct(progress);
        } else if (status === "finished" || status === "error" || status === "uptodate") {
          setUpdating(false);
          setUpdatePct(null);
        }
      },
    );

    return () => {
      mounted = false;
      void unlistenUpdate.then((u) => u()).catch(() => {});
      void unlistenStatus.then((u) => u()).catch(() => {});
    };
  }, []);

  const handleHeaderUpdate = async () => {
    if (updating || !availableUpdate) return;
    setUpdating(true);
    setUpdatePct(0);
    toast(`Downloading Vapour Launcher v${availableUpdate.version}...`);
    try {
      await downloadAndInstallUpdate();
    } catch (err) {
      setUpdating(false);
      setUpdatePct(null);
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(`Update failed: ${msg}`);
    }
  };

  return (
    <header
      className="h-16 flex-shrink-0 flex items-center justify-between gap-3 px-7 bg-transparent z-20"
      data-tauri-drag-region
    >
      <div className="flex items-center gap-3.5 min-w-0" data-tauri-drag-region>
        <NavigationHistory />
        <h1
          className="font-smallcaps text-[26px] leading-none tracking-wide font-bold uppercase text-white truncate"
          data-tauri-drag-region
        >
          {HEADER_TITLES[activeTab] || activeTab}
        </h1>
        {(selectedProfile || discoveredVersions[0]) && (
          <span
            className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-medium bg-white/[0.05] border border-white/10 text-zinc-400"
            data-tauri-drag-region
          >
            {selectedProfile
              ? `${selectedProfile.game_version} ${selectedProfile.loader}`
              : `${discoveredVersions[0].id} fabric`}
          </span>
        )}
        <span
          className="hidden xl:inline-block text-[10px] text-zinc-600 font-mono"
          data-tauri-drag-region
        >
          v{appVersion}
        </span>
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => void openExternalUrl(VAPOUR_BRAND.discordUrl).catch(() => undefined)}
          title="Discord"
          aria-label="Discord"
          className="hidden sm:flex h-9 w-9 items-center justify-center vapour-round-full text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors"
        >
          <Icon icon="simple-icons:discord" className="w-[17px] h-[17px]" />
        </button>
        <button
          type="button"
          onClick={() => void openExternalUrl(VAPOUR_BRAND.storeUrl).catch(() => undefined)}
          title="Webstore"
          aria-label="Webstore"
          className="hidden sm:flex h-9 w-9 items-center justify-center vapour-round-full text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors"
        >
          <Icon icon="solar:shop-2-bold" className="w-[17px] h-[17px]" />
        </button>
        <button
          type="button"
          onClick={() => onNavChange("settings")}
          title="Settings"
          aria-label="Settings"
          className={cn(
            "hidden sm:flex h-9 w-9 items-center justify-center vapour-round-full transition-colors",
            activeTab === "settings"
              ? "text-white bg-white/[0.1]"
              : "text-zinc-400 hover:text-white hover:bg-white/[0.06]",
          )}
        >
          <Icon icon="solar:settings-bold" className="w-[17px] h-[17px]" />
        </button>
        <div className="hidden sm:block h-5 w-px bg-white/10 mx-1" />
        {availableUpdate && (
          <button
            type="button"
            onClick={handleHeaderUpdate}
            disabled={updating}
            title={`Download and install Vapour Launcher v${availableUpdate.version}`}
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-500/20 border border-emerald-400/45 text-emerald-100 hover:bg-emerald-500/30 transition-colors disabled:opacity-60"
          >
            <Icon
              icon={updating ? "svg-spinners:ring-resize" : "solar:download-bold"}
              className="w-3.5 h-3.5 text-emerald-300"
            />
            <span>
              {updating
                ? updatePct !== null
                  ? `Updating ${updatePct}%`
                  : "Installing..."
                : `Update v${availableUpdate.version}`}
            </span>
          </button>
        )}
        {winterSeason && (
          <button
            type="button"
            onClick={toggleWinterMode}
            title={
              isWinterEnabled
                ? "Winter Mode: On (Snowfall & Holiday vibe · available until Feb 1)"
                : "Winter Mode: Off (Click to enable · available until Feb 1)"
            }
            className={cn(
              "hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors",
              isWinterEnabled
                ? "bg-sky-400/15 border-sky-300/40 text-sky-100 hover:bg-sky-400/25"
                : "bg-white/[0.04] border-white/10 text-zinc-400 hover:text-zinc-200 hover:border-white/25",
            )}
          >
            <Icon
              icon="solar:snowflake-bold"
              className={cn(
                "w-3.5 h-3.5",
                isWinterEnabled ? "text-sky-300" : "text-zinc-500",
              )}
            />
            <span>Winter</span>
            {isWinterEnabled && (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.8)]" />
            )}
          </button>
        )}
        <UserProfileBar />
        <WindowControls className="ml-1" />
      </div>
    </header>
  );
}
