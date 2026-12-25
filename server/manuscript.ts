import { Router, type Request, type Response } from 'express';
import mongoose, { isObjectIdOrHexString, type ClientSession } from 'mongoose';
import { manuscriptLimits, sceneStatuses, type Position, type SavedChapter, type SavedScene, type SceneFields, type SavedNote } from '../shared/manuscript.ts';
import { Project } from './models.ts';
import { BoardNode, Chapter, Scene, Note, BoardConnection } from './manuscriptModels.ts';

export class ManuscriptError extends Error {
  readonly status: number;
  readonly revision?: number;
  readonly code?: string;

  constructor(status: number, message: string, revision?: number, code?: string) {
    super(message);
    this.status = status;
    this.revision = revision;
    this.code = code;
  }
}

type ProjectScope = { _id: string; ownerId: string };

function notFound(resource: string): never {
  throw new ManuscriptError(404, resource + ' not found.');
}

function projectFilter(req: Request, res: Response): ProjectScope {
  const id = req.params.id;
  if (typeof id !== 'string' || !isObjectIdOrHexString(id)) notFound('Project');
  return { _id: id, ownerId: res.locals.userId };
}

// The first write in each mutation locks the same owner-scoped project document.
// Concurrent appends, child mutations and project deletion then conflict and retry.
async function mutate(req: Request, res: Response, work: (projectId: string, session: ClientSession) => Promise<void>) {
  const filter = projectFilter(req, res);
  await mongoose.connection.transaction(async session => {
    const lock = await Project.updateOne(filter, { $inc: { __v: 1 } }, { session });
    if (!lock.matchedCount) notFound('Project');
    await work(filter._id, session);
  });
}

function mutateOrder(req: Request, res: Response, work: Parameters<typeof mutate>[2], requireRevision = false) {
  return mutate(req, res, async (projectId, session) => {
    const expected = req.body?.orderRevision;
    const project = await Project.findById(projectId).select('orderRevision').session(session).orFail();
    const current = project.orderRevision ?? 0;
    if (requireRevision || expected !== undefined) {
      if (!Number.isSafeInteger(expected) || expected < 0) {
        throw new ManuscriptError(400, 'Provide the current manuscript order revision.');
      }
      if (expected !== current) {
        throw new ManuscriptError(409, 'The manuscript order changed in another tab. Refresh the workspace to see the new order.', undefined, 'ORDER_CONFLICT');
      }
    }
    await work(projectId, session);
    await Project.updateOne({ _id: projectId }, { $set: { orderRevision: current + 1 } }, { session });
  });
}

function orderedIds(value: unknown, current: { _id: DbId }[]): string[] {
  const ids = new Set(current.map(item => item._id.toHexString()));
  if (!Array.isArray(value) || value.length !== ids.size ||
    !value.every(id => typeof id === 'string' && ids.delete(id.toLowerCase()))) {
    throw new ManuscriptError(400, 'List every item in this outline section exactly once.');
  }
  return value.map(id => id.toLowerCase());
}

function orderWrites(ids: string[], start: number) {
  return ids.map((_id, index) => ({
    updateOne: { filter: { _id }, update: { $set: { order: start + index } } },
  }));
}

export async function deleteProjectTree(filter: ProjectScope) {
  return mongoose.connection.transaction(async session => {
    const removed = await Project.deleteOne(filter, { session });
    if (!removed.deletedCount) return false;
    const chapters = await Chapter.find({ projectId: filter._id }).select('_id').session(session);
    await Scene.deleteMany({ chapterId: { $in: chapters.map(ch => ch._id) } }, { session });
    await Note.deleteMany({ projectId: filter._id }, { session });
    await BoardConnection.deleteMany({ projectId: filter._id }, { session });
    await BoardNode.deleteMany({ projectId: filter._id }, { session });
    await Chapter.deleteMany({ projectId: filter._id }, { session });
    return true;
  });
}

function chapterTitle(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > manuscriptLimits.title) {
    throw new ManuscriptError(400, 'Enter a chapter title up to 120 characters.');
  }
  return value.trim();
}

