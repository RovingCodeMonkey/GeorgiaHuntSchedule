import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { ACCENT_IDS, DEFAULT_ACCENT, type AccentId } from '../app/themes';
import type { LatLon } from '../search/schema';

export type Basemap = 'streets' | 'topo' | 'satellite';

export interface UserLocation extends LatLon {
  /** How it was set: device GPS, or a tap on the map. */
  readonly source: 'gps' | 'map';
  readonly accuracyMeters?: number;
}

/** Where the search point came from: a shared link's `near`, or the user's own location. */
export type LocationSource = 'shared' | UserLocation['source'];

/**
 * UI-only state. Filters live in the URL (router search params); this holds what should
 * not be shared in a link: the user's exact location (privacy), the chosen basemap and
 * accent colour, transient UI modes, and messages. (Light/dark is Mantine's own setting.)
 */
interface UiState {
  userLocation: UserLocation | null;
  basemap: Basemap;
  /** Accent colour theme. */
  accent: AccentId;
  /** Next map click sets the user's location. */
  pickingLocation: boolean;
  /** Share the (rounded) location in a link. */
  shareWithLocation: boolean;
  /** Desktop: hide the filters sidebar (remembered on this device). */
  filtersHidden: boolean;
  /** Filter values dropped after switching hunt years (shown once). */
  removedOnSeasonChange: readonly string[];
  setUserLocation: (location: UserLocation) => void;
  clearUserLocation: () => void;
  setBasemap: (basemap: Basemap) => void;
  setAccent: (accent: AccentId) => void;
  setPickingLocation: (picking: boolean) => void;
  setShareWithLocation: (share: boolean) => void;
  setFiltersHidden: (hidden: boolean) => void;
  setRemovedOnSeasonChange: (values: readonly string[]) => void;
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      userLocation: null,
      basemap: 'streets',
      accent: DEFAULT_ACCENT,
      pickingLocation: false,
      shareWithLocation: false,
      filtersHidden: false,
      removedOnSeasonChange: [],
      setUserLocation: (userLocation) => {
        set({ userLocation, pickingLocation: false });
      },
      clearUserLocation: () => {
        set({ userLocation: null });
      },
      setBasemap: (basemap) => {
        set({ basemap });
      },
      setAccent: (accent) => {
        set({ accent });
      },
      setPickingLocation: (pickingLocation) => {
        set({ pickingLocation });
      },
      setShareWithLocation: (shareWithLocation) => {
        set({ shareWithLocation });
      },
      setFiltersHidden: (filtersHidden) => {
        set({ filtersHidden });
      },
      setRemovedOnSeasonChange: (removedOnSeasonChange) => {
        set({ removedOnSeasonChange });
      },
    }),
    {
      name: 'ga-hunts-ui',
      storage: createJSONStorage(() => localStorage),
      // Only durable preferences; modes and messages reset on reload.
      partialize: (s) => ({
        userLocation: s.userLocation,
        basemap: s.basemap,
        accent: s.accent,
        shareWithLocation: s.shareWithLocation,
        filtersHidden: s.filtersHidden,
      }),
      // Ignore an unknown saved accent (e.g. one removed in a later version).
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<UiState>;
        const accent = saved.accent && ACCENT_IDS.includes(saved.accent) ? saved.accent : current.accent;
        return { ...current, ...saved, accent };
      },
    },
  ),
);
