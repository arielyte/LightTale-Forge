// Start the API with a disposable MongoDB deployment before running this script.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

assert.ok(process.env.PLAYWRIGHT_MODULE, 'Set PLAYWRIGHT_MODULE to an installed Playwright module');
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
const base = process.env.TEST_BASE_URL ?? 'http://localhost:5179';
assert.ok(['localhost', '127.0.0.1'].includes(new URL(base).hostname));
const launchOptions = {
  executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium',
  headless: true, args: ['--no-sandbox'],
};
const browser = await chromium.launch(launchOptions);
const profile = await mkdtemp(join(tmpdir(), 'lighttale-draft-recovery-'));
const launchProfile = () => chromium.launchPersistentContext(profile, {
  ...launchOptions, viewport: { width: 1440, height: 900 },
});
let context;
const button = (page, name) => page.getByRole('button', { name, exact: true });
const textbox = (page, name) => page.getByRole('textbox', { name, exact: true });
const label = page => page.getByRole('combobox', { name: 'Connection label' });
const status = (page, name) => page.getByRole('status').filter({ hasText: new RegExp('^' + name + '$') });
const records = page => page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('lighttale-forge.draft.'))
  .flatMap(key => { try { return [JSON.parse(localStorage.getItem(key))]; } catch { return []; } }));
