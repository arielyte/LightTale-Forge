import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import test from 'node:test';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';

const jwtSecret = randomBytes(32).toString('hex');
const origin = 'http://localhost:5173';
const app = createApp({ jwtSecret, origin, secureCookies: false });

interface Result {
  status: number;
  body?: unknown;
  setCookie?: string;
}

interface RequestOptions {
  method?: string;
  origin?: string;
  token?: string;
  body?: string;
  remoteAddress?: string;
  forwardedFor?: string;
}

// Pass HTTP messages through Express without binding a port.
function send(app: ReturnType<typeof createApp>, url: string, options: RequestOptions = {}) {
  return new Promise<Result>((resolve) => {
    const request = new IncomingMessage(new Socket());
    Object.defineProperty(request.socket, 'remoteAddress', { value: options.remoteAddress ?? '127.0.0.1' });
    request.url = url;
    request.method = options.method ?? 'GET';
    if (options.origin) request.headers.origin = options.origin;
    if (options.token) request.headers.cookie = 'lighttale_session=' + options.token;
    if (options.forwardedFor) request.headers['x-forwarded-for'] = options.forwardedFor;
    if (options.body !== undefined) {
      request.headers['content-type'] = 'application/json';
      request.headers['content-length'] = String(Buffer.byteLength(options.body));
      request.push(options.body);
    }
    request.push(null);
    const response = new ServerResponse(request);
    Object.defineProperty(response, 'end', { value(body?: Buffer | string) {
      const cookies = response.getHeader('set-cookie');
      resolve({
        status: response.statusCode,
        body: body ? JSON.parse(body.toString()) : undefined,
        setCookie: Array.isArray(cookies) ? String(cookies[0]) : typeof cookies === 'string' ? cookies : undefined,
      });
      return response;
    } });
    app(request, response);
  });
}

test('configuration validates startup inputs without including their values in errors', () => {
  const env = { MONGODB_URI: 'mongodb://localhost/lighttale', JWT_SECRET: jwtSecret };
  assert.equal(loadConfig(env).origin, origin);
  assert.equal(loadConfig(env).port, 3000);
  assert.equal(loadConfig(env).host, '127.0.0.1');
  assert.throws(() => loadConfig({ ...env, MONGODB_URI: 'invalid' }), /^Error: Set MONGODB_URI/);
  assert.throws(() => loadConfig({ ...env, MONGODB_URI: 'mongodb://localhost/?replicaSet=rs0' }), /^Error: Set MONGODB_URI/);
  assert.throws(() => loadConfig({ ...env, JWT_SECRET: 'short' }), /^Error: Set JWT_SECRET/);
  assert.throws(() => loadConfig({ ...env, PORT: '1e3' }), /^Error: Set PORT/);
  assert.throws(() => loadConfig({ ...env, HOST: 'invalid' }), /^Error: Set HOST/);
  assert.throws(() => loadConfig({ ...env, TRUST_PROXY: 'true' }), /^Error: Set TRUST_PROXY/);
  assert.throws(() => loadConfig({ ...env, NODE_ENV: 'production', APP_ORIGIN: origin }), /^Error: Set APP_ORIGIN/);
  const production = loadConfig({ ...env, NODE_ENV: 'production', APP_ORIGIN: 'https://example.test', PORT: '4141' });
  assert.equal(production.secureCookies, true);
  assert.equal(production.host, '0.0.0.0');
  assert.equal(production.port, 4141);
});

test('mutations require the configured origin and valid input', async () => {
  const route = '/api/auth/register';
  assert.equal((await send(app, route, { method: 'POST' })).status, 403);
  assert.equal((await send(app, route, { method: 'POST', origin: 'https://foreign.test' })).status, 403);
  assert.equal((await send(app, route, { method: 'POST', origin, body: '{' })).status, 400);
  assert.equal((await send(app, route, { method: 'POST', origin, body: '{}' })).status, 400);
  assert.deepEqual(await send(app, route, { method: 'POST', origin, body: JSON.stringify('x'.repeat(17_000)) }), {
    status: 413, body: { error: 'Request is too large.' }, setCookie: undefined,
  });
  assert.equal((await send(app, '/api/projects', { method: 'POST', origin })).status, 401);
});

test('auth throttling ignores forwarded client addresses unless they come through the configured proxy', async () => {
  const direct = createApp({ jwtSecret, origin, secureCookies: false });
  const proxied = createApp({ jwtSecret, origin, secureCookies: true, trustedProxy: '127.0.0.1' });
  for (const server of [direct, proxied]) {
    for (let attempt = 1; attempt <= 21; attempt++) {
      const path = attempt % 2 ? '/api/auth/login' : '/api/auth/register';
      const response = await send(server, path, {
        method: 'POST', origin, body: '{}', remoteAddress: '::ffff:127.0.0.1',
        forwardedFor: `192.0.2.${attempt}, 198.51.100.1`,
      });
      assert.equal(response.status, attempt === 21 ? 429 : 400);
    }
  }
  assert.equal((await send(proxied, '/api/auth/login', {
    method: 'POST', origin, body: '{}', forwardedFor: '198.51.100.2',
  })).status, 400);
  for (let attempt = 1; attempt <= 21; attempt++) {
    const response = await send(proxied, '/api/auth/login', {
      method: 'POST', origin, body: '{}', remoteAddress: '203.0.113.10',
      forwardedFor: `192.0.2.${attempt}`,
    });
    assert.equal(response.status, attempt === 21 ? 429 : 400);
  }
});

test('liveness stays healthy when database readiness fails', async () => {
  let ready = false;
  const server = createApp({ jwtSecret, origin, secureCookies: false }, undefined, async () => ready);
  assert.equal((await send(server, '/health')).status, 200);
  assert.equal((await send(server, '/ready')).status, 503);
  ready = true;
  assert.equal((await send(server, '/ready')).status, 200);
});

test('missing, invalid, expired and expiry-free tokens cannot authenticate', async () => {
  const subject = '507f1f77bcf86cd799439011';
  const expired = jwt.sign({}, jwtSecret, { subject, issuer: 'lighttale-forge', expiresIn: -1 });
  const missingExpiry = jwt.sign({}, jwtSecret, { subject, issuer: 'lighttale-forge' });
  for (const token of [undefined, 'invalid', expired, missingExpiry]) {
    assert.equal((await send(app, '/api/auth/me', { token })).status, 401);
    assert.equal((await send(app, '/api/projects', { token })).status, 401);
  }
});

test('logout clears the host-only cookie and uses Secure over HTTPS in production', async () => {
  for (const secureCookies of [false, true]) {
    const browserOrigin = secureCookies ? 'https://example.test' : origin;
    const server = createApp({ jwtSecret, origin: browserOrigin, secureCookies });
    const loggedOut = await send(server, '/api/auth/logout', { method: 'POST', origin: browserOrigin });
    assert.equal(loggedOut.status, 204);
    assert.match(loggedOut.setCookie ?? '', /^lighttale_session=;.*Expires=Thu, 01 Jan 1970.*HttpOnly.*SameSite=Lax/);
    assert.doesNotMatch(loggedOut.setCookie ?? '', /Domain=/);
    assert.equal(/; Secure\b/.test(loggedOut.setCookie ?? ''), secureCookies);
    assert.equal((await send(server, '/api/auth/me')).status, 401);
  }
});

test('installed bcrypt hashes and checks passwords', async () => {
  const hash = await bcrypt.hash('verification password', 4);
  assert.equal(await bcrypt.compare('verification password', hash), true);
  assert.equal(await bcrypt.compare('wrong password', hash), false);
});
