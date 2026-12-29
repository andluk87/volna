import {after, before, test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium, expect} from '../client/node_modules/@playwright/test/index.mjs';
import {createServer} from '../client/node_modules/vite/dist/node/index.js';
import {createApp, fixtureFetch} from './phone-fixture.mjs';

const root = new URL('../client/', import.meta.url).pathname;
const origins = [];
const uploads = mkdtempSync(join(tmpdir(), 'volna-continuity-'));
const app = createApp({database: ':memory:', origins, uploads});
let api, vite, browser, alice, bob, a, b, first, last;

async function request(path, data) {
  const response = await fixtureFetch(api + '/api' + path, {
    method: data === undefined ? 'GET' : 'POST',
    headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + alice?.token},
    body: JSON.stringify(data)
  });
  assert.ok(response.ok, await response.clone().text());
  return response.json();
}

before(async () => {
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  api = 'http://127.0.0.1:' + app.server.address().port;
  vite = await createServer({root, logLevel: 'error', server: {
    host: '127.0.0.1', port: 0, proxy: {'/api': api}, hmr: false, watch: null
  }});
  await vite.listen();
  origins.push('http://127.0.0.1:' + vite.httpServer.address().port);
  alice = await request('/register', {username: 'continuity_alice'});
  bob = await request('/register', {username: 'continuity_bob'});
  const clara = await request('/register', {username: 'continuity_clara'});
  a = await request('/chats', {user_id: bob.user.id});
  b = await request('/chats', {user_id: clara.user.id});
  // Seed the long history without consuming the session's per-minute request budget.
  const insert = app.db.prepare('INSERT INTO messages(chat_id, sender_id, text, client_id, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id');
  for (let i = 0; i < 140; i++) {
    last = insert.get(a.id, alice.user.id, i === 0 ? 'Старая запись' : 'Запись ' + i,
      crypto.randomUUID(), new Date(Date.now() - (140 - i) * 1000).toISOString());
    first ??= last;
  }
  browser = await chromium.launch({args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'], executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || '/usr/bin/chromium'});
});
after(async () => {
  await browser?.close();
  await vite?.close();
  await app.close();
  rmSync(uploads, {recursive: true, force: true});
});

async function chat(t) {
  const page = await browser.newPage({viewport: {width: 1220, height: 840}, reducedMotion: 'reduce'});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
  page.setDefaultTimeout(25000);
  await page.addInitScript(() => localStorage.setItem('volna.notification.onboarding.done', 'true'));
  await page.route('**/api/auth/accounts', r => r.fulfill({json: {accounts: []}}));
  await page.route('**/api/auth/refresh', r => r.fulfill({json: alice}));
  await page.goto(origins[0] + '/app');
  const select = async user => {
    await page.locator('.chat-row').filter({hasText: 'continuity_' + user}).click();
    await expect(page.locator('.messages')).toBeVisible();
  };
  await select('bob');
  return {page, select, editor: page.getByRole('textbox', {name: 'Сообщение', exact: true})};
}

test('Undo never pastes a draft from another conversation', async t => {
  const {page, select, editor} = await chat(t);
  await editor.fill('Только для Боба');
  await select('clara');
  await expect(page.getByRole('button', {name: 'Эмодзи', exact: true})).toHaveCount(1);
  await editor.press('Control+z');
  await expect(editor).toHaveText('');
  await select('bob');
  await expect(editor).toHaveText('Только для Боба');
});

test('Cancelling or saving an edit restores the unsent draft and attachment', async t => {
  const {page, editor} = await chat(t);
  await editor.fill('Черновик 🐾');
  await page.getByLabel('Выбрать файл', {exact: true}).setInputFiles({
    name: 'draft.txt', mimeType: 'text/plain', buffer: Buffer.from('local')
  });
  const edit = async () => {
    await page.locator('#message-' + last.id).click({button: 'right'});
    await page.getByRole('menuitem', {name: 'Редактировать', exact: true}).click();
    await expect(page.getByLabel('Отменить редактирование')).toBeVisible();
    await editor.fill('Правка');
    const stored = await page.evaluate(id => JSON.parse(sessionStorage.getItem('volna.drafts.v1.' + id)), alice.user.id);
    assert.equal(stored?.[a.id]?.text, 'Черновик 🐾');
  };
  await edit();
  await editor.press('Escape');
  await expect(editor).toHaveText('Черновик 🐾');
  await edit();
  await page.getByRole('button', {name: 'Сохранить изменения', exact: true}).click();
  await expect(editor).toHaveText('Черновик 🐾');
  await expect(page.getByLabel('Убрать вложение draft.txt')).toBeVisible();
});

test('A lost response allows other sends and retry reuses the original transaction', async t => {
  const {page, select, editor} = await chat(t);
  const ids = [];
  await page.route('**/api/chats/' + a.id + '/messages', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    ids.push(route.request().postDataJSON().client_id);
    if (ids.length !== 1) return route.continue();
    const response = await route.fetch();
    assert.ok(response.ok());
    await route.abort();
  });
  await editor.fill('Ответ потерян');
  await editor.press('Enter');
  const retry = page.getByRole('button', {name: 'Повторить отправку', exact: true});
  await expect(retry).toBeVisible();
  await select('clara');
  await expect(page.getByRole('button', {name: 'Эмодзи', exact: true})).toHaveCount(1);
  await editor.fill('В другом диалоге');
  await editor.press('Enter');
  await expect(page.locator('.message-row')).toContainText('В другом диалоге');
  await select('bob');
  await editor.fill('Следом');
  await editor.press('Enter');
  await expect(page.locator('.message-row').last()).toContainText('Следом');
  await retry.click();
  await expect(retry).toHaveCount(0);
  assert.equal(ids.length, 3);
  assert.equal(ids[0], ids[2]);
  assert.notEqual(ids[0], ids[1]);
  const rows = await request('/chats/' + a.id + '/messages');
  assert.equal(rows.filter(m => m.text === 'Ответ потерян').length, 1);
});

test('Search opens a continuous history with no hole between the match and recent messages', async t => {
  const {page} = await chat(t);
  await page.getByRole('button', {name: 'Поиск в переписке', exact: true}).click();
  await page.getByLabel('Текст поиска').fill('Старая запись');
  await page.locator('.result-list button').filter({hasText: 'Старая запись'}).click();
  const ids = () => page.locator('.message-row article').evaluateAll(rows => rows.map(el => Number(el.dataset.messageId)));
  await expect(page.locator('#message-' + first.id)).toBeInViewport();
  const all = app.db.prepare('SELECT id FROM messages WHERE chat_id=? ORDER BY id').all(a.id).map(m => m.id);
  const initial = await ids();
  assert.deepEqual(initial, all.slice(0, initial.length));
  const next = page.getByRole('button', {name: 'Более новые сообщения', exact: true});
  await next.click();
  await expect(page.locator('#message-' + all[60])).toBeAttached();
  await page.getByRole('button', {name: 'К последним сообщениям'}).click();
  await expect(page.locator('#message-' + all.at(-1))).toBeInViewport();
  await expect(next).toHaveCount(0);
});

test('Changing the search query cancels a late second page and global search opens the match', async t => {
  const {page} = await chat(t);
  await page.keyboard.press('Control+f');
  const search = page.getByLabel('Текст поиска');
  await search.fill('Запись');
  const url = '**/api/chats/' + a.id + '/search?*&before=*';
  let route;
  await page.route(url, pending => { route = pending; });
  await page.getByRole('button', {name: 'Ещё результаты'}).click();
  await expect.poll(() => !!route).toBe(true);
  const cancelled = page.waitForEvent('requestfailed', req => req === route.request());
  await search.fill('Старая запись');
  await cancelled;
  await route.abort().catch(() => {});
  await expect(page.locator('.result-list button')).toHaveCount(1);
  await page.getByLabel('Закрыть панель').click();
  await page.getByLabel('Поиск пользователей и чатов').fill('Старая запись');
  await page.locator('.global-search-result').click();
  await expect(page.locator('.search-sidebar')).toHaveCount(0);
  await expect(page.locator('#message-' + first.id)).toBeInViewport();
  await expect(page.locator('#message-' + last.id)).toHaveCount(0);
});

test('Failed voice upload can be retried without recording a second time', async t => {
  const {page, select} = await chat(t);
  await select('clara');
  await page.route('**/api/uploads', route => route.abort(), {times: 1});
  await page.getByRole('button', {name: 'Нажмите, чтобы начать запись голосового'}).click();
  const stop = page.getByRole('button', {name: 'Нажмите, чтобы отправить голосовое'});
  await expect(stop).toBeVisible();
  await page.waitForTimeout(600); // MediaRecorder rejects recordings shorter than 250 ms.
  await stop.click();
  const retry = page.getByRole('button', {name: /^Повторить отправку Голосовое-/});
  await expect(retry).toBeVisible();
  await page.reload();
  await select('clara');
  await expect(retry).toBeVisible();
  await retry.click();
  await expect(page.locator('.message-row .voice-player')).toBeVisible();
  const history = await request('/chats/' + b.id + '/messages');
  assert.equal(history.filter(m => m.attachment?.name.startsWith('Голосовое-')).length, 1);
});

test('A reconnect after more than one page of missed messages leaves no hole', async t => {
  const {page} = await chat(t);
  const articles = page.locator('.message-row article');
  await expect(articles).toHaveCount(50);
  const insert = app.db.prepare('INSERT INTO messages(chat_id, sender_id, text, client_id, created_at) VALUES (?, ?, ?, ?, ?)');
  for (let i = 0; i < 75; i++) insert.run(a.id, alice.user.id, 'Офлайн ' + i, crypto.randomUUID(), new Date().toISOString());
  const all = app.db.prepare('SELECT id FROM messages WHERE chat_id=? ORDER BY id').all(a.id).map(m => m.id);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(articles.last()).toContainText('Офлайн 74');
  const ids = () => articles.evaluateAll(rows => rows.map(el => Number(el.dataset.messageId)));
  const current = await ids();
  assert.deepEqual(current, all.slice(-current.length));
  await page.getByRole('button', {name: 'Более ранние сообщения'}).click();
  await expect.poll(async () => (await ids()).length).toBeGreaterThan(current.length);
  const older = await ids();
  assert.deepEqual(older, all.slice(-older.length));
});

test('Failed messages stay with their owner across account switches', async t => {
  const {page, select, editor} = await chat(t);
  await page.route('**/api/chats/' + a.id + '/messages', route => route.abort(), {times: 1});
  await editor.fill('Только в очереди Алисы');
  await editor.press('Enter');
  const retry = page.getByRole('button', {name: 'Повторить отправку', exact: true});
  await expect(retry).toBeVisible();
  // Switch real authenticated sessions, retaining the same shared conversation.
  const switchSession = session => page.evaluate(async value => {
    const {saveSession} = await import('/src/session.mjs');
    await saveSession(value);
  }, session);
  await switchSession(bob);
  await select('alice');
  await expect(retry).toHaveCount(0);
  await expect(page.getByText('Только в очереди Алисы')).toHaveCount(0);
  await switchSession(alice);
  await select('bob');
  await expect(retry).toBeVisible();
  await retry.click();
  await expect(retry).toHaveCount(0);
  await expect(page.locator('.message-row').last()).toContainText('Только в очереди Алисы');
});

test('A complete Chromium restart preserves text, files, draft and original receipt id', {timeout: 110000}, async t => {
  const profile = mkdtempSync(join(tmpdir(), 'volna-profile-'));
  let context;
  const errors = [];
  t.after(async () => {
    await context?.close();
    rmSync(profile, {recursive:true, force:true});
    assert.deepEqual(errors, []);
  });
  const start = async () => {
    context = await chromium.launchPersistentContext(profile, {
      executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || '/usr/bin/chromium',
      viewport:{width:1220,height:840},reducedMotion:'reduce'
    });
    const page = context.pages()[0];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => localStorage.setItem('volna.notification.onboarding.done','true'));
    await page.route('**/api/auth/accounts', r => r.fulfill({json:{accounts:[]}}));
    await page.route('**/api/auth/refresh', r => r.fulfill({json:alice}));
    await page.goto(origins[0] + '/app');
    const row = page.locator('.chat-row').filter({hasText:'continuity_bob'});
    await row.click();
    const editor = page.getByRole('textbox',{name:'Сообщение',exact:true});
    await expect(editor).toBeVisible();
    return {page,editor,row};
  };
  const path = '**/api/chats/' + a.id + '/messages';
  let {page,editor,row} = await start();
  const ids = [];
  await page.route(path, async route => {
    if(route.request().method() !== 'POST')return route.continue();
    ids.push(route.request().postDataJSON().client_id);
    const response = await route.fetch();
    assert.ok(response.ok());
    await route.abort();
  });
  await editor.fill('Потерянный ответ перед перезапуском');
  await editor.press('Enter');
  await expect(page.locator('.retry-send')).toBeVisible();
  await page.route('**/api/uploads', r => r.abort());
  await page.getByLabel('Выбрать файл',{exact:true}).setInputFiles({
    name:'durable.txt',mimeType:'text/plain',buffer:Buffer.from('local file content')
  });
  await page.getByRole('button',{name:'Отправить сообщение',exact:true}).click();
  const retryFile = p => p.getByRole('button',{name:'Повторить отправку durable.txt'});
  await expect(retryFile(page)).toBeVisible();
  await editor.fill('Сохранить незавершённый текст ✨');
  await expect.poll(() => page.evaluate(async owner => {
    const {restoreComposers}=await import('/src/outgoing.mjs');
    return Object.values(await restoreComposers(owner)).map(d=>d.text);
  },alice.user.id)).toContain('Сохранить незавершённый текст ✨');
  await context.close();

  ({page,editor,row} = await start());
  await expect(row).toContainText('Не отправлено');
  await expect(editor).toHaveText('Сохранить незавершённый текст ✨');
  await expect(retryFile(page)).toBeVisible();
  let uploaded;
  await page.route(path, async route => {
    if(route.request().method()==='POST')ids.push(route.request().postDataJSON().client_id);
    await route.continue();
  });
  await page.route('**/api/uploads', async route => {uploaded=route.request().postDataBuffer();await route.continue();});
  await page.locator('.retry-send').click();
  await expect(page.locator('.pending-message')).toHaveCount(0);
  assert.equal(ids.length,2);
  assert.equal(ids[0],ids[1]);
  await retryFile(page).click();
  await expect(page.locator('.upload-card')).toHaveCount(0);
  assert.equal(uploaded.toString(),'local file content');
  const history=await request('/chats/'+a.id+'/messages');
  assert.equal(history.filter(m=>m.text==='Потерянный ответ перед перезапуском').length,1);
  assert.equal(history.filter(m=>m.attachment?.name==='durable.txt').length,1);
  await expect(editor).toHaveText('Сохранить незавершённый текст ✨');
  await context.close();
  ({page,editor,row} = await start());
  await expect(row).not.toContainText('Не отправлено');
  await expect(page.locator('.retry-send,.upload-card')).toHaveCount(0);
  await expect(editor).toHaveText('Сохранить незавершённый текст ✨');
});

