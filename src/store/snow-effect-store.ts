import { create } from "zustand";
import { persist } from "zustand/middleware";
import { isWinterSeason } from "../utils/winter-season";

interface SnowEffectState {
  isEnabled: boolean;
  toggleSnowEffect: () => void;
  setSnowEffect: (enabled: boolean) => void;
}

const getDefaultSnowEffect = () => isWinterSeason();

export const useSnowEffectStore = create<SnowEffectState>()(
  persist(
    (set) => ({
      isEnabled: getDefaultSnowEffect(),
      toggleSnowEffect: () => {
        if (!isWinterSeason()) return;
        set((state) => ({ isEnabled: !state.isEnabled }));
      },
      setSnowEffect: (enabled) => {
        if (!isWinterSeason()) {
          set({ isEnabled: false });
          return;
        }
        set({ isEnabled: enabled });
      },
    }),
    {
      name: "norisk-snow-effect-storage",
      onRehydrateStorage: () => (state) => {
        if (!state) return;

        // Winter Mode ends automatically starting February 1.
        if (!isWinterSeason()) {
          state.isEnabled = false;
          return;
        }

        const stored = typeof window !== "undefined"
          ? localStorage.getItem("norisk-snow-effect-storage")
          : null;

        if (!stored) {
          state.isEnabled = getDefaultSnowEffect();
        }
      },
    },
  ),
);

