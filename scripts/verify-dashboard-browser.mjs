// Use a loopback build with a disposable database. Creates an account and sample projects.
import assert from 'node:assert/strict';
// Import Node tools for making secure random values.
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';

// Read the web address of the app to test.
const base = new URL(process.env.TEST_BASE_URL);
// Keep this test on the local machine because it creates test data.
assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname));
// Load Playwright from the location chosen for this test run.
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
const output = 'output/playwright/dashboard';
await mkdir(output, { recursive: true });
// Start a Chromium browser for this test.
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium', headless: true, args: ['--no-sandbox'],
});
// Open an isolated browser page or session for the test.
const page = await browser.newPage({ baseURL: base.origin, hasTouch: true, viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(8000);
// Collect unexpected browser errors so the test can check them before it exits.
const errors = [];
// Record uncaught errors from JavaScript running in the page.
page.on('pageerror', e => errors.push(e.message));
// Record console errors, skipping the errors the test deliberately causes.
page.on('console', msg => {
  if (msg.type() !== 'error') return;
  const url = msg.location().url;
  if (url === base.origin + '/api/auth/me' && msg.text().includes('401') && page.url().endsWith('/register')) {
    console.log('Expected signed-out session check on registration (401)');
    return;
  }
  if (url === base.origin + '/api/projects' && msg.text().includes('503') && simulateFailure) return;
  errors.push(msg.text());
});
let simulateFailure = false;
// Find this control the same way a screen reader identifies it, by its role and name.
const button = name => page.getByRole('button', { name, exact: true });
// Find this control the same way a screen reader identifies it, by its role and name.
const link = name => page.getByRole('link', { name, exact: true });
// Send one named keyboard key to the current page.
const key = name => page.keyboard.press(name);
const search = page.getByRole('searchbox');
const dialog = page.getByRole('dialog');
// Check that the whole page fits without sideways scrolling.
async function fits() {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Horizontal overflow');
}
// Wait for fonts and visible images before taking a screenshot.
async function capture(name) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].filter(el => el.getBoundingClientRect().top < innerHeight && el.offsetWidth)
      .map(el => el.decode()));
  });
  await page.waitForTimeout(800);
  await fits();
  // Capture the page for review.
  await page.screenshot({ path: output + '/' + name + '.png' });
}
// Create sample projects through the API from the signed-in browser page.
async function seed(entries) {
  await page.evaluate(async projects => {
    for (const [title, description] of projects) {
      const response = await fetch('/api/projects', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, description }),
      });
      // Stop the test if the server did not create a sample project.
      if (response.status !== 201) throw new Error('Project creation failed: ' + response.status);
    }
  }, entries);
}
try {
  // Open the test page.
  await page.goto('/register');
  // Enter the test value in “Display name”.
  await page.getByLabel('Display name').fill('Rowan Vale');
  // Enter the test value in “Email”.
  await page.getByLabel('Email').fill(randomUUID() + '@example.test');
  // Enter the test value in “Password”.
  await page.getByLabel('Password', { exact: true }).fill(randomUUID());
  // Click “Create account”.
  await button('Create account').click();
  // Wait for the expected part of the page to appear.
  await page.getByText('Create your first project to start organizing a story.').waitFor();
  await capture('first-project');
  // Click “New project”.
  await link('New project').click();
  // Enter the test value in “Title”.
  await page.getByLabel('Title').fill('Working title');
  // Click “Create project”.
  await button('Create project').click();
  // Click “Edit project”.
  await link('Edit project').click();
  // Enter the test value in “Title”.
  await page.getByLabel('Title').fill('Revised title');
  // Click “Save changes”.
  await button('Save changes').click();
  // Click “All projects”.
  await link('All projects').click();
  // Click “Revised title”.
  await link('Revised title').click();
  // Click “Delete project”.
  await button('Delete project').click();
  // Click “Cancel”.
  await button('Cancel').click();
  // Click “Delete project”.
  await button('Delete project').click();
  // Click “Confirm deletion”.
  await button('Confirm deletion').click();
  // Wait for the expected part of the page to appear.
  await page.getByText('Create your first project to start organizing a story.').waitFor();
  await seed([
    ['Paper Moons', 'Letters sent between two cities that appear on different maps.'],
    ['The Orchard Keeper', 'Three generations return to the valley for the last harvest.'],
    ['Night Crossing', 'A ferry makes one final journey through the northern straits.'],
    ['Low Orbit', 'An orbital radio host receives a call from a planet that went silent eleven years ago.'],
    ['North of Ember', 'A mountain guide leads the last firekeeper over a pass that moves each night.'],
    ['A House of Ferns', 'Two sisters inherit a winter garden sealed since their mother vanished.'],
  ]);
  // Reload the page to see what was saved.
  await page.reload();
  // Wait for the expected part of the page to appear.
  await link('A House of Ferns').waitFor();
  // Sample the browser's animation timing to see whether there were unusually long gaps between frames.
  const frames = await page.evaluate(async () => {
    // Read the names of the animations currently running.
    const names = document.getAnimations().map(item => item.animationName);
    const gaps = [];
    let last = performance.now();
    const start = last;
    while (last < start + 1300) {
      // Wait for the browser to draw the next frame and read its timestamp.
      const now = await new Promise(resolve => requestAnimationFrame(resolve));
      // Record how many milliseconds passed since the previous frame.
      gaps.push(now - last);
      last = now;
    }
    return { names: [...new Set(names)], samples: gaps.length, maxGap: Math.round(Math.max(...gaps)), over50: gaps.filter(t => t > 50).length };
  });
  console.log('Entrance sample', frames);
  // The main context emulates touch. Check mouse polish separately with the same fixture.
  const rose = '.chart-rose path';
  assert.equal(await page.locator(rose).first().evaluate(el => getComputedStyle(el).animationName), 'none');
  // Open an isolated browser page or session for the test.
  const mouse = await browser.newPage({ baseURL: base.origin, storageState: await page.context().storageState() });
  mouse.setDefaultTimeout(8000);
  mouse.on('pageerror', error => errors.push(error.message));
  // Open the test page.
  await mouse.goto('/projects');
  const featured = mouse.locator('.pearl-cover');
  // Wait for the expected part of the page to appear.
  await featured.waitFor();
  assert.equal(await featured.count(), 1);
  assert.equal(await mouse.locator(rose).first().evaluate(el => getComputedStyle(el).animationName), 'rose-ink');
  // Move the pointer over the matching item.
  await featured.hover({ position: { x: 40, y: 40 } });
  await mouse.waitForSelector('.pearl-cover[data-lit]');
  const print = featured.locator('.cover-print');
  // Read the final CSS movement or tilt applied to the cover illustration.
  const transform = () => print.evaluate(el => getComputedStyle(el).transform);
  await print.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
  // Check that the illustration tilts when the pointer enters.
  assert.notEqual(await transform(), 'none');
  await mouse.mouse.move(1, 1);
  await print.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
  assert.equal(await transform(), 'none');
  await mouse.emulateMedia({ reducedMotion: 'reduce' });
  // Move the pointer over the matching item.
  await featured.hover();
  assert.equal(await transform(), 'none');
  assert.equal(await mouse.locator(rose).first().evaluate(el => getComputedStyle(el).animationName), 'none');
  // Click the matching control.
  await mouse.getByRole('button', { name: 'List view' }).click();
  assert.equal(await featured.count(), 0);
  // Close the test page or browser.
  await mouse.close();
  await link('A House of Ferns').focus();
  await search.focus();
  assert.equal(await page.locator('.library-items li').first().evaluate(el => el.getAnimations().length), 0);
  for (const [name, width, height] of [['desktop',1440,900], ['tablet',768,1024], ['mobile',390,844], ['narrow',320,700]]) {
    // Set the browser size to test this layout.
    await page.setViewportSize({ width, height });
    await capture(name);
    await button('List view').tap();
    await fits();
    if (name === 'desktop') await capture('list');
    await button('Grid view').tap();
  }
  // Set the browser size to test this layout.
  await page.setViewportSize({ width: 390, height: 844 });
  // Type the test value into the field.
  await search.fill('silent');
  assert.equal(await page.locator('.library-items li').count(), 1);
  // Type the test value into the field.
  await search.fill('no such book');
  // Wait for the expected part of the page to appear.
  await page.getByText('No matching projects').waitFor();
  await capture('search-empty');
  // Click “Show all projects”.
  await button('Show all projects').click();
  // Check that showing all projects puts keyboard focus back in the search field.
  assert.ok(await search.evaluate(el => el === document.activeElement));
  const quick = button('Quick view of A House of Ferns');
  await link('A House of Ferns').focus();
  await key('Tab');
  // Check that the quick-view button has a visible focus outline during keyboard navigation.
  assert.ok(await quick.evaluate(el => el.matches(':focus-visible') && getComputedStyle(el).outlineStyle !== 'none'));
  await key('Enter');
  // Wait for the expected part of the page to appear.
  await dialog.waitFor();
  await capture('dialog');
  await key('Escape');
  // Wait for the expected part of the page to appear.
  await dialog.waitFor({ state: 'hidden' });
  assert.ok(await quick.evaluate(el => document.activeElement === el));
  await quick.tap();
  // Click “Open workspace”.
  await link('Open workspace').click();
  // Click the matching control.
  await page.getByRole('navigation', { name: 'Workspace views' }).getByRole('button', { name: 'Outline' }).click();
  // Wait for the expected part of the page to appear.
  await button('Create chapter').waitFor();
  // Click “Project details”.
  await link('Project details').click();
  // Click “All projects”.
  await link('All projects').click();
  // Wait for the expected part of the page to appear.
  await link('A House of Ferns').waitFor();
  await seed([...Array.from({ length: 36 }, (_, i) => ['Notebook ' + i, '']), ['W'.repeat(120), 'x'.repeat(2000)]]);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // Reload the page to see what was saved.
  await page.reload();
  // Wait for the expected part of the page to appear.
  await link('W'.repeat(120)).waitFor();
  // Check that the library shows all 43 projects in the test collection.
  assert.equal(await page.locator('.library-items li').count(), 43);
  assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
  for (const width of [320, 390, 570, 600, 768, 1024, 1440]) {
    // Set the browser size to test this layout.
    await page.setViewportSize({ width, height: 850 });
    await fits();
    // Click “List view”.
    await button('List view').click();
    await fits();
    // Click “Grid view”.
    await button('Grid view').click();
    // Click “Quick view of ”.
    await button('Quick view of ' + 'W'.repeat(120)).click();
    // Wait for the expected part of the page to appear.
    await dialog.waitFor();
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
    await key('Escape');
    // Wait for the expected part of the page to appear.
    await dialog.waitFor({ state: 'hidden' });
  }
  // Compare the contents of the result with the expected values.
  assert.deepEqual(errors, []);
  console.log('PASS CRUD, views, focus, dialog, workspace, search, long collection, reduced motion, console');
  simulateFailure = true;
  // Intercept matching requests so the test can control the response.
  await page.route('**/api/projects', route => route.fulfill({ status: 503, json: { error: 'Temporary service interruption.' } }));
  // Reload the page to see what was saved.
  await page.reload();
  // Wait for the expected part of the page to appear.
  await page.getByRole('alert').waitFor();
  await capture('error');
  // Let matching requests reach the server again.
  await page.unroute('**/api/projects');
  simulateFailure = false;
  // Click “Try again”.
  await button('Try again').click();
  // Wait for the expected part of the page to appear.
  await link('A House of Ferns').waitFor();
  // Click “Sign out”.
  await button('Sign out').click();
  // Wait for the expected part of the page to appear.
  await button('Sign in').waitFor();
  // Compare the contents of the result with the expected values.
  assert.deepEqual(errors, []);
  console.log('PASS retry after simulated 503, sign out');
} finally {
  // Close the test page or browser.
  await browser.close();
}