function position(value: unknown): Position {
  const { x, y } = (value ?? {}) as Partial<Position>;
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) {
    throw new ManuscriptError(400, 'Card coordinates must be finite numbers.');
  }
  return { x, y };
}

function scenePatch(body: unknown) {
  const { title, text, status, revision } = (body ?? {}) as Partial<SceneFields & { revision: number }>;
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0) {
    throw new ManuscriptError(400, 'Provide the current scene revision.');
  }
  const fields: { title?: string; content?: string; status?: SceneFields['status'] } = {};
  if (title !== undefined) {
    if (typeof title !== 'string' || title.length > manuscriptLimits.title) {
      throw new ManuscriptError(400, 'Scene titles can contain up to 120 characters.');
    }
    fields.title = title;
  }
  if (text !== undefined) {
    if (typeof text !== 'string' || text.length > manuscriptLimits.text) {
      throw new ManuscriptError(400, 'Scene text can contain up to 40,000 characters.');
    }
    fields.content = text;
  }
  if (status !== undefined) {
    if (!sceneStatuses.includes(status)) throw new ManuscriptError(400, 'Choose Outline, Draft, or Revised.');
    fields.status = status;
  }
  if (!Object.keys(fields).length) throw new ManuscriptError(400, 'Provide a scene change.');
  return { revision, fields };
}

type DbId = { toHexString(): string };
function chapterDto(chapter: { _id: DbId; title: string; order: number }, scenes: SavedScene[] = []): SavedChapter {
  return { id: chapter._id.toHexString(), title: chapter.title, order: chapter.order, scenes };
}

function sceneDto(
  scene: { _id: DbId; title: string; content: string; status: SceneFields['status']; order: number; revision: number },
  node: { _id: DbId; x: number; y: number },
): SavedScene {
  return {
    id: scene._id.toHexString(), order: scene.order, revision: scene.revision,
    title: scene.title, text: scene.content, status: scene.status,
    boardNode: { id: node._id.toHexString(), position: { x: node.x, y: node.y } },
  };
}

async function ownedChapter(projectId: string, chapterId: string, session: ClientSession) {
  const chapter = await Chapter.findOne({ _id: chapterId, projectId }).session(session);
  return chapter ?? notFound('Chapter');
}

async function ownedScene(projectId: string, sceneId: string, session: ClientSession) {
  const scene = await Scene.findById(sceneId).session(session);
  if (!scene || !await Chapter.exists({ _id: scene.chapterId, projectId }).session(session)) notFound('Scene');
  return scene;
}

export const manuscript = Router({ mergeParams: true });

for (const [param, label] of [['chapterId', 'Chapter'], ['sceneId', 'Scene'], ['nodeId', 'Board node'], ['noteId', 'Note'], ['connectionId', 'Connection']]) {
  manuscript.param(param, (_req, _res, next, id) => {
    if (!isObjectIdOrHexString(id)) notFound(label);
    next();
  });
}

manuscript.get('/workspace', async (req, res) => {
  const filter = projectFilter(req, res);
  const workspace = await mongoose.connection.transaction(async session => {
    const project = await Project.findOne(filter).session(session);
    if (!project) notFound('Project');
    const chapters = await Chapter.find({ projectId: project._id }).sort({ order: 1 }).session(session);
    const scenes = await Scene.find({ chapterId: { $in: chapters.map(ch => ch._id) } }).sort({ order: 1 }).session(session);
    const nodes = await BoardNode.find({ projectId: project._id, sceneId: { $in: scenes.map(scene => scene._id) } }).session(session);
    const byScene = new Map(nodes.map(node => [node.sceneId?.toHexString(), node]));
    const byChapter = new Map<string, SavedScene[]>();
    for (const scene of scenes) {
      const node = byScene.get(scene._id.toHexString());
      if (!node) throw new Error('Scene board node missing');
      const id = scene.chapterId.toHexString();
      const entries = byChapter.get(id) ?? [];
      entries.push(sceneDto(scene, node));
      byChapter.set(id, entries);
    }
    const notes = await Note.find({ projectId: project._id }).session(session);
    const noteNodes = await BoardNode.find({ projectId: project._id, noteId: { $in: notes.map(n => n._id) } }).session(session);
    const byNote = new Map(noteNodes.map(n => [String(n.noteId), n]));
    const connections = await BoardConnection.find({ projectId: project._id }).session(session);
    return { notes: notes.map(n => {
      const node = byNote.get(String(n._id));
      if (!node) throw new Error('Note board node missing');
      return noteDto(n, node);
    }), connections: connections.map(connectionDto), boardViewport: project.boardViewport ?? { x: 0, y: 0, zoom: 1 },
      title: project.title, orderRevision: project.orderRevision ?? 0, chapters: chapters.map(ch => chapterDto(ch, byChapter.get(ch._id.toHexString()))) };
  }, { readConcern: { level: 'snapshot' } });
  res.json(workspace);
});

