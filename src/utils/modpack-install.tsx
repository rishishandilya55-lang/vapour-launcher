import type { ReactNode } from "react";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { toast } from "react-hot-toast";
import { ProgressToast } from "../components/ui/ProgressToast";
import { askVapourClientInclusion } from "../components/modals/VapourClientPromptModal";
import { CurseForgeService } from "../services/curseforge-service";
import { ModrinthService } from "../services/modrinth-service";
import { useProfileStore } from "../store/profile-store";
import { EventType, type EventPayload } from "../types/events";
import { ModPlatform, type UnifiedVersion } from "../types/unified";
import {
  isUnifiedVersionVapourSupported,
  isVapourSupportedTarget,
} from "./vapour-compatibility";

export interface InstallModpackVersionOptions {
  projectId: string;
  projectTitle: string;
  source: ModPlatform;
  iconUrl?: string | null;
  version: UnifiedVersion;
  showModal: (id: string, component: ReactNode, zIndex?: number) => void;
  hideModal: (id: string) => void;
  successMessage?: string;
}

export async function installModpackVersion({
  projectId,
  projectTitle,
  source,
  iconUrl,
  version,
  showModal,
  hideModal,
  successMessage,
}: InstallModpackVersionOptions): Promise<string | null> {
  if (!version?.files?.length) {
    throw new Error("Selected modpack version has no downloadable files.");
  }

  const primaryFile = version.files.find((f) => f.primary) || version.files[0];
  if (!primaryFile) {
    throw new Error(`No downloadable file found for ${projectTitle} (${version.version_number}).`);
  }

  let preselectedVapour: boolean | undefined;
  if (isUnifiedVersionVapourSupported(version)) {
    const picked = await askVapourClientInclusion(showModal, hideModal, {
      modalId: `vapour-modpack-choice-${projectId}-${version.id}`,
      subjectName: `${projectTitle} (${version.version_number})`,
      gameVersion: version.game_versions?.[0],
      isModpack: true,
      allowCancel: true,
    });
    if (picked === null) {
      return null;
    }
    preselectedVapour = picked;
  }

  const eventId = crypto.randomUUID();
  const toastId = `install-${eventId}`;
  const fileName = primaryFile.filename || projectTitle || "modpack";
  let progressUnlisten: UnlistenFn | null = null;

  try {
    progressUnlisten = await listen<EventPayload>("state_event", (progressEvent) => {
      const payload = progressEvent.payload;
      if (payload.event_type !== EventType.TaskProgress) return;
      if (payload.event_id !== eventId) return;

      const progress = (payload.progress ?? 0) * 100;
      toast.custom(
        () => <ProgressToast message={`Installing ${fileName}`} progress={progress} />,
        { id: toastId, duration: Infinity },
      );
    });

    toast.custom(
      () => <ProgressToast message={`Installing ${fileName}`} progress={0} />,
      { id: toastId, duration: Infinity },
    );

    let newProfileId: string;
    if (source === ModPlatform.CurseForge) {
      const cfProjectId = parseInt(projectId, 10);
      const cfFileId = parseInt(version.id, 10);
      if (Number.isNaN(cfProjectId) || Number.isNaN(cfFileId)) {
        throw new Error("Invalid project or file ID for CurseForge modpack");
      }
      newProfileId = await CurseForgeService.downloadAndInstallCurseForgeModpack(
        cfProjectId,
        cfFileId,
        primaryFile.filename,
        primaryFile.url,
        iconUrl || undefined,
        primaryFile.size,
        eventId,
      );
    } else {
      newProfileId = await ModrinthService.downloadAndInstallModpack(
        projectId,
        version.id,
        primaryFile.filename,
        primaryFile.url,
        iconUrl || undefined,
        primaryFile.size,
        eventId,
      );
    }

    if (progressUnlisten) {
      progressUnlisten();
      progressUnlisten = null;
    }

    if (preselectedVapour !== undefined) {
      await useProfileStore
        .getState()
        .patchProfile(newProfileId, { use_vapour_client: preselectedVapour });
    } else {
      const created = await useProfileStore
        .getState()
        .getProfile(newProfileId)
        .catch(() => null);
      if (
        created &&
        !created.is_standard_version &&
        isVapourSupportedTarget(created.game_version, created.loader)
      ) {
        const picked = await askVapourClientInclusion(showModal, hideModal, {
          modalId: `vapour-modpack-post-${newProfileId}`,
          subjectName: created.name,
          gameVersion: created.game_version,
          isModpack: true,
          allowCancel: false,
        });
        await useProfileStore
          .getState()
          .patchProfile(newProfileId, { use_vapour_client: Boolean(picked) });
      }
    }

    toast.success(
      successMessage ?? `${projectTitle} (${version.version_number}) installed!`,
      { id: toastId, duration: 3000 },
    );

    await useProfileStore.getState().fetchProfiles();
    return newProfileId;
  } catch (err: any) {
    toast.error(
      `Failed to install ${projectTitle} (${version.version_number}): ${err?.message || err}`,
      { id: toastId },
    );
    throw err;
  } finally {
    if (progressUnlisten) {
      progressUnlisten();
    }
  }
}
