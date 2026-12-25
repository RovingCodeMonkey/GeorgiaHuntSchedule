import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/** Trips a "Not now" is remembered for: far more than anyone has on at once. */
const MAX_TRIPS = 50;

interface NotNowState {
  /** The trips where they said "Not now" to notifications (ids, the newest last). */
  readonly trips: readonly number[];
  readonly say: (tripId: number) => void;
}

/** Apart from `state/ui.ts`, which every visitor downloads: only a trip's page needs it. */
export const useNotNow = create<NotNowState>()(
  persist(
    (set) => ({
      trips: [],
      say: (tripId) => {
        set((s) => ({ trips: [...s.trips.filter((id) => id !== tripId), tripId].slice(-MAX_TRIPS) }));
      },
    }),
    { name: 'ga-hunts-notify-not-now' },
  ),
);