test('A previously uploaded attachment survives restart, expiry and cancellation', async t => {
  const {page, select} = await chat(t);
  const post = '**/api/chats/' + a.id + '/messages';
  let count=0,stale;
  page.on('request',req=>{if(req.url().endsWith('/api/uploads')&&req.method()==='POST')count++;});
  await page.route(post, route=>{
    if(route.request().method()!=='POST')return route.continue();
    stale=route.request().postDataJSON().attachment_id;
    return route.abort();
  });
  await page.getByLabel('Выбрать файл',{exact:true}).setInputFiles({
    name:'stored.txt',mimeType:'text/plain',buffer:Buffer.from('recover me')
  });
  await page.getByRole('button',{name:'Отправить сообщение',exact:true}).click();
  const retry=page.getByRole('button',{name:'Повторить отправку stored.txt'});
  await expect(retry).toBeVisible();
  assert.ok(stale);
  await page.reload();
  await select('bob');
  await retry.click();
  await expect(retry).toBeVisible();
  assert.equal(count,1);
  await page.unroute(post);
  await request('/uploads/'+stale+'/discard',{});
  await retry.click();
  await expect(page.locator('.upload-card')).toHaveCount(0);
  assert.equal(count,2);
  const rows=await request('/chats/'+a.id+'/messages');
  assert.equal(rows.filter(m=>m.attachment?.name==='stored.txt').length,1);
  await page.route(post, route=>route.request().method()==='POST'?route.abort():route.continue());
  const editor=page.getByRole('textbox',{name:'Сообщение',exact:true});
  await editor.fill('Убрать после сбоя');
  await editor.press('Enter');
  await page.locator('.send-actions').getByText('Убрать').click();
  await expect(page.locator('.retry-send')).toHaveCount(0);
  await page.reload();
  await select('bob');
  await expect(page.locator('.pending-message')).toHaveCount(0);
});

