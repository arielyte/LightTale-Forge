import { isIP } from 'node:net';

export interface AppConfig {
  origin: string;
  jwtSecret: string;
  secureCookies: boolean;
  trustedProxy?: string;
}

export function loadConfig(env: NodeJS.ProcessEnv) {
  const mongoUri = env.MONGODB_URI?.trim();
  if (!mongoUri || !/^mongodb(?:\+srv)?:\/\/[^/?#\s]+\/[^/?#\s]+(?:\?[^#\s]*)?$/.test(mongoUri)) {
    throw new Error('Set MONGODB_URI to a MongoDB connection URI with a database name.');
  }
  const jwtSecret = env.JWT_SECRET;
  if (!jwtSecret || Buffer.byteLength(jwtSecret) < 32) {
    throw new Error('Set JWT_SECRET to a random secret of at least 32 bytes.');
  }
  const secureCookies = env.NODE_ENV === 'production';
  const rawOrigin = env.APP_ORIGIN ?? (secureCookies ? '' : 'http://localhost:5173');
  const url = URL.parse(rawOrigin);
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.origin !== rawOrigin ||
      (secureCookies && url.protocol !== 'https:')) {
    throw new Error('Set APP_ORIGIN to the frontend origin without a trailing slash. Production requires HTTPS.');
  }
  const rawPort = env.PORT ?? '3000';
  const port = Number(rawPort);
  if (!/^\d+$/.test(rawPort) || port < 1 || port > 65535) throw new Error('Set PORT to an integer from 1 to 65535.');
  const host = env.HOST ?? (secureCookies ? '0.0.0.0' : '127.0.0.1');
  if (!isIP(host)) throw new Error('Set HOST to an IPv4 or IPv6 listen address.');
  const trustedProxy = env.TRUST_PROXY || undefined;
  if (trustedProxy && !isIP(trustedProxy)) throw new Error('Set TRUST_PROXY to the IP address of the immediate reverse proxy, or leave it empty.');
  return { mongoUri, jwtSecret, origin: url.origin, secureCookies, port, host, trustedProxy };
}
