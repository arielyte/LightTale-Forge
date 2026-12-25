import { Router, type Request, type Response } from 'express';
import { isObjectIdOrHexString } from 'mongoose';
import { limits, type Project as ProjectDto, type ProjectInput } from '../shared/contracts.ts';
import { deleteProjectTree, manuscript } from './manuscript.ts';
import { Project } from './models.ts';

function dto(project: { _id: { toHexString(): string }; title: string; description: string }): ProjectDto {
  return { id: project._id.toHexString(), title: project.title, description: project.description };
}

function readInput(body: unknown, partial: boolean): Partial<ProjectInput> | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const { title, description } = body as Record<string, unknown>;
  const update: Partial<ProjectInput> = {};
  if (!partial || title !== undefined) {
    if (typeof title !== 'string' || !title.trim() || title.trim().length > limits.title) return null;
    update.title = title.trim();
  }
  if (description !== undefined) {
    if (typeof description !== 'string' || description.trim().length > limits.description) return null;
    update.description = description.trim();
  }
  return Object.keys(update).length ? update : null;
}

function ownerFilter(req: Request, res: Response) {
  return { _id: req.params.id as string, ownerId: res.locals.userId as string };
}

function notFound(res: Response) {
  res.status(404).json({ error: 'Project not found.' });
}

export const projects = Router();

projects.get('/', async (_req, res) => {
  const owned = await Project.find({ ownerId: res.locals.userId }).sort({ _id: -1 });
  res.json({ projects: owned.map(dto) });
});

projects.post('/', async (req, res) => {
  const input = readInput(req.body, false);
  if (!input) {
    res.status(400).json({ error: 'Enter a title up to 120 characters and a description up to 2,000 characters.' });
    return;
  }
  const project = await Project.create({ ...input, ownerId: res.locals.userId });
  res.status(201).json({ project: dto(project) });
});

projects.use('/:id', (req, res, next) => {
  if (!isObjectIdOrHexString(req.params.id)) return notFound(res);
  next();
});

projects.use('/:id', manuscript);

projects.get('/:id', async (req, res) => {
  const project = await Project.findOne(ownerFilter(req, res));
  if (!project) return notFound(res);
  res.json({ project: dto(project) });
});

projects.route('/:id').put(updateProject).patch(updateProject);

async function updateProject(req: Request, res: Response) {
  const replace = req.method === 'PUT';
  const input = readInput(req.body, !replace);
  if (!input) {
    if (!await Project.exists(ownerFilter(req, res))) return notFound(res);
    res.status(400).json({ error: 'Enter a title up to 120 characters and a description up to 2,000 characters.' });
    return;
  }
  // PUT replaces editable project metadata. Board and ownership fields stay server-controlled.
  if (replace) input.description ??= '';
  const project = await Project.findOneAndUpdate(ownerFilter(req, res), { $set: input }, {
    new: true, runValidators: true,
  });
  if (!project) return notFound(res);
  res.json({ project: dto(project) });
}

projects.delete('/:id', async (req, res) => {
  const deleted = await deleteProjectTree(ownerFilter(req, res));
  if (!deleted) return notFound(res);
  res.sendStatus(204);
});
