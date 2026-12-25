import type { Position, SceneFields } from '../shared/manuscript.ts';

type SaveStatus = 'Unsaved' | 'Saving' | 'Saved' | 'Save failed';
type ScenePatch = Partial<SceneFields>;

interface Transport<P> {
  scene: (id: string, patch: P, revision: number) => Promise<number>;
  position: (id: string, position: Position) => Promise<void>;
  backup?: (id: string, patch: P | undefined, revision: number) => void;
}

interface Entry<P> {
  revision: number;
  patch?: P;
  sending?: P;
  recovered?: boolean;
  recoveryRevision?: number;
  position?: Position;
  timer?: ReturnType<typeof setTimeout>;
  running?: Promise<void>;
  error?: { message: string; revision?: number };
  paused: boolean;
}

export class SceneSaveQueue<P extends object = ScenePatch> {
  private active = true;
  private readonly transport: Transport<P>;
  private readonly entries = new Map<string, Entry<P>>();
  private readonly listeners = new Set<() => void>();
  private snapshot: { status: SaveStatus; error: string; conflict: boolean; canRetry: boolean } = {
    status: 'Saved', error: '', conflict: false, canRetry: false,
  };

  constructor(transport: Transport<P>) {
    this.transport = transport;
  }

  get status() { return this.snapshot.status; }
  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private notify() {
    const entries = [...this.entries.values()];
    const failures = entries.flatMap(entry => entry.error ? [entry.error] : []);
    this.snapshot = {
      status: failures.length ? 'Save failed' : entries.some(entry => entry.running) ? 'Saving'
        : entries.some(entry => entry.patch || entry.position) ? 'Unsaved' : 'Saved',
      error: failures[0]?.message ?? '',
      conflict: failures.some(error => error.revision !== undefined),
      canRetry: failures.length > 0 || entries.some(entry => entry.recovered),
    };
    this.listeners.forEach(listener => listener());
  }

  add(id: string, revision: number) {
    this.entries.set(id, { revision, paused: false });
  }

  revision(id: string) {
    return this.entries.get(id)?.revision;
  }

  canRestore(id: string) {
    const entry = this.entries.get(id);
    return !!(this.active && entry && !entry.patch && !entry.running && !entry.paused && !entry.error);
  }

  restore(id: string, patch: P, baseRevision: number) {
    if (!this.canRestore(id)) return false;
    const entry = this.entries.get(id)!;
    entry.patch = patch;
    entry.recovered = true;
    entry.recoveryRevision = baseRevision;
    if (baseRevision !== entry.revision) {
      entry.error = { message: 'This recovered draft is based on an earlier version.', revision: entry.revision };
    }
    this.notify();
    return true;
  }

  edit(id: string, patch: P) {
    const entry = this.entries.get(id);
    if (!this.active || !entry) return;
    entry.patch = { ...entry.patch, ...patch };
    this.transport.backup?.(id, { ...entry.sending, ...entry.patch }, entry.recoveryRevision ?? entry.revision);
    clearTimeout(entry.timer);
    entry.timer = undefined;
    if (!entry.paused && !entry.error && !entry.recovered) {
      entry.timer = setTimeout(() => {
        entry.timer = undefined;
        void this.flush(id);
      }, 450);
    }
    this.notify();
  }

  move(id: string, position: Position) {
    const entry = this.entries.get(id);
    if (!this.active || !entry) return;
    entry.position = position;
    // A drag should not wait for typing, and typing should keep its own debounce.
    void this.flush(id, true);
    this.notify();
  }

  async flush(id: string, keepDebounce = false): Promise<void> {
    const entry = this.entries.get(id);
    if (!this.active || !entry || entry.paused || entry.error || entry.recovered) return;
    if (!keepDebounce) {
      clearTimeout(entry.timer);
      entry.timer = undefined;
    }
    if (entry.running) return entry.running;

    const patch = entry.timer === undefined ? entry.patch : undefined;
    const position = entry.position;
    if (!patch && !position) return;
    if (patch) {
      entry.patch = undefined;
      entry.sending = patch;
    }
    entry.position = undefined;

    const save = async () => {
      let pendingPatch = patch;
      try {
        if (!this.active || this.entries.get(id) !== entry) return;
        if (patch) {
          entry.revision = await this.transport.scene(id, patch, entry.revision);
          pendingPatch = undefined;
          entry.sending = undefined;
          entry.recoveryRevision = undefined;
          // Edits made while this request was in flight still need recovery.
          if (this.active && this.entries.get(id) === entry) {
            this.transport.backup?.(id, entry.patch, entry.revision);
          }
        }
        if (position && this.active && this.entries.get(id) === entry) await this.transport.position(id, position);
      } catch (error) {
        const failure = error as { message?: string; revision?: number };
        entry.error = { message: failure?.message ?? 'Could not save the scene.', revision: failure?.revision };
        if (pendingPatch) entry.patch = { ...pendingPatch, ...entry.patch };
        entry.position ??= position;
      } finally {
        entry.sending = undefined;
        entry.running = undefined;
        this.notify();
        if (entry.position || (entry.patch && entry.timer === undefined)) void this.flush(id, true);
      }
    };

    entry.running = Promise.resolve().then(save);
    this.notify();
    return entry.running;
  }

  async retry(overwriteConflicts: boolean) {
    await Promise.all([...this.entries].map(([id, entry]) => {
      if (!entry.error && !entry.recovered) return;
      if (entry.error?.revision !== undefined) {
        if (!overwriteConflicts) return;
        entry.revision = entry.error.revision;
      }
      entry.error = undefined;
      entry.recovered = false;
      return this.flush(id);
    }));
    this.notify();
  }

  async remove(id: string, remove: () => Promise<void>) {
    const entry = this.entries.get(id);
    if (!this.active || !entry || entry.paused) return;
    entry.paused = true;
    clearTimeout(entry.timer);
    entry.timer = undefined;
    await entry.running;
    try {
      await remove();
      this.entries.delete(id);
    } catch (error) {
      entry.paused = false;
      void this.flush(id);
      throw error;
    } finally {
      this.notify();
    }
  }

  // Discard queued work for cascaded connections; an in-flight response stays isolated.
  forget(id: string) {
    const entry = this.entries.get(id);
    if (entry) clearTimeout(entry.timer);
    this.entries.delete(id);
    this.notify();
  }

  resume() { this.active = true; }
  stop() {
    this.active = false;
    this.entries.forEach(entry => { clearTimeout(entry.timer); entry.timer = undefined; });
  }

  flushPending() {
    this.entries.forEach((_entry, id) => { void this.flush(id); });
  }
}
