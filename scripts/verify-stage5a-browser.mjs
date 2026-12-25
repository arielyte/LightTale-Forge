// Run against the local app configured with a disposable MongoDB deployment.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

assert.ok(process.env.PLAYWRIGHT_MODULE, 'Set PLAYWRIGHT_MODULE to an installed Playwright module');
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
const base = process.env.TEST_BASE_URL ?? 'http://localhost:5179';
assert.ok(['localhost', '127.0.0.1'].includes(new URL(base).hostname));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium',
  headless: true, args: ['--no-sandbox'],
});
const button = (page, name) => page.getByRole('button', { name, exact: true });
const field = (page, name) => page.getByRole('textbox', { name, exact: true });
const heading = (page, name) => page.getByRole('heading', { name, exact: true }).waitFor();
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  context.setDefaultTimeout(12_000);
  const page = await context.newPage();
  await page.goto(base + '/projects');
  await heading(page, 'Sign in');
  await field(page, 'Email').fill(randomUUID() + '@example.test');
  await field(page, 'Password').fill(randomUUID());
  await button(page, 'Sign in').click();
  await page.getByRole('alert').filter({ hasText: 'Incorrect email or password.' }).waitFor();
  await page.getByRole('link', { name: 'Create an account', exact: true }).click();
  await heading(page, 'Create an account');
  await field(page, 'Email').fill('invalid');
  assert.equal(await field(page, 'Email').evaluate(element => element.validity.typeMismatch), true);
  const email = randomUUID() + '@example.test';
  const password = randomUUID();
  await field(page, 'Display name').fill('Assignment audit test');
  await field(page, 'Email').fill(email);
  await field(page, 'Password').fill(password);
  await button(page, 'Create account').click();
  await heading(page, 'Your projects');
  await page.getByText('Create your first project to start organizing a story.', { exact: true }).waitFor();

  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/api/projects', async route => { await held; await route.continue(); });
  await page.reload();
  await page.getByRole('status').filter({ hasText: 'Loading projects' }).waitFor();
  release();
  await page.getByText('Create your first project', { exact: false }).waitFor();
  await page.unroute('**/api/projects');
  await page.route('**/api/projects', route => route.abort('failed'));
  await page.reload();
  await page.getByRole('alert').filter({ hasText: 'Could not reach the server' }).waitFor();
  await page.unroute('**/api/projects');
  await page.reload();
  await heading(page, 'Your projects');

  await page.getByRole('link', { name: 'New project', exact: true }).click();
  await heading(page, 'New project');
  await field(page, 'Title').fill(' ');
  await button(page, 'Create project').click();
  await page.getByRole('alert').filter({ hasText: 'Enter a title up to 120 characters' }).waitFor();
  await field(page, 'Title').fill('Audited project');
  await button(page, 'Create project').click();
  await heading(page, 'Audited project');
  await page.getByText('No description yet.', { exact: true }).waitFor();
  await page.getByRole('link', { name: 'Edit project', exact: true }).click();
  await heading(page, 'Edit project');
  await field(page, 'Description (optional)').fill('Metadata changed through PUT');
  const update = page.waitForResponse(response => /\/api\/projects\/[^/]+$/.test(response.url()) && response.request().method() === 'PUT');
  await button(page, 'Save changes').click();
  assert.equal((await update).status(), 200);
  await heading(page, 'Audited project');
  await page.reload();
  await page.getByText('Metadata changed through PUT', { exact: true }).waitFor();

  await page.getByRole('link', { name: 'Open workspace', exact: true }).click();
  await button(page, 'Create chapter').waitFor();
  await page.getByText('Your manuscript is empty.', { exact: true }).waitFor();
  await page.getByRole('link', { name: 'Project details', exact: true }).click();
  await heading(page, 'Audited project');
  await page.getByRole('link', { name: 'All projects', exact: true }).click();
  await heading(page, 'Your projects');
  await page.getByRole('link', { name: 'Audited project', exact: true }).waitFor();
  await button(page, 'Sign out').click();
  await heading(page, 'Sign in');
  await field(page, 'Email').fill(email);
  await field(page, 'Password').fill(password);
  await button(page, 'Sign in').click();
  await heading(page, 'Your projects');
  await page.getByRole('link', { name: 'Board demo', exact: true }).click();
  await button(page, 'Reset demo').waitFor();
  await page.goto(base + '/unknown-audit-route');
  await heading(page, 'Page not found');
  console.log('PASS login, registration, list, details, creation, PUT editing, workspace, demo, fallback, client errors, loading/error/empty states');
} finally {
  await browser.close();
}
