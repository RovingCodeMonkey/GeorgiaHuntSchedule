import { describe, expect, it } from 'vitest';
import { useUiStore } from '../../src/state/ui';

describe('remembered filter sections', () => {
  it('keeps the sections the user opened after a reload, dropping keys it no longer knows', async () => {
    useUiStore.getState().toggleFilterSection('weapon');
    useUiStore.getState().toggleFilterSection('specialty');
    useUiStore.getState().toggleFilterSection('weapon');
    expect(useUiStore.getState().filterSections).toEqual(['specialty']);

    const saved = JSON.parse(localStorage.getItem('ga-hunts-ui') ?? '{}') as { state: Record<string, unknown> };
    expect(saved.state.filterSections).toEqual(['specialty']);
    // A fresh page, then what an older or newer version saved (setState writes the storage too).
    useUiStore.setState({ filterSections: [] });
    localStorage.setItem(
      'ga-hunts-ui',
      JSON.stringify({ ...saved, state: { ...saved.state, filterSections: ['distance', 'where', 'rut'] } }),
    );
    await useUiStore.persist.rehydrate();
    expect(useUiStore.getState().filterSections).toEqual(['rut', 'distance']);
  });
});
