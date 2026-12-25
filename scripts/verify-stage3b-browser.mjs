// Run only against an app configured with a disposable MongoDB deployment.
// PLAYWRIGHT_MODULE points to an installed playwright module; no production credentials are used.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
assert.ok(process.env.PLAYWRIGHT_MODULE, 'Set PLAYWRIGHT_MODULE to an installed playwright module path');
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
const base = process.env.TEST_BASE_URL ?? 'http://localhost:5178';
assert.ok(['localhost', '127.0.0.1'].includes(new URL(base).hostname));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
const context = await browser.newContext();
context.setDefaultTimeout(12000);
const a = await context.newPage();
const saved = p => p.getByRole('status').filter({ hasText: /^Saved$/ }).waitFor();
const failed = p => p.getByRole('status').filter({ hasText: /^Save failed$/ }).waitFor();
const note = async p => { await p.getByRole('article').filter({ hasText: 'Test note' }).click(); };
const label = async (p, text) => { const box = await p.getByText(text, { exact: true }).boundingBox(); assert.ok(box); await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2); };
async function createProject(p, title) {
  await p.goto(base + '/projects/new');
  await p.getByRole('textbox', { name: 'Title', exact: true }).fill(title);
  await p.getByRole('button', { name: 'Create project', exact: true }).click();
  await p.getByRole('link', { name: 'Open workspace' }).waitFor();
  const url = await p.getByRole('link', { name: 'Open workspace' }).getAttribute('href');
  await p.getByRole('link', { name: 'Open workspace' }).click();
  await p.getByRole('button', { name: 'New note', exact: true }).waitFor();
  return base + url;
}
try {
  await a.goto(base + '/register');
  await a.getByRole('textbox', { name: 'Display name' }).fill('Browser regression');
  await a.getByRole('textbox', { name: 'Email', exact: true }).fill(randomUUID() + '@example.test');
  await a.getByRole('textbox', { name: 'Password', exact: true }).fill(randomUUID());
  await a.getByRole('button', { name: 'Create account', exact: true }).click();
  await a.getByRole('link', { name: 'New project', exact: true }).waitFor();
  console.log('Registered');
  const other = await createProject(a, 'Other project');
  const url = await createProject(a, 'Conflict project');
  await a.getByRole('button', { name: 'New note', exact: true }).click();
  await a.getByRole('textbox', { name: 'Note title' }).fill('Test note');
  await saved(a);
  const card = await a.getByRole('article').boundingBox();
  await a.mouse.move(card.x + 50, card.y + 20); await a.mouse.down();
  await a.mouse.move(card.x - 300, card.y - 80, { steps: 10 }); await a.mouse.up();
  await saved(a);
  await a.getByRole('button', { name: 'New note', exact: true }).click();
  await a.getByRole('textbox', { name: 'Note title' }).filter({visible:true}).waitFor();
  await a.waitForFunction(() => document.querySelector('#card-title')?.value === 'New note');
  await a.getByRole('textbox', { name: 'Note title' }).fill('Target'); await saved(a);
  await a.getByRole('button', { name: 'Fit all cards', exact: true }).click();
  await a.waitForTimeout(1000); // fit animation plus debounced viewport acknowledgement
  await a.getByTitle('Drag to another card to connect').first().click();
  await a.getByTitle('Connect to this card', { exact: true }).last().click();
  await a.getByRole('combobox', { name: 'Connection label' }).waitFor(); await saved(a);
  console.log('Seeded board');
  const b = await context.newPage(); await b.goto(url); await b.getByRole('article').filter({hasText:'Test note'}).waitFor();
  await note(a); await note(b);
  await a.getByRole('textbox', { name: 'YOUR NOTE' }).fill('A newer note'); await saved(a);
  await b.getByRole('textbox', { name: 'YOUR NOTE' }).fill('B retained draft'); await failed(b);
  assert.equal(await b.getByRole('textbox', { name: 'YOUR NOTE' }).inputValue(), 'B retained draft');
  let confirms = 0;
  b.once('dialog', async d => { confirms++; await d.dismiss(); });
  await b.getByRole('button', { name: 'Retry saves' }).click(); await failed(b);
  b.once('dialog', async d => { confirms++; await d.accept(); });
  await b.getByRole('button', { name: 'Retry saves' }).click(); await saved(b); assert.equal(confirms, 2);
  await label(a, 'relates to'); await label(b, 'relates to');
  await a.getByRole('combobox', { name: 'Connection label' }).fill('A label'); await saved(a);
  await b.getByRole('combobox', { name: 'Connection label' }).fill('B label'); await failed(b);
  assert.equal(await b.getByRole('combobox', { name: 'Connection label' }).inputValue(), 'B label');
  b.once('dialog', d => d.dismiss()); await b.getByRole('button', { name: 'Retry saves' }).click(); await failed(b);
  b.once('dialog', d => d.accept()); await b.getByRole('button', { name: 'Retry saves' }).click(); await saved(b);
  console.log('PASS two-tab note and connection conflicts, retained drafts, cancel and confirm');
  await b.route('**/api/projects/**', route => route.request().method() === 'PATCH' ? route.abort('failed') : route.continue());
  await note(b); await b.getByRole('textbox', { name: 'YOUR NOTE' }).fill('Offline note'); await failed(b);
  await label(b, 'B label'); await b.getByRole('combobox', { name: 'Connection label' }).fill('Offline label'); await failed(b);
  assert.equal(await b.getByRole('combobox', { name: 'Connection label' }).inputValue(), 'Offline label');
  await note(b); assert.equal(await b.getByRole('textbox', { name: 'YOUR NOTE' }).inputValue(), 'Offline note');
  await b.unroute('**/api/projects/**'); await b.getByRole('button', { name: 'Retry saves' }).click(); await saved(b);
  await b.reload(); await note(b); assert.equal(await b.getByRole('textbox', { name: 'YOUR NOTE' }).inputValue(), 'Offline note');
  await label(b, 'Offline label'); assert.equal(await b.getByRole('combobox', { name: 'Connection label' }).inputValue(), 'Offline label');
  console.log('PASS failed API writes, retained drafts, retry and refresh');
  await a.getByRole('link', { name: 'Project details', exact: true }).click();
  await a.getByRole('link', { name: 'Open workspace', exact: true }).click(); await note(a);
  let release; const hold = new Promise(resolve => { release = resolve; });
  let received; const intercepted = new Promise(resolve => { received = resolve; });
  await a.route('**/api/projects/**/notes/*', async route => {
    if (route.request().method() !== 'PATCH') return route.continue();
    const response = await route.fetch(); received(); await hold;
    await route.fulfill({ response }).catch(() => {});
  });
  await a.getByRole('textbox', { name: 'YOUR NOTE' }).fill('Committed delayed write'); await intercepted;
  await a.getByRole('textbox', { name: 'YOUR NOTE' }).fill('Queued draft protected by navigation');
  let warned = false;
  a.once('dialog', async d => { warned = true; await d.dismiss(); });
  await a.goBack({ waitUntil: 'commit', timeout: 1000 }).catch(error => { if (!error.message.includes('Timeout')) throw error; });
  await a.waitForTimeout(150); // allow router POP handling and the confirmation to complete
  if (!warned || a.url() !== url) {
    release(); console.log('DEFECT history navigation discarded a queued draft without confirmation');
    assert.fail('History navigation must protect unsaved drafts');
  }
  assert.equal(await a.getByRole('textbox', { name: 'YOUR NOTE' }).inputValue(), 'Queued draft protected by navigation');
  a.once('dialog', d => d.accept()); await a.getByRole('link', { name: 'Project details', exact: true }).click();
  await a.getByRole('link', { name: 'All projects', exact: true }).waitFor();
  await a.goto(other); await a.getByRole('textbox', { name: 'Book title' }).waitFor();
  release(); await a.waitForLoadState('networkidle');
  assert.equal(await a.getByRole('textbox', { name: 'Book title' }).inputValue(), 'Other project');
  assert.equal(await a.getByRole('article').count(), 0);
  await a.unroute('**/api/projects/**/notes/*');
  await a.goto(url); await note(a);
  assert.equal(await a.getByRole('textbox', { name: 'YOUR NOTE' }).inputValue(), 'Committed delayed write');
  let releaseLogout; const logoutHold = new Promise(resolve => { releaseLogout = resolve; });
  let logoutReceived; const logoutIntercepted = new Promise(resolve => { logoutReceived = resolve; });
  await a.route('**/api/projects/**/notes/*', async route => {
    if (route.request().method() !== 'PATCH') return route.continue();
    const response = await route.fetch(); logoutReceived(); await logoutHold;
    await route.fulfill({ response }).catch(() => {});
  });
  await a.getByRole('textbox', { name: 'YOUR NOTE' }).fill('Write pending during logout'); await logoutIntercepted;
  a.once('dialog', d => d.accept());
  await a.getByRole('link', { name: 'Project details', exact: true }).click();
  await a.getByRole('button', { name: 'Sign out', exact: true }).click();
  await a.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
  releaseLogout(); await a.waitForLoadState('networkidle');
  assert.ok(a.url().endsWith('/login'));
  await a.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
  console.log('PASS pending navigation cancel/confirm, late response isolation and pending-write sign out');
} catch (error) { await a.screenshot({path:'/tmp/stage3b-failure.png'}); console.log('URL',a.url()); throw error; } finally { await browser.close(); }
