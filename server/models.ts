import { model, Schema } from 'mongoose';
import { limits } from '../shared/contracts.ts';

const userSchema = new Schema({
  email: { type: String, required: true, unique: true, trim: true, lowercase: true, maxlength: limits.email },
  passwordHash: { type: String, required: true, select: false },
  displayName: { type: String, required: true, trim: true, maxlength: limits.displayName },
}, { collection: 'users' });

const projectSchema = new Schema({
  ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  title: { type: String, required: true, trim: true, maxlength: limits.title },
  description: { type: String, default: '', trim: true, maxlength: limits.description },
  orderRevision: { type: Number, default: 0 },
  boardViewport: {
    x: { type: Number, default: 0 },
    y: { type: Number, default: 0 },
    zoom: { type: Number, default: 1 },
  },
}, { collection: 'projects' });

projectSchema.index({ ownerId: 1, _id: -1 });

export const User = model('User', userSchema);
export const Project = model('Project', projectSchema);
