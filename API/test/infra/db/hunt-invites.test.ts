import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { HuntInput, SeasonImport, Stores } from '../../../src/domain/stores.js';
import { authApp, inviteVia, type AuthApp } from '../../helpers/auth.js';
import { listAll } from '../../helpers/stores.js';

const hunt = (overrides: Partial<HuntInput> = {}): HuntInput => ({
  location_type: 'WMA',
  location_name: 'Allatoona WMA',
  counties: ['Bartow'],
  animal: 'Deer',
  weapon_type: 'Archery',
  start_date: '2026-09-12',
  end_date: '2026-10-16',
  specifications: [],
  bag_limit_notes: '',
  source_page: 34,
  source_text: 'Sept. 12-Oct. 16',
  publicLandKey: null,
  ...overrides,
});

const season = (records: HuntInput[]): SeasonImport => ({
  seasonStartYear: 2026,
  sourceFile: 'regs.pdf',
  fileSha256: 'abc',
  llmCalls: 0,
  warnings: [],
  records,
});

const TODAY = '2026-09-01';

describe('SqliteHuntInviteStore', () => {
  let ctx: AuthApp;
  let stores: Stores;
  let ann: string;
  let bob: string;
  let cal: string;
  let deer: number;
  const invitesWaiting = async (userId: string, today: string): Promise<number> =>
    (await stores.userBootstrap(userId, today)).waiting.huntInvites;

  beforeEach(async () => {
    ctx = authApp();
    stores = ctx.stores;
    ann = (await inviteVia(ctx.auth, 'ann@example.org', 'user')).userId;
    bob = (await inviteVia(ctx.auth, 'bob@example.org', 'user')).userId;
    cal = (await inviteVia(ctx.auth, 'cal@example.org', 'user')).userId;
    await stores.hunts.importSeason(season([hunt()]));
    deer = (await listAll(stores))[0]?.id ?? 0;
    // Ann and Bob are friends; Cal is nobody's friend.
    await stores.friends.request(ann, bob);
    await stores.friends.accept(bob, ann);
  });
  afterEach(async () => {
    await stores.close();
  });

  it('needs the sender to be Going, and friends as recipients', async () => {
    await expect(stores.invites.send(ann, deer, [bob], null, '', TODAY)).rejects.toMatchObject({ code: 'CONFLICT' });
    await stores.marks.set(ann, deer, 'interested');
    await expect(stores.invites.send(ann, deer, [bob], null, '', TODAY)).rejects.toMatchObject({ code: 'CONFLICT' });
    await stores.marks.set(ann, deer, 'going');
    await expect(stores.invites.send(ann, deer, [cal], null, '', TODAY)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await expect(stores.invites.send(ann, deer, [ann], null, '', TODAY)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await expect(stores.invites.send(ann, 99_999, [bob], null, '', TODAY)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await stores.invites.send(ann, deer, [bob], null, 'Bring a stand', TODAY)).toEqual({ invited: [bob] });
  });

  it('keeps days inside the sender’s own days, and defaults to them', async () => {
    await stores.marks.set(ann, deer, 'going', [{ from: '2026-10-01', to: '2026-10-10' }]);
    await expect(
      stores.invites.send(ann, deer, [bob], [{ from: '2026-09-20', to: '2026-10-02' }], '', TODAY),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await stores.invites.send(ann, deer, [bob], null, '', TODAY);
    expect((await stores.invites.list(bob, TODAY)).incoming[0]).toMatchObject({
      days: [{ from: '2026-10-01', to: '2026-10-10' }],
    });
    // Sending again updates the pending invite instead of adding one (and emails nobody new).
    expect(
      await stores.invites.send(ann, deer, [bob], [{ from: '2026-10-03', to: '2026-10-04' }], 'Two days', TODAY),
    ).toEqual({
      invited: [],
    });
    const { incoming } = await stores.invites.list(bob, TODAY);
    expect(incoming).toHaveLength(1);
    expect(incoming[0]).toMatchObject({
      days: [{ from: '2026-10-03', to: '2026-10-04' }],
      note: 'Two days',
      status: 'pending',
      from: { id: ann, name: 'ann' },
      hunt: { id: deer, locationName: 'Allatoona WMA', animal: 'Deer', weaponType: 'Archery' },
    });
    expect(await invitesWaiting(bob, TODAY)).toBe(1);
    // An ended hunt's invites are no longer listed or counted.
    expect(await invitesWaiting(bob, '2026-10-17')).toBe(0);
    expect((await stores.invites.list(bob, '2026-10-17')).incoming).toEqual([]);
  });

  it('accepting marks the invitee Going for the invite’s days', async () => {
    await stores.marks.set(ann, deer, 'going');
    await stores.marks.set(bob, deer, 'interested');
    await stores.invites.send(ann, deer, [bob], [{ from: '2026-10-03', to: '2026-10-06' }], '', TODAY);
    const id = (await stores.invites.list(bob, TODAY)).incoming[0]?.id ?? 0;
    // Only the recipient can answer.
    await expect(stores.invites.accept(ann, id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await stores.invites.accept(bob, id);
    expect((await stores.marks.list(bob)).map((m) => [m.huntId, m.status, m.days])).toEqual([
      [deer, 'going', [{ from: '2026-10-03', to: '2026-10-06' }]],
    ]);
    expect(await invitesWaiting(bob, TODAY)).toBe(0);
    expect((await stores.invites.list(ann, TODAY)).outgoing[0]).toMatchObject({ status: 'accepted' });
    await expect(stores.invites.accept(bob, id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('declines, cancels, and withdraws pending invites when the sender stops going or they unfriend', async () => {
    await stores.marks.set(ann, deer, 'going');
    await stores.invites.send(ann, deer, [bob], null, '', TODAY);
    const first = (await stores.invites.list(bob, TODAY)).incoming[0]?.id ?? 0;
    await stores.invites.decline(bob, first);
    expect((await stores.invites.list(ann, TODAY)).outgoing.map((i) => i.status)).toEqual(['declined']);
    await stores.invites.cancel(ann, first);
    expect((await stores.invites.list(ann, TODAY)).outgoing).toEqual([]);

    await stores.invites.send(ann, deer, [bob], null, '', TODAY);
    await stores.marks.set(ann, deer, 'interested');
    expect(await invitesWaiting(bob, TODAY)).toBe(0);

    await stores.marks.set(ann, deer, 'going');
    await stores.invites.send(ann, deer, [bob], null, '', TODAY);
    await stores.marks.clear(ann, deer);
    expect(await invitesWaiting(bob, TODAY)).toBe(0);

    await stores.marks.set(ann, deer, 'going');
    await stores.invites.send(ann, deer, [bob], null, '', TODAY);
    await stores.friends.remove(bob, ann);
    expect(await invitesWaiting(bob, TODAY)).toBe(0);
  });

  it('refuses invites to a hunt that has ended (they would never be listed)', async () => {
    await stores.marks.set(ann, deer, 'going'); // Sep 12 – Oct 16
    await expect(stores.invites.send(ann, deer, [bob], null, '', '2026-10-17')).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'This hunt has ended',
    });
    // Its last day still counts.
    expect(await stores.invites.send(ann, deer, [bob], null, '', '2026-10-16')).toEqual({ invited: [bob] });
  });

  it('narrows pending invites when the sender narrows their days, and withdraws ones left with none', async () => {
    const dee = (await inviteVia(ctx.auth, 'dee@example.org', 'user')).userId;
    await stores.friends.request(ann, cal);
    await stores.friends.accept(cal, ann);
    await stores.friends.request(ann, dee);
    await stores.friends.accept(dee, ann);
    await stores.marks.set(ann, deer, 'going'); // the whole hunt: Sep 12 – Oct 16
    await stores.invites.send(ann, deer, [bob], null, '', TODAY);
    await stores.invites.send(ann, deer, [cal], [{ from: '2026-10-01', to: '2026-10-08' }], '', TODAY);
    await stores.invites.send(ann, deer, [dee], [{ from: '2026-09-12', to: '2026-09-14' }], '', TODAY);

    await stores.marks.set(ann, deer, 'going', [{ from: '2026-10-05', to: '2026-10-12' }]);
    const days = async (who: string) => (await stores.invites.list(who, TODAY)).incoming.map((i) => i.days);
    expect(await days(bob)).toEqual([[{ from: '2026-10-05', to: '2026-10-12' }]]); // the whole hunt, now Ann's days
    expect(await days(cal)).toEqual([[{ from: '2026-10-05', to: '2026-10-08' }]]); // what the two share
    expect(await days(dee)).toEqual([]); // nothing shared: withdrawn

    // Widening takes nothing away.
    await stores.marks.set(ann, deer, 'going', null);
    expect(await days(cal)).toEqual([[{ from: '2026-10-05', to: '2026-10-08' }]]);
  });

  it('keeps an invite inside the sender’s batches, range by range, and narrows it batch by batch', async () => {
    await stores.marks.set(ann, deer, 'going', [
      { from: '2026-09-12', to: '2026-09-16' },
      { from: '2026-09-19', to: '2026-09-20' },
      { from: '2026-09-26', to: '2026-09-27' },
    ]);
    // A range across the gap between two batches is refused.
    await expect(
      stores.invites.send(ann, deer, [bob], [{ from: '2026-09-15', to: '2026-09-19' }], '', TODAY),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    // Without days the invite takes all three batches.
    await stores.invites.send(ann, deer, [bob], null, '', TODAY);
    const days = async () => (await stores.invites.list(bob, TODAY)).incoming.map((i) => i.days);
    expect(await days()).toEqual([
      [
        { from: '2026-09-12', to: '2026-09-16' },
        { from: '2026-09-19', to: '2026-09-20' },
        { from: '2026-09-26', to: '2026-09-27' },
      ],
    ]);
    // Ann drops the middle weekend and the first two days: the invite keeps what the two still share.
    await stores.marks.set(ann, deer, 'going', [
      { from: '2026-09-14', to: '2026-09-16' },
      { from: '2026-09-26', to: '2026-09-27' },
    ]);
    expect(await days()).toEqual([
      [
        { from: '2026-09-14', to: '2026-09-16' },
        { from: '2026-09-26', to: '2026-09-27' },
      ],
    ]);
    // Accepting marks Bob Going for both batches.
    const id = (await stores.invites.list(bob, TODAY)).incoming[0]?.id ?? 0;
    await stores.invites.accept(bob, id);
    expect((await stores.marks.list(bob))[0]?.days).toEqual([
      { from: '2026-09-14', to: '2026-09-16' },
      { from: '2026-09-26', to: '2026-09-27' },
    ]);
  });

  it('follows its hunt through a re-import that merges hunts', async () => {
    await stores.hunts.importSeason(
      season([
        hunt({ start_date: '2026-11-01', end_date: '2026-11-05', source_text: 'short' }),
        hunt({ start_date: '2026-11-06', end_date: '2026-11-30', source_text: 'long' }),
      ]),
    );
    const all = await listAll(stores);
    const short = all.find((h) => h.source_text === 'short')?.id ?? 0;
    const long = all.find((h) => h.source_text === 'long')?.id ?? 0;
    await stores.marks.set(ann, short, 'going');
    await stores.invites.send(ann, short, [bob], [{ from: '2026-11-02', to: '2026-11-03' }], '', TODAY);

    await stores.hunts.importSeason(season([hunt(), hunt({ start_date: '2026-11-01', end_date: '2026-11-30' })]));
    const [moved] = (await stores.invites.list(bob, TODAY)).incoming;
    expect(moved).toMatchObject({ hunt: { id: long }, days: [{ from: '2026-11-02', to: '2026-11-03' }] });
  });
});
