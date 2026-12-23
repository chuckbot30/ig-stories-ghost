// ==UserScript==
// @name         IG Stories Ghost вЂ” РЅРµРІРёРґРёРјС‹Р№ РїСЂРѕСЃРјРѕС‚СЂ СЃС‚РѕСЂРёСЃ
// @namespace    ig-stories-ghost
// @version      1.5.0
// @description  Р’С‹СЂРµР·Р°РµС‚ РёР· Р·Р°РїСЂРѕСЃРѕРІ Instagram РѕС‚РјРµС‚РєСѓ В«РїСЂРѕСЃРјРѕС‚СЂРµРЅРѕВ», РїРѕСЌС‚РѕРјСѓ С‚С‹ РЅРµ РїРѕРїР°РґР°РµС€СЊ РІ СЃРїРёСЃРѕРє Р·СЂРёС‚РµР»РµР№. Р Р°Р±РѕС‚Р°РµС‚ Рё РЅР° Р·Р°РєСЂС‹С‚С‹С… Р°РєРєР°СѓРЅС‚Р°С…, РіРґРµ СѓР¶Рµ РїРѕРґРїРёСЃР°РЅ. РџР°РЅРµР»СЊ РґРёР°РіРЅРѕСЃС‚РёРєРё.
// @author       local
// @match        https://www.instagram.com/*
// @match        https://instagram.com/*
// @run-at       document-start
// @noframes
// @grant        none
// @license      MIT
// ==/UserScript==

/*
  РЈРЎРўР РћР™РЎРўР’Рћ
  Р Р°СЃС€РёСЂРµРЅРёСЏ Safari РІС‹РїРѕР»РЅСЏСЋС‚ userscript РІ РёР·РѕР»РёСЂРѕРІР°РЅРЅРѕРј РјРёСЂРµ: DOM РѕР±С‰РёР№, Р° window Рё fetch СЃРІРѕРё.
  РџРѕРґРјРµРЅР° fetch РІ РёР·РѕР»РёСЂРѕРІР°РЅРЅРѕРј РјРёСЂРµ СЃС‚СЂР°РЅРёС†Рµ РЅРµ РІРёРґРЅР°, РїРѕСЌС‚РѕРјСѓ РІРµСЃСЊ СЂР°Р±РѕС‡РёР№ РєРѕРґ Р·РґРµСЃСЊ
  Р·Р°РІРѕСЂР°С‡РёРІР°РµС‚СЃСЏ РІ СЃС‚СЂРѕРєСѓ PAGE_SRC Рё Р·Р°РїСѓСЃРєР°РµС‚СЃСЏ СѓР¶Рµ РІ РјРёСЂРµ СЃС‚СЂР°РЅРёС†С‹. Р—Р°РїСѓСЃРє вЂ” С‡РµСЂРµР· blob: URL,
  РїРѕС‚РѕРјСѓ С‡С‚Рѕ CSP РРЅСЃС‚Р°РіСЂР°РјР° Р·Р°РїСЂРµС‰Р°РµС‚ РёРЅР»Р°Р№РЅРѕРІС‹Рµ СЃРєСЂРёРїС‚С‹ Р±РµР· nonce, РЅРѕ blob: РІ script-src СЂР°Р·СЂРµС€С‘РЅ.
  Р­С‚РѕС‚ С„Р°Р№Р» РІ РёР·РѕР»РёСЂРѕРІР°РЅРЅРѕРј РјРёСЂРµ С‚РѕР»СЊРєРѕ РІРЅРµРґСЂСЏРµС‚ PAGE_SRC Рё СЃС‚РѕСЂРѕР¶РёС‚, С‡С‚Рѕ С‚РѕС‚ РґРµР№СЃС‚РІРёС‚РµР»СЊРЅРѕ СЃС‚Р°СЂС‚РѕРІР°Р».

  РЈРЎРўРђРќРћР’РљРђ (iPhone, Safari): Userscripts РёР· App Store в†’ РќР°СЃС‚СЂРѕР№РєРё в†’ Safari в†’ Р Р°СЃС€РёСЂРµРЅРёСЏ в†’ РІРєР»СЋС‡РёС‚СЊ.
  Р—Р°С‚РµРј РѕС‚РєСЂС‹С‚СЊ instagram.com РІ Safari, РІРѕР№С‚Рё, РѕР±РЅРѕРІРёС‚СЊ СЃС‚СЂР°РЅРёС†Сѓ.
*/

