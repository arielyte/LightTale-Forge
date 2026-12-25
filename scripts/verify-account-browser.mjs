// Only run with a disposable loopback deployment.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
const base = new URL(process.env.TEST_BASE_URL);
assert.ok(['localhost', '127.0.0.1'].includes(base.hostname));
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await browser.newPage({ baseURL: base.origin, hasTouch: true });
page.setDefaultTimeout(6000);
const output = 'output/playwright/account';
await mkdir(output, { recursive: true });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const button = name => page.getByRole('button', { name, exact: true });
const link = name => page.getByRole('link', { name, exact: true });
const field = name => page.getByLabel(name, { exact: true });
const email = randomUUID() + '@example.test';
const password = randomUUID();
const failure = route => route.fulfill({ status: 503, json: { error: 'Service unavailable. Please try again.' } });
async function fits() {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Horizontal overflow');
}
async function shots(name) {
  for (const [size, width, height] of [['desktop',1440,900],['tablet',768,1024],['mobile',390,844],['narrow',320,680]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(size === 'desktop' ? 1400 : 120);
    await fits();
    await page.screenshot({ path: output + '/' + name + '-' + size + '.png', fullPage: true });
  }
}
try {
  await page.goto('/login');
  await button('Sign in').waitFor();
  await shots('login');
  await link('Create an account').tap();
  await button('Create account').waitFor();
  await shots('register');
  await field('Display name').fill('Casey Lane');
  await field('Email').fill(email);
  await field('Password').fill(password);
  await button('Create account').click();
  await link('New project').click();
  await button('Create project').waitFor();
  await shots('new');
  const title = 'A House of Ferns';
  await field('Title').fill(title);
  await page.getByRole('textbox', { name: 'Description (optional)' }).fill('Two sisters inherit a winter garden sealed since their mother vanished.');
  await field('Title').focus();
  await field('Title').blur();
  assert.equal(await page.locator('form').evaluate(el => el.getAnimations().length), 0);
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  await page.route('**/api/projects', async route => { await pending; await failure(route); });
  await button('Create project').click();
  assert.equal(await field('Title').isEditable(), false);
  assert.equal(await page.getByRole('textbox', { name: 'Description (optional)' }).isEditable(), false);
  release();
  await page.getByRole('alert').waitFor();
  assert.equal(await field('Title').isEditable(), true);
  assert.equal(await field('Title').inputValue(), title);
  await page.unroute('**/api/projects');
  await button('Create project').click();
  await link('Open workspace').waitFor();
  await page.reload();
  await link('Open workspace').waitFor();
  await shots('details');
  await link('Edit project').click();
  await button('Save changes').waitFor();
  await shots('edit');
  await button('Save changes').click();
  await button('Delete project').click();
  await page.getByRole('dialog').waitFor();
  assert.ok(await button('Cancel').evaluate(el => el === document.activeElement));
  await shots('delete');
  await page.keyboard.press('Escape');
  assert.ok(await button('Delete project').evaluate(el => el === document.activeElement));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await link('Edit project').click();
  await field('Title').fill('W'.repeat(120));
  await page.getByRole('textbox', { name: 'Description (optional)' }).fill('A'.repeat(2000));
  await button('Save changes').click();
  await button('Delete project').waitFor();
  await fits();
  await button('Delete project').click();
  assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
  await page.route('**/api/projects/*', failure);
  await button('Confirm deletion').click();
  await page.getByRole('alert').waitFor();
  await page.unroute('**/api/projects/*');
  await button('Confirm deletion').click();
  await link('New project').waitFor();
  await button('Sign out').click();
  await field('Email').fill(email);
  await field('Password').fill(password);
  await page.route('**/api/auth/login', failure);
  await button('Sign in').click();
  await page.getByRole('alert').waitFor();
  await page.unroute('**/api/auth/login');
  await button('Sign in').click();
  await link('New project').waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS account layouts, restoration, focus, long content, reduced motion, creation/deletion/login retry');
} finally {
  await browser.close();
}