test('Switching accounts during upload keeps the file and logout clears only the signed-out owner',async t=>{
  const {page,select,editor}=await chat(t);
  const switchSession = session => page.evaluate(async value => {
    const {saveSession}=await import('/src/session.mjs');
    await saveSession(value);
  },session);
  const queue=owner=>page.evaluate(async id=>{
    const {restorePending}=await import('/src/outgoing.mjs');
    return (await restorePending(id)).map(item=>item.snapshot.file?.name||item.snapshot.text);
  },owner);
  let pending;
  await page.route('**/api/uploads',r=>{pending=r;});
  await page.getByLabel('Выбрать файл',{exact:true}).setInputFiles({
    name:'switch.txt',mimeType:'text/plain',buffer:Buffer.from('content')
  });
  await page.getByRole('button',{name:'Отправить сообщение',exact:true}).click();
  await expect.poll(()=>!!pending).toBe(true);
  await switchSession(bob);
  await select('alice');
  await pending.abort().catch(()=>{});
  await expect(page.locator('.upload-card')).toHaveCount(0);
  assert.deepEqual(await queue(alice.user.id),['switch.txt']);
  const path='**/api/chats/'+a.id+'/messages';
  await page.route(path,route=>route.request().method()==='POST'?route.abort():route.continue());
  await editor.fill('Удалить при выходе');
  await editor.press('Enter');
  await expect(page.locator('.retry-send')).toBeVisible();
  assert.deepEqual(await queue(bob.user.id),['Удалить при выходе']);
  await page.route('**/api/auth/clear',route=>route.fulfill({json:{}}));
  await page.evaluate(async()=>{
    const {clearStoredSession}=await import('/src/session.mjs');
    clearStoredSession();
  });
  await expect.poll(()=>queue(bob.user.id)).toEqual([]);
  await switchSession(alice);
  await select('bob');
  await expect(page.getByRole('button',{name:'Повторить отправку switch.txt'})).toBeVisible();
  assert.deepEqual(await queue(alice.user.id),['switch.txt']);
});

