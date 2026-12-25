import assert from 'node:assert/strict';
import test from 'node:test';
import { SceneSaveQueue } from '../src/sceneSaveQueue.ts';

function deferredNumber() {
  let resolve!: (value: number) => void;
  const promise = new Promise<number>(done => { resolve = done; });
  return { promise, resolve };
}

test('a pending edit waits for the first acknowledgement and uses its revision', async () => {
  const pending = deferredNumber();
  const calls: unknown[] = [];
  const queue = new SceneSaveQueue({
    scene: async (_id, patch, revision) => {
      calls.push({ patch, revision });
      return calls.length === 1 ? pending.promise : 5;
    },
    position: async () => {},
  });
  queue.add('scene', 3);
  queue.edit('scene', { text: 'First' });
  assert.equal(queue.status, 'Unsaved');
  const first = queue.flush('scene');
  assert.equal(queue.status, 'Saving');
  queue.edit('scene', { text: 'Latest' });
  await Promise.resolve();
  assert.equal(calls.length, 1);
  pending.resolve(4);
  await first;
  await queue.flush('scene');
  assert.deepEqual(calls, [
    { patch: { text: 'First' }, revision: 3 },
    { patch: { text: 'Latest' }, revision: 4 },
  ]);
  assert.equal(queue.status, 'Saved');
});

test('failed text survives and conflict retry requires explicit permission', async () => {
  const calls: unknown[] = [];
  const queue = new SceneSaveQueue({
    scene: async (_id, patch, revision) => {
      calls.push({ patch, revision });
      if (calls.length === 1) throw Object.assign(new Error('Conflict'), { revision: 8 });
      return 9;
    },
    position: async () => {},
  });
  queue.add('scene', 2);
  queue.edit('scene', { title: 'Title', text: 'First' });
  await queue.flush('scene');
  queue.edit('scene', { text: 'Keep this draft' });
  await queue.retry(false);
  assert.equal(queue.status, 'Save failed');
  await queue.retry(true);
  assert.deepEqual(calls[1], { patch: { title: 'Title', text: 'Keep this draft' }, revision: 8 });
  assert.equal(queue.status, 'Saved');
});

test('deletion waits for the in-flight update and discards queued work only on success', async () => {
  const pending = deferredNumber();
  const calls: string[] = [];
  const queue = new SceneSaveQueue({
    scene: async (_id, patch) => {
      calls.push(patch.text!);
      return calls.length === 1 ? pending.promise : 3;
    },
    position: async () => {},
  });
  queue.add('scene', 1);
  queue.edit('scene', { text: 'in flight' });
  void queue.flush('scene');
  queue.edit('scene', { text: 'new text' });
  await Promise.resolve();
  const deletion = queue.remove('scene', async () => { calls.push('delete'); throw new Error('Network'); });
  assert.deepEqual(calls, ['in flight']);
  pending.resolve(2);
  await assert.rejects(deletion, /Network/);
  await queue.flush('scene');
  assert.deepEqual(calls, ['in flight', 'delete', 'new text']);
  queue.edit('scene', { text: 'discard on success' });
  await queue.remove('scene', async () => { calls.push('deleted'); });
  await queue.flush('scene');
  assert.equal(calls.at(-1), 'deleted');
  assert.equal(queue.status, 'Saved');
});

test('a position failure keeps the latest move without re-saving acknowledged text', async () => {
  const positions: unknown[] = [];
  let writes = 0;
  const queue = new SceneSaveQueue({
    scene: async () => { writes += 1; return 1; },
    position: async (_id, position) => {
      positions.push(position);
      if (positions.length === 1) throw new Error('Offline');
    },
  });
  queue.add('scene', 0);
  queue.edit('scene', { text: 'Saved manuscript' });
  await queue.flush('scene');
  queue.move('scene', { x: 10, y: 5 });
  await queue.flush('scene');
  assert.equal(queue.status, 'Save failed');
  queue.move('scene', { x: 20, y: 15 });
  await queue.retry(false);
  assert.equal(writes, 1);
  assert.deepEqual(positions, [{ x: 10, y: 5 }, { x: 20, y: 15 }]);
  assert.equal(queue.status, 'Saved');
});

test('notes, connection labels and viewport all contribute to save status and retain failed drafts', async () => {
  type Patch = { text?: string; label?: string; viewport?: { x: number; y: number; zoom: number } };
  const calls: { id: string; patch: Patch; revision: number }[] = [];
  let fail = true;
  const queue = new SceneSaveQueue<Patch>({
    scene: async (id, patch, revision) => {
      calls.push({ id, patch, revision });
      if (id === 'note' && fail) throw Object.assign(new Error('Stale note'), { revision: 4 });
      return revision + 1;
    },
    position: async () => {},
  });
  for (const id of ['note', 'link:1', 'viewport']) queue.add(id, 0);
  queue.edit('note', { text: 'Keep draft' });
  queue.edit('link:1', { label: 'references' });
  queue.edit('viewport', { viewport: { x: -5, y: 10, zoom: 0.8 } });
  assert.equal(queue.status, 'Unsaved');
  await Promise.all(['note', 'link:1', 'viewport'].map(id => queue.flush(id)));
  assert.equal(queue.status, 'Save failed');
  assert.equal(queue.getSnapshot().conflict, true);
  queue.edit('note', { text: 'Latest draft' });
  await queue.retry(false);
  assert.equal(calls.length, 3);
  fail = false;
  await queue.retry(true);
  assert.deepEqual(calls.at(-1), { id: 'note', patch: { text: 'Latest draft' }, revision: 4 });
  assert.equal(queue.status, 'Saved');
});

