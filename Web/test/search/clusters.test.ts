import { describe, expect, it } from 'vitest';
import type { HuntDto } from '../../src/api/client';
import { mergeFriendsOnHunts, type FriendOnHunt } from '../../src/friends/friendMarks';
import { clusterTitle, resultEntries, resultsCountLabel, sharedStatus, sharedValue } from '../../src/search/clusters';

const hunt = (id: number, animal: string, extra: Partial<HuntDto> = {}): HuntDto =>
  ({ id, animal, weapon_type: 'Small Game Weapons', last_hunters: null, ...extra }) as HuntDto;

describe('clustered results', () => {
  it('turns a page into cards: clusters of two or more, the rest one by one', () => {
    const hunts = [hunt(1, 'Squirrel'), hunt(2, 'Rabbit'), hunt(3, 'Deer'), hunt(4, 'Quail')];
    const entries = resultEntries({
      hunts,
      clusters: [
        { group: 'small-game', label: 'Small game', hunt_ids: [1, 2] },
        { group: null, label: null, hunt_ids: [3] },
        { group: 'small-game', label: 'Small game', hunt_ids: [4] },
      ],
    });
    expect(entries.map((e) => (e.kind === 'cluster' ? e.hunts.map((h) => h.id) : e.hunt.id))).toEqual([[1, 2], 3, 4]);
    expect(resultEntries({ hunts, clusters: null })).toHaveLength(4);
  });

  it('words a cluster and the count', () => {
    expect(clusterTitle('Small game', [hunt(1, 'Squirrel'), hunt(2, 'Raccoon'), hunt(3, 'Squirrel')])).toBe(
      'Small game: Squirrel, Raccoon · Small Game Weapons',
    );
    expect(
      clusterTitle('Migratory birds', [
        hunt(1, 'Dove', { weapon_type: 'Not Specified' }),
        hunt(2, 'Snipe', { weapon_type: 'Not Specified' }),
      ]),
    ).toBe('Migratory birds: Dove, Snipe');
    expect(resultsCountLabel({ total: 12, hunt_total: 31, clusters: [] })).toBe('12 results · 31 hunts');
    expect(resultsCountLabel({ total: 1, hunt_total: 1, clusters: null })).toBe('1 hunt');
  });

  it('finds what every member shares', () => {
    expect(sharedStatus(['going', 'going'])).toBe('going');
    expect(sharedStatus([null, null])).toBeNull();
    expect(sharedStatus(['going', null])).toBe('mixed');
    expect(
      sharedValue([hunt(1, 'A', { last_hunters: 5 }), hunt(2, 'B', { last_hunters: 5 })], (h) => h.last_hunters),
    ).toBe(5);
    expect(sharedValue([hunt(1, 'A', { last_hunters: 5 }), hunt(2, 'B')], (h) => h.last_hunters)).toBeNull();
  });

  it('merges friends over a cluster’s hunts, Going first', () => {
    const friend = (id: string, name: string): FriendOnHunt => ({
      friend: { id, name, image: null },
      days: null,
    });
    const merged = mergeFriendsOnHunts([
      { going: [], interested: [friend('a', 'Ann'), friend('b', 'Bo')] },
      null,
      { going: [friend('a', 'Ann')], interested: [friend('c', 'Cy')] },
    ]);
    expect(merged?.going.map((e) => e.friend.name)).toEqual(['Ann']);
    expect(merged?.interested.map((e) => e.friend.name)).toEqual(['Bo', 'Cy']);
    expect(mergeFriendsOnHunts([null])).toBeNull();
  });
});