manuscript.patch('/chapter-order', async (req, res) => {
  await mutateOrder(req, res, async (projectId, session) => {
    const chapters = await Chapter.find({ projectId }).select('order').sort({ order: -1 }).session(session);
    const ids = orderedIds(req.body?.ids, chapters);
    if (!ids.length) return;
    // Park every order above the current range before assigning dense order under the unique index.
    await Chapter.bulkWrite(orderWrites(ids, Math.max(chapters[0].order + 1, ids.length)), { session });
    await Chapter.bulkWrite(orderWrites(ids, 0), { session });
  }, true);
  res.sendStatus(204);
});

manuscript.patch('/chapters/:chapterId/scene-order', async (req, res) => {
  await mutateOrder(req, res, async (projectId, session) => {
    const chapter = await ownedChapter(projectId, req.params.chapterId, session);
    const scenes = await Scene.find({ chapterId: chapter._id }).select('order').sort({ order: -1 }).session(session);
    const ids = orderedIds(req.body?.ids, scenes);
    if (!ids.length) return;
    await Scene.bulkWrite(orderWrites(ids, Math.max(scenes[0].order + 1, ids.length)), { session });
    await Scene.bulkWrite(orderWrites(ids, 0), { session });
  }, true);
  res.sendStatus(204);
});

manuscript.patch('/scenes/:sceneId/chapter', async (req, res) => {
  await mutateOrder(req, res, async (projectId, session) => {
    const scene = await ownedScene(projectId, req.params.sceneId, session);
    const chapterId = req.body?.chapterId;
    if (typeof chapterId !== 'string' || !isObjectIdOrHexString(chapterId)) {
      throw new ManuscriptError(400, 'Choose a destination chapter.');
    }
    const chapter = await ownedChapter(projectId, chapterId, session);
    if (chapter._id.equals(scene.chapterId)) throw new ManuscriptError(400, 'Choose a different chapter.');
    const last = await Scene.findOne({ chapterId: chapter._id }).sort({ order: -1 }).session(session);
    await Scene.updateOne({ _id: scene._id }, {
      $set: { chapterId: chapter._id, order: (last?.order ?? -1) + 1 },
    }, { session });
  }, true);
  res.sendStatus(204);
});

manuscript.post('/chapters', async (req, res) => {
  let result: SavedChapter | undefined;
  await mutateOrder(req, res, async (projectId, session) => {
    const title = chapterTitle(req.body?.title);
    const last = await Chapter.findOne({ projectId }).sort({ order: -1 }).session(session);
    const [chapter] = await Chapter.create([{ projectId, title, order: (last?.order ?? -1) + 1 }], { session });
    result = chapterDto(chapter);
  });
  res.status(201).json(result);
});

manuscript.patch('/chapters/:chapterId', async (req, res) => {
  let title = '';
  await mutate(req, res, async (projectId, session) => {
    const chapter = await ownedChapter(projectId, req.params.chapterId, session);
    title = chapterTitle(req.body?.title);
    chapter.title = title;
    await chapter.save({ session });
  });
  res.json({ title });
});

