import type { ReactNode } from "react";
import { Icon } from "@iconify/react";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/buttons/Button";

interface VapourClientPromptModalProps {
  subjectName: string;
  gameVersion?: string | null;
  isModpack?: boolean;
  onIncludeVapour: () => void;
  onWithoutVapour: () => void;
  onCancel?: () => void;
}

export function VapourClientPromptModal({
  subjectName,
  gameVersion,
  isModpack = true,
  onIncludeVapour,
  onWithoutVapour,
  onCancel,
}: VapourClientPromptModalProps) {
  const kindLabel = isModpack ? "modpack" : "profile";
  const mcLabel = gameVersion?.trim() || "Fabric";
  const jarName = gameVersion?.trim() ? `vapour-${gameVersion.trim()}.jar` : "vapour-<version>.jar";

  return (
    <Modal
      title="Include Vapour Client?"
      titleSubtitle={
        <span className="text-xs font-mono text-white/60">
          {subjectName} • {mcLabel} Fabric
        </span>
      }
      onClose={onCancel ?? onWithoutVapour}
      width="md"
      footer={
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5">
          <Button variant="secondary" size="md" onClick={onWithoutVapour}>
            No, {isModpack ? "Modpack Only" : "Without Vapour"}
          </Button>
          <Button
            variant="default"
            size="md"
            onClick={onIncludeVapour}
            icon={<Icon icon="solar:bolt-bold" className="w-4 h-4" />}
          >
            Yes, Include Vapour Client
          </Button>
        </div>
      }
    >
      <div className="p-6 space-y-4 text-sm text-white/80 leading-relaxed">
        <p>
          <span className="font-semibold text-white">{subjectName}</span> runs Minecraft{" "}
          <span className="font-mono text-white">{mcLabel} (Fabric)</span>, which is supported by{" "}
          <span className="font-semibold text-white">Vapour Client</span>.
        </p>
        <p className="text-white/65">
          Do you want to launch this {kindLabel} with Vapour Client included, or keep the{" "}
          {kindLabel} mods untouched?
        </p>
        <div className="rounded-lg border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs text-white/60 space-y-1">
          <p>• Choosing <span className="text-white/90">Yes</span> adds <span className="font-mono">{jarName}</span> and keeps any pinned dependencies supplied by the {kindLabel}.</p>
          <p>• You can change this setting anytime in Profile Settings.</p>
        </div>
      </div>
    </Modal>
  );
}

export function askVapourClientInclusion(
  showModal: (id: string, component: ReactNode, zIndex?: number) => void,
  hideModal: (id: string) => void,
  options: {
    modalId: string;
    subjectName: string;
    gameVersion?: string | null;
    isModpack?: boolean;
    allowCancel?: boolean;
  },
): Promise<boolean | null> {
  return new Promise<boolean | null>((resolve) => {
    let settled = false;
    const finish = (choice: boolean | null) => {
      if (settled) return;
      settled = true;
      hideModal(options.modalId);
      resolve(choice);
    };

    showModal(
      options.modalId,
      <VapourClientPromptModal
        subjectName={options.subjectName}
        gameVersion={options.gameVersion}
        isModpack={options.isModpack}
        onIncludeVapour={() => finish(true)}
        onWithoutVapour={() => finish(false)}
        onCancel={() => finish(options.allowCancel ? null : false)}
      />,
      1200,
    );
  });
}
