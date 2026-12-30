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

/** The filter panel's one-line sections, by key (`filterSections` holds the open ones). */
export const FILTER_SECTIONS = [
  'rut',
  'distance',
  'weapon',
  'location',
  'location_type',
  'specialty',
  'specifics',
] as const;
export type FilterSection = (typeof FILTER_SECTIONS)[number];

/** Where the search point came from: a shared link's `near`, or the user's own location. */
export type LocationSource = 'shared' | UserLocation['source'];

/**
 * UI-only state. Filters live in the URL (router search params); this holds what should
 * not be shared in a link: the user's exact location (privacy), the chosen basemap and
 * accent colour, transient UI modes, and messages. (Light/dark is Mantine's own setting.)
 */
interface UiState {
  userLocation: UserLocation | null;
  /** How often the location was cleared on this page: one the device was asked for before that isn't kept (`useGeolocation`). */
  locationClears: number;
  basemap: Basemap;
  /** Accent colour theme. */
  accent: AccentId;
  /** Next map click sets the user's location. */
  pickingLocation: boolean;
  /** Share the (rounded) location in a link. */
  shareWithLocation: boolean;
  /** Desktop: hide the filters sidebar (remembered on this device). */
  filtersHidden: boolean;
  /** The filter sections the user opened (remembered on this device; never in the URL or on the account). */
  filterSections: readonly FilterSection[];
  /** Whether someone was signed in here at the last answer, so the first search waits for theirs (`useSearchViewer`). */
  wasSignedIn: boolean;
  /** Who that was (a user id): the trips' small photos the browser keeps are theirs (`useMarksOwner`). */
  signedInAs: string | null;
  /** Whether this phone keeps trips or a waiting check-in (`trips/phoneStore.ts`), so pages know to look there. */
  tripsOnPhone: boolean;
  /** Who turned notifications on in this browser (a user id), so they go on after a new sign-in (`notify/browserPush.ts`). */
  pushFor: string | null;
  /** Staff's "Don't count this device": it sends no visit counts, signed out too (`stats/track.ts`). */
  notCounted: boolean;
  /** Filter values dropped after switching hunt years (shown once). */
  removedOnSeasonChange: readonly string[];
  setUserLocation: (location: UserLocation) => void;
  clearUserLocation: () => void;
  /** Clears the last user's location and their choice to share it: their sign-in here is over (`useMarksOwner`). */
  forgetLocation: () => void;
  setBasemap: (basemap: Basemap) => void;
  setAccent: (accent: AccentId) => void;
  setPickingLocation: (picking: boolean) => void;
  setShareWithLocation: (share: boolean) => void;
  setFiltersHidden: (hidden: boolean) => void;
  toggleFilterSection: (section: FilterSection) => void;
  setSignedInAs: (userId: string | null) => void;
  setTripsOnPhone: (kept: boolean) => void;
  setPushFor: (userId: string | null) => void;
  setNotCounted: (notCounted: boolean) => void;
  setRemovedOnSeasonChange: (values: readonly string[]) => void;
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      userLocation: null,
      locationClears: 0,
      basemap: 'streets',
      accent: DEFAULT_ACCENT,
      pickingLocation: false,
      shareWithLocation: false,
      filtersHidden: false,
      filterSections: [],
      wasSignedIn: false,
      signedInAs: null,
      tripsOnPhone: false,
      pushFor: null,
      notCounted: false,
      removedOnSeasonChange: [],
      setUserLocation: (userLocation) => {
        set({ userLocation, pickingLocation: false });
      },
      clearUserLocation: () => {
        set((s) => ({ userLocation: null, locationClears: s.locationClears + 1 }));
      },
      forgetLocation: () => {
        set((s) => ({
          userLocation: null,
          locationClears: s.locationClears + 1,
          pickingLocation: false,
          shareWithLocation: false,
        }));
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
      toggleFilterSection: (section) => {
        set((s) => ({
          filterSections: s.filterSections.includes(section)
            ? s.filterSections.filter((k) => k !== section)
            : [...s.filterSections, section],
        }));
      },
      setSignedInAs: (signedInAs) => {
        set({ wasSignedIn: signedInAs !== null, signedInAs });
      },
      setTripsOnPhone: (tripsOnPhone) => {
        set({ tripsOnPhone });
      },
      setPushFor: (pushFor) => {
        set({ pushFor });
      },
      setNotCounted: (notCounted) => {
        set({ notCounted });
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
        filterSections: s.filterSections,
        wasSignedIn: s.wasSignedIn,
        signedInAs: s.signedInAs,
        tripsOnPhone: s.tripsOnPhone,
        pushFor: s.pushFor,
        notCounted: s.notCounted,
      }),
      // Ignore an unknown saved accent or filter section (e.g. one removed in a later version).
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<UiState>;
        const accent = saved.accent && ACCENT_IDS.includes(saved.accent) ? saved.accent : current.accent;
        const filterSections = Array.isArray(saved.filterSections)
          ? FILTER_SECTIONS.filter((k) => (saved.filterSections as readonly unknown[]).includes(k))
          : current.filterSections;
        return { ...current, ...saved, accent, filterSections };
      },
    },
  ),
);
