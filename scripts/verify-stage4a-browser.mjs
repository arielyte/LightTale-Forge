// Run against the local app configured with a disposable MongoDB deployment.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

assert.ok(process.env.PLAYWRIGHT_MODULE, 'Set PLAYWRIGHT_MODULE to an installed Playwright module path');
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
const base = process.env.TEST_BASE_URL ?? 'http://localhost:5178';
assert.ok(['localhost', '127.0.0.1'].includes(new URL(base).hostname));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium',
  headless: true,
  args: ['--no-sandbox'],
});

try {
  const context = await browser.newContext();
  context.setDefaultTimeout(12_000);
  const page = await context.newPage();
  const saved = tab => tab.getByRole('status').filter({ hasText: /^Saved$/ }).waitFor();
  const workspace = tab => tab.evaluate(async () => {
    const response = await fetch('/api' + location.pathname);
    if (!response.ok) throw new Error('Could not read the saved board');
    return response.json();
  });
  const positions = data => Object.fromEntries(data.chapters.flatMap(chapter =>
    chapter.scenes.map(scene => [scene.id, scene.boardNode.position])));
  const chapters = tab => tab.locator('.chapter-name');
  const scene = (tab, title) => tab.locator('.outline-scene').filter({ hasText: title });
  const sceneText = tab => tab.getByRole('textbox', { name: 'THE SCENE', exact: true });
  const button = (tab, name) => tab.getByRole('button', { name, exact: true });

  await page.goto(base + '/register');
  await page.getByRole('textbox', { name: 'Display name' }).fill('Manuscript organization test');
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(randomUUID() + '@example.test');
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(randomUUID());
  await button(page, 'Create account').click();
  await page.getByRole('link', { name: 'New project', exact: true }).click();
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Manuscript organization test');
  await button(page, 'Create project').click();
  await page.getByRole('link', { name: 'Open workspace', exact: true }).click();

  for (const title of ['Opening', 'Ending']) {
    await button(page, 'Create chapter').click();
    await page.getByRole('textbox', { name: 'Chapter title' }).fill(title);
    await button(page, 'Create chapter').click();
    await page.getByText(title, { exact: true }).waitFor();
  }
  assert.ok(await button(page, 'Move chapter Opening up').isDisabled());
  assert.ok(await button(page, 'Move chapter Ending down').isDisabled());
  await button(page, 'Move chapter Opening down').click();
  await saved(page);
  assert.deepEqual(await chapters(page).allTextContents(), ['Ending', 'Opening']);

  await button(page, 'Select chapter Opening').click();
  for (const title of ['First scene', 'Second scene']) {
    await button(page, 'New scene').click();
    await scene(page, 'Untitled scene').waitFor();
    await page.getByRole('textbox', { name: 'Scene title', exact: true }).fill(title);
    await saved(page);
  }
  const initialPositions = positions(await workspace(page));
  assert.ok(await button(page, 'Move scene First scene up').isDisabled());
  assert.ok(await button(page, 'Move scene Second scene down').isDisabled());
  await button(page, 'Move scene Second scene up').click();
  await saved(page);
  assert.deepEqual(await page.locator('.outline-scene > span:nth-child(2)').allTextContents(),
    ['Second scene0 words', 'First scene0 words']);

  // Hold the scene text PATCH before it reaches the API, then move the scene independently.
  let intercepted;
  const textRequested = new Promise(resolve => { intercepted = resolve; });
  let release;
  const held = new Promise(resolve => { release = resolve; });
  const scenePatch = /\/api\/projects\/[^/]+\/scenes\/[^/]+$/;
  await page.route(scenePatch, async route => {
    intercepted();
    await held;
    await route.continue();
  });
  await scene(page, 'Second scene').click();
  const draft = 'This draft must survive a move.';
  const requestStarted = page.waitForRequest(request => scenePatch.test(request.url()));
  await sceneText(page).fill(draft);
  await requestStarted;
  await textRequested;
  await page.getByLabel('Destination chapter').selectOption({ label: 'Ending' });
  await button(page, 'Move scene').click();
  const destination = page.locator('.chapter').filter({ has: page.locator('.chapter-name', { hasText: 'Ending' }) });
  const moved = destination.locator('.outline-scene').filter({ hasText: 'Second scene' });
  await moved.waitFor();
  assert.equal(await sceneText(page).inputValue(), draft);
  assert.equal(await page.evaluate(() => document.activeElement?.textContent?.includes('Second scene')), true);
  assert.equal(await page.getByRole('status').filter({ hasText: /^Saved$/ }).count(), 0);
  release();
  await saved(page);

  await page.reload();
  await moved.waitFor();
  assert.deepEqual(await chapters(page).allTextContents(), ['Ending', 'Opening']);
  assert.deepEqual(positions(await workspace(page)), initialPositions);
  await moved.click();
  assert.equal(await sceneText(page).inputValue(), draft);

  const stale = await context.newPage();
  await stale.goto(page.url());
  await scene(stale, 'Second scene').click();
  await button(page, 'Move chapter Opening up').click();
  await saved(page);
  const newerDraft = 'Save this draft before refreshing the outline.';
  await stale.route(scenePatch, route => route.abort('failed'));
  await sceneText(stale).fill(newerDraft);
  await stale.getByRole('status').filter({ hasText: /^Save failed$/ }).waitFor();
  await button(stale, 'Move chapter Ending down').click();
  await stale.getByRole('alert').filter({ hasText: 'The manuscript order changed' }).waitFor();
  assert.deepEqual(await chapters(stale).allTextContents(), ['Ending', 'Opening']);
  assert.equal(await sceneText(stale).inputValue(), newerDraft);
  assert.ok(await button(stale, 'Refresh workspace').isDisabled());
  await stale.unroute(scenePatch);
  await button(stale, 'Retry saves').click();
  await saved(stale);
  await button(stale, 'Refresh workspace').click();
  await stale.waitForFunction(() => document.querySelector('.chapter-name')?.textContent === 'Opening');
  assert.deepEqual(await chapters(stale).allTextContents(), ['Opening', 'Ending']);
  await scene(stale, 'Second scene').click();
  assert.equal(await sceneText(stale).inputValue(), newerDraft);
  await saved(stale);

  // The fixture contains two scenes. Linking them must not change manuscript order or coordinates.
  const [first, second] = (await workspace(stale)).chapters.flatMap(chapter => chapter.scenes);
  await stale.evaluate(async ([sourceNodeId, targetNodeId]) => {
    const response = await fetch('/api' + location.pathname.replace(/workspace$/, 'connections'), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sourceNodeId, targetNodeId }),
    });
    if (!response.ok) throw new Error('Could not create test connection');
  }, [first.boardNode.id, second.boardNode.id]);
  await stale.reload();
  await stale.locator('.react-flow__edge').first().waitFor({ state: 'attached' });
  assert.deepEqual(positions(await workspace(stale)), initialPositions);
  await scene(stale, 'Second scene').click();
  stale.once('dialog', dialog => dialog.accept());
  await button(stale, 'Delete scene').click();
  await scene(stale, 'Second scene').waitFor({ state: 'detached' });
  await saved(stale);
  assert.equal(await stale.locator('.react-flow__edge').count(), 0);
  assert.deepEqual((await workspace(stale)).connections, []);
  console.log('PASS coordinate independence and connected scene deletion');

  await stale.goto(base + '/demo');
  await stale.getByRole('button', { name: 'Reset demo' }).waitFor();
  assert.equal(await stale.getByRole('button', { name: /^Move (chapter|scene)/ }).count(), 0);
  console.log('PASS chapter and scene boundaries, reorder, move with a pending draft, focus, reopen, stale recovery, and demo');
} finally {
  await browser.close();
}
