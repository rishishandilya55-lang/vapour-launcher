import { useState, type FormEvent } from "react";
import { Icon } from "@iconify/react";
import { useMinecraftAuthStore } from "../../store/minecraft-auth-store";
import { cn } from "../../lib/utils";

interface OfflineAccountFormProps {
  submitLabel?: string;
  placeholder?: string;
  compact?: boolean;
  className?: string;
  onSuccess?: () => void;
}

export function OfflineAccountForm({
  submitLabel = "Offline",
  placeholder = "Offline username...",
  compact = false,
  className,
  onSuccess,
}: OfflineAccountFormProps) {
  const [username, setUsername] = useState("");
  const addOfflineAccount = useMinecraftAuthStore((s) => s.addOfflineAccount);
  const isLoading = useMinecraftAuthStore((s) => s.isLoading);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = username.trim();
    if (!trimmed || isLoading) return;

    const added = await addOfflineAccount(trimmed);
    if (added) {
      setUsername("");
      onSuccess?.();
    }
  };

  return (
    <form onSubmit={handleSubmit} className={cn("flex items-center gap-1.5 w-full", className)}>
      <div className="relative flex-1 min-w-0">
        <Icon
          icon="solar:user-bold"
          className={cn(
            "absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none",
            compact ? "w-3.5 h-3.5" : "w-4 h-4",
          )}
        />
        <input
          type="text"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder={placeholder}
          maxLength={16}
          disabled={isLoading}
          aria-label="Offline Minecraft username"
          className={cn(
            "w-full rounded-md bg-black/50 border border-white/15 focus:border-[rgba(var(--accent-rgb),0.6)] text-white placeholder:text-zinc-500 outline-none transition-colors",
            compact ? "h-8 pl-8 pr-2.5 text-xs" : "h-10 pl-9 pr-3 text-sm",
          )}
        />
      </div>
      <button
        type="submit"
        disabled={isLoading || !username.trim()}
        className={cn(
          "no-radius rounded-md bg-[rgba(var(--accent-rgb),0.16)] hover:bg-[rgba(var(--accent-rgb),0.28)] disabled:opacity-40 border border-[rgba(var(--accent-rgb),0.3)] font-medium text-white transition-colors whitespace-nowrap flex-shrink-0",
          compact ? "h-8 px-2.5 text-[11px]" : "h-10 px-4 text-xs tracking-wide",
        )}
      >
        {submitLabel}
      </button>
    </form>
  );
}
