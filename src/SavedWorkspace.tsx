import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useParams } from 'react-router';
import { ReactFlowProvider } from '@xyflow/react';
import type { SavedScene, SavedNote, SavedConnection, Viewport, WorkspaceData } from '../shared/manuscript';
import App from './App';
import './saved-story.css';
import { ApiError, manuscriptApi } from './api';
import type { Book, Card, Link as BoardLink } from './model';
import { useAuth } from './AuthContext';
import { DraftRecovery, type DraftFields, type DraftKind } from './draftRecovery';
import { SceneSaveQueue } from './sceneSaveQueue';

function sceneCard(scene: SavedScene): Card {
  return { id: scene.id, kind: 'scene', title: scene.title, text: scene.text,
    status: scene.status, position: scene.boardNode.position };
}

export function SavedWorkspace() {
  const { projectId = '' } = useParams();
  const { user } = useAuth();
  if (!user) return null;
  return <WorkspaceResource key={user.id + ':' + projectId} userId={user.id} projectId={projectId} />;
}

function WorkspaceResource({ projectId, userId }: { projectId: string; userId: string }) {
  const client = useMemo(() => manuscriptApi(projectId), [projectId]);
  const [data, setData] = useState<WorkspaceData | null>(null);
  const [error, setError] = useState<{ message: string; missing: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    client.resume();
    const controller = new AbortController();
    client.load(controller.signal).then(workspace => {
      if (!controller.signal.aborted) setData(workspace);
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      setError({
        message: error instanceof Error ? error.message : 'Could not load the workspace.',
        missing: error instanceof ApiError && error.status === 404,
      });
    });
    return () => { controller.abort(); client.stop(); };
  }, [client, attempt]);

  if (!data) return <div className="account-workspace library"><main className="library-message library-width">
    <Link to="/projects">All projects</Link>
    {error ? <>
      <h1>{error.missing ? 'Project not found' : 'Could not open the workspace'}</h1>
      <p role="alert">{error.message}</p>
      {!error.missing && <button className="workspace-secondary" onClick={() => {
        setError(null);
        setAttempt(value => value + 1);
      }}>Try again</button>}
    </> : <p role="status">Loading the manuscript…</p>}
  </main></div>;

  return <ReactFlowProvider><SavedBoard client={client} data={data} projectId={projectId} userId={userId} /></ReactFlowProvider>;
}

