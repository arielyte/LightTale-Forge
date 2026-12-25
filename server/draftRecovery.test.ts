import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DraftRecovery } from '../src/draftRecovery.ts';

class TestStorage {
  readonly items = new Map<string, string>();
  blockWrites = false;
  get length() { return this.items.size; }
  key(index: number) { return [...this.items.keys()][index] ?? null; }
  getItem(key: string) { return this.items.get(key) ?? null; }
  setItem(key: string, value: string) {
    if (this.blockWrites) throw new Error('Quota exceeded');
    this.items.set(key, value);
  }
  removeItem(key: string) { this.items.delete(key); }
}

const scope = { userId: 'writer', projectId: 'project' };
const scene = { kind: 'scene', entityId: '1'.repeat(24) } as const;
const note = { kind: 'note', entityId: '2'.repeat(24) } as const;

test('storage accepts only valid matching records and leaves other scopes isolated', () => {
  const storage = new TestStorage();
  const writer = new DraftRecovery(scope, () => storage);
  writer.backup(scene, { text: 'first' }, 0);
  const [key, raw] = [...storage.items][0];
  storage.setItem(key + '-broken', '{');
  storage.setItem(key + '-older', JSON.stringify({ ...JSON.parse(raw), version: 0 }));
  storage.setItem(key + '-forged', JSON.stringify({ ...JSON.parse(raw), userId: 'other' }));
  storage.setItem(key + '-invalid', JSON.stringify({ ...JSON.parse(raw), kind: 'note', fields: { status: 'Draft' } }));
  const reopen = new DraftRecovery(scope, () => storage);
  reopen.load();
  assert.deepEqual(reopen.getSnapshot().offers.map(offer => offer.record.fields), [{ text: 'first' }]);
  for (const otherScope of [{ ...scope, userId: 'other' }, { ...scope, projectId: 'other' }]) {
    const other = new DraftRecovery(otherScope, () => storage);
    other.load();
    assert.deepEqual(other.getSnapshot().offers, []);
  }
});

test('two tabs cannot clear each other’s newer snapshots or unrelated drafts', () => {
  const storage = new TestStorage();
  const first = new DraftRecovery(scope, () => storage);
  first.backup(scene, { text: 'before' }, 1);
  first.backup(note, { text: 'separate' }, 4);
  const second = new DraftRecovery(scope, () => storage);
  second.load();
  assert.ok(second.adopt(second.getSnapshot().offers.find(offer => offer.record.kind === 'scene')!));
  first.backup(scene, { text: 'after' }, 1);
  second.backup(scene, undefined, 2);
  second.load();
  assert.deepEqual(second.getSnapshot().offers.map(offer => offer.record.fields.text).sort(), ['after', 'separate']);
  first.backup(scene, undefined, 2);
  second.load();
  assert.deepEqual(second.getSnapshot().offers.map(offer => offer.record.fields.text), ['separate']);
  first.discardEntity(note);
  second.load();
  assert.deepEqual(second.getSnapshot().offers, []);
});

test('failed writes are visible and preserve the previous recovery snapshot', () => {
  const storage = new TestStorage();
  const writer = new DraftRecovery(scope, () => storage);
  storage.blockWrites = true;
  writer.backup(scene, { text: 'could not store' }, 1);
  assert.equal(writer.getSnapshot().error, true);
  assert.equal(writer.getSnapshot().backedUp, false);
  storage.blockWrites = false;
  writer.backup(scene, { text: 'stored' }, 1);
  assert.equal(writer.getSnapshot().error, false);
  storage.blockWrites = true;
  writer.backup(scene, { text: 'could not replace' }, 1);
  assert.equal(writer.getSnapshot().error, true);
  const reopen = new DraftRecovery(scope, () => storage);
  reopen.load();
  assert.equal(reopen.getSnapshot().offers[0].record.fields.text, 'stored');
});

test('storage access failures stay visible without interrupting server saves', () => {
  const writer = new DraftRecovery(scope, () => { throw new Error('Storage blocked'); });
  writer.load();
  writer.backup(scene, { text: 'try backup' }, 1);
  assert.equal(writer.getSnapshot().error, true);
  assert.equal(writer.getSnapshot().offers.length, 0);
  assert.equal(writer.getSnapshot().backedUp, false);
});
