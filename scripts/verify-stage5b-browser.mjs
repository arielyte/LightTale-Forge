// Run against the built production app behind a loopback HTTPS proxy and disposable MongoDB.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const base = new URL(process.env.TEST_BASE_URL);
assert.equal(base.protocol, 'https:');
assert.ok(['localhost', '127.0.0.1'].includes(base.hostname));
assert.ok(process.env.PLAYWRIGHT_MODULE, 'Set PLAYWRIGHT_MODULE to an installed Playwright module');
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
const args = ['--no-sandbox'];
if (process.env.TEST_TLS_SPKI) args.push(`--ignore-certificate-errors-spki-list=${process.env.TEST_TLS_SPKI}`);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium', headless: true, args,
});

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  const path = route => new URL(route, base).href;
  const button = name => page.getByRole('button', { name, exact: true });
  const field = name => page.getByRole('textbox', { name, exact: true });
  const email = randomUUID() + '@example.test';
  const password = randomUUID();

  const documentResponse = await page.goto(path('/register'));
  assert.equal(documentResponse.status(), 200);
  assert.ok((await documentResponse.securityDetails())?.protocol.startsWith('TLS'));
  await field('Display name').fill('Production smoke test');
  await field('Email').fill(email);
  await field('Password').fill(password);
  await button('Create account').click();
  await page.getByRole('heading', { name: 'Your projects', exact: true }).waitFor();

  const session = (await context.cookies(base.origin)).find(cookie => cookie.name === 'lighttale_session');
  assert.ok(session, 'A session cookie should be stored');
  assert.equal(session.secure, true);
  assert.equal(session.httpOnly, true);
  assert.equal(session.sameSite, 'Lax');
  assert.equal(session.domain, base.hostname);
  assert.equal(session.path, '/');
  assert.ok(Math.abs(session.expires - Date.now() / 1000 - 8 * 3600) < 30);
  assert.equal(await page.evaluate(() => document.cookie.includes('lighttale_session=')), false);

  const api = (endpoint, options) => page.evaluate(async ({ endpoint, options }) => {
    const response = await fetch(endpoint, options);
    return { status: response.status, body: await response.json() };
  }, { endpoint, options });
  assert.deepEqual(await api('/health'), { status: 200, body: { status: 'ok' } });
  assert.deepEqual(await api('/ready'), { status: 200, body: { status: 'ready' } });
  assert.deepEqual(await api('/api/unknown'), { status: 404, body: { error: 'Endpoint not found.' } });
  assert.deepEqual(await api('/api/projects', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{',
  }), { status: 400, body: { error: 'Invalid JSON request.' } });
  const scriptPath = await page.locator('script[type="module"][src]').getAttribute('src');
  const script = await page.goto(path(scriptPath));
  assert.equal(script.status(), 200);
  assert.match((await script.allHeaders())['content-type'], /javascript/);
  assert.equal((await page.goto(path('/assets/missing-chunk.js'))).status(), 404);

  await page.goto(path('/projects/new'));
  await field('Title').fill('Production manuscript');
  await button('Create project').click();
  await page.getByRole('link', { name: 'Open workspace', exact: true }).click();
  await button('Create chapter').click();
  await field('Chapter title').fill('Production chapter');
  await button('Create chapter').click();
  await button('New scene').click();
  await field('Scene title').fill('Saved through HTTPS');
  await page.getByText('Saved', { exact: true }).waitFor();
  const workspacePath = page.url();
  assert.equal((await page.goto(workspacePath)).status(), 200);
  await page.locator('.outline-scene').filter({ hasText: 'Saved through HTTPS' }).waitFor();

  await page.getByRole('link', { name: 'Project details', exact: true }).click();
  await page.getByRole('link', { name: 'All projects', exact: true }).click();
  await button('Sign out').click();
  await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
  assert.equal((await context.cookies(base.origin)).some(cookie => cookie.name === 'lighttale_session'), false);
  assert.equal((await api('/api/auth/me')).status, 401);
  await page.goto(workspacePath);
  await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
  await field('Email').fill(email);
  await field('Password').fill(password);
  await button('Sign in').click();
  await page.waitForURL(url => url.pathname !== '/login');
  await page.goto(workspacePath);
  await page.locator('.outline-scene').filter({ hasText: 'Saved through HTTPS' }).waitFor();
  await page.goto(path('/demo'));
  await button('Reset demo').waitFor();
  console.log('PASS production TLS, cookies, deep links, static assets, health, API errors, auth, scene persistence, and demo');
} finally {
  await browser.close();
}
