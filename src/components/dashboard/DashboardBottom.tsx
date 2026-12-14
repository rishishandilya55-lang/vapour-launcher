import { useEffect } from "react";
import { Icon } from "@iconify/react";
import { openExternalUrl } from "../../services/tauri-service";
import { fetchLauncherNews } from "../../services/nrc-service";
import { VAPOUR_BRAND } from "../../config/vapour-brand";
import { NEWS_PAGE_SIZE, useNewsStore } from "../../store/useNewsStore";
import { newsLocale } from "../../types/launcherNews";
import { useThemeStore } from "../../store/useThemeStore";

interface NewsBannerSlot {
  id: string;
  /** Place images in `public/news/` and set e.g. `"/news/banner-1.png"`. */
  image?: string;
  alt?: string;
  url?: string;
}

const LOCAL_NEWS_BANNERS: NewsBannerSlot[] = [
  { id: "news-slot-1" },
  { id: "news-slot-2" },
  { id: "news-slot-3" },
];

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

  const hasRemoteNews = items.length > 0;

  return (
    <section className="flex flex-col gap-3 flex-shrink-0" aria-label="Latest News">
      <div className="flex items-center justify-between px-0.5">
        <h2 className="font-smallcaps text-xs tracking-[0.18em] text-zinc-200">
          Latest News
        </h2>
        <button
          type="button"
          onClick={() => openLink(VAPOUR_BRAND.newsUrl)}
          className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-[var(--accent-light)] transition-colors"
        >
          <span>vapourclient.bond</span>
          <Icon icon="solar:arrow-right-up-linear" className="w-3 h-3" />
        </button>
      </div>

      {hasRemoteNews ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {items.slice(0, 3).map((item) => {
            const title = item.title[locale] || item.title.en || "";
            const postUrl = item.url?.[locale] || item.url?.en || VAPOUR_BRAND.newsUrl;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => openLink(postUrl)}
                className="group vapour-card relative h-44 sm:h-48 w-full rounded-2xl overflow-hidden text-left"
              >
                {item.thumbnailUrl && (
                  <img
                    src={item.thumbnailUrl}
                    alt={title}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                )}
                {title && (
                  <div className="absolute inset-x-0 bottom-0 p-3.5 bg-gradient-to-t from-black/85 via-black/40 to-transparent flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white truncate">
                      {title}
                    </span>
                    <Icon
                      icon="solar:arrow-right-up-linear"
                      className="w-3.5 h-3.5 text-zinc-300 group-hover:text-[var(--accent-light)] flex-shrink-0 transition-colors"
                    />
                  </div>
                )}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {LOCAL_NEWS_BANNERS.map((slot) => (
            <button
              key={slot.id}
              type="button"
              onClick={() => openLink(slot.url)}
              className="group vapour-card relative h-44 sm:h-48 w-full rounded-2xl overflow-hidden text-left"
            >
              {slot.image && (
                <img
                  src={slot.image}
                  alt={slot.alt || ""}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
              )}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
