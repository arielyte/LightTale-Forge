import type { Position, Viewport, SavedNote, SavedConnection, SavedChapter, SavedScene, SceneFields, WorkspaceData } from '../shared/manuscript';
import type { Project, ProjectInput, SessionUser } from '../shared/contracts';

export class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly revision?: number, readonly code?: string) {
    super(message);
  }
}

async function request<T>(path: string, options: RequestInit = {}, notifySession = true): Promise<T> {
  let response: Response;
  try {
    response = await fetch('/api' + path, {
      ...options,
      credentials: 'same-origin',
      headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new Error('Could not reach the server. Check your connection and try again.');
  }
  options.signal?.throwIfAborted();
  if (response.status === 204) return undefined as T;
  const result = await response.json().catch(() => null);
  options.signal?.throwIfAborted();
  if (!response.ok || !result) {
    if (notifySession && response.status === 401 && path.startsWith('/projects')) {
      window.dispatchEvent(new Event('lighttale-session-expired'));
    }
    throw new ApiError(response.status, result?.error ?? 'The server could not complete the request.',
      response.status === 409 && Number.isSafeInteger(result?.revision) ? result.revision : undefined, result?.code);
  }
  return result as T;
}

const json = (method: string, data: object): RequestInit => ({ method, body: JSON.stringify(data) });

export const api = {
  currentUser: (signal?: AbortSignal) => request<{ user: SessionUser }>('/auth/me', { signal }),
  register: (data: { email: string; password: string; displayName: string }) =>
    request<{ user: SessionUser }>('/auth/register', json('POST', data)),
  login: (data: { email: string; password: string }) =>
    request<{ user: SessionUser }>('/auth/login', json('POST', data)),
  logout: () => request<void>('/auth/logout', { method: 'POST' }),
  list: (signal: AbortSignal) => request<{ projects: Project[] }>('/projects', { signal }),
  details: (id: string, signal: AbortSignal) =>
    request<{ project: Project }>('/projects/' + encodeURIComponent(id), { signal }),
  create: (data: ProjectInput) => request<{ project: Project }>('/projects', json('POST', data)),
  edit: (id: string, data: ProjectInput) =>
    request<{ project: Project }>('/projects/' + encodeURIComponent(id), json('PUT', data)),
  remove: (id: string) => request<void>('/projects/' + encodeURIComponent(id), { method: 'DELETE' }),
};

export function manuscriptApi(projectId: string) {
  // Save responses from a workspace being left must not mutate the next route's session.
  let controller = new AbortController();
  const workspaceRequest = <T>(path: string, options: RequestInit) => request<T>(path,
    { ...options, signal: options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal }, false);
  const root = '/projects/' + encodeURIComponent(projectId);
  const chapter = (id: string) => root + '/chapters/' + encodeURIComponent(id);
  const scene = (id: string) => root + '/scenes/' + encodeURIComponent(id);

  return {
    resume: () => { if (controller.signal.aborted) controller = new AbortController(); },
    stop: () => controller.abort(),
    createNote: (position: Position) => workspaceRequest<SavedNote>(root + '/notes', json('POST', { position })),
    saveNote: (id: string, patch: Partial<SceneFields>, revision: number) =>
      workspaceRequest<{ revision: number }>(root + '/notes/' + id, json('PATCH', { ...patch, revision })),
    moveNote: (id: string, nodeId: string, position: Position) =>
      workspaceRequest<void>(root + '/notes/' + id + '/board-nodes/' + nodeId, json('PATCH', position)),
    deleteNote: (id: string) => workspaceRequest<void>(root + '/notes/' + id, { method: 'DELETE' }),
    createConnection: (sourceNodeId: string, targetNodeId: string) =>
      workspaceRequest<SavedConnection>(root + '/connections', json('POST', { sourceNodeId, targetNodeId })),
    saveConnection: (id: string, label: string, revision: number) =>
      workspaceRequest<{ revision: number }>(root + '/connections/' + id, json('PATCH', { label, revision })),
    deleteConnection: (id: string) => workspaceRequest<void>(root + '/connections/' + id, { method: 'DELETE' }),
    saveViewport: (viewport: Viewport) => workspaceRequest<void>(root + '/viewport', json('PATCH', viewport)),
    load: (signal: AbortSignal) => workspaceRequest<WorkspaceData>(root + '/workspace', { signal }),
    reorderChapters: (ids: string[], orderRevision: number) =>
      workspaceRequest<void>(root + '/chapter-order', json('PATCH', { ids, orderRevision })),
    reorderScenes: (id: string, ids: string[], orderRevision: number) =>
      workspaceRequest<void>(chapter(id) + '/scene-order', json('PATCH', { ids, orderRevision })),
    moveSceneToChapter: (id: string, chapterId: string, orderRevision: number) =>
      workspaceRequest<void>(scene(id) + '/chapter', json('PATCH', { chapterId, orderRevision })),
    createChapter: (title: string, orderRevision: number) =>
      workspaceRequest<SavedChapter>(root + '/chapters', json('POST', { title, orderRevision })),
    renameChapter: (id: string, title: string) => workspaceRequest<{ title: string }>(chapter(id), json('PATCH', { title })),
    deleteChapter: (id: string, orderRevision: number) => workspaceRequest<void>(chapter(id), json('DELETE', { orderRevision })),
    createScene: (id: string, position: Position, orderRevision: number) =>
      workspaceRequest<SavedScene>(chapter(id) + '/scenes', json('POST', { position, orderRevision })),
    saveScene: (id: string, patch: Partial<SceneFields>, revision: number) =>
      workspaceRequest<{ revision: number }>(scene(id), json('PATCH', { ...patch, revision })),
    savePosition: (id: string, nodeId: string, position: Position) =>
      workspaceRequest<void>(scene(id) + '/board-nodes/' + encodeURIComponent(nodeId), json('PATCH', position)),
    deleteScene: (id: string, orderRevision: number) => workspaceRequest<void>(scene(id), json('DELETE', { orderRevision })),
  };
}
