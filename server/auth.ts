import bcrypt from 'bcrypt';
import { Router, type RequestHandler, type Response } from 'express';
import jwt from 'jsonwebtoken';
import { isObjectIdOrHexString } from 'mongoose';
import { emailPattern, limits, type SessionUser } from '../shared/contracts.ts';
import type { AppConfig } from './config.ts';
import { User } from './models.ts';

const cookieName = 'lighttale_session';
const issuer = 'lighttale-forge';
const sessionSeconds = 60 * 60 * 8;
const passwordCost = 12;

function credentials(body: unknown) {
  if (!body || typeof body !== 'object') return null;
  const { email, password } = body as Record<string, unknown>;
  if (typeof email !== 'string' || typeof password !== 'string') return null;
  const normalized = email.trim().toLowerCase();
  if (normalized.length > limits.email || !emailPattern.test(normalized) ||
      !password.length || Buffer.byteLength(password) > limits.passwordBytes) return null;
  return { email: normalized, password };
}

function publicUser(user: { _id: { toHexString(): string }; email: string; displayName: string }): SessionUser {
  return { id: user._id.toHexString(), email: user.email, displayName: user.displayName };
}

export function authRoutes(config: AppConfig) {
  const router = Router();
  const cookie = { httpOnly: true, secure: config.secureCookies, sameSite: 'lax', path: '/' } as const;
  let fallbackHash: Promise<string> | undefined;

  function setSession(res: Response, user: SessionUser) {
    const token = jwt.sign({}, config.jwtSecret, {
      algorithm: 'HS256', issuer, subject: user.id, expiresIn: sessionSeconds,
    });
    res.cookie(cookieName, token, { ...cookie, maxAge: sessionSeconds * 1000 });
  }

  const requireUser: RequestHandler = (req, res, next) => {
    const prefix = cookieName + '=';
    const token = req.headers.cookie?.split(';').map((pair) => pair.trim())
      .find((pair) => pair.startsWith(prefix))?.slice(prefix.length);
    try {
      if (!token) throw new Error('Missing token');
      const payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'], issuer });
      if (typeof payload === 'string' || !isObjectIdOrHexString(payload.sub) ||
          typeof payload.exp !== 'number') throw new Error('Invalid claims');
      res.locals.userId = payload.sub;
    } catch {
      res.status(401).json({ error: 'Sign in to continue.' });
      return;
    }
    next();
  };

  router.post('/register', async (req, res) => {
    const login = credentials(req.body);
    const displayName = typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : '';
    if (!login || login.password.length < limits.passwordMin || !displayName || displayName.length > limits.displayName) {
      res.status(400).json({ error: 'Enter a valid email, a display name up to 80 characters, and a password of at least 12 characters and at most 72 UTF-8 bytes.' });
      return;
    }
    const passwordHash = await bcrypt.hash(login.password, passwordCost);
    try {
      const user = publicUser(await User.create({ email: login.email, displayName, passwordHash }));
      setSession(res, user);
      res.status(201).json({ user });
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
      res.status(409).json({ error: 'An account already exists for that email.' });
    }
  });

  router.post('/login', async (req, res) => {
    const login = credentials(req.body);
    if (!login) {
      res.status(400).json({ error: 'Enter a valid email and password.' });
      return;
    }
    const user = await User.findOne({ email: login.email }).select('+passwordHash');
    const hash = user?.passwordHash ?? await (fallbackHash ??= bcrypt.hash('unused fallback password', passwordCost));
    if (!(await bcrypt.compare(login.password, hash)) || !user) {
      res.status(401).json({ error: 'Incorrect email or password.' });
      return;
    }
    const result = publicUser(user);
    setSession(res, result);
    res.json({ user: result });
  });

  router.post('/logout', (_req, res) => {
    res.clearCookie(cookieName, cookie).sendStatus(204);
  });

  router.get('/me', requireUser, async (_req, res) => {
    const user = await User.findById(res.locals.userId);
    if (!user) {
      res.status(401).json({ error: 'Sign in to continue.' });
      return;
    }
    res.json({ user: publicUser(user) });
  });

  return { router, requireUser };
}
