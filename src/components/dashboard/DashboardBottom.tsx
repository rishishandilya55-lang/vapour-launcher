import { useEffect } from "react";
import { Icon } from "@iconify/react";
import { openExternalUrl } from "../../services/tauri-service";
import { fetchLauncherNews } from "../../services/nrc-service";
import { VAPOUR_BRAND } from "../../config/vapour-brand";
import { NEWS_PAGE_SIZE, useNewsStore } from "../../store/useNewsStore";
import { newsLocale } from "../../types/launcherNews";
import { useThemeStore } from "../../store/useThemeStore";

const FALLBACK_BANNER = "/images/news-bg.png";

export function DashboardBottom() {
  const { items, setFirstPage } = useNewsStore();
  const locale = newsLocale(useThemeStore((s) => s.language));

  useEffect(() => {
    fetchLauncherNews(1, NEWS_PAGE_SIZE)
      .then((page) => setFirstPage(page))
      .catch(() => undefined);
  }, [setFirstPage]);

  const openLink = (url?: string) => {
    if (!url) return;
    void openExternalUrl(url).catch(() => undefined);
  };

  const featured = items[0];
  const title = featured
    ? featured.title[locale] || featured.title.en || VAPOUR_BRAND.productName
    : "Welcome to Vapour Launcher";
  const subtitle = featured
    ? "Open the post on vapourclient.bond"
    : "Your profiles, mods and partner servers in one place.";
  const image = featured?.thumbnailUrl || FALLBACK_BANNER;
  const url = featured
    ? featured.url?.[locale] || featured.url?.en || VAPOUR_BRAND.newsUrl
    : VAPOUR_BRAND.newsUrl;

  return (
    <section className="flex flex-col gap-3 flex-shrink-0" aria-label="What's new">
      <div className="flex items-center justify-between px-0.5">
        <h2 className="text-[15px] font-semibold tracking-tight text-white">
          What&apos;s new
        </h2>
        <button
          type="button"
          onClick={() => openLink(VAPOUR_BRAND.newsUrl)}
          className="text-[12px] font-medium text-zinc-400 hover:text-white transition-colors"
        >
          All news
        </button>
      </div>

      <button
        type="button"
        onClick={() => openLink(url)}
        className="group vapour-card vapour-round-2xl relative h-[190px] sm:h-[210px] w-full overflow-hidden text-left"
      >
        <img
          src={image}
          alt=""
          aria-hidden
          className="absolute inset-0 h-full w-full object-cover opacity-80 transition-transform duration-500 group-hover:scale-[1.03]"
        />
        <div
          aria-hidden
          className="absolute inset-0"
          style={{
            background:
              "linear-gradient(90deg, rgba(7,8,11,0.92) 0%, rgba(7,8,11,0.62) 48%, rgba(7,8,11,0.12) 100%)",
          }}
        />

        <div className="relative z-10 flex h-full flex-col justify-end gap-2 p-5 sm:p-6">
          <span className="inline-flex w-fit items-center vapour-round-full bg-white/[0.14] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-100 backdrop-blur-sm">
            launcher
          </span>
          <h3 className="max-w-[620px] font-smallcaps text-2xl sm:text-3xl font-bold uppercase leading-tight tracking-wide text-white line-clamp-2">
            {title}
          </h3>
          <div className="flex items-end justify-between gap-4">
            <p className="max-w-[560px] text-[12px] text-zinc-300 line-clamp-1">
              {subtitle}
            </p>
            <Icon
              icon="solar:arrow-right-up-linear"
              className="h-4 w-4 flex-shrink-0 text-zinc-300 transition-colors group-hover:text-white"
            />
          </div>
        </div>
      </button>
    </section>
  );
}
