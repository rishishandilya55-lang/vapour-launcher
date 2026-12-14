import { type ReactNode, useEffect, useState } from "react";
import { VerticalNavbar, type NavItem } from "../navigation/VerticalNavbar";
import { UserProfileBar } from "../header/UserProfileBar";
import { NavigationHistory } from "../ui/NavigationHistory";
import { WindowControls } from "../ui/WindowControls";
import { LauncherBackdrop, useLauncherSurface } from "./LauncherBackdrop";
import * as ConfigService from "../../services/launcher-config-service";
import { ProfileWizardV2Modal } from "../modals/ProfileWizardV2Modal";
import { ProfileSettingsModal } from "../modals/ProfileSettingsModal";
import { SettingsModal } from "../modals/SettingsModal";
import { ProfileDuplicateModal } from "../modals/ProfileDuplicateModal";

interface AppLayoutProps {
  children: ReactNode;
  activeTab: string;
  onNavChange: (tabId: string) => void;
}

const VAPOUR_NAV_ITEMS: NavItem[] = [
  { id: "play", label: "Play", icon: "solar:home-2-bold" },
  { id: "profiles", label: "Profiles", icon: "solar:layers-minimalistic-bold" },
  { id: "mods", label: "Mods", icon: "solar:box-bold-duotone" },
  { id: "store", label: "Store", icon: "solar:shop-2-bold" },
];

export function AppLayout({
  children,
  activeTab,
  onNavChange,
}: AppLayoutProps) {
  const { style: surfaceStyle, shouldShowEffects } = useLauncherSurface(activeTab);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#08090B] text-zinc-100 select-none">
      <VerticalNavbar
        items={VAPOUR_NAV_ITEMS}
        activeItem={activeTab}
        onItemClick={onNavChange}
      />

      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden relative">
        <HeaderBar />

        <main
          className="flex-1 relative overflow-y-auto overflow-x-hidden custom-scrollbar"
          style={surfaceStyle}
        >
          <LauncherBackdrop activeTab={activeTab} showEffects={shouldShowEffects} />
          <div className="relative z-10 min-h-full flex flex-col">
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

function HeaderBar() {
  const [appVersion, setAppVersion] = useState<string>("0.6.32");

  useEffect(() => {
    let mounted = true;
    ConfigService.getAppVersion()
      .then((version) => {
        if (mounted && version) setAppVersion(version);
      })
      .catch(() => {
        // Ignore version lookup outside Tauri
      });
    return () => {
      mounted = false;
    };
  }, []);

  return (
    <header
      className="h-14 flex-shrink-0 flex items-center justify-between px-5 border-b border-[rgba(var(--accent-rgb),0.18)] bg-[#08090B]/95 backdrop-blur-xl z-20"
      style={{
        backgroundImage:
          "linear-gradient(90deg, rgba(var(--accent-rgb), 0.08) 0%, transparent 48%, rgba(var(--accent-rgb), 0.04) 100%)",
      }}
      data-tauri-drag-region
    >
      <div className="flex items-center gap-3.5" data-tauri-drag-region>
        <NavigationHistory />

        <div className="h-4 w-px bg-[rgba(var(--accent-rgb),0.22)]" />

        <div className="flex items-center gap-2.5" data-tauri-drag-region>
          <h1
            className="font-smallcaps text-xl leading-none tracking-[0.16em] font-bold text-white"
            data-tauri-drag-region
          >
            Vapour Launcher
          </h1>
          <span
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[rgba(var(--accent-rgb),0.1)] border border-[rgba(var(--accent-rgb),0.28)] text-zinc-100"
            data-tauri-drag-region
          >
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] shadow-[0_0_8px_var(--accent)]" />
            1.21.4 Fabric
          </span>
          <span
            className="hidden md:inline-block text-[11px] text-zinc-500 font-mono"
            data-tauri-drag-region
          >
            v{appVersion}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <UserProfileBar />
        <WindowControls className="ml-1" />
      </div>
    </header>
  );
}
