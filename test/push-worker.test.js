const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const worker = fs.readFileSync(require('node:path').resolve(__dirname, './push-worker.fixture.js'), 'utf8');
function setup(owner) {
  const handlers = {}, notifications = [], opened = [];
  const self = {addEventListener: (name, callback) => {handlers[name] = callback;}, registration: {showNotification: async (...args) => notifications.push(args)}, location: {origin: 'http://localhost:3001'}, clients: {matchAll: async () => [], openWindow: async url => opened.push(url)}};
  vm.runInNewContext(worker, {self, URL, Response, caches: {open: async () => ({match: async () => new Response(owner)})}});
  return {handlers, notifications, opened};
}
test('service worker displays push without an open page and ignores another account', async () => {
  const {handlers, notifications} = setup('user');
  let work;
  handlers.push({data: {json: () => ({recipient: 'user', id: 'n', title: 'New update', body: 'Details'})}, waitUntil: promise => {work = promise;}});
  await work; assert.equal(notifications.length, 1); assert.equal(notifications[0][1].tag, 'justfai-n');
  handlers.push({data: {json: () => ({recipient: 'other', id: 'private', title: 'Private'})}, waitUntil: promise => {work = promise;}});
  await work; assert.equal(notifications.length, 1);
});
test('click opens this portal notifications page, ignoring external URLs in the payload', async () => {
  const {handlers, opened} = setup('user'); let work;
  handlers.notificationclick({notification: {close() {}, data: {url: 'https://evil.test'}}, waitUntil: promise => {work = promise;}});
  await work; assert.deepEqual(opened, ['http://localhost:3001/notifications']);
});