function SavedBoard({ client, data, projectId, userId }: {
  client: ReturnType<typeof manuscriptApi>;
  data: WorkspaceData;
  projectId: string;
  userId: string;
}) {
  const [storage] = useState(() => {
    const nodeIds = new Map<string, string>();
    const kinds = new Map<string, 'scene' | 'note'>();
    const links = new Map<string, BoardLink>();
    const recovery = new DraftRecovery({ userId, projectId }, () => window.localStorage);
    const draftId = (kind: DraftKind, id: string) => kind === 'connection' ? 'link:' + id : id;
    type Patch = DraftFields & { viewport?: Viewport };
    const queue = new SceneSaveQueue<Patch>({
      backup: (id, patch, revision) => {
        const kind = kinds.get(id);
        if (kind) recovery.backup({ kind, entityId: id }, patch, revision);
        if (id.startsWith('link:')) recovery.backup({ kind: 'connection', entityId: id.slice(5) }, patch, revision);
      },
      scene: async (id, patch, revision) => {
        if (id === 'viewport') { await client.saveViewport(patch.viewport!); return revision; }
        if (id.startsWith('link:')) return (await client.saveConnection(id.slice(5), patch.label!, revision)).revision;
        return (await (kinds.get(id) === 'note' ? client.saveNote : client.saveScene)(id, patch, revision)).revision;
      },
      position: (id, position) => (kinds.get(id) === 'note' ? client.moveNote : client.savePosition)(id, nodeIds.get(id)!, position),
    });
    queue.add('viewport', 0);
    function add(scene: SavedScene | SavedNote, kind: 'scene' | 'note' = 'scene'): Card {
      nodeIds.set(scene.id, scene.boardNode.id);
      kinds.set(scene.id, kind);
      queue.add(scene.id, scene.revision);
      return kind === 'scene' ? sceneCard(scene as SavedScene) : {
        id: scene.id, kind, title: scene.title, text: scene.text, status: 'Outline', position: scene.boardNode.position,
      };
    }
    function addLink(c: SavedConnection): BoardLink {
      const cardId = (nodeId: string) => {
        const id = [...nodeIds].find(([, node]) => node === nodeId)?.[0];
        if (!id) throw new Error('Connection endpoint missing');
        return id;
      };
      const link = { id: c.id, source: cardId(c.sourceNodeId), target: cardId(c.targetNodeId), label: c.label };
      links.set(c.id, link);
      queue.add('link:' + c.id, c.revision);
      return link;
    }
    const initial: Book = {
      version: 1, title: data.title, links: [], viewport: data.boardViewport,
      cards: [...data.chapters.flatMap(ch => ch.scenes.map(scene => add(scene))), ...data.notes.map(note => add(note, 'note'))],
      chapters: data.chapters.map(ch => ({ id: ch.id, title: ch.title, sceneIds: ch.scenes.map(scene => scene.id) })),
    };
    initial.links = data.connections.map(addLink);
    return { initial, queue, recovery, draftId, nodeIds, kinds, links, add, addLink };
  });
  const orderRevision = useRef(data.orderRevision);
  async function changeOrder<T>(work: (revision: number) => Promise<T>): Promise<T> {
    const revision = orderRevision.current;
    const result = await work(revision);
    orderRevision.current = revision + 1;
    return result;
  }
  const { queue, recovery } = storage;
  const drafts = useSyncExternalStore(recovery.subscribe, recovery.getSnapshot);
  const save = useSyncExternalStore(queue.subscribe, queue.getSnapshot);

  useEffect(() => {
    queue.resume();
    client.resume();
    recovery.load();
    function beforeUnload(event: BeforeUnloadEvent) {
      if (queue.status === 'Saved') return;
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      queue.stop();
      client.stop();
    };
  }, [queue, client, recovery]);

  return <App initial={storage.initial} saved={{
    projectId, save,
    recovery: {
      ...drafts,
      inspect: ({ record }) => {
        const id = storage.draftId(record.kind, record.entityId);
        const matchingKind = record.kind === 'connection' || storage.kinds.get(id) === record.kind;
        const revision = matchingKind ? queue.revision(id) : undefined;
        return {
          available: revision !== undefined,
          stale: revision !== undefined && revision !== record.revision,
          canRecover: revision !== undefined && queue.canRestore(id),
        };
      },
      recover: draft => {
        const { kind, entityId, fields, revision } = draft.record;
        const id = storage.draftId(kind, entityId);
        if (kind !== 'connection' && storage.kinds.get(id) !== kind) return false;
        return queue.canRestore(id) && recovery.adopt(draft) && queue.restore(id, fields, revision);
      },
      discard: draft => recovery.discard(draft),
    },
    reorderChapters: ids => changeOrder(revision => client.reorderChapters(ids, revision)),
    reorderScenes: (id, ids) => changeOrder(revision => client.reorderScenes(id, ids, revision)),
    moveSceneToChapter: (id, chapterId) => changeOrder(revision => client.moveSceneToChapter(id, chapterId, revision)),
    createChapter: title => changeOrder(revision => client.createChapter(title, revision)),
    renameChapter: client.renameChapter,
    deleteChapter: id => changeOrder(revision => client.deleteChapter(id, revision)),
    createScene: async (chapter, position) => storage.add(await changeOrder(revision => client.createScene(chapter, position, revision))),
    createNote: async position => storage.add(await client.createNote(position), 'note'),
    createConnection: async (source, target) => storage.addLink(await client.createConnection(storage.nodeIds.get(source)!, storage.nodeIds.get(target)!)),
    updateConnection: (id, label) => queue.edit('link:' + id, { label }),
    deleteConnection: async id => {
      await queue.remove('link:' + id, () => client.deleteConnection(id));
      storage.links.delete(id);
      recovery.discardEntity({ kind: 'connection', entityId: id });
    },
    saveViewport: viewport => queue.edit('viewport', { viewport }),
    updateScene: (id, patch) => queue.edit(id, patch),
    moveScene: (id, position) => queue.move(id, position),
    deleteScene: async id => {
      const kind = storage.kinds.get(id);
      await queue.remove(id, () => kind === 'note'
        ? client.deleteNote(id)
        : changeOrder(revision => client.deleteScene(id, revision)));
      for (const [linkId, link] of storage.links) {
        if (link.source === id || link.target === id) {
          queue.forget('link:' + linkId);
          storage.links.delete(linkId);
          recovery.discardEntity({ kind: 'connection', entityId: linkId });
        }
      }
      if (kind) recovery.discardEntity({ kind, entityId: id });
      storage.kinds.delete(id);
      storage.nodeIds.delete(id);
    },
    retry: () => {
      if (save.conflict && !window.confirm(
        'Another editor saved a newer version. Apply your unsaved fields over that version?',
      )) return;
      void queue.retry(save.conflict);
    },
  }} />;
}
