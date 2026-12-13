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
  { id: "play", label: "Home", icon: "solar:home-2-bold" },
  { id: "profiles", label: "Profiles", icon: "solar:layers-minimalistic-bold" },
  { id: "mods", label: "Mods", icon: "solar:box-bold-duotone" },
  { id: "skins", label: "Skins", icon: "solar:user-circle-bold" },
];

export function AppLayout({
  children,
  activeTab,
  onNavChange,
}: AppLayoutProps) {
  const { style: surfaceStyle, shouldShowEffects } = useLauncherSurface(activeTab);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#0B0D12] text-slate-100 select-none">
      {/* Compact Left-Hand Vertical Icon Rail */}
      <VerticalNavbar
        items={VAPOUR_NAV_ITEMS}
        activeItem={activeTab}
        onItemClick={onNavChange}
      />

      {/* Right Main Shell */}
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

      {/* Global Launcher Modals */}
      <ProfileWizardV2Modal />
      <ProfileSettingsModal />
      <SettingsModal />
      <ProfileDuplicateModal />
    </div>
  );
}

function HeaderBar() {
  const [appVersion, setAppVersion] = useState<string>("1.0.0");

  useEffect(() => {
    let mounted = true;
    ConfigService.getAppVersion()
      .then((version) => {
        if (mounted && version) setAppVersion(version);
      })
      .catch(() => {
        // Ignore version lookup failure in browser preview
      });
    return () => {
      mounted = false;
    };
  }, []);

  return (
    <header
      className="h-14 flex-shrink-0 flex items-center justify-between px-5 border-b border-white/[0.06] bg-[#0B0D12]/80 backdrop-blur-xl z-20"
      data-tauri-drag-region
    >
      <div className="flex items-center gap-3.5" data-tauri-drag-region>
        <NavigationHistory />

        <div className="h-4 w-px bg-white/10" />

        <div className="flex items-center gap-2.5" data-tauri-drag-region>
          <span
            className="text-sm font-bold tracking-[0.2em] uppercase vapour-gradient-text"
            data-tauri-drag-region
          >
            Vapour Client
          </span>
          <span
            className="hidden sm:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-white/[0.04] border border-white/[0.08] text-slate-300"
            data-tauri-drag-region
          >
            <span className="w-1.5 h-1.5 rounded-full bg-[#38BDF8]" />
            1.21.4 Fabric
          </span>
          <span
            className="hidden md:inline-block text-[11px] font-mono text-slate-500"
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