test('viewport writes serialize and coalesce to the latest gesture', async () => {
  const pending = deferredNumber();
  const calls: unknown[] = [];
  const queue = new SceneSaveQueue<{ viewport: { x: number; y: number; zoom: number } }>({
    scene: async (_id, patch) => { calls.push(patch); return calls.length === 1 ? pending.promise : 0; },
    position: async () => {},
  });
  queue.add('viewport', 0);
  queue.edit('viewport', { viewport: { x: 0, y: 0, zoom: 1 } });
  const saving = queue.flush('viewport');
  await Promise.resolve();
  queue.edit('viewport', { viewport: { x: 1, y: 2, zoom: 0.8 } });
  queue.edit('viewport', { viewport: { x: 3, y: 4, zoom: 0.9 } });
  assert.equal(calls.length, 1);
  pending.resolve(0);
  await saving;
  await queue.flush('viewport');
  assert.deepEqual(calls.at(-1), { viewport: { x: 3, y: 4, zoom: 0.9 } });
  assert.equal(queue.status, 'Saved');
});

test('leaving a workspace and cascading a card deletion stop queued and late writes', async () => {
  const pending = deferredNumber();
  const calls: string[] = [];
  const queue = new SceneSaveQueue<{ label: string }>({
    scene: async id => { calls.push(id); return pending.promise; },
    position: async () => { calls.push('position'); },
  });
  queue.add('link:1', 0);
  queue.edit('link:1', { label: 'in flight' });
  const saving = queue.flush('link:1');
  await Promise.resolve();
  queue.edit('link:1', { label: 'queued' });
  queue.forget('link:1');
  queue.add('link:2', 0);
  queue.edit('link:2', { label: 'cancelled on exit' });
  queue.stop();
  pending.resolve(1);
  await saving;
  queue.flushPending();
  assert.deepEqual(calls, ['link:1']);
});

test('backup includes in-flight fields and only releases the acknowledged edit', async () => {
  const pending = deferredNumber();
  const backups: unknown[] = [];
  let calls = 0;
  const queue = new SceneSaveQueue({
    scene: async () => ++calls === 1 ? pending.promise : 2,
    position: async () => {},
    backup: (id: string, patch: { title?: string; text?: string } | undefined, revision: number) =>
      backups.push({ id, patch, revision }),
  });
  queue.add('scene', 0);
  queue.edit('scene', { title: 'First title', text: 'First text' });
  assert.deepEqual(backups.at(-1), { id: 'scene', patch: { title: 'First title', text: 'First text' }, revision: 0 });
  const sending = queue.flush('scene');
  queue.edit('scene', { text: 'Newer text' });
  assert.deepEqual(backups.at(-1), { id: 'scene', patch: { title: 'First title', text: 'Newer text' }, revision: 0 });
  pending.resolve(1);
  await sending;
  assert.deepEqual(backups.at(-1), { id: 'scene', patch: { text: 'Newer text' }, revision: 1 });
  await queue.flush('scene');
  assert.deepEqual(backups.at(-1), { id: 'scene', patch: undefined, revision: 2 });
});

test('recovered text waits for retry and stale text requires overwrite confirmation', async () => {
  const writes: unknown[] = [];
  const backups: unknown[] = [];
  const queue = new SceneSaveQueue({
    scene: async (id, patch, revision) => { writes.push({ id, patch, revision }); return revision + 1; },
    position: async () => {},
    backup: (id, patch, revision) => backups.push({ id, patch, revision }),
  });
  queue.add('current', 2);
  queue.add('stale', 5);
  assert.equal(queue.restore('current', { text: 'Current draft' }, 2), true);
  assert.equal(queue.restore('stale', { text: 'Stale draft' }, 3), true);
  assert.equal(queue.restore('current', { text: 'Another draft' }, 2), false);
  queue.edit('stale', { title: 'More edits before confirmation' });
  assert.deepEqual(backups.at(-1), {
    id: 'stale', patch: { text: 'Stale draft', title: 'More edits before confirmation' }, revision: 3,
  });
  queue.flushPending();
  assert.deepEqual(writes, []);
  assert.equal(queue.getSnapshot().conflict, true);
  await queue.retry(false);
  assert.deepEqual(writes, [{ id: 'current', patch: { text: 'Current draft' }, revision: 2 }]);
  await queue.retry(true);
  assert.deepEqual(writes.at(-1), {
    id: 'stale', patch: { text: 'Stale draft', title: 'More edits before confirmation' }, revision: 5,
  });
  assert.equal(queue.status, 'Saved');
});
