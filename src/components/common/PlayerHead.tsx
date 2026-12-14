import React, { useEffect, useState } from "react";
import { cn } from "../../lib/utils";
import { useTranslation } from "react-i18next";
import { usePlayerAvatar } from "../../hooks/usePlayerAvatar";

interface PlayerHeadProps {
  uuid: string | null | undefined;
  username?: string | null;
  size?: number;
  overlay?: boolean;
  fill?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

export function PlayerHead({
  uuid,
  username,
  size = 64,
  overlay = true,
  fill = false,
  className,
  style,
}: PlayerHeadProps) {
  const { t } = useTranslation();
  const avatarUrl = usePlayerAvatar({ uuid, size, overlay });
  const [hasError, setHasError] = useState(false);

  useEffect(() => setHasError(false), [avatarUrl]);

  const sizeStyle: React.CSSProperties = fill
    ? { width: "100%", height: "100%" }
    : { width: size, height: size };

  if (avatarUrl && !hasError) {
    return (
      <img
        src={avatarUrl}
        alt={username ? t("skins.player_head_named", { name: username }) : t("skins.player_head")}
        draggable={false}
        className={cn("mc-head object-cover select-none", className)}
        style={{ ...sizeStyle, ...style }}
        onError={() => setHasError(true)}
      />
    );
  }

  return (
    <span
      role="img"
      aria-label={username ? t("skins.player_head_named", { name: username }) : t("skins.player_head")}
      className={cn("block select-none", className)}
      style={{
        ...sizeStyle,
        ...style,
        backgroundImage: "url('/skins/steve.png')",
        backgroundSize: "800% 800%",
        backgroundPosition: "14.2857% 14.2857%",
        imageRendering: "pixelated",
      }}
    />
  );
}
