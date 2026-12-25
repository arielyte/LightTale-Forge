// Run against the built app with a disposable replica set.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const base = new URL(process.env.TEST_BASE_URL);
assert.ok(['localhost', '127.0.0.1'].includes(base.hostname));
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium', args: ['--no-sandbox'] });
const context = await browser.newContext({ baseURL: base.href, viewport: { width: 1440, height: 900 } });
context.setDefaultTimeout(8000);
const page = await context.newPage();
const button = (name, root = page) => root.getByRole('button', { name, exact: true });
const field = name => page.getByRole('textbox', { name, exact: true });
const dialog = page.locator('dialog.scene-editor');
const title = dialog.locator('input');
const body = dialog.locator('textarea');
const status = dialog.locator('select');
const inline = page.locator('#card-text');
const range = el => [el.selectionStart, el.selectionEnd, el.selectionDirection, el.scrollTop];
const saved = (root = page) => root.getByRole('status').filter({ hasText: /^Saved$/ }).waitFor();
const open = async () => {
  await button('Open editor').click();
  await dialog.waitFor();
  assert.ok(await body.evaluate(el => el === document.activeElement));
};
const close = async () => {
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  assert.ok(await button('Open editor').evaluate(el => el === document.activeElement));
};
const prose = `By the time Mara reached the last bend in the river, the lights of the town were gone. All she could see was the pale seam of the road and, beyond it, a line of trees that should have been under water.

She unfolded the chart on the warm stone of the bridge. In her father’s neat hand, in the space where the river ought to be, someone had written a single word.

“Wait.”

From the far bank came the sound of an oar knocking against the side of a boat. Twice, then once. The same signal they had used as children, when the orchard was still theirs and the river was narrow enough to call across.`;
try {
  await page.goto('/register');
  await field('Display name').fill('Editor test');
  await field('Email').fill(randomUUID() + '@example.test');
  await field('Password').fill(randomUUID());
  await button('Create account').click();
  await page.getByRole('link', { name: 'New project', exact: true }).click();
  await field('Title').fill('The River Atlas');
  await button('Create project').click();
  await page.getByRole('link', { name: 'Open workspace' }).click();
  await button('Create chapter').click();
  await field('Chapter title').fill('Crossings');
  await button('Create chapter').click();
  await button('Select chapter Crossings').click();
  await button('New scene').click();
  await field('Scene title').fill('The Last Crossing');
  await page.locator('#scene-status').selectOption('Draft');
  await inline.fill(prose);
  await inline.evaluate(el => el.setSelectionRange(12, 20, 'backward'));
  await open();
  assert.equal(await title.inputValue(), 'The Last Crossing');
  assert.equal(await status.inputValue(), 'Draft');
  assert.equal(await body.inputValue(), prose);
  assert.deepEqual((await body.evaluate(range)).slice(0, 3), [12, 20, 'backward']);
  await saved(dialog);
  await page.evaluate(() => document.fonts.ready);
  await body.evaluate(el => el.setSelectionRange(0, 0));
  for (const [width, height] of [[1440,900],[768,1024],[390,844],[320,568]]) {
    await page.setViewportSize({ width, height });
    await dialog.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
    for (const control of [title, status, body, button('Close editor'), dialog.locator('footer')]) {
      const box = await control.boundingBox();
      assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height);
    }
    await page.screenshot({ path: 'output/playwright/editor/' + width + '.png' });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await body.focus();
  await page.keyboard.press('Shift+Tab');
  assert.ok(await button('Close editor').evaluate(el => el === document.activeElement));
  await title.fill('The River <Atlas>'.padEnd(120, 'x'));
  await status.selectOption('Revised');
  await body.fill((prose + '\n\n').repeat(80).slice(0, 39999));
  await body.evaluate(el => el.setSelectionRange(20000, 20000));
  await page.keyboard.type('Z');
  const caret = await body.evaluate(range);
  assert.equal(caret[0], 20001);
  assert.ok(caret[3] > 0);
  await saved(dialog);
  assert.deepEqual(await body.evaluate(range), caret);
  await page.keyboard.press('Backspace');
  await page.keyboard.type('Q');
  await page.keyboard.press('Shift+ArrowLeft');
  const selection = await body.evaluate(range);
  await saved(dialog);
  assert.deepEqual(await body.evaluate(range), selection);
  await close();
  assert.deepEqual((await inline.evaluate(range)).slice(0,3), selection.slice(0,3));
  assert.equal((await inline.inputValue()).length, 40000);
  assert.equal(await page.locator('#scene-status').inputValue(), 'Revised');
  assert.equal(await field('Scene title').inputValue(), 'The River <Atlas>'.padEnd(120, 'x'));
  await open();
  assert.deepEqual(await body.evaluate(range), selection);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.screenshot({ path: 'output/playwright/editor/long.png' });
  await page.setViewportSize({ width: 1440, height: 900 });
  const beforeClose = await body.evaluate(range);
  await button('Close editor').click();
  await dialog.waitFor({ state: 'hidden' });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open();
  assert.equal(await dialog.evaluate(el => el.getAnimations().length), 0);
  assert.deepEqual((await body.evaluate(range)).slice(0,3), selection.slice(0,3));
  assert.deepEqual(await body.evaluate(range), beforeClose);
  console.log('PASS layouts, keyboard, shared fields, limits, selection and scroll during autosaves');
  const route = '**/api/projects/*/scenes/*';
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  await page.route(route, async request => { await hold; await request.abort(); });
  await title.fill('River crossing');
  await body.fill('Pending scene');
  await dialog.getByText('Saving', { exact: true }).waitFor();
  await close();
  await open();
  release();
  await dialog.getByText('Save failed').waitFor();
  await page.setViewportSize({ width: 320, height: 480 });
  await page.screenshot({ path: 'output/playwright/editor/failed.png' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await close();
  await open();
  assert.equal(await body.inputValue(), 'Pending scene');
  await page.unroute(route);
  await button('Retry saves', dialog).click();
  await saved(dialog);
  await page.reload();
  const card = p => p.getByRole('article').filter({ hasText: 'River crossing' });
  await card(page).click();
  await open();
  assert.equal(await body.inputValue(), 'Pending scene');
  const peer = await context.newPage();
  await peer.goto(page.url());
  await card(peer).click();
  await peer.locator('#card-text').fill('Other revision');
  await saved(peer);
  await peer.close();
  await body.fill('Local revision');
  await dialog.getByText('Save failed').waitFor();
  for (const accept of [false, true]) {
    const event = page.waitForEvent('dialog');
    const retry = button('Retry saves', dialog).click();
    const prompt = await event;
    assert.equal(prompt.type(), 'confirm');
    if (accept) await prompt.accept();
    else await prompt.dismiss();
    await retry;
    assert.equal(await body.inputValue(), 'Local revision');
  }
  await saved(dialog);
  await page.route(route, request => request.abort());
  await body.fill('Recover this scene');
  await dialog.getByText('Save failed').waitFor();
  await dialog.getByText('Draft backed up in this browser').waitFor();
  await page.unroute(route);
  page.once('dialog', prompt => prompt.accept());
  await page.reload();
  await button('Review drafts').click();
  await button('Recover').click();
  await button('Close drafts').click();
  await open();
  assert.equal(await body.inputValue(), 'Recover this scene');
  await button('Retry saves', dialog).click();
  await saved(dialog);
  await page.reload();
  await card(page).click();
  assert.equal(await inline.inputValue(), 'Recover this scene');
  console.log('PASS pending, failure, conflict confirmation, retry, recovery and persistence');
  await page.goto('/demo');
  await open();
  assert.equal(await dialog.locator('.editor-chart').count(), 0);
  assert.match(await body.evaluate(el => getComputedStyle(el).fontFamily), /Georgia/);
  await body.fill('Local demo');
  await close();
  assert.equal(await inline.inputValue(), 'Local demo');
  console.log('PASS demo');
} finally {
  await browser.close();
}
