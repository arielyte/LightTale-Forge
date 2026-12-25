// Start the API with a disposable MongoDB deployment before running this script.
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
const widths = [{ width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1440, height: 900 }];
const button = (page, name) => page.getByRole('button', { name, exact: true });
const saved = page => page.getByRole('status').filter({ hasText: /^Saved$/ }).waitFor();
async function noOverflow(page) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Document overflow');
}
async function view(page, name, compact) {
  if (compact) await page.getByRole('navigation', { name: 'Workspace views' }).getByRole('button', { name, exact: true }).click();
}
let lastPage;
try {
  for (const viewport of widths) {
    const compact = viewport.width <= 1024;
    const context = await browser.newContext({ viewport, hasTouch: compact });
    context.setDefaultTimeout(12000);
    const page = await context.newPage();
    lastPage = page;
    await page.goto(base + '/register');
    await page.getByRole('textbox', { name: 'Display name' }).fill('Responsive browser test');
    const email = randomUUID() + '@example.test';
    const password = randomUUID();
    await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email);
    await page.getByRole('textbox', { name: 'Password', exact: true }).fill(password);
    await noOverflow(page);
    await button(page, 'Create account').click();
    await page.getByRole('link', { name: 'New project', exact: true }).click();
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Responsive ' + viewport.width);
    await page.getByRole('textbox', { name: 'Description (optional)' }).fill('Long description '.repeat(40));
    await noOverflow(page);
    await button(page, 'Create project').click();
    await page.getByRole('link', { name: 'Edit project', exact: true }).waitFor();
    await noOverflow(page);
    await page.getByRole('link', { name: 'Edit project', exact: true }).click();
    await noOverflow(page);
    await button(page, 'Save changes').click();
    await page.getByRole('link', { name: 'Open workspace', exact: true }).click();
    const url = page.url();
    await view(page, 'Outline', compact);
    for (const title of ['Opening', 'Ending']) {
      await button(page, 'Create chapter').click();
      await page.getByRole('textbox', { name: 'Chapter title' }).fill(title);
      await button(page, 'Create chapter').click();
      await page.getByText(title, { exact: true }).waitFor();
    }
    await button(page, 'Move chapter Ending up').click();
    await saved(page);
    assert.deepEqual(await page.locator('.chapter-name').allTextContents(), ['Ending', 'Opening']);
    await button(page, 'Select chapter Opening').click();
    await button(page, 'New scene').click();
    await view(page, 'Edit', compact);
    await page.getByRole('textbox', { name: 'Scene title', exact: true }).fill('Responsive scene');
    await saved(page);

    // Hold a text write during view switches. The canvas must keep the same DOM node and transform.
    let release;
    const held = new Promise(resolve => { release = resolve; });
    let intercepted;
    const started = new Promise(resolve => { intercepted = resolve; });
    const sceneRoute = /\/api\/projects\/[^/]+\/scenes\/[^/]+$/;
    await page.route(sceneRoute, async route => { intercepted(); await held; await route.continue(); });
    await page.getByRole('textbox', { name: 'THE SCENE', exact: true }).fill('Pending responsive draft');
    await started;
    const canvas = await page.locator('.react-flow__viewport').elementHandle();
    const transform = await canvas.evaluate(element => element.style.transform);
    for (const name of ['Outline', 'Board', 'Edit']) {
      await view(page, name, compact);
      await noOverflow(page);
    }
    assert.equal(await canvas.evaluate(element => element.isConnected), true);
    assert.equal(await canvas.evaluate(element => element.style.transform), transform);
    assert.equal(await page.getByRole('textbox', { name: 'THE SCENE', exact: true }).inputValue(), 'Pending responsive draft');
    assert.equal(await page.getByRole('status').filter({ hasText: /^Saved$/ }).count(), 0);
    release();
    await saved(page);
    await page.unroute(sceneRoute);
    if (compact) {
      assert.equal(await page.locator('.board-column').evaluate(element => getComputedStyle(element).opacity), '0');
      assert.equal(await page.locator('.board-column').evaluate(element => element.inert), true);
    }
    await page.screenshot({ path: '/tmp/lighttale-responsive-edit-' + viewport.width + '.png' });
    await button(page, 'Open editor').click();
    const dialog = page.getByRole('dialog', { name: 'Expanded scene editor' });
    await dialog.waitFor();
    const bounds = await dialog.boundingBox();
    assert.ok(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= viewport.width && bounds.y + bounds.height <= viewport.height);
    await page.getByRole('textbox', { name: 'Scene text', exact: true }).fill('Expanded draft');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await button(page, 'Open editor').evaluate(element => element === document.activeElement), true);
    await page.keyboard.press('Tab');
    assert.equal(await page.locator('.board-column').evaluate(element => element.contains(document.activeElement) && element.inert), false);
    await saved(page);
    assert.equal(await page.getByRole('textbox', { name: 'THE SCENE', exact: true }).inputValue(), 'Expanded draft');

    await view(page, 'Outline', compact);
    await page.locator('.outline-scene').filter({ hasText: 'Responsive scene' }).click();
    await view(page, 'Outline', compact);
    await page.getByLabel('Destination chapter').selectOption({ label: 'Ending' });
    await button(page, 'Move scene').click();
    await saved(page);
    await view(page, 'Board', compact);
    await button(page, 'New note').click();
    await page.getByRole('textbox', { name: 'Note title' }).fill('Responsive note');
    await page.getByRole('textbox', { name: 'YOUR NOTE' }).fill('Note draft');
    await saved(page);
    await view(page, 'Board', compact);
    const ack = page.waitForResponse(response => response.url().endsWith('/viewport') && response.request().method() === 'PATCH');
    if (compact) await button(page, 'Zoom out').tap();
    else await button(page, 'Zoom out').click();
    await ack; await saved(page);
    if (compact) {
      const cdp = await context.newCDPSession(page);
      async function dragTouch(x, y, dx, dy) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        for (let step = 1; step <= 10; step++) {
          await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchMove', touchPoints: [{ x: x + dx * step / 10, y: y + dy * step / 10 }],
          });
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      }
      const noteCard = await page.getByRole('article').filter({ hasText: 'Responsive note' }).boundingBox();
      const positionAck = page.waitForResponse(response => response.url().includes('/board-nodes/') && response.request().method() === 'PATCH');
      await dragTouch(noteCard.x + 60, noteCard.y + 20, 45, 70);
      assert.equal((await positionAck).status(), 204);
      await saved(page);
      const pane = await page.getByRole('application').boundingBox();
      const panAck = page.waitForResponse(response => response.url().endsWith('/viewport') && response.request().method() === 'PATCH');
      await dragTouch(pane.x + 20, pane.y + 100, 35, 35);
      assert.equal((await panAck).status(), 204);
      await saved(page);
      await cdp.detach();
    }
    const before = await canvas.evaluate(element => element.style.transform);
    await view(page, 'Edit', compact); await view(page, 'Board', compact);
    assert.equal(await canvas.evaluate(element => element.style.transform), before);
    await button(page, 'Board guide').click();
    const guide = page.getByRole('dialog');
    await guide.waitFor();
    assert.ok((await guide.boundingBox()).width <= viewport.width);
    await page.keyboard.press('Escape');
    await guide.waitFor({ state: 'hidden' });
    assert.equal(await button(page, 'Board guide').evaluate(element => element === document.activeElement), true);

    // A stale note opens the existing native conflict confirmation on every layout.
    const other = await context.newPage();
    await other.goto(url);
    await view(other, 'Board', compact);
    await other.getByRole('article').filter({ hasText: 'Responsive note' }).click();
    await view(page, 'Edit', compact);
    await page.getByRole('textbox', { name: 'YOUR NOTE' }).fill('Newer note'); await saved(page);
    await other.getByRole('textbox', { name: 'YOUR NOTE' }).fill('Stale draft');
    await other.getByRole('status').filter({ hasText: /^Save failed$/ }).waitFor();
    const conflictEvent = other.waitForEvent('dialog');
    const retryClick = button(other, 'Retry saves').click();
    const conflict = await conflictEvent;
    assert.equal(conflict.type(), 'confirm');
    await conflict.dismiss(); await retryClick;
    assert.equal(await other.getByRole('textbox', { name: 'YOUR NOTE' }).inputValue(), 'Stale draft');
    const navigationEvent = other.waitForEvent('dialog');
    const leaveClick = other.getByRole('link', { name: 'Project details', exact: true }).click();
    const navigation = await navigationEvent;
    assert.equal(navigation.type(), 'confirm');
    await navigation.dismiss(); await leaveClick;
    assert.equal(other.url(), url);
    await other.close({ runBeforeUnload: false });
    await noOverflow(page);
    await page.reload();
    await view(page, 'Board', compact);
    await page.getByRole('article').filter({ hasText: 'Responsive note' }).click();
    assert.equal(await page.getByRole('textbox', { name: 'YOUR NOTE' }).inputValue(), 'Newer note');
    await page.getByRole('link', { name: 'Project details', exact: true }).click();
    await button(page, 'Sign out').click();
    await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
    await noOverflow(page);
    await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email);
    await page.getByRole('textbox', { name: 'Password', exact: true }).fill(password);
    await button(page, 'Sign in').click();
    await page.getByRole('link', { name: 'New project', exact: true }).waitFor();
    await page.goto(base + '/demo');
    await button(page, 'New note').waitFor();
    await view(page, 'Outline', compact);
    await button(page, 'Reset demo').click();
    await page.getByRole('dialog').waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    await view(page, 'Board', compact);
    await noOverflow(page);
    await page.screenshot({ path: '/tmp/lighttale-responsive-' + viewport.width + '.png' });
    console.log('PASS responsive UI at ' + viewport.width + 'x' + viewport.height);
    await context.close();
  }
} catch (error) {
  if (lastPage && !lastPage.isClosed()) {
    await lastPage.screenshot({ path: '/tmp/lighttale-responsive-failure.png' });
    console.log('Failure state', await lastPage.getByRole('status').allTextContents());
    console.log('Save error', await lastPage.getByRole('button', { name: 'Retry saves', exact: true }).first().getAttribute('title').catch(() => null));
  }
  throw error;
} finally {
  await browser.close();
}
