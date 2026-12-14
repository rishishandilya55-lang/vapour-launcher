/**
 * Brand and partner configuration for Vapour Launcher.
 * Change the URLs and server list here; the UI reads them from this file.
 */

export const VAPOUR_BRAND = {
  productName: "Vapour Launcher",
  brandName: "Vapour",
  supportedGameVersion: "1.21.4",
  supportedLoader: "fabric",
  siteUrl: "https://vapourclient.bond",
  storeUrl: "https://vapourclient.bond",
  discordUrl: "https://vapourclient.bond",
  newsUrl: "https://vapourclient.bond",
} as const;

export interface PartnerServer {
  /** Stable id used for React keys. */
  id: string;
  name: string;
  address: string;
  /** Short line shown under the name. */
  tagline: string;
  /** Two-letter mark used when the server has no favicon yet. */
  mark: string;
}

export const PARTNER_SERVERS: PartnerServer[] = [
  {
    id: "hypixel",
    name: "Hypixel",
    address: "mc.hypixel.net",
    tagline: "Minigames",
    mark: "H",
  },
  {
    id: "gommehd",
    name: "GommeHD",
    address: "gommehd.net",
    tagline: "PvP",
    mark: "G",
  },
  {
    id: "mccisland",
    name: "MCC Island",
    address: "play.mccisland.net",
    tagline: "Party games",
    mark: "M",
  },
  {
    id: "donutsmp",
    name: "DonutSMP",
    address: "donutsmp.net",
    tagline: "Survival",
    mark: "D",
  },
  {
    id: "hoplite",
    name: "HopLite",
    address: "mc.hoplite.gg",
    tagline: "PvP",
    mark: "H",
  },
];
