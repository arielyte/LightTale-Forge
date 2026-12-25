import { manuscriptLimits, sceneStatuses, type SceneFields } from '../shared/manuscript.ts';

export type DraftFields = Partial<SceneFields> & { label?: string };
export type DraftKind = 'scene' | 'note' | 'connection';
interface Scope { userId: string; projectId: string }
interface DraftRecord extends Scope {
  version: 1;
  entityId: string;
  kind: DraftKind;
  revision: number;
  fields: DraftFields;
  updatedAt: number;
}
export interface DraftOffer {
  key: string;
  raw: string;
  record: DraftRecord;
}

interface LocalStorage {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function validDraft(draft: DraftRecord, scope: Scope): boolean {
  if (!draft || draft.version !== 1 || draft.userId !== scope.userId || draft.projectId !== scope.projectId ||
    typeof draft.entityId !== 'string' || !/^[0-9a-f]{24}$/.test(draft.entityId) ||
    !['scene', 'note', 'connection'].includes(draft.kind) ||
    !Number.isSafeInteger(draft.revision) || draft.revision < 0 ||
    !Number.isSafeInteger(draft.updatedAt) || draft.updatedAt <= 0 || draft.updatedAt > 8.64e15 ||
    !draft.fields || typeof draft.fields !== 'object' || Array.isArray(draft.fields)) return false;

  const fields = Object.entries(draft.fields);
  return fields.length > 0 && fields.every(([name, value]) => {
    if (typeof value !== 'string') return false;
    if (draft.kind === 'connection') return name === 'label' && value.length <= manuscriptLimits.title;
    if (name === 'title') return value.length <= manuscriptLimits.title;
    if (name === 'text') return value.length <= manuscriptLimits.text;
    return name === 'status' && draft.kind === 'scene' && sceneStatuses.includes(value as SceneFields['status']);
  });
}

type Entity = Pick<DraftRecord, 'entityId' | 'kind'>;
const entityKey = ({ kind, entityId }: Entity) => kind + ':' + entityId;

export class DraftRecovery {
  private readonly prefix: string;
  private readonly active = new Map<string, DraftOffer>();
  private readonly failures = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private snapshot = { offers: [] as DraftOffer[], backedUp: false, error: false };

  constructor(private readonly scope: Scope, private readonly storage: () => LocalStorage) {
    this.prefix = 'lighttale-forge.draft.' + encodeURIComponent(scope.userId) + '.' + encodeURIComponent(scope.projectId) + '.';
  }

  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private notify(offers = this.snapshot.offers) {
    this.snapshot = { offers, backedUp: this.active.size > 0, error: this.failures.size > 0 };
    this.listeners.forEach(listener => listener());
  }

  private read(storage: LocalStorage): DraftOffer[] {
    const drafts: DraftOffer[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key?.startsWith(this.prefix)) continue;
      const raw = storage.getItem(key);
      if (raw === null) continue;
      try {
        const record = JSON.parse(raw) as DraftRecord;
        if (validDraft(record, this.scope)) drafts.push({ key, raw, record });
      } catch { /* Ignore malformed or older records. */ }
    }
    return drafts.sort((a, b) => b.record.updatedAt - a.record.updatedAt);
  }

  load() {
    try {
      const drafts = this.read(this.storage());
      this.failures.delete('load');
      const activeKeys = new Set([...this.active.values()].map(draft => draft.key));
      this.notify(drafts.filter(draft => !activeKeys.has(draft.key)));
    } catch {
      this.failures.add('load');
      this.notify();
    }
  }

  adopt(draft: DraftOffer) {
    try {
      if (this.storage().getItem(draft.key) !== draft.raw) {
        this.load();
        return false;
      }
    } catch {
      this.failures.add(draft.key);
      this.notify();
      return false;
    }
    this.failures.delete(draft.key);
    this.active.set(entityKey(draft.record), draft);
    this.notify(this.snapshot.offers.filter(item => item.key !== draft.key));
    return true;
  }

  backup(entity: Entity, fields: DraftFields | undefined, revision: number) {
    const id = entityKey(entity);
    const previous = this.active.get(id);
    if (!previous && !fields) {
      // A successful server save resolved an edit that could never be written locally.
      if (this.failures.delete(id)) this.notify();
      return;
    }
    try {
      const storage = this.storage();
      // A new key per snapshot lets a different tab acknowledge an old snapshot without touching a newer one.
      if (fields) {
        const record: DraftRecord = { version: 1, ...this.scope, ...entity, revision, fields, updatedAt: Date.now() };
        const token = Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, '0')).join('');
        const key = this.prefix + token;
        const raw = JSON.stringify(record);
        storage.setItem(key, raw);
        this.active.set(id, { key, raw, record });
      }
      if (previous && storage.getItem(previous.key) === previous.raw) storage.removeItem(previous.key);
      if (!fields) this.active.delete(id);
      this.failures.delete(id);
    } catch {
      this.failures.add(id);
    }
    this.notify();
  }

  discard(draft: DraftOffer) {
    try {
      const storage = this.storage();
      if (storage.getItem(draft.key) === draft.raw) storage.removeItem(draft.key);
      this.failures.delete(draft.key);
      this.notify(this.snapshot.offers.filter(item => item.key !== draft.key));
    } catch {
      this.failures.add(draft.key);
      this.notify();
    }
  }

  discardEntity(entity: Entity) {
    const id = entityKey(entity);
    try {
      const storage = this.storage();
      for (const draft of this.read(storage)) {
        if (entityKey(draft.record) === id && storage.getItem(draft.key) === draft.raw) {
          storage.removeItem(draft.key);
          this.failures.delete(draft.key);
        }
      }
      this.active.delete(id);
      this.failures.delete(id);
      this.notify(this.snapshot.offers.filter(draft => entityKey(draft.record) !== id));
    } catch {
      this.failures.add(id);
      this.notify();
    }
  }
}