(function () {
  'use strict';

  if (window.__igGhostLoader) return;
  window.__igGhostLoader = true;

  var PAGE_SRC = String.raw`
(function () {
  'use strict';
  if (window.__igGhostPage) return;
  window.__igGhostPage = true;
  try { document.documentElement.setAttribute('data-igghost', '1'); } catch (e) {}

  var STORE_KEY = 'igghost:on';
  var DUMP_KEY = 'igghost:dump';
  var VERSION = '1.5.0';
  var state = { on: true, dump: true };
  try {
    state.on = localStorage.getItem(STORE_KEY) !== '0';
    state.dump = localStorage.getItem(DUMP_KEY) !== '0';
  } catch (e) {}

  var STATS = { seen: 0, stripped: 0, dropped: 0, passed: 0 };

  var MARKERS = [
    'viewseenat', 'usestoriesseen', 'polarisstoriesseen', 'markstoryseen',
    'stories_seen', 'story_seen', 'seen_story', 'storyseen', 'seenat',
    'storiesviewed', 'storyviewed', 'viewedstory', 'seen_by', 'reel_seen', 'reels_seen'
  ];

  function textOf(body) {
    if (!body) return '';
    try {
      if (typeof body === 'string') return body;
      if (body.__igGhostText) return body.__igGhostText;
      if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) return body.toString();
      if (typeof FormData !== 'undefined' && body instanceof FormData) {
        var out = '';
        body.forEach(function (v, k) { out += k + '=' + (typeof v === 'string' ? v : '') + '&'; });
        return out;
      }
      if (typeof body === 'object') return JSON.stringify(body);
    } catch (e) {}
    return '';
  }

  function looksSeen(text) {
    if (!text) return false;
    var hay = String(text).toLowerCase();
    for (var i = 0; i < MARKERS.length; i++) {
      if (hay.indexOf(MARKERS[i]) !== -1) return true;
    }
    return false;
  }

  function isSeenUrl(url) {
    var u = String(url || '').split('?')[0];
    return /\/api\/v1\/media\/[^/]+\/seen/i.test(u) ||
           /\/seen$/i.test(u) ||
           /stories_seen/i.test(u);
  }

  function isBatchUrl(url) {
    return /graphql/i.test(String(url || ''));
  }

  // Р’С‹СЂРµР·Р°РµС‚ РѕРїРµСЂР°С†РёСЋ В«РїСЂРѕСЃРјРѕС‚СЂРµРЅРѕВ» РёР· РїР°С‡РєРё. null вЂ” С„РѕСЂРјР°С‚ РЅРµР·РЅР°РєРѕРј.
  function stripFromBatch(text) {
    var trimmed = String(text).trim();
    if (!trimmed) return null;

    if (trimmed.charAt(0) === '[') {
      try {
        var arr = JSON.parse(trimmed);
        if (!Array.isArray(arr)) return null;
        var kept = arr.filter(function (op) { return !looksSeen(JSON.stringify(op)); });
        if (kept.length === arr.length) return { body: text, removed: 0, left: arr.length };
        return { body: JSON.stringify(kept), removed: arr.length - kept.length, left: kept.length };
      } catch (e) {
        return null;
      }
    }

    if (trimmed.indexOf('queries=') !== -1 && typeof URLSearchParams !== 'undefined') {
      try {
        var params = new URLSearchParams(trimmed);
        var raw = params.get('queries');
        if (!raw) return null;
        var list = JSON.parse(raw);
        if (!Array.isArray(list)) return null;
        var survivors = list.filter(function (op) { return !looksSeen(JSON.stringify(op)); });
        if (survivors.length === list.length) return { body: text, removed: 0, left: list.length };
        params.set('queries', JSON.stringify(survivors));
        return { body: params.toString(), removed: list.length - survivors.length, left: survivors.length };
      } catch (e) {
        return null;
      }
    }

    return null;
  }

  var LOG = [];
  var panel = null;

  function addLog(kind, info) {
    LOG.unshift({ t: new Date().toLocaleTimeString('ru-RU'), kind: kind, info: String(info || '').slice(0, 200) });
    if (LOG.length > 40) LOG.pop();
    paint();
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function statsLine() {
    return 'СѓРІРёРґРµРЅРѕ: ' + STATS.seen + ' В· РІС‹СЂРµР·Р°РЅРѕ: ' + STATS.stripped +
      ' В· РѕС‚Р±СЂРѕС€РµРЅРѕ: ' + STATS.dropped + ' В· РїСЂРѕРїСѓС‰РµРЅРѕ: ' + STATS.passed;
  }

  function decide(url, body) {
    STATS.seen++;
    if (state.dump) addLog('REQ', String(url).split('?')[0] + ' :: ' + textOf(body).slice(0, 220));
    if (isSeenUrl(url)) {
      var t0 = textOf(body);
      if (!t0) return { action: 'drop', body: body };
      return { action: 'strip', body: t0 };
    }
    if (isBatchUrl(url)) {
      var res = stripFromBatch(textOf(body));
      if (res && res.removed > 0) {
        if (res.left === 0) return { action: 'drop', body: body };
        return { action: 'strip', body: res.body };
      }
      return { action: 'pass', body: body };
    }
    return { action: 'pass', body: body };
  }

  var FAKE = '{"data":{},"status":"ok"}';

  function fakeResponse() {
    return new Response(FAKE, { status: 200, headers: { 'Content-Type': 'application/json' } });
  }

  try {
    var origFetch = window.fetch;
    window.fetch = function (input, init) {
      try {
        var url = typeof input === 'string' ? input : (input && input.url) || '';
        if (state.on) {
          var verdict = decide(url, init && init.body);
          if (verdict.action === 'drop') {
            STATS.dropped++;
            addLog('DROP', url.split('?')[0]);
            return Promise.resolve(fakeResponse());
          }
          if (verdict.action === 'strip') {
            STATS.stripped++;
            addLog('STRIP', url.split('?')[0] + ' в†’ ' + String(verdict.body).slice(0, 120));
            var opts = init || {};
            opts.body = verdict.body;
            return origFetch.call(this, input, opts);
          }
          STATS.passed++;
        }
      } catch (e) {}
      return origFetch.apply(this, arguments);
    };
    try { window.fetch.__igGhost = true; } catch (e) {}
    try { document.documentElement.setAttribute('data-igghost-hooked', '1'); } catch (e) {}
  } catch (e) {}

  try {
    var XHR = window.XMLHttpRequest;
    var origOpen = XHR.prototype.open;
    var origSend = XHR.prototype.send;

    XHR.prototype.open = function (method, url) {
      try { this.__igUrl = url; this.__igMethod = method; } catch (e) {}
      return origOpen.apply(this, arguments);
    };

    XHR.prototype.send = function (body) {
      try {
        if (state.on && this.__igMethod && String(this.__igMethod).toUpperCase() === 'POST') {
          var verdict = decide(this.__igUrl, body);
          if (verdict.action === 'drop') {
            STATS.dropped++;
            addLog('DROP xhr', this.__igUrl);
            var self = this;
            Object.defineProperty(self, 'readyState', { value: 4, configurable: true });
            Object.defineProperty(self, 'status', { value: 200, configurable: true });
            Object.defineProperty(self, 'responseText', { value: FAKE, configurable: true });
            Object.defineProperty(self, 'response', { value: FAKE, configurable: true });
            Object.defineProperty(self, 'getResponseHeader', {
              value: function (name) {
                return String(name).toLowerCase() === 'content-type' ? 'application/json' : null;
              },
              configurable: true
            });
            setTimeout(function () {
              try {
                self.dispatchEvent(new Event('readystatechange'));
                self.dispatchEvent(new Event('load'));
                self.dispatchEvent(new Event('loadend'));
              } catch (e) {}
            }, 0);
            return;
          }
          if (verdict.action === 'strip') {
            STATS.stripped++;
            addLog('STRIP xhr', this.__igUrl + ' в†’ ' + String(verdict.body).slice(0, 120));
            return origSend.call(this, verdict.body);
          }
          STATS.passed++;
        }
      } catch (e) {}
      return origSend.apply(this, arguments);
    };
  } catch (e) {}

  try {
    var origBeacon = navigator.sendBeacon;
    if (origBeacon) {
      navigator.sendBeacon = function (url, data) {
        try {
          if (state.on) {
            var verdict = decide(url, data);
            if (verdict.action === 'drop') {
              STATS.dropped++;
              addLog('DROP beacon', String(url).split('?')[0]);
              return true;
            }
            if (verdict.action === 'strip') {
              STATS.stripped++;
              addLog('STRIP beacon', String(url).split('?')[0]);
              var type = (data && data.type) || 'text/plain;charset=UTF-8';
              return origBeacon.call(navigator, url, new Blob([verdict.body], { type: type }));
            }
            STATS.passed++;
          }
        } catch (e) {}
        return origBeacon.apply(navigator, arguments);
      };
    }
  } catch (e) {}

  var TEST_RESULTS = { fetch: 'вЂ”', xhr: 'вЂ”', beacon: 'вЂ”' };

  function markResult(kind, ok) {
    TEST_RESULTS[kind] = ok ? 'OK' : 'РќР• Р РђР‘РћРўРђР•Рў';
    paint();
  }

  function runTest() {
    var probe = JSON.stringify([{ fb_api_req_friendly_name: 'useStoriesSeenMutation', variables: { viewSeenAt: 1 } }]);
    var url = location.origin + '/api/graphql/';

    try {
      fetch(url, { method: 'POST', body: probe }).then(function (r) {
        return r.text();
      }).then(function (t) {
        markResult('fetch', String(t).indexOf('"data"') === 0 && String(t).length < 40);
      }).catch(function () { markResult('fetch', false); });
    } catch (e) { markResult('fetch', false); }

    try {
      var x = new XMLHttpRequest();
      x.open('POST', url);
      x.onload = function () { markResult('xhr', x.getResponseHeader('Content-Type') === 'application/json'); };
      x.onerror = function () { markResult('xhr', false); };
      x.send(probe);
    } catch (e) { markResult('xhr', false); }

    try {
      var before = STATS.seen;
      navigator.sendBeacon(url, new Blob([probe], { type: 'text/plain;charset=UTF-8' }));
      markResult('beacon', STATS.seen > before);
    } catch (e) { markResult('beacon', false); }

    addLog('TEST', 'РїСЂРѕРіРѕРЅ СЃР°РјРѕРґРёР°РіРЅРѕСЃС‚РёРєРё');
  }

  var button = null;

  function paint() {
    if (button) {
      button.textContent = state.on ? 'рџ‘»' : 'рџ•¶';
      button.style.opacity = state.on ? '1' : '0.55';
      button.style.background = state.on ? 'rgba(38,165,90,0.92)' : 'rgba(60,60,60,0.85)';
    }
    if (!panel) return;
    var st = panel.querySelector('[data-state]');
    var sb = panel.querySelector('[data-stats]');
    var lg = panel.querySelector('[data-log]');
    var tr = panel.querySelector('[data-tests]');
    var dm = panel.querySelector('[data-dump]');
    if (st) st.textContent = state.on ? 'РїРµСЂРµС…РІР°С‚ РІРєР»СЋС‡С‘РЅ' : 'РїРµСЂРµС…РІР°С‚ Р’Р«РљР›Р®Р§Р•Рќ';
    if (dm) {
      dm.textContent = state.dump ? 'РґР°РјРї: РІРєР»' : 'РґР°РјРї: РІС‹РєР»';
      dm.style.color = state.dump ? '#7ee787' : '#eee';
    }
    if (sb) sb.textContent = statsLine();
    if (tr) {
      tr.innerHTML = ['fetch', 'xhr', 'beacon'].map(function (k) {
        var v = TEST_RESULTS[k];
        var color = v === 'OK' ? '#7ee787' : (v === 'вЂ”' ? '#e3b341' : '#ff7b72');
        return '<div>' + k + ': <b style="color:' + color + '">' + escapeHtml(v) + '</b></div>';
      }).join('');
    }
    if (lg) {
      lg.innerHTML = LOG.length
        ? LOG.map(function (r) {
            return '<div style="margin-bottom:4px"><b>' + r.t + ' ' + escapeHtml(r.kind) + '</b><br>' +
              '<span style="color:#8ab4f8">' + escapeHtml(r.info) + '</span></div>';
          }).join('')
        : '<div style="color:#888">РїСѓСЃС‚Рѕ вЂ” РѕС‚РєСЂРѕР№ СЃС‚РѕСЂРёСЃ</div>';
    }
  }

  function toggle() {
    state.on = !state.on;
    try { localStorage.setItem(STORE_KEY, state.on ? '1' : '0'); } catch (e) {}
    addLog(state.on ? 'ON' : 'OFF', 'РїРµСЂРµРєР»СЋС‡Р°С‚РµР»СЊ');
  }

  function buildUi() {
    if (button || !document.body) return;

    button = document.createElement('div');
    button.style.cssText = [
      'position:fixed', 'right:10px', 'bottom:96px', 'z-index:2147483647',
      'width:40px', 'height:40px', 'border-radius:50%',
      'display:flex', 'align-items:center', 'justify-content:center',
      'font-size:19px', 'line-height:1', 'color:#fff',
      'box-shadow:0 2px 8px rgba(0,0,0,0.35)',
      'user-select:none', '-webkit-user-select:none', 'cursor:pointer'
    ].join(';');

    var holdTimer = null, held = false, down = false;

    button.addEventListener('pointerdown', function () {
      down = true; held = false; clearTimeout(holdTimer);
      holdTimer = setTimeout(function () { held = true; showPanel(); }, 500);
    });

    button.addEventListener('pointerup', function (e) {
      clearTimeout(holdTimer);
      if (!down) return;
      down = false;
      e.preventDefault();
      if (!held) toggle();
    });

    button.addEventListener('pointercancel', function () {
      clearTimeout(holdTimer); down = false; held = false;
    });

    button.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    document.body.appendChild(button);
    paint();

    document.addEventListener('keydown', function (e) {
      if ((e.key === 'g' || e.key === 'G' || e.key === 'Рї' || e.key === 'Рџ') &&
          !e.ctrlKey && !e.metaKey && !e.altKey) {
        var t = e.target;
        if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
        toggle();
      }
    });

    setInterval(function () {
      if (button && !document.body.contains(button)) document.body.appendChild(button);
      if (panel && !document.body.contains(panel)) panel = null;
    }, 2500);
  }

  function showPanel() {
    if (panel) { panel.remove(); panel = null; return; }
    panel = document.createElement('div');
    panel.style.cssText = [
      'position:fixed', 'inset:auto 8px 146px 8px', 'max-height:60vh', 'overflow:auto',
      'z-index:2147483647', 'background:rgba(18,18,18,0.97)', 'color:#eee',
      'font:11px/1.45 ui-monospace,Menlo,monospace', 'padding:10px', 'border-radius:10px',
      'box-shadow:0 4px 18px rgba(0,0,0,0.5)', 'white-space:pre-wrap', 'word-break:break-all'
    ].join(';');

    panel.innerHTML =
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">' +
      '<b data-state style="color:#9ad0a5"></b>' +
      '<span style="color:#666">v' + VERSION + ' В· РјРёСЂ СЃС‚СЂР°РЅРёС†С‹</span>' +
      '<span data-close style="padding:2px 8px;border:1px solid #555;border-radius:6px">Р·Р°РєСЂС‹С‚СЊ</span>' +
      '</div>' +
      '<div data-stats style="color:#8ab4f8;margin-bottom:8px"></div>' +
      '<div data-tests style="margin-bottom:8px"></div>' +
      '<div style="display:flex;gap:6px;margin-bottom:10px">' +
      '<span data-test-run style="padding:4px 10px;border:1px solid #555;border-radius:6px">РїСЂРѕРіРЅР°С‚СЊ С‚РµСЃС‚</span>' +
      '<span data-toggle style="padding:4px 10px;border:1px solid #555;border-radius:6px">РІРєР»/РІС‹РєР»</span>' +
      '<span data-dump style="padding:4px 10px;border:1px solid #555;border-radius:6px"></span>' +
      '<span data-clear style="padding:4px 10px;border:1px solid #555;border-radius:6px">РѕС‡РёСЃС‚РёС‚СЊ</span>' +
      '</div>' +
      '<div style="border-top:1px solid #333;padding-top:8px" data-log></div>';

    panel.querySelector('[data-close]').addEventListener('click', showPanel);
    panel.querySelector('[data-test-run]').addEventListener('click', runTest);
    panel.querySelector('[data-toggle]').addEventListener('click', toggle);
    panel.querySelector('[data-clear]').addEventListener('click', function () { LOG = []; paint(); });
    panel.querySelector('[data-dump]').addEventListener('click', function () {
      state.dump = !state.dump;
      try { localStorage.setItem(DUMP_KEY, state.dump ? '1' : '0'); } catch (e) {}
      paint();
    });

    document.body.appendChild(panel);
    paint();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', buildUi);
  } else {
    buildUi();
  }

  try {
    window.__igGhostTest = { decide: decide, strip: stripFromBatch, looksSeen: looksSeen };
  } catch (e) {}
})();
`;

  /* ------------------------------------------------------------------ */
  /*  Р—Р°РіСЂСѓР·С‡РёРє: Р·Р°РїСѓСЃРєР°РµС‚ PAGE_SRC РІ РјРёСЂРµ СЃС‚СЂР°РЅРёС†С‹ Рё СЃС‚РѕСЂРѕР¶РёС‚ СЃС‚Р°СЂС‚.    */
  /* ------------------------------------------------------------------ */

  var tries = 0;
  var LOADER_VERSION = '1.5.0';

  function injectInline() {
    var donor = document.querySelector('script[nonce]');
    if (!donor) return false;
    var host = document.documentElement || document.head;
    if (!host) return false;
    var s = document.createElement('script');
    s.setAttribute('nonce', donor.getAttribute('nonce') || '');
    s.textContent = PAGE_SRC;
    s.setAttribute('data-igghost-loader', 'inline');
    host.appendChild(s);
    return true;
  }

  function injectPage() {
    if (document.documentElement && document.documentElement.getAttribute('data-igghost') === '1') return true;
    var host = document.documentElement || document.head;
    if (!host) return false;

    try {
      var s = document.createElement('script');
      var blobUrl = null;
      try {
        blobUrl = URL.createObjectURL(new Blob([PAGE_SRC], { type: 'application/javascript' }));
      } catch (e) {
        return injectInline();
      }
      if (!blobUrl) return injectInline();

      s.src = blobUrl;
      s.setAttribute('data-igghost-loader', 'blob');
      s.addEventListener('error', function () {
        // blob РЅРµ РїСЂРѕС€С‘Р» вЂ” РїСЂРѕР±СѓРµРј РёРЅР»Р°Р№РЅ СЃ nonce
        injectInline();
      });
      host.appendChild(s);
      setTimeout(function () { URL.revokeObjectURL(blobUrl); }, 15000);
      return true;
    } catch (e) {
      return injectInline();
    }
  }

  /* ------------------------------------------------------------------ */
  /*  РџР»Р°С€РєР° СЃРѕСЃС‚РѕСЏРЅРёСЏ вЂ” РІСЃРµРіРґР° РЅР° СЌРєСЂР°РЅРµ, С‡С‚РѕР±С‹ СЃР±РѕР№ РЅРµ Р±С‹Р» РјРѕР»С‡Р°Р»РёРІС‹Рј  */
  /* ------------------------------------------------------------------ */

  var chip = null;

  function chipNode() {
    if (chip && document.body && document.body.contains(chip)) return chip;
    if (!document.body) return null;
    chip = document.createElement('div');
    chip.setAttribute('data-igghost-chip', '1');
    chip.style.cssText = 'position:fixed;left:8px;bottom:90px;max-width:250px;z-index:2147483647;' +
      'font:11px/1.35 ui-monospace,Menlo,monospace;padding:6px 8px;border-radius:8px;' +
      'box-shadow:0 2px 8px rgba(0,0,0,0.4);color:#fff';
    document.body.appendChild(chip);
    return chip;
  }

  function setChip(text, bg) {
    var el = chipNode();
    if (!el) return;
    el.textContent = text;
    el.style.background = bg;
  }

  function checkState() {
    try {
      var root = document.documentElement;
      var started = root && root.getAttribute('data-igghost') === '1';
      var hooked = root && root.getAttribute('data-igghost-hooked') === '1';
      if (hooked) {
        setChip('IG Ghost: РїРµСЂРµС…РІР°С‚ СЂР°Р±РѕС‚Р°РµС‚ (v' + LOADER_VERSION + ')', 'rgba(30,120,70,0.92)');
      } else if (started) {
        setChip('IG Ghost: СЃРєСЂРёРїС‚ Р·Р°РїСѓС‰РµРЅ, РЅРѕ С…СѓРє РЅРµ РІСЃС‚Р°Р» вЂ” С‚Р°Рї', 'rgba(150,110,20,0.95)');
      } else {
        setChip('IG Ghost: РЅРµ РІРЅРµРґСЂРёР»СЃСЏ РІ СЃС‚СЂР°РЅРёС†Сѓ вЂ” С‚Р°Рї', 'rgba(140,30,30,0.95)');
      }
    } catch (e) {}
  }

  function chipHint() {
    var root = document.documentElement;
    var started = root && root.getAttribute('data-igghost') === '1';
    var hooked = root && root.getAttribute('data-igghost-hooked') === '1';
    if (hooked) {
      setChip('Р—Р°Р±Р»РѕРєРёСЂРѕРІР°РЅРѕ Р·Р°РїСЂРѕСЃРѕРІ: СЃРјРѕС‚СЂРё Р¶СѓСЂРЅР°Р» (РґРѕР»РіРёР№ С‚Р°Рї РїРѕ рџ‘»). Р•СЃР»Рё РїСѓСЃС‚Рѕ вЂ” РїРµСЂРµС…РІР°С‚ РІСЃС‚Р°Р», РЅРѕ Р·Р°РїСЂРѕСЃС‹ РґСЂСѓРіРёРµ: РІРєР»СЋС‡Рё В«РґР°РјРїВ».', 'rgba(30,120,70,0.92)');
    } else if (started) {
      setChip('РљРѕРґ СЃС‚СЂР°РЅРёС†С‹ РІС‹РїРѕР»РЅРёР»СЃСЏ, РЅРѕ window.fetch РЅРµ РїРµСЂРµРѕРїСЂРµРґРµР»РёР»СЃСЏ. РЎРєРѕСЂРµРµ РІСЃРµРіРѕ РРЅСЃС‚Р°РіСЂР°Рј СѓСЃРїРµР» СЂР°РЅСЊС€Рµ вЂ” РїРµСЂРµР·Р°РіСЂСѓР·Рё СЃС‚СЂР°РЅРёС†Сѓ.', 'rgba(150,110,20,0.95)');
    } else {
      setChip('Userscripts РЅРµ РґР°Р» РІС‹РїРѕР»РЅРёС‚СЊ СЃРєСЂРёРїС‚ РЅР° СЃС‚СЂР°РЅРёС†Рµ. РџСЂРѕРІРµСЂСЊ РґРѕСЃС‚СѓРї Рє instagram.com РІ РЅР°СЃС‚СЂРѕР№РєР°С… СЂР°СЃС€РёСЂРµРЅРёСЏ. Р•СЃР»Рё РїРѕРІС‚РѕСЂСЏРµС‚СЃСЏ вЂ” РЅСѓР¶РµРЅ РґСЂСѓРіРѕР№ РјРµРЅРµРґР¶РµСЂ (Stay, Scripting).', 'rgba(140,30,30,0.95)');
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Р–РґС‘Рј РєРѕСЂРµРЅСЊ РґРѕРєСѓРјРµРЅС‚Р°, РІРЅРµРґСЂСЏРµРј, СЃР»РµРґРёРј Р·Р° СЂРµР·СѓР»СЊС‚Р°С‚РѕРј             */
  /* ------------------------------------------------------------------ */

  function waitForRoot() {
    if (document.documentElement) {
      injectPage();
      setTimeout(loop, 300);
      return;
    }
    tries++;
    if (tries > 200) {
      setChip('IG Ghost: РґРѕРєСѓРјРµРЅС‚ С‚Р°Рє Рё РЅРµ РїРѕСЏРІРёР»СЃСЏ', 'rgba(140,30,30,0.95)');
      return;
    }
    setTimeout(waitForRoot, 20);
  }

  function loop() {
    var root = document.documentElement;
    var started = root && root.getAttribute('data-igghost') === '1';
    if (!started && tries < 220) {
      tries++;
      injectPage();
      setTimeout(loop, 400);
    } else if (started && tries < 400) {
      tries++;
      setTimeout(loop, 300);
    }
  }

  function bindChip() {
    var el = chipNode();
    if (!el) return;
    el.addEventListener('click', chipHint);
    setInterval(checkState, 1500);
    checkState();
  }

  waitForRoot();
  if (document.body) bindChip();
  else document.addEventListener('DOMContentLoaded', bindChip);
})();