manuscript.delete('/chapters/:chapterId', async (req, res) => {
  await mutateOrder(req, res, async (projectId, session) => {
    const chapter = await ownedChapter(projectId, req.params.chapterId, session);
    if (await Scene.exists({ chapterId: chapter._id }).session(session)) {
      throw new ManuscriptError(409, 'Delete this chapter’s scenes before deleting the chapter.');
    }
    await chapter.deleteOne({ session });
  });
  res.sendStatus(204);
});

manuscript.post('/chapters/:chapterId/scenes', async (req, res) => {
  let result: SavedScene | undefined;
  await mutateOrder(req, res, async (projectId, session) => {
    const chapter = await ownedChapter(projectId, req.params.chapterId, session);
    const { x, y } = position(req.body?.position);
    const last = await Scene.findOne({ chapterId: chapter._id }).sort({ order: -1 }).session(session);
    const [scene] = await Scene.create([{ chapterId: chapter._id, title: 'Untitled scene', order: (last?.order ?? -1) + 1 }], { session });
    const [node] = await BoardNode.create([{ projectId, sceneId: scene._id, x, y }], { session });
    result = sceneDto(scene, node);
  });
  res.status(201).json(result);
});

manuscript.patch('/scenes/:sceneId', async (req, res) => {
  let nextRevision = 0;
  await mutate(req, res, async (projectId, session) => {
    const scene = await ownedScene(projectId, req.params.sceneId, session);
    const { fields, revision } = scenePatch(req.body);
    const updated = await Scene.updateOne({ _id: scene._id, revision }, {
      $set: fields, $inc: { revision: 1 },
    }, { session, runValidators: true });
    if (!updated.matchedCount) {
      throw new ManuscriptError(409, 'This scene changed in another editor.', scene.revision);
    }
    nextRevision = revision + 1;
  });
  res.json({ revision: nextRevision });
});

manuscript.patch('/scenes/:sceneId/board-nodes/:nodeId', async (req, res) => {
  await mutate(req, res, async (projectId, session) => {
    const scene = await ownedScene(projectId, req.params.sceneId, session);
    const filter = { _id: req.params.nodeId, projectId, sceneId: scene._id };
    if (!await BoardNode.exists(filter).session(session)) notFound('Board node');
    await BoardNode.updateOne(filter, { $set: position(req.body) }, { session });
  });
  res.sendStatus(204);
});

manuscript.delete('/scenes/:sceneId', async (req, res) => {
  await mutateOrder(req, res, async (projectId, session) => {
    const scene = await ownedScene(projectId, req.params.sceneId, session);
    await deleteNodes(projectId, { sceneId: scene._id }, session);
    await scene.deleteOne({ session });
  });
  res.sendStatus(204);
});

function noteDto(note: { _id: DbId; title: string; content: string; revision: number }, node: { _id: DbId; x: number; y: number }): SavedNote {
  return { id: String(note._id), title: note.title, text: note.content, revision: note.revision,
    boardNode: { id: String(node._id), position: { x: node.x, y: node.y } } };
}
function connectionDto(c: { _id: DbId; sourceNodeId: DbId; targetNodeId: DbId; label: string; revision: number }) {
  return { id: String(c._id), sourceNodeId: String(c.sourceNodeId), targetNodeId: String(c.targetNodeId), label: c.label, revision: c.revision };
}
async function deleteNodes(projectId: string, card: object, session: ClientSession) {
  const filter = { projectId, ...card };
  const nodes = await BoardNode.find(filter).session(session);
  const ids = nodes.map(n => n._id);
  await BoardConnection.deleteMany({ projectId, $or: [{ sourceNodeId: { $in: ids } }, { targetNodeId: { $in: ids } }] }, { session });
  await BoardNode.deleteMany(filter, { session });
}