const apiRoute = '**/api/projects/**';
const offline = page => page.route(apiRoute, route => route.request().method() === 'PATCH' ? route.abort('failed') : route.continue());
async function register(page) {
  await page.goto(base + '/register');
  const credentials = { email: randomUUID() + '@example.test', password: randomUUID() };
  await textbox(page, 'Display name').fill('Draft recovery test');
  await textbox(page, 'Email').fill(credentials.email);
  await textbox(page, 'Password').fill(credentials.password);
  await button(page, 'Create account').click();
  await page.getByRole('link', { name: 'New project', exact: true }).waitFor();
  return credentials;
}
async function signIn(page, credentials) {
  await page.goto(base + '/login');
  await textbox(page, 'Email').fill(credentials.email);
  await textbox(page, 'Password').fill(credentials.password);
  await button(page, 'Sign in').click();
  await page.getByRole('link', { name: 'New project', exact: true }).waitFor();
}
async function project(page, title) {
  await page.goto(base + '/projects/new');
  await textbox(page, 'Title').fill(title);
  await button(page, 'Create project').click();
  await page.getByRole('link', { name: 'Open workspace', exact: true }).click();
  await status(page, 'Saved').waitFor();
  return page.url();
}
async function review(page) {
  await button(page, 'Review drafts').click();
  return page.getByRole('dialog', { name: 'Unsaved drafts' });
}
async function oneDraft(dialog, title) {
  const offer = dialog.locator('.draft-offer').filter({ hasText: title });
  await offer.waitFor();
  return offer;
}
async function confirm(page, action, accept) {
  const event = page.waitForEvent('dialog');
  const click = action();
  const dialog = await event;
  assert.equal(dialog.type(), 'confirm');
  if (accept) await dialog.accept();
  else await dialog.dismiss();
  await click;
}
try {
  context = await launchProfile();
  context.setDefaultTimeout(12_000);
  let page = await context.newPage();
  const credentials = await register(page);
  const otherProject = await project(page, 'Other project');
  const url = await project(page, 'Draft project');
  await button(page, 'Create chapter').click();
  await textbox(page, 'Chapter title').fill('Opening');
  await button(page, 'Create chapter').click();
  await button(page, 'Select chapter Opening').click();
  await button(page, 'New scene').click();
  await textbox(page, 'Scene title').fill('Draft scene');
  await status(page, 'Saved').waitFor();
  const scene = await page.getByRole('article').filter({ hasText: 'Draft scene' }).boundingBox();
  await page.mouse.move(scene.x + 60, scene.y + 20);
  await page.mouse.down();
  await page.mouse.move(scene.x - 260, scene.y - 80, { steps: 10 });
  await page.mouse.up();
  await status(page, 'Saved').waitFor();
  await button(page, 'New note').click();
  await textbox(page, 'Note title').fill('Draft note');
  await status(page, 'Saved').waitFor();
  await page.getByTitle('Drag to another card to connect').first().click();
  await page.getByTitle('Connect to this card', { exact: true }).last().click();
  await label(page).waitFor();
  await status(page, 'Saved').waitFor();

  await offline(page);
  await label(page).fill('Offline connection label');
  // The record exists before the first debounce fires.
  assert.equal((await records(page))[0].fields.label, 'Offline connection label');
  await page.getByRole('article').filter({ hasText: 'Draft note' }).click();
  await textbox(page, 'YOUR NOTE').fill('Offline note text');
  await page.getByRole('article').filter({ hasText: 'Draft scene' }).click();
  await textbox(page, 'THE SCENE').fill('Offline scene text');
  await status(page, 'Save failed').waitFor();
  await page.getByText('Draft backed up in this browser', { exact: true }).waitFor();
  assert.deepEqual((await records(page)).map(record => record.kind).sort(), ['connection', 'note', 'scene']);
  await confirm(page, () => page.getByRole('link', { name: 'Project details', exact: true }).click(), false);
  assert.equal(page.url(), url);
  assert.equal(await textbox(page, 'THE SCENE').inputValue(), 'Offline scene text');

  // Refresh in the same tab, then restart Chromium with the same browser profile.
  page.once('dialog', dialog => dialog.accept());
  await page.reload();
  await button(page, 'Review drafts').waitFor();
  await page.close({ runBeforeUnload: false });
  await context.close();
  context = await launchProfile();
  context.setDefaultTimeout(12_000);
  page = await context.newPage();
  await page.goto(otherProject);
  if (page.url().endsWith('/login')) {
    await signIn(page, credentials);
    await page.goto(otherProject);
  }
  await status(page, 'Saved').waitFor();
  assert.equal(await button(page, 'Review drafts').count(), 0);
  await page.goto(url);
  let dialog = await review(page);
  assert.equal(await dialog.locator('.draft-offer').count(), 3);
  await button(await oneDraft(dialog, 'Draft scene'), 'Recover').click();
  await button(await oneDraft(dialog, 'Draft note'), 'Recover').click();
  await button(await oneDraft(dialog, 'relates to'), 'Recover').click();
  await button(dialog, 'Close drafts').click();
  assert.equal(await label(page).inputValue(), 'Offline connection label');
  assert.equal((await records(page)).length, 3);
  await status(page, 'Unsaved').waitFor();
  await button(page, 'Retry saves').click();
  await status(page, 'Saved').waitFor();
  assert.equal((await records(page)).length, 0);
  await page.reload();
  await page.getByRole('article').filter({ hasText: 'Offline scene text' }).waitFor();
  await page.getByRole('article').filter({ hasText: 'Offline note text' }).waitFor();
  await page.getByText('Offline connection label', { exact: true }).waitFor();
  assert.equal(await button(page, 'Review drafts').count(), 0);
  console.log('PASS failed scene, note and label saves recover across refresh and Chromium restart, with acknowledgement cleanup');

  await page.getByRole('article').filter({ hasText: 'Draft note' }).click();
  await offline(page);
  await textbox(page, 'YOUR NOTE').fill('Stale recovered text');
  await status(page, 'Save failed').waitFor();
  await page.close({ runBeforeUnload: false });

  // A separate browser context edits the server without touching the first context's recovery storage.
  const separate = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const writer = await separate.newPage();
  await signIn(writer, credentials);
  await writer.goto(url);
  await writer.getByRole('article').filter({ hasText: 'Draft note' }).click();
  await textbox(writer, 'YOUR NOTE').fill('Newer server text');
  await status(writer, 'Saved').waitFor();

  page = await context.newPage();
  await page.goto(url);
  dialog = await review(page);
  await dialog.getByText(/server has a different revision/).waitFor();
  await button(dialog, 'Recover').click();
  await button(dialog, 'Close drafts').click();
  assert.equal(await textbox(page, 'YOUR NOTE').inputValue(), 'Stale recovered text');
  await confirm(page, () => button(page, 'Retry saves').click(), false);
  assert.equal((await records(page)).length, 1);
  await confirm(page, () => button(page, 'Retry saves').click(), true);
  await status(page, 'Saved').waitFor();
  assert.equal((await records(page)).length, 0);
  await page.reload();
  await page.getByRole('article').filter({ hasText: 'Stale recovered text' }).click();

  // Explicit delete cancellation leaves the pending backup. Confirmed delete clears it.
  await offline(page);
  await textbox(page, 'YOUR NOTE').fill('Discard on deletion');
  await status(page, 'Save failed').waitFor();
  await confirm(page, () => button(page, 'Delete note').click(), false);
  assert.equal((await records(page)).length, 1);
  await confirm(page, () => button(page, 'Delete note').click(), true);
  await status(page, 'Saved').waitFor();
  assert.equal((await records(page)).length, 0);
  await page.unroute(apiRoute);
  console.log('PASS stale recovery requires overwrite confirmation, and cancelled deletion preserves drafts');

  // A storage failure is independent of server status. A malformed draft never becomes a recovery offer.
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key.startsWith('lighttale-forge.draft.')) throw new DOMException('Test quota', 'QuotaExceededError');
      return write.call(this, key, value);
    };
  });
  await page.getByRole('article').filter({ hasText: 'Draft scene' }).click();
  await offline(page);
  await textbox(page, 'THE SCENE').fill('Unbacked draft');
  await page.getByText(/Browser draft storage failed/).waitFor();
  await status(page, 'Save failed').waitFor();
  assert.equal((await records(page)).length, 0);
  await page.close({ runBeforeUnload: false });
  page = await context.newPage();
  await page.goto(url);
  await page.getByRole('article').filter({ hasText: 'Offline scene text' }).click();
  await offline(page);
  await textbox(page, 'THE SCENE').fill('Keep isolated');
  await status(page, 'Save failed').waitFor();
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find(key => key.startsWith('lighttale-forge.draft.'));
    localStorage.setItem(key + '.invalid', '{bad JSON');
  });
  await confirm(page, () => page.getByRole('link', { name: 'Project details', exact: true }).click(), true);
  await button(page, 'Sign out').click();
  await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
  await register(page);
  const differentAccountProject = await project(page, 'Different account project');
  assert.equal(await button(page, 'Review drafts').count(), 0);
  await page.goto(url);
  await page.getByRole('heading', { name: 'Project not found' }).waitFor();
  assert.equal(await page.getByText('Keep isolated', { exact: true }).count(), 0);
  await page.goto(differentAccountProject.replace(/\/workspace$/, ''));
  await button(page, 'Sign out').click();
  await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
  await signIn(page, credentials);
  await page.goto(url);
  dialog = await review(page);
  assert.equal(await dialog.locator('.draft-offer').count(), 1);
  await button(dialog, 'Discard').click();
  await button(dialog, 'Close drafts').click();
  await page.reload();
  await status(page, 'Saved').waitFor();
  assert.equal(await button(page, 'Review drafts').count(), 0);
  assert.equal((await records(page)).length, 0);
  console.log('PASS storage failure feedback, malformed records, explicit discard, and account/project isolation');

  await page.unroute(apiRoute);
  await button(page, 'New note').click();
  await textbox(page, 'Note title').fill('Removed elsewhere');
  await status(page, 'Saved').waitFor();
  await offline(page);
  await textbox(page, 'YOUR NOTE').fill('Unsaved text for removed note');
  await status(page, 'Save failed').waitFor();
  await page.close({ runBeforeUnload: false });
  await writer.goto(url);
  await writer.getByRole('article').filter({ hasText: 'Removed elsewhere' }).click();
  await confirm(writer, () => button(writer, 'Delete note').click(), true);
  await writer.getByRole('article').filter({ hasText: 'Removed elsewhere' }).waitFor({ state: 'detached' });
  page = await context.newPage();
  await page.goto(url);
  dialog = await review(page);
  await dialog.getByRole('heading', { name: 'Unavailable note' }).waitFor();
  assert.ok(await button(dialog, 'Recover').isDisabled());
  assert.equal(await dialog.getByText('Unsaved text for removed note', { exact: true }).count(), 0);
  await button(dialog, 'Discard').click();
  assert.equal((await records(page)).length, 0);
  console.log('PASS draft for an item deleted in another browser cannot recreate the item');

} finally {
  await context?.close();
  await browser.close();
  await rm(profile, { recursive: true, force: true });
}
