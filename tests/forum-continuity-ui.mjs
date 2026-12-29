import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium, expect} from '../client/node_modules/@playwright/test/index.mjs';
import {createServer} from '../client/node_modules/vite/dist/node/index.js';
import {createApp, fixtureFetch} from './phone-fixture.mjs';

test('The combined forum feed applies live edits and deletions outside the latest page', async t => {
  const uploads = mkdtempSync(join(tmpdir(), 'volna-forum-feed-'));
  const origins = [];
  const app = createApp({database: ':memory:', uploads, origins});
  let browser, vite;
  t.after(async () => {
    await browser?.close();
    await vite?.close();
    await app.close();
    rmSync(uploads, {recursive: true, force: true});
  });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const api = 'http://127.0.0.1:' + app.server.address().port;
  const root = new URL('../client/', import.meta.url).pathname;
  vite = await createServer({root, logLevel: 'error', server: {
    host: '127.0.0.1', port: 5789, proxy: {'/api': api}, hmr: false, watch: null
  }});
  await vite.listen();
  origins.push('http://127.0.0.1:' + vite.httpServer.address().port);
  async function post(path, data, token = '') {
    const response = await fixtureFetch(api + '/api' + path, {
      method: 'POST', headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + token},
      body: JSON.stringify(data)
    });
    assert.ok(response.ok, await response.clone().text());
    return response.json();
  }
  const owner = await post('/register', {username: 'forum_writer'});
  const reader = await post('/register', {username: 'forum_reader'});
  const group = await post('/communities', {kind: 'group', title: 'Проверка форума', client_id: crypto.randomUUID()}, owner.token);
  await post(`/communities/${group.id}/add`, {user_id: reader.user.id}, owner.token);
  const topic = await post(`/groups/${group.id}/topics`, {name: 'Обсуждения'}, owner.token);
  await post(`/groups/${group.id}/topics/settings`, {layout: 'tabs'}, owner.token);
  const old = await post(`/chats/${topic.id}/messages`, {client_id: crypto.randomUUID(), text: 'Старый вариант'}, owner.token);
  // A refresh of the latest 50 rows cannot supply the edited row or its deletion.
  const insert = app.db.prepare('INSERT INTO messages(chat_id, sender_id, text, client_id, created_at) VALUES (?, ?, ?, ?, ?)');
  for (let i = 1; i <= 55; i++) {
    insert.run(i % 2 ? group.id : topic.id, owner.user.id, 'Запись ' + i, crypto.randomUUID(), new Date().toISOString());
  }
  browser = await chromium.launch({executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || '/usr/bin/chromium'});
  const page = await browser.newPage({viewport: {width: 1220, height: 840}, reducedMotion: 'reduce'});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('volna.notification.onboarding.done', 'true'));
  await page.route('**/api/auth/accounts', r => r.fulfill({json: {accounts: []}}));
  await page.route('**/api/auth/refresh', r => r.fulfill({json: reader}));
  const connected = page.waitForResponse(r => r.url().endsWith('/api/events') && r.ok());
  await page.goto(origins[0] + '/app');
  await connected;
  await page.locator('.chat-row').filter({hasText: 'Проверка форума'}).click();
  const all = page.getByRole('navigation', {name: 'Темы группы'}).getByRole('button', {name: 'Все', exact: true});
  await all.click();
  await expect(all).toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', {name: 'Более ранние сообщения'}).click();
  const message = page.locator('#message-' + old.id);
  await expect(message).toContainText('Старый вариант');
  await post(`/messages/${old.id}/edit`, {text: 'Исправленный вариант'}, owner.token);
  await expect(message).toContainText('Исправленный вариант');
  await post(`/messages/${old.id}/delete`, {}, owner.token);
  await expect(message).toHaveCount(0);
  await expect(page.locator('.messages .message-row')).toHaveCount(55);
  await expect(all).toHaveAttribute('aria-current', 'page');
  assert.deepEqual(errors, []);
});
