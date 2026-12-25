import { once } from 'node:events';
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { BoardNode, Chapter, Scene, Note, BoardConnection } from './manuscriptModels.ts';
import { Project, User } from './models.ts';

async function databaseReady() {
  const { db, readyState } = mongoose.connection;
  if (readyState !== 1 || !db) return false;
  try {
    await db.collection(Project.collection.name).findOne({}, {
      projection: { _id: 1 }, readPreference: 'primary', maxTimeMS: 1000,
    });
    return true;
  } catch {
    return false;
  }
}

async function start() {
  let config;
  try {
    config = loadConfig(process.env);
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
    return;
  }

  let startupCheck = 'frontend build';
  try {
    const servesBuild = config.secureCookies || import.meta.url.endsWith('/index.js');
    const clientDir = servesBuild ? fileURLToPath(new URL('../../dist/', import.meta.url)) : undefined;
    if (clientDir) await access(join(clientDir, 'index.html'));

    startupCheck = 'MongoDB connection';
    await mongoose.connect(config.mongoUri, {
      serverSelectionTimeoutMS: 5000, waitQueueTimeoutMS: 5000, socketTimeoutMS: 15000,
    });
    startupCheck = 'MongoDB transaction support';
    const hello = await mongoose.connection.db!.admin().command({ hello: 1 });
    if (!hello.isWritablePrimary || (!hello.setName && hello.msg !== 'isdbgrid') ||
        hello.logicalSessionTimeoutMinutes == null) throw new Error();

    startupCheck = 'MongoDB collection initialization';
    await Promise.all([User, Project, Chapter, Scene, BoardNode, Note, BoardConnection].map(model => model.init()));
    if (!await databaseReady()) throw new Error();

    startupCheck = 'HTTP listener';
    const server = createApp(config, clientDir, databaseReady).listen(config.port, config.host);
    await once(server, 'listening');
    console.log(`LightTale Forge listening on ${config.host}:${config.port}`);

    let stopping = false;
    const stop = async () => {
      if (stopping) return;
      stopping = true;
      const deadline = setTimeout(() => {
        console.error('Shutdown timed out.');
        process.exit(1);
      }, 10_000).unref();
      try {
        await new Promise<void>((resolve) => server.close(() => resolve()));
        await mongoose.disconnect();
      } catch {
        console.error('Shutdown failed while closing MongoDB.');
        process.exitCode = 1;
      } finally {
        clearTimeout(deadline);
      }
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  } catch {
    console.error(`Startup failed during ${startupCheck}.`);
    await mongoose.disconnect().catch(() => { console.error('MongoDB cleanup failed.'); });
    process.exitCode = 1;
  }
}

await start();
