import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { createApp } from './app.ts';
import type { SavedChapter, SavedScene, SavedConnection, WorkspaceData } from '../shared/manuscript.ts';
import { BoardNode, Chapter, Scene, Note, BoardConnection } from './manuscriptModels.ts';
import { Project, User } from './models.ts';

const mongoUri = process.env.TEST_MONGODB_URI;
const origin = 'http://localhost:5173';
const jwtSecret = randomUUID() + randomUUID();

test('real MongoDB auth and project ownership', {
  skip: mongoUri ? false : 'Set TEST_MONGODB_URI to run against MongoDB',
  timeout: 25_000,
}, async (t) => {
  const dbName = 'lighttale_test_' + randomUUID().replaceAll('-', '');
  t.after(async () => {
    try {
      if (mongoose.connection.readyState === 1 && mongoose.connection.name === dbName) {
        await mongoose.connection.dropDatabase();
      }
    } finally {
      await mongoose.disconnect();
    }
  });
  await mongoose.connect(mongoUri!, { dbName, serverSelectionTimeoutMS: 5000 });
  await Promise.all([User, Project, Chapter, Scene, BoardNode, Note, BoardConnection].map(model => model.init()));
  const server = createApp({ origin, jwtSecret, secureCookies: false }).listen(0, '127.0.0.1');
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}/api`;

  function request(path: string, method = 'GET', cookie?: string, body?: unknown, requestOrigin = origin) {
    return fetch(base + path, {
      method,
      headers: {
        Origin: requestOrigin,
        ...(cookie ? { Cookie: cookie } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  function session(response: Response) {
    const value = response.headers.get('set-cookie');
    assert.ok(value);
    assert.ok(/; HttpOnly\b/.test(value), 'Expected an HttpOnly session');
    assert.ok(/; SameSite=Lax\b/.test(value), 'Expected SameSite=Lax');
    assert.ok(!/; Secure\b/.test(value), 'Expected a development HTTP session');
    return value.split(';', 1)[0];
  }

  const alice = { email: 'alice@example.test', displayName: 'Alice', password: 'correct horse battery staple' };
  const bob = { ...alice, email: 'bob@example.test', displayName: 'Bob' };
  assert.equal((await request('/projects')).status, 401);
  assert.equal((await request('/auth/register', 'POST', undefined, alice, 'https://foreign.example')).status, 403);
  assert.equal((await request('/auth/register', 'POST', undefined, { ...alice, password: 'short' })).status, 400);

  const registration = await request('/auth/register', 'POST', undefined, alice);
  assert.equal(registration.status, 201);
  session(registration);
  const { user } = await registration.json();
  assert.deepEqual(user, { id: user.id, email: alice.email, displayName: alice.displayName });
  const stored = await User.findById(user.id).select('+passwordHash').orFail();
  assert.ok(stored.passwordHash);
  assert.notEqual(stored.passwordHash, alice.password);
  assert.equal((await request('/auth/register', 'POST', undefined, { ...alice, email: alice.email.toUpperCase() })).status, 409);
  assert.equal((await request('/auth/login', 'POST', undefined, { ...alice, password: 'wrong password' })).status, 401);

  const login = await request('/auth/login', 'POST', undefined, { email: alice.email, password: alice.password });
  assert.equal(login.status, 200);
  const a = session(login);
  assert.equal((await (await request('/auth/me', 'GET', a)).json()).user.id, user.id);

  const second = await request('/auth/register', 'POST', undefined, bob);
  assert.equal(second.status, 201);
  const b = session(second);
  const bobId = (await second.json()).user.id;

  assert.equal((await request('/projects', 'POST', a, { title: ' ' })).status, 400);
  const creation = await request('/projects', 'POST', a, {
    title: 'The Lighthouse', description: 'First draft', ownerId: bobId,
  });
  assert.equal(creation.status, 201);
  const { project } = await creation.json();
  const path = '/projects/' + project.id;
  assert.equal((await request(path, 'PATCH', a, { description: 'Second draft', ownerId: bobId })).status, 200);
  assert.equal((await (await request(path, 'GET', a)).json()).project.description, 'Second draft');
  assert.deepEqual((await (await request('/projects', 'GET', a)).json()).projects.map((item: { id: string }) => item.id), [project.id]);
  assert.deepEqual((await (await request('/projects', 'GET', b)).json()).projects, []);
  assert.equal((await request(path, 'GET', b)).status, 404);
  assert.equal((await request(path, 'PATCH', b, { title: 'Changed' })).status, 404);
  assert.equal((await request(path, 'DELETE', b)).status, 404);
  assert.equal((await request(path, 'DELETE', a, undefined, 'https://foreign.example')).status, 403);
  assert.equal((await request('/projects/invalid-id', 'GET', a)).status, 404);

  await t.test('PUT validates complete project metadata and preserves ownership and board state', async () => {
    const original = await Project.findById(project.id).lean().orFail();
    assert.equal((await request(path, 'PUT', undefined, { title: 'No session' })).status, 401);
    assert.equal((await request(path, 'PUT', a, { title: 'Foreign origin' }, 'https://foreign.example')).status, 403);
    assert.equal((await request(path, 'PUT', b, { title: 'Intrusion' })).status, 404);
    assert.equal((await request(path, 'PUT', b, {})).status, 404);
    for (const body of [null, [], {}, { description: 'Missing title' }, { title: ' ' },
      { title: 7 }, { title: 'x'.repeat(121) }, { title: 'Valid', description: 3 },
      { title: 'Valid', description: 'x'.repeat(2001) }]) {
      assert.equal((await request(path, 'PUT', a, body)).status, 400);
    }
    const replacement = await request(path, 'PUT', a, {
      title: '  Replaced title  ', ownerId: bobId, boardViewport: { x: 999, y: 888, zoom: 9 }, orderRevision: 999,
    });
    assert.equal(replacement.status, 200);
    assert.deepEqual((await replacement.json()).project, { id: project.id, title: 'Replaced title', description: '' });
    const replaced = await Project.findById(project.id).lean().orFail();
    assert.equal(String(replaced.ownerId), user.id);
    assert.deepEqual(replaced.boardViewport, original.boardViewport);
    assert.equal(replaced.orderRevision, original.orderRevision);
    assert.equal((await request(path, 'PUT', a, { title: project.title, description: 'Second draft' })).status, 200);
    assert.equal((await request(path, 'PATCH', a, { description: 'Second draft' })).status, 200);
  });

  const logout = await request('/auth/logout', 'POST', a);
  assert.equal(logout.status, 204);
  const cleared = logout.headers.get('set-cookie');
  assert.match(cleared ?? '', /^lighttale_session=;/);
  assert.match(cleared ?? '', /Expires=Thu, 01 Jan 1970/);
  assert.equal((await request('/auth/me')).status, 401);
  assert.equal((await request('/auth/me', 'GET', 'lighttale_session=invalid')).status, 401);
  const expired = jwt.sign({ sub: user.id }, jwtSecret, { issuer: 'lighttale-forge', expiresIn: -1 });
  assert.equal((await request('/auth/me', 'GET', 'lighttale_session=' + expired)).status, 401);
  const newLogin = await request('/auth/login', 'POST', undefined, alice);
  assert.equal(newLogin.status, 200);
  const newSession = session(newLogin);
  const reopened = await request(path, 'GET', newSession);
  assert.equal(reopened.status, 200);
  assert.deepEqual((await reopened.json()).project, { ...project, description: 'Second draft' });
  await t.test('manuscript persists, rejects inaccessible and stale IDs, and cascades deletion', async (t) => {
    const saved = (route: string, method = 'GET', body?: unknown, cookie = newSession) =>
      request(path + route, method, cookie, body);
    assert.deepEqual(await (await saved('/workspace')).json(), { title: 'The Lighthouse', orderRevision: 0, chapters: [], notes: [], connections: [], boardViewport: { x: 0, y: 0, zoom: 1 } });
    assert.equal((await saved('/workspace', 'GET', undefined, b)).status, 404);
    async function chapter(title: string, projectPath = path): Promise<SavedChapter> {
      const response = await request(projectPath + '/chapters', 'POST', newSession, { title });
      assert.equal(response.status, 201);
      return response.json();
    }
    async function scene(chapterId: string, projectPath = path): Promise<SavedScene> {
      const response = await request(projectPath + '/chapters/' + chapterId + '/scenes', 'POST', newSession, {
        position: { x: 12, y: -34 },
      });
      assert.equal(response.status, 201);
      return response.json();
    }

    const first = await chapter('First');
    const second = await chapter('Second');
    const one = await scene(first.id);
    const two = await scene(first.id);
    const otherProject = await request('/projects', 'POST', newSession, { title: 'Other project' });
    assert.equal(otherProject.status, 201);
    const otherPath = '/projects/' + (await otherProject.json()).project.id;
    const otherChapter = await chapter('Other chapter', otherPath);
    const otherScene = await scene(otherChapter.id, otherPath);

    const chapterPath = '/chapters/' + first.id;
    const scenePath = '/scenes/' + one.id;
    const nodePath = scenePath + '/board-nodes/' + one.boardNode.id;
    assert.equal((await saved('/chapters', 'POST', { title: 'Intrusion' }, b)).status, 404);
    assert.equal((await saved(chapterPath, 'PATCH', { title: 'Intrusion' }, b)).status, 404);
    assert.equal((await saved(scenePath, 'PATCH', { revision: 0, text: 'Intrusion' }, b)).status, 404);
    assert.equal((await saved(scenePath, 'DELETE', undefined, b)).status, 404);
    assert.equal((await saved(nodePath, 'PATCH', { x: 0, y: 0 }, b)).status, 404);
    assert.equal((await saved('/chapters/' + otherChapter.id + '/scenes', 'POST', { position: { x: 0, y: 0 } })).status, 404);
    assert.equal((await saved('/scenes/' + otherScene.id, 'DELETE')).status, 404);
    assert.equal((await saved(scenePath + '/board-nodes/' + otherScene.boardNode.id, 'PATCH', { x: 0, y: 0 })).status, 404);
    assert.equal((await saved(chapterPath, 'DELETE')).status, 409);
    assert.equal((await saved(chapterPath, 'PATCH', { title: 'Act one' })).status, 200);
    assert.equal((await saved(nodePath, 'PATCH', { x: '12', y: 0 })).status, 400);
    assert.equal((await saved(scenePath, 'PATCH', { revision: 0, status: 'Unknown' })).status, 400);
    assert.equal((await saved(scenePath, 'PATCH', { revision: -1, text: '' })).status, 400);
    const text = 'A scene on the board.\n'.repeat(1000);
    const update = await saved(scenePath, 'PATCH', { revision: 0, title: 'Opening', text, status: 'Draft' });
    assert.equal(update.status, 200);
    assert.deepEqual(await update.json(), { revision: 1 });
    const stale = await saved(scenePath, 'PATCH', { revision: 0, text: 'Stale text' });
    assert.equal(stale.status, 409);
    assert.equal((await stale.json()).revision, 1);
    assert.equal((await saved(nodePath, 'PATCH', { x: 777, y: -222 })).status, 204);

    const fresh = await request('/auth/login', 'POST', undefined, alice);
    const reopened = await saved('/workspace', 'GET', undefined, session(fresh));
    assert.equal(reopened.status, 200);
    const workspace: WorkspaceData = await reopened.json();
    assert.deepEqual(workspace.chapters.map(ch => ch.title), ['Act one', 'Second']);
    assert.deepEqual(workspace.chapters[0].scenes.map(scene => scene.id), [one.id, two.id]);
    assert.deepEqual(workspace.chapters[0].scenes[0], {
      ...one, title: 'Opening', text, status: 'Draft', revision: 1,
      boardNode: { id: one.boardNode.id, position: { x: 777, y: -222 } },
    });

    await t.test('manuscript organization persists and serializes structural changes', async () => {
      const load = async (): Promise<WorkspaceData> => (await saved('/workspace')).json();
      const reorder = (route: string, ids: string[], orderRevision: number, cookie = newSession) =>
        saved(route, 'PATCH', { ids, orderRevision }, cookie);
      // Existing projects without metadata start at revision zero.
      await Project.collection.updateOne({ _id: new mongoose.Types.ObjectId(project.id) }, { $unset: { orderRevision: 1 } });
      assert.equal((await load()).orderRevision, 0);
      for (const ids of [[first.id], [first.id, first.id], [first.id, otherChapter.id], ['bad', second.id]]) {
        assert.equal((await reorder('/chapter-order', ids, 0)).status, 400);
      }
      assert.equal((await reorder('/chapter-order', [second.id, first.id], 0, b)).status, 404);
      assert.equal((await reorder('/chapter-order', [second.id, first.id], 0)).status, 204);
      const stale = await reorder('/chapter-order', [first.id, second.id], 0);
      assert.equal(stale.status, 409);
      assert.equal((await stale.json()).code, 'ORDER_CONFLICT');
      assert.deepEqual((await load()).chapters.map(ch => ch.id), [second.id, first.id]);

      const sceneOrder = chapterPath + '/scene-order';
      assert.equal((await reorder('/chapters/' + otherChapter.id + '/scene-order', [otherScene.id], 1)).status, 404);
      for (const ids of [[one.id], [one.id, one.id], [one.id, otherScene.id]]) {
        assert.equal((await reorder(sceneOrder, ids, 1)).status, 400);
      }
      assert.equal((await reorder(sceneOrder, [two.id, one.id], 1)).status, 204);
      assert.deepEqual((await load()).chapters[1].scenes.map(scene => scene.id), [two.id, one.id]);
      const destinationScene = await scene(second.id);
      const move = (chapterId: string, orderRevision: number, cookie = newSession, route = scenePath) =>
        saved(route + '/chapter', 'PATCH', { chapterId, orderRevision }, cookie);
      assert.equal((await move(second.id, 2)).status, 409);
      assert.equal((await move(otherChapter.id, 3)).status, 404);
      assert.equal((await move(second.id, 3, b)).status, 404);
      assert.equal((await move(second.id, 3, newSession, '/scenes/' + otherScene.id)).status, 404);
      const edge = await saved('/connections', 'POST', {
        sourceNodeId: one.boardNode.id, targetNodeId: two.boardNode.id,
      });
      assert.equal(edge.status, 201);
      const connection = await edge.json();
      assert.equal((await move(second.id, 3)).status, 204);
      const moved = await load();
      assert.deepEqual(moved.chapters.map(ch => ch.scenes.map(scene => scene.id)), [[destinationScene.id, one.id], [two.id]]);
      assert.deepEqual(moved.chapters[0].scenes[1], { ...workspace.chapters[0].scenes[0], order: 1 });
      assert.deepEqual(moved.connections, [connection]);

      // A concurrent create and reorder based on the same revision cannot both win.
      const race = await Promise.all([
        reorder('/chapter-order', [first.id, second.id], 4),
        saved('/chapters', 'POST', { title: 'Racing chapter', orderRevision: 4 }),
      ]);
      assert.equal(race.filter(result => result.status === 409).length, 1);
      assert.equal((await load()).orderRevision, 5);
      if (race[1].status === 201) {
        const extra = await race[1].json();
        assert.equal((await saved('/chapters/' + extra.id, 'DELETE', { orderRevision: 5 })).status, 204);
        assert.equal((await reorder('/chapter-order', [first.id, second.id], 5)).status, 409);
      } else assert.equal(race[0].status, 204);
      // Restore the fixture for the original Stage 3B checks.
      assert.equal((await move(first.id, (await load()).orderRevision)).status, 204);
      const beforeDelete = (await load()).orderRevision;
      // Legacy callers still advance the revision even if they don't send a precondition.
      assert.equal((await saved('/scenes/' + destinationScene.id, 'DELETE')).status, 204);
      assert.equal((await reorder(sceneOrder, [one.id, two.id], beforeDelete)).status, 409);
      assert.equal((await reorder(sceneOrder, [one.id, two.id], beforeDelete + 1)).status, 204);
      assert.equal((await reorder('/chapter-order', [first.id, second.id], (await load()).orderRevision)).status, 204);
      assert.equal((await saved('/connections/' + connection.id, 'DELETE')).status, 204);
    });

    await t.test('notes, directed connections and viewport persist with ownership and revision guards', async () => {
      const makeNote = async () => {
        const response = await saved('/notes', 'POST', { position: { x: 4, y: 5 } });
        assert.equal(response.status, 201);
        return response.json();
      };
      const note = await makeNote();
      const note2 = await makeNote();
      const notePath = '/notes/' + note.id;
      assert.equal((await saved('/notes', 'POST', { position: { x: 1, y: 2 } }, b)).status, 404);
      assert.equal((await saved(notePath, 'PATCH', { revision: 0, text: 'Intrusion' }, b)).status, 404);
      assert.equal((await saved(notePath, 'DELETE', undefined, b)).status, 404);
      assert.equal((await saved(notePath, 'PATCH', { revision: 0, title: 'Idea', text })).status, 200);
      const staleNote = await saved(notePath, 'PATCH', { revision: 0, text: 'Stale' });
      assert.equal(staleNote.status, 409);
      assert.equal((await staleNote.json()).revision, 1);
      const move = notePath + '/board-nodes/' + note.boardNode.id;
      assert.equal((await saved(move, 'PATCH', { x: -90, y: 111 })).status, 204);
      assert.equal((await saved(move, 'PATCH', { x: 0, y: 0 }, b)).status, 404);
      assert.equal((await saved(notePath + '/board-nodes/' + otherScene.boardNode.id, 'PATCH', { x: 0, y: 0 })).status, 404);
      assert.equal((await saved('/notes/' + otherScene.id, 'DELETE')).status, 404);
      const foreignResponse = await request(otherPath + '/notes', 'POST', newSession, { position: { x: 0, y: 0 } });
      assert.equal(foreignResponse.status, 201);
      const foreignNote = await foreignResponse.json();
      assert.equal((await saved('/notes/' + foreignNote.id, 'PATCH', { revision: 0, text: 'Wrong project' })).status, 404);
      assert.equal((await saved('/notes/' + foreignNote.id, 'DELETE')).status, 404);
      const connect = (sourceNodeId: string, targetNodeId: string, cookie = newSession) =>
        saved('/connections', 'POST', { sourceNodeId, targetNodeId }, cookie);
      assert.equal((await connect(one.boardNode.id, otherScene.boardNode.id)).status, 404);
      assert.equal((await connect(note.boardNode.id, foreignNote.boardNode.id)).status, 404);
      assert.equal((await connect(one.id, note.id)).status, 404);
      assert.equal((await connect(one.boardNode.id, note.boardNode.id, b)).status, 404);
      assert.equal((await connect(one.boardNode.id, one.boardNode.id)).status, 400);
      const pairs = [[one.boardNode.id, note.boardNode.id], [note.boardNode.id, two.boardNode.id],
        [note.boardNode.id, note2.boardNode.id], [one.boardNode.id, two.boardNode.id]];
      const links: SavedConnection[] = [];
      for (const [source, target] of pairs) {
        const response = await connect(source, target);
        assert.equal(response.status, 201);
        const link = await response.json();
        assert.equal(link.sourceNodeId, source);
        assert.equal(link.targetNodeId, target);
        links.push(link);
      }
      const linkPath = '/connections/' + links[0].id;
      assert.equal((await saved(linkPath, 'PATCH', { revision: 0, label: 'references' }, b)).status, 404);
      assert.equal((await saved(linkPath, 'DELETE', undefined, b)).status, 404);
      assert.equal((await saved(linkPath, 'PATCH', { revision: 0, label: 'references' })).status, 200);
      const staleLink = await saved(linkPath, 'PATCH', { revision: 0, label: 'stale' });
      assert.equal(staleLink.status, 409);
      assert.equal((await staleLink.json()).revision, 1);
      for (const invalid of [{ x: 0, y: 0, zoom: 0 }, { x: '0', y: 0, zoom: 1 }, { x: 0, y: 0, zoom: -1 }]) {
        assert.equal((await saved('/viewport', 'PATCH', invalid)).status, 400);
      }
      const viewport = { x: -123, y: 456, zoom: 0.75 };
      assert.equal((await saved('/viewport', 'PATCH', viewport, b)).status, 404);
      assert.equal((await saved('/viewport', 'PATCH', viewport)).status, 204);
      const loaded: WorkspaceData = await (await saved('/workspace')).json();
      assert.deepEqual(loaded.boardViewport, viewport);
      assert.equal(loaded.connections.length, 4);
      assert.equal((await Project.findById(project.id).orFail()).description, 'Second draft');
      assert.deepEqual(loaded.notes.find(n => n.id === note.id), {
        ...note, title: 'Idea', text, revision: 1, boardNode: { id: note.boardNode.id, position: { x: -90, y: 111 } },
      });
      assert.equal(loaded.connections.find(c => c.id === links[0].id)?.label, 'references');
      assert.deepEqual(loaded.chapters.flatMap(ch => ch.scenes.map(s => s.id)), [one.id, two.id]);
      // Creation and card deletion lock the same project; either ordering must leave no dangling edge.
      const raced = await Promise.all([connect(note.boardNode.id, two.boardNode.id), saved(notePath, 'DELETE')]);
      assert.ok([201, 404].includes(raced[0].status));
      assert.equal(raced[1].status, 204);
      assert.equal(await Note.exists({ _id: note.id }), null);
      assert.equal(await BoardNode.exists({ _id: note.boardNode.id }), null);
      assert.equal(await BoardConnection.countDocuments({ $or: [{ sourceNodeId: note.boardNode.id }, { targetNodeId: note.boardNode.id }] }), 0);
      assert.equal((await saved('/connections/' + links[3].id, 'PATCH', { revision: 0, label: 'scene edge' })).status, 200);
      const independent = await connect(two.boardNode.id, note2.boardNode.id);
      assert.equal(independent.status, 201);
      const independentId = (await independent.json()).id;
      assert.equal((await saved('/connections/' + independentId, 'DELETE')).status, 204);
      assert.equal(await BoardConnection.exists({ _id: independentId }), null);
      assert.ok(await Note.exists({ _id: foreignNote.id }));
      // Keep a note and scene edge for the outer cascade assertions.
    });

    assert.equal((await saved(scenePath, 'DELETE')).status, 204);
    assert.equal(await Scene.exists({ _id: one.id }), null);
    assert.equal(await BoardNode.exists({ _id: one.boardNode.id }), null);
    assert.equal(await BoardConnection.countDocuments({ $or: [{ sourceNodeId: one.boardNode.id }, { targetNodeId: one.boardNode.id }] }), 0);
    assert.equal((await saved('/chapters/' + second.id, 'DELETE')).status, 204);
    assert.equal((await saved('', 'DELETE')).status, 204);
    assert.equal(await Chapter.exists({ _id: first.id }), null);
    assert.equal(await Scene.exists({ _id: two.id }), null);
    assert.equal(await BoardNode.exists({ _id: two.boardNode.id }), null);
    assert.equal(await Note.countDocuments({ projectId: project.id }), 0);
    assert.equal(await BoardConnection.countDocuments({ projectId: project.id }), 0);
    assert.equal(await BoardNode.countDocuments({ projectId: project.id }), 0);
    assert.ok(await Scene.exists({ _id: otherScene.id }));
  });
  assert.equal((await request(path, 'DELETE', newSession)).status, 404);
  assert.equal((await request(path, 'GET', newSession)).status, 404);
});
