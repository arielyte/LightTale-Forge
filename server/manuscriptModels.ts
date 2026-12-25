import { model, Schema } from 'mongoose';
import { manuscriptLimits, sceneStatuses } from '../shared/manuscript.ts';

const chapter = new Schema({
  projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
  title: { type: String, required: true, maxlength: manuscriptLimits.title },
  order: { type: Number, required: true },
}, { collection: 'chapters' });
chapter.index({ projectId: 1, order: 1 }, { unique: true });

const scene = new Schema({
  chapterId: { type: Schema.Types.ObjectId, ref: 'Chapter', required: true },
  title: { type: String, default: '', maxlength: manuscriptLimits.title },
  content: { type: String, default: '', maxlength: manuscriptLimits.text },
  order: { type: Number, required: true },
  status: { type: String, enum: sceneStatuses, default: 'Outline', required: true },
  revision: { type: Number, default: 0, required: true },
}, { collection: 'scenes' });
scene.index({ chapterId: 1, order: 1 }, { unique: true });

const boardNode = new Schema({
  projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
  noteId: { type: Schema.Types.ObjectId, ref: 'Note' },
  sceneId: { type: Schema.Types.ObjectId, ref: 'Scene' },
  x: { type: Number, required: true },
  y: { type: Number, required: true },
}, { collection: 'boardNodes' });
boardNode.index({ projectId: 1, sceneId: 1 }, {
  unique: true,
  partialFilterExpression: { sceneId: { $exists: true } },
});

boardNode.index({ projectId: 1, noteId: 1 }, {
  unique: true, partialFilterExpression: { noteId: { $exists: true } },
});
const note = new Schema({
  projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
  title: { type: String, default: '', maxlength: manuscriptLimits.title },
  content: { type: String, default: '', maxlength: manuscriptLimits.text },
  revision: { type: Number, default: 0, required: true },
}, { collection: 'notes' });
const connection = new Schema({
  projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
  sourceNodeId: { type: Schema.Types.ObjectId, ref: 'BoardNode', required: true },
  targetNodeId: { type: Schema.Types.ObjectId, ref: 'BoardNode', required: true },
  label: { type: String, default: '', maxlength: manuscriptLimits.title },
  revision: { type: Number, default: 0, required: true },
}, { collection: 'connections' });
export const Chapter = model('Chapter', chapter);
export const Scene = model('Scene', scene);
export const Note = model('Note', note);
export const BoardConnection = model('BoardConnection', connection);
export const BoardNode = model('BoardNode', boardNode);
