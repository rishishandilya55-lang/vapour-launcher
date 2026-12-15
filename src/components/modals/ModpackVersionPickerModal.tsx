import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Icon } from "@iconify/react";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/buttons/Button";
import { SearchStyleInput } from "../ui/Input";
import { FilterDropdown } from "../ui/FilterDropdown";
import { VersionTable } from "../mods/VersionTable";
import UnifiedService from "../../services/unified-service";
import { ModPlatform, type UnifiedVersion } from "../../types/unified";
import {
  extractAvailableGameVersions,
  extractAvailableLoaders,
  filterModpackVersions,
  pickPreferredModpackVersion,
} from "../../utils/modpack-version-selection";

interface ModpackVersionPickerModalProps {
  projectTitle: string;
  projectId: string;
  source: ModPlatform;
  initialVersions: UnifiedVersion[];
  initialGameVersions?: string[];
  initialLoaders?: string[];
  onSelectVersion: (version: UnifiedVersion) => void;
  onClose: () => void;
}

export function ModpackVersionPickerModal({
  projectTitle,
  projectId,
  source,
  initialVersions,
  initialGameVersions = [],
  initialLoaders = [],
  onSelectVersion,
  onClose,
}: ModpackVersionPickerModalProps) {
  const [versions, setVersions] = useState<UnifiedVersion[]>(initialVersions);
  const [gameVersions, setGameVersions] = useState<string[]>(initialGameVersions);
  const [loaders, setLoaders] = useState<string[]>(initialLoaders);
  const [releaseType, setReleaseType] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [displayedCount, setDisplayedCount] = useState<number>(25);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);

  const availableGameVersions = useMemo(
    () => extractAvailableGameVersions(versions),
    [versions],
  );
  const availableLoaders = useMemo(
    () => extractAvailableLoaders(versions),
    [versions],
  );

  // Also preserve selected filter options even if initial CurseForge page didn't include them yet
  const gameVersionOptions = useMemo(() => {
    const merged = Array.from(new Set([...availableGameVersions, ...gameVersions])).sort((a, b) =>
      b.localeCompare(a, undefined, { numeric: true, sensitivity: "base" }),
    );
    return [
      { value: "all", label: "All MC Versions" },
      ...merged.map((v) => ({ value: v, label: v })),
    ];
  }, [availableGameVersions, gameVersions]);

  const loaderOptions = useMemo(() => {
    const baseLoaders =
      availableLoaders.length > 0
        ? availableLoaders
        : ["fabric", "forge", "neoforge", "quilt"];
    return [
      { value: "all", label: "All Loaders" },
      ...baseLoaders.map((l) => ({
        value: l,
        label: l.charAt(0).toUpperCase() + l.slice(1),
      })),
    ];
  }, [availableLoaders]);

  const channelOptions = [
    { value: "all", label: "All Channels" },
    { value: "release", label: "Release" },
    { value: "beta", label: "Beta" },
    { value: "alpha", label: "Alpha" },
  ];

  // For CurseForge packs, fetching with gameVersions/loaders finds versions beyond the newest 50 files.
  useEffect(() => {
    if (source !== ModPlatform.CurseForge) return;
    if (gameVersions.length === 0 && loaders.length === 0) return;

    let cancelled = false;
    setLoadingMore(true);
    UnifiedService.getModVersions({
      source,
      project_id: projectId,
      game_versions: gameVersions.length > 0 ? gameVersions : undefined,
      loaders: loaders.length > 0 ? loaders : undefined,
      limit: 50,
    })
      .then((res) => {
        if (cancelled || !res?.versions?.length) return;
        setVersions((prev) => {
          const seen = new Set(prev.map((v) => v.id));
          const merged = [...prev];
          for (const item of res.versions) {
            if (!seen.has(item.id)) {
              seen.add(item.id);
              merged.push(item);
            }
          }
          return merged;
        });
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingMore(false);
      });

    return () => {
      cancelled = true;
    };
  }, [source, projectId, gameVersions, loaders]);

  const handleLoadOlderCurseForge = async () => {
    if (loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await UnifiedService.getModVersions({
        source,
        project_id: projectId,
        game_versions: gameVersions.length > 0 ? gameVersions : undefined,
        loaders: loaders.length > 0 ? loaders : undefined,
        offset: versions.length,
        limit: 50,
      });
      if (res?.versions?.length) {
        setVersions((prev) => {
          const seen = new Set(prev.map((v) => v.id));
          return [...prev, ...res.versions.filter((v) => !seen.has(v.id))];
        });
        setDisplayedCount((c) => c + 50);
      }
    } finally {
      setLoadingMore(false);
    }
  };

  const filteredVersions = useMemo(
    () =>
      filterModpackVersions(versions, {
        gameVersions,
        loaders,
        releaseType,
        searchQuery,
      }),
    [versions, gameVersions, loaders, releaseType, searchQuery],
  );

  const preferredLatest = useMemo(
    () => pickPreferredModpackVersion(filteredVersions),
    [filteredVersions],
  );

  return (
    <Modal
      title={`Select Modpack Version`}
      titleSubtitle={
        <span className="text-xs font-mono text-white/60">
          {projectTitle} • {filteredVersions.length} version{filteredVersions.length === 1 ? "" : "s"}
        </span>
      }
      onClose={onClose}
      width="xl"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <Button variant="secondary" size="md" onClick={onClose}>
            Cancel
          </Button>
          <div className="flex items-center gap-2">
            {source === ModPlatform.CurseForge && (
              <Button
                variant="secondary"
                size="md"
                disabled={loadingMore}
                onClick={() => void handleLoadOlderCurseForge()}
                icon={
                  <Icon
                    icon={loadingMore ? "svg-spinners:ring-resize" : "solar:history-bold"}
                    className="w-4 h-4"
                  />
                }
              >
                {loadingMore ? "Loading..." : "Fetch Older Builds"}
              </Button>
            )}
            {preferredLatest && (
              <Button
                variant="default"
                size="md"
                onClick={() => onSelectVersion(preferredLatest)}
                icon={<Icon icon="solar:download-minimalistic-bold" className="w-4 h-4" />}
              >
                Install {preferredLatest.version_number}
              </Button>
            )}
          </div>
        </div>
      }
    >
      <div className="p-5 space-y-4">
        {/* Filter controls */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
          <SearchStyleInput
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search version..."
            className="text-sm"
          />
          <FilterDropdown
            icon="solar:tag-bold"
            value={releaseType}
            onChange={setReleaseType}
            options={channelOptions}
          />
          <FilterDropdown
            icon="solar:gamepad-bold"
            multiple
            value={gameVersions}
            onChange={setGameVersions}
            options={gameVersionOptions}
          />
          <FilterDropdown
            icon="solar:box-bold"
            multiple
            value={loaders}
            onChange={setLoaders}
            options={loaderOptions}
          />
        </div>

        {/* Scrollable versions table */}
        <div className="max-h-[52vh] overflow-y-auto custom-scrollbar pr-1">
          {loadingMore && filteredVersions.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-white/60">
              <Icon icon="svg-spinners:ring-resize" className="w-5 h-5" />
              <span>Loading matching modpack versions...</span>
            </div>
          ) : filteredVersions.length > 0 ? (
            <VersionTable
              versions={filteredVersions.slice(0, displayedCount)}
              remaining={Math.max(0, filteredVersions.length - displayedCount)}
              onLoadMore={() => setDisplayedCount((c) => c + 25)}
              onInstall={(version) => onSelectVersion(version)}
            />
          ) : (
            <div className="rounded-lg border border-white/10 bg-black/30 p-6 text-center space-y-3">
              <p className="text-sm text-white/60">
                No modpack versions match those filters.
              </p>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setGameVersions([]);
                  setLoaders([]);
                  setReleaseType("all");
                  setSearchQuery("");
                }}
              >
                Clear Filters
              </Button>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

export function askModpackVersion(
  showModal: (id: string, component: ReactNode, zIndex?: number) => void,
  hideModal: (id: string) => void,
  options: {
    modalId: string;
    projectTitle: string;
    projectId: string;
    source: ModPlatform;
    initialVersions: UnifiedVersion[];
    initialGameVersions?: string[];
    initialLoaders?: string[];
  },
): Promise<UnifiedVersion | null> {
  return new Promise<UnifiedVersion | null>((resolve) => {
    let settled = false;
    const finish = (chosen: UnifiedVersion | null) => {
      if (settled) return;
      settled = true;
      hideModal(options.modalId);
      resolve(chosen);
    };

    showModal(
      options.modalId,
      <ModpackVersionPickerModal
        projectTitle={options.projectTitle}
        projectId={options.projectId}
        source={options.source}
        initialVersions={options.initialVersions}
        initialGameVersions={options.initialGameVersions}
        initialLoaders={options.initialLoaders}
        onSelectVersion={(version) => finish(version)}
        onClose={() => finish(null)}
      />,
      1150,
    );
  });
}
