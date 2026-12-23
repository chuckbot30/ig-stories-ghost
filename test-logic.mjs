// Проверка логики решателя вне Safari: node test-logic.mjs
import fs from 'node:fs';

const noop = () => {};
class BlobStub {
  constructor(parts, opts) { this.__parts = parts; this.type = (opts && opts.type) || ''; }
  text() { return Promise.resolve(this.__parts.join('')); }
}

const listeners = [];
const el = () => {
  const attrs = new Map();
  const node = {
    style: {}, appendChild: noop, addEventListener: noop, remove: noop, contains: () => true,
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    querySelector: () => el(),
    textContent: '', innerHTML: ''
  };
  return node;
};

const windowStub = {
  __igGhostLoaded: false,
  fetch: () => Promise.resolve({ text: () => Promise.resolve('real') }),
  Blob: BlobStub,
  XMLHttpRequest: function () {},
  Response: function (b) { this.body = b; },
  addEventListener: noop
};
windowStub.XMLHttpRequest.prototype = { open: noop, send: noop, setRequestHeader: noop };
windowStub.navigator = { sendBeacon: () => true };

globalThis.window = windowStub;
globalThis.document = {
  readyState: 'complete', body: el(), createElement: el, addEventListener: noop
};
// navigator в Node 24 уже есть и только на чтение — подменяем содержимое
if (globalThis.navigator) {
  try { Object.defineProperty(globalThis.navigator, 'sendBeacon', { value: windowStub.navigator.sendBeacon, configurable: true }); } catch (e) {}
}
globalThis.localStorage = { getItem: () => null, setItem: noop };
globalThis.Response = windowStub.Response;
globalThis.fetch = windowStub.fetch;

const file = fs.readFileSync(new URL('./ig-stories-ghost.user.js', import.meta.url), 'utf8');

// Рабочий код лежит внутри String.raw`...` — достаём его и выполняем как страница.
const open = file.indexOf('String.raw`') + 'String.raw`'.length;
const close = file.lastIndexOf('\n`;');
const src = file.slice(open, close);

// eslint-disable-next-line no-new-func
new Function('window', 'document', 'navigator', 'localStorage', 'Response', 'fetch', 'Blob', 'XMLHttpRequest', src)(
  windowStub, globalThis.document, globalThis.navigator, globalThis.localStorage,
  globalThis.Response, globalThis.fetch, BlobStub, globalThis.XMLHttpRequest
);

const t = windowStub.__igGhostTest;
if (!t) throw new Error('нет __igGhostTest');

const cases = [
  ['пустой POST без тела', 'https://www.instagram.com/api/v1/media/123/seen/', ''],
  ['JSON-пачка, где последняя операция — просмотр', 'https://www.instagram.com/graphql/query', JSON.stringify([
    { fb_api_req_friendly_name: 'PolarisStoriesTrayQuery', variables: { id: 1 } },
    { fb_api_req_friendly_name: 'PolarisStoriesSeen', variables: { viewSeenAt: 1700000000 } }
  ])],
  ['пачка только из просмотра', 'https://www.instagram.com/graphql/query', JSON.stringify([
    { fb_api_req_friendly_name: 'useStoriesSeen', variables: { viewSeenAt: 1 } }
  ])],
  ['без отметки просмотра', 'https://www.instagram.com/graphql/query', JSON.stringify([
    { fb_api_req_friendly_name: 'PolarisStoriesTrayQuery', variables: { id: 1 } }
  ])],
  ['form-encoded пачка', 'https://www.instagram.com/graphql/query',
    'queries=' + encodeURIComponent(JSON.stringify([
      { fb_api_req_friendly_name: 'PolarisStoriesTray', doc_id: '1' },
      { fb_api_req_friendly_name: 'PolarisStoriesSeen', doc_id: '2' }
    ])) + '&server_timestamps=true'],
  ['одиночная операция просмотра (как в реальной ленте)', 'https://www.instagram.com/api/graphql',
    'av=17841&__a=1&fb_api_caller_class=RelayModern&fb_api_req_friendly_name=PolarisStoriesV3SeenMutation&variables=' +
    encodeURIComponent(JSON.stringify({ reelId: '7217650357', reelMediaId: '4057822081230991430' })) + '&server_timestamps=true'],
  ['одиночная операция чтения', 'https://www.instagram.com/api/graphql',
    'av=17841&fb_api_req_friendly_name=PolarisStoriesV3ReelPageGalleryPaginationQuery&variables=' +
    encodeURIComponent(JSON.stringify({ after: '7217650357' }))]
];

for (const [name, url, body] of cases) {
  const r = t.decide(url, body);
  const after = r.body ? r.body.length : 0;
  console.log([name, '->', r.action, 'body:', after].join(' | '));
}

// ключевые проверки
const seen = t.strip(cases[1][2]);
console.log('вырезано операций:', seen.removed, 'осталось:', seen.left);
if (seen.removed !== 1 || seen.left !== 1) throw new Error('не вырезалось');
const only = t.strip(cases[2][2]);
if (only.left !== 0) throw new Error('должно остаться 0');

const real = t.decide(cases[5][1], cases[5][2]);
if (real.action !== 'drop') throw new Error('одиночная операция просмотра должна отбрасываться, а не ' + real.action);
const read = t.decide(cases[6][1], cases[6][2]);
if (read.action !== 'pass') throw new Error('чтение ленты должно проходить, а не ' + read.action);
console.log('OK');
process.exit(0);
