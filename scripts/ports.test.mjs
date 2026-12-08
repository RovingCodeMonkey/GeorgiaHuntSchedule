import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allocate, pinnedSlot, portEnv, portsFor, resolvedPorts } from './ports.mjs';

test('slot 0 keeps the main checkout ports', () => {
  assert.deepEqual(portsFor(0), {
    api: 3000,
    web: 5173,
    preview: 4173,
    e2ePublic: 3200,
    e2eAdmin: 3100,
  });
});

test('a worktree slot is a block of ten ports from 4000', () => {
  assert.deepEqual(portsFor(1), {
    api: 4010,
    web: 4011,
    preview: 4012,
    e2ePublic: 4013,
    e2eAdmin: 4014,
  });
  assert.deepEqual(portsFor(99), {
    api: 4990,
    web: 4991,
    preview: 4992,
    e2ePublic: 4993,
    e2eAdmin: 4994,
  });
});

test('a new worktree takes the lowest free slot', () => {
  const registry = { slots: { '/w/a': 1, '/w/c': 3 } };
  assert.deepEqual(allocate(registry, '/w/b', () => true).slots, {
    '/w/a': 1,
    '/w/c': 3,
    '/w/b': 2,
  });
});

test('a worktree keeps its slot', () => {
  const registry = { slots: { '/w/a': 1, '/w/b': 4 } };
  assert.equal(allocate(registry, '/w/b', () => true).slots['/w/b'], 4);
});

test('a removed worktree is dropped and its slot reused', () => {
  const registry = { slots: { '/w/gone': 1, '/w/a': 2 } };
  const after = allocate(registry, '/w/new', (path) => path !== '/w/gone');
  assert.deepEqual(after.slots, { '/w/a': 2, '/w/new': 1 });
});

test('the asking worktree is kept even before its folder shows', () => {
  assert.deepEqual(allocate({ slots: {} }, '/w/a', () => false).slots, {
    '/w/a': 1,
  });
});

test('every slot taken is an error', () => {
  const slots = Object.fromEntries(Array.from({ length: 99 }, (_, i) => [`/w/${i}`, i + 1]));
  assert.throws(() => allocate({ slots }, '/w/more', () => true), /Every worktree slot/);
});

test('GA_SLOT pins a slot; anything outside 0–99 is refused', () => {
  assert.equal(pinnedSlot({}), null);
  assert.equal(pinnedSlot({ GA_SLOT: ' ' }), null);
  assert.equal(pinnedSlot({ GA_SLOT: '0' }), 0);
  assert.equal(pinnedSlot({ GA_SLOT: '12' }), 12);
  assert.throws(() => pinnedSlot({ GA_SLOT: '100' }), /GA_SLOT/);
  assert.throws(() => pinnedSlot({ GA_SLOT: 'two' }), /GA_SLOT/);
});

test('the environment comes from the slot', () => {
  assert.deepEqual(portEnv(2, {}), {
    GA_SLOT: '2',
    PORT: '4020',
    WEB_PORT: '4021',
    WEB_PREVIEW_PORT: '4022',
    API_URL: 'http://localhost:4020',
    E2E_PUBLIC_PORT: '4023',
    E2E_ADMIN_PORT: '4024',
  });
});

test('explicit values win, and API_URL follows an explicit PORT', () => {
  const env = portEnv(2, {
    PORT: '3999',
    WEB_PORT: '',
    E2E_ADMIN_PORT: '5000',
  });
  assert.equal(env.PORT, '3999');
  assert.equal(env.API_URL, 'http://localhost:3999');
  assert.equal(env.WEB_PORT, '4021');
  assert.equal(env.E2E_ADMIN_PORT, '5000');
  assert.equal(portEnv(2, { API_URL: 'http://elsewhere:1' }).API_URL, 'http://elsewhere:1');
});

test('resolved ports are numbers by name', () => {
  assert.deepEqual(resolvedPorts(portEnv(1, {})), portsFor(1));
});
