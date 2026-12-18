import { create } from "zustand";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { toast } from "react-hot-toast";
import {
  getCachedVapourVersions,
  installVapourVersion,
  refreshVapourVersions,
  type DiscoveredVapourVersionItem,
  type VapourVersionDiscoveryState,
} from "../services/vapour-service";
import { compareMcVersionsDesc } from "../utils/mc-version-sort";
import { useProfileStore } from "./profile-store";

interface VapourVersionsStore {
  versions: DiscoveredVapourVersionItem[];
  newVersions: string[];
  fromCache: boolean;
  online: boolean;
  lastSyncedAt: string | null;
  error: string | null;
  loading: boolean;
  installingVersion: string | null;
  initialized: boolean;
  applyState: (state: VapourVersionDiscoveryState, notifyNew?: boolean) => void;
  loadCached: () => Promise<void>;
  refreshFromWorker: (notifyNew?: boolean) => Promise<void>;
  installVersion: (mcVersion: string) => Promise<string | null>;
  subscribeToUpdates: () => void;
}

let unlistenPromise: Promise<UnlistenFn> | null = null;
const notifiedNewVersions = new Set<string>();

function sortVersions(items: DiscoveredVapourVersionItem[]): DiscoveredVapourVersionItem[] {
  return [...items].sort((a, b) => compareMcVersionsDesc(a.id, b.id));
}

function notifyIfNewVersions(newVersions: string[]) {
  const unseen = newVersions.filter((v) => !notifiedNewVersions.has(v));
  if (unseen.length === 0) return;
  for (const v of unseen) {
    notifiedNewVersions.add(v);
  }
  const label = unseen.length === 1 ? `Minecraft ${unseen[0]}` : unseen.join(", ");
  toast.success(`New Vapour Client version available: ${label}`);
}

export const useVapourVersionsStore = create<VapourVersionsStore>((set, get) => ({
  versions: [],
  newVersions: [],
  fromCache: true,
  online: false,
  lastSyncedAt: null,
  error: null,
  loading: false,
  installingVersion: null,
  initialized: false,

  applyState: (state, notifyNew = false) => {
    const sorted = sortVersions(state.versions ?? []);
    const newVers = state.newVersions ?? [];
    set({
      versions: sorted,
      newVersions: newVers,
      fromCache: state.fromCache,
      online: state.online,
      lastSyncedAt: state.lastSyncedAt ?? null,
      error: state.error ?? null,
      initialized: true,
    });
    if (notifyNew && newVers.length > 0) {
      notifyIfNewVersions(newVers);
    }
  },

  loadCached: async () => {
    try {
      const cached = await getCachedVapourVersions();
      get().applyState(cached, false);
    } catch {
      set({ initialized: true });
    }
  },

  refreshFromWorker: async (notifyNew = true) => {
    if (get().loading) return;
    set({ loading: true });
    try {
      const fresh = await refreshVapourVersions();
      get().applyState(fresh, notifyNew);
      if (fresh.online) {
        await useProfileStore.getState().fetchProfiles();
      }
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : String(err),
        initialized: true,
      });
    } finally {
      set({ loading: false });
    }
  },

  installVersion: async (mcVersion: string) => {
    if (get().installingVersion) return null;
    set({ installingVersion: mcVersion });
    try {
      const result = await installVapourVersion(mcVersion);
      get().applyState(result.state, false);
      await useProfileStore.getState().fetchProfiles();
      const installedProfile = useProfileStore
        .getState()
        .profiles.find((p) => p.id === result.profileId);
      if (installedProfile) {
        useProfileStore.getState().setSelectedProfile(installedProfile);
      }
      toast.success(`Vapour Client ${mcVersion} is ready!`);
      return result.profileId;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(`Failed to install Vapour ${mcVersion}: ${msg}`);
      return null;
    } finally {
      set({ installingVersion: null });
    }
  },

  subscribeToUpdates: () => {
    if (unlistenPromise) return;
    unlistenPromise = listen<VapourVersionDiscoveryState>(
      "vapour_versions_updated",
      (event) => {
        get().applyState(event.payload, true);
      },
    );
  },
}));