test('Retrying a forward after reload keeps its original target and never duplicates a lost acknowledgement', async t => {
  // The reconnect test inserts over a page of messages into this same conversation.
  const source = await request('/chats/' + a.id + '/messages', {text: 'Для пересылки', client_id: crypto.randomUUID().replaceAll('-', '')});
  const {page, select} = await chat(t);
  const transactions = [];
  await page.route('**/api/messages/' + source.id + '/forward', async route => {
    transactions.push(route.request().postDataJSON());
    if (transactions.length > 1) return route.continue();
    const response = await route.fetch();
    assert.equal(response.status(), 201);
    await route.abort();
  });
  await page.locator('#message-' + source.id).click({button: 'right'});
  await page.getByRole('menuitem', {name: 'Переслать', exact: true}).click();
  await page.getByRole('dialog', {name: 'Переслать сообщение'}).locator('.forward-targets button')
    .filter({hasText: 'continuity_clara'}).click();
  await select('clara');
  const retry = page.getByRole('button', {name: 'Повторить отправку', exact: true});
  await expect(retry).toBeVisible({timeout: 15000});
  await page.reload();
  await select('bob');
  await expect(retry).toHaveCount(0);
  await select('clara');
  await retry.click();
  await expect(retry).toHaveCount(0);
  assert.equal(transactions.length, 2);
  assert.ok(transactions[0].client_id);
  assert.equal(transactions[0].chat_id, b.id);
  assert.deepEqual(transactions[1], transactions[0]);
  const count = app.db.prepare('SELECT count(*) AS n FROM messages WHERE chat_id=? AND forward_source=?').get(b.id, source.id);
  assert.equal(count.n, 1);
});