manuscript.post('/notes', async (req, res) => {
  let result;
  await mutate(req, res, async (projectId, session) => {
    const { x, y } = position(req.body?.position);
    const [note] = await Note.create([{ projectId, title: 'New note' }], { session });
    const [node] = await BoardNode.create([{ projectId, noteId: note._id, x, y }], { session });
    result = noteDto(note, node);
  });
  res.status(201).json(result);
});
manuscript.patch('/notes/:noteId', async (req, res) => {
  let nextRevision = 0;
  await mutate(req, res, async (projectId, session) => {
    const note = await Note.findOne({ _id: req.params.noteId, projectId }).session(session);
    if (!note) notFound('Note');
    // Notes share the scene title/text limits, but have no writing status.
    if (req.body?.status !== undefined) throw new ManuscriptError(400, 'Notes have no writing status.');
    const { fields, revision } = scenePatch(req.body);
    if (revision !== note.revision) throw new ManuscriptError(409, 'This note changed in another editor.', note.revision);
    await Note.updateOne({ _id: note._id, revision }, { $set: fields, $inc: { revision: 1 } }, { session, runValidators: true });
    nextRevision = revision + 1;
  });
  res.json({ revision: nextRevision });
});
manuscript.patch('/notes/:noteId/board-nodes/:nodeId', async (req, res) => {
  await mutate(req, res, async (projectId, session) => {
    if (!await Note.exists({ _id: req.params.noteId, projectId }).session(session)) notFound('Note');
    const result = await BoardNode.updateOne({ _id: req.params.nodeId, projectId, noteId: req.params.noteId },
      { $set: position(req.body) }, { session });
    if (!result.matchedCount) notFound('Board node');
  });
  res.sendStatus(204);
});
manuscript.delete('/notes/:noteId', async (req, res) => {
  await mutate(req, res, async (projectId, session) => {
    const removed = await Note.deleteOne({ _id: req.params.noteId, projectId }, { session });
    if (!removed.deletedCount) notFound('Note');
    await deleteNodes(projectId, { noteId: req.params.noteId }, session);
  });
  res.sendStatus(204);
});
manuscript.post('/connections', async (req, res) => {
  let result;
  await mutate(req, res, async (projectId, session) => {
    const { sourceNodeId, targetNodeId } = req.body ?? {};
    if (!isObjectIdOrHexString(sourceNodeId) || !isObjectIdOrHexString(targetNodeId) || sourceNodeId === targetNodeId) {
      throw new ManuscriptError(400, 'Choose two different board nodes.');
    }
    const count = await BoardNode.countDocuments({ projectId, _id: { $in: [sourceNodeId, targetNodeId] } }).session(session);
    if (count !== 2) notFound('Board endpoint');
    const [c] = await BoardConnection.create([{ projectId, sourceNodeId, targetNodeId, label: 'relates to' }], { session });
    result = connectionDto(c);
  });
  res.status(201).json(result);
});
manuscript.patch('/connections/:connectionId', async (req, res) => {
  let nextRevision = 0;
  await mutate(req, res, async (projectId, session) => {
    const c = await BoardConnection.findOne({ _id: req.params.connectionId, projectId }).session(session);
    if (!c) notFound('Connection');
    const { revision, label } = req.body ?? {};
    if (!Number.isSafeInteger(revision) || revision < 0 || typeof label !== 'string' || label.length > manuscriptLimits.title) {
      throw new ManuscriptError(400, 'Provide a revision and a label up to 120 characters.');
    }
    if (revision !== c.revision) throw new ManuscriptError(409, 'This connection changed in another editor.', c.revision);
    await BoardConnection.updateOne({ _id: c._id, revision }, { $set: { label }, $inc: { revision: 1 } }, { session, runValidators: true });
    nextRevision = revision + 1;
  });
  res.json({ revision: nextRevision });
});
manuscript.delete('/connections/:connectionId', async (req, res) => {
  await mutate(req, res, async (projectId, session) => {
    const result = await BoardConnection.deleteOne({ _id: req.params.connectionId, projectId }, { session });
    if (!result.deletedCount) notFound('Connection');
  });
  res.sendStatus(204);
});
manuscript.patch('/viewport', async (req, res) => {
  await mutate(req, res, async (projectId, session) => {
    const { x, y } = position(req.body);
    const zoom = req.body?.zoom;
    if (typeof zoom !== 'number' || !Number.isFinite(zoom) || zoom <= 0) throw new ManuscriptError(400, 'Zoom must be positive and finite.');
    await Project.updateOne({ _id: projectId }, { $set: { boardViewport: { x, y, zoom } } }, { session });
  });
  res.sendStatus(204);
});
