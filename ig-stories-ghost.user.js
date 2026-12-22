// ==UserScript==
// @name         IG Stories Ghost — невидимый просмотр сторис
// @namespace    ig-stories-ghost
// @version      1.3.1
// @description  Вырезает из запросов Instagram отметку «просмотрено», поэтому ты не попадаешь в список зрителей. Работает и на закрытых аккаунтах, где уже подписан. Панель диагностики.
// @author       local
// @match        https://www.instagram.com/*
// @match        https://instagram.com/*
// @run-at       document-start
// @inject-into  page
// @noframes
// @grant        none
// @license      MIT
// ==/UserScript==

/*
  УСТАНОВКА (iPhone, Safari):
  1) Userscripts из App Store → Настройки → Safari → Расширения → Userscripts → включить,
     затем в Safari «аA» → Userscripts → instagram.com → «Всегда разрешать».
  2) Открыть instagram.com в Safari, войти, обновить страницу.

  ПРОВЕРКА: долгий тап по кнопке → «Прогнать тест». Все три строки должны стать OK.
  Потом открыть чужую сторис и обновить страницу — кружок автора должен остаться серым? Нет,
  НЕпросмотренным.

  ВАЖНО: Instagram отправляет отметку просмотра пачкой вместе с запросами следующей сторис.
  Поэтому скрипт не глушит весь запрос целиком, а вырезает из пачки только операцию «просмотрено».
*/

(function () {
  'use strict';

  if (window.__igGhostLoaded) return;
  window.__igGhostLoaded = true;

  var STORE_KEY = 'igghost:on';
  var DUMP_KEY = 'igghost:dump';
  var VERSION = '1.3.1';
  var state = { on: true, dump: false };
  try {
    state.on = localStorage.getItem(STORE_KEY) !== '0';
    state.dump = localStorage.getItem(DUMP_KEY) === '1';
  } catch (e) {}

  var STATS = { seen: 0, stripped: 0, dropped: 0, passed: 0 };

  /* ------------------------------------------------------------------ */
  /*  Признаки отметки «просмотрено»                                    */
  /* ------------------------------------------------------------------ */

  var MARKERS = [
    'viewseenat',
    'usestoriesseen',
    'polarisstoriesseen',
    'markstoryseen',
    'stories_seen',
    'story_seen',
    'seen_story',
    'storyseen',
    'seenat',
    'storiesviewed',
    'storyviewed',
    'viewedstory',
    'seen_by',
    'reel_seen',
    'reels_seen'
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
           /\/seen\/$/i.test(u) ||
           /stories_seen/i.test(u);
  }

  function isBatchUrl(url) {
    return /graphql/i.test(String(url || ''));
  }

  /* ------------------------------------------------------------------ */
  /*  Вырезание операции из пачки запросов                              */
  /* ------------------------------------------------------------------ */

  // Возвращает { body, removed, left } либо null, если формат незнаком.
  function stripFromBatch(text) {
    var trimmed = String(text).trim();
    if (!trimmed) return null;

    // Формат 1: JSON-массив операций.
    if (trimmed.charAt(0) === '[') {
      try {
        var arr = JSON.parse(trimmed);
        if (!Array.isArray(arr)) return null;
        var kept = arr.filter(function (op) { return !looksSeen(JSON.stringify(op)); });
        if (kept.length === arr.length) return { body: text, removed: 0, left: arr.length };
        return {
          body: JSON.stringify(kept),
          removed: arr.length - kept.length,
          left: kept.length
        };
      } catch (e) {
        return null;
      }
    }

    // Формат 2: form-data с параметром queries.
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
        return {
          body: params.toString(),
          removed: list.length - survivors.length,
          left: survivors.length
        };
      } catch (e) {
        return null;
      }
    }

    return null;
  }

  /* ------------------------------------------------------------------ */
  /*  Журнал                                                            */
  /* ------------------------------------------------------------------ */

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
    return 'увидено: ' + STATS.seen + ' · вырезано: ' + STATS.stripped +
      ' · отброшено: ' + STATS.dropped + ' · пропущено: ' + STATS.passed;
  }

  /* ------------------------------------------------------------------ */
  /*  Решение: что делать с запросом                                    */
  /* ------------------------------------------------------------------ */

  // Возвращает { action: 'pass'|'drop'|'strip', body }
  function decide(url, body) {
    STATS.seen++;
    if (state.dump) {
      addLog('REQ', String(url).split('?')[0] + ' :: ' + textOf(body).slice(0, 220));
    }
    if (isSeenUrl(url)) {
      var t0 = textOf(body);
      if (!t0) return { action: 'drop', body: body };
      return { action: 'strip', body: t0 };
    }
    if (isBatchUrl(url)) {
      var text = textOf(body);
      var res = stripFromBatch(text);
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

  /* ------------------------------------------------------------------ */
  /*  Перехват fetch / XHR / sendBeacon                                 */
  /* ------------------------------------------------------------------ */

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
            addLog('STRIP', url.split('?')[0] + ' → ' + String(verdict.body).slice(0, 120));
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
  } catch (e) {}

  try {
    var XHR = window.XMLHttpRequest;
    var origOpen = XHR.prototype.open;
    var origSend = XHR.prototype.send;
    var origSetHeader = XHR.prototype.setRequestHeader;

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
            addLog('STRIP xhr', this.__igUrl + ' → ' + String(verdict.body).slice(0, 120));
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
              var blob = new Blob([verdict.body], { type: type });
              return origBeacon.call(navigator, url, blob);
            }
            STATS.passed++;
          }
        } catch (e) {}
        return origBeacon.apply(navigator, arguments);
      };
    }
  } catch (e) {}

  /* ------------------------------------------------------------------ */
  /*  Самодиагностика                                                   */
  /* ------------------------------------------------------------------ */

  var TEST_RESULTS = { fetch: '—', xhr: '—', beacon: '—' };

  function markResult(kind, ok) {
    TEST_RESULTS[kind] = ok ? 'OK' : 'НЕ РАБОТАЕТ';
    paint();
  }

  function runTest() {
    var seenProbe = JSON.stringify([{ fb_api_req_friendly_name: 'useStoriesSeenMutation', variables: { viewSeenAt: 1 } }]);
    var probeUrl = location.origin + '/api/graphql/';

    // fetch
    try {
      fetch(probeUrl, { method: 'POST', body: seenProbe }).then(function (r) {
        return r.text();
      }).then(function (t) {
        markResult('fetch', String(t).indexOf('"data"') === 0 && String(t).length < 40);
      }).catch(function () { markResult('fetch', false); });
    } catch (e) { markResult('fetch', false); }

    // XHR — заглушённый запрос должен вернуть ответ сразу
    try {
      var x = new XMLHttpRequest();
      x.open('POST', probeUrl);
      x.onload = function () { markResult('xhr', x.getResponseHeader('Content-Type') === 'application/json'); };
      x.onerror = function () { markResult('xhr', false); };
      x.send(seenProbe);
    } catch (e) { markResult('xhr', false); }

    // beacon
    try {
      var before = STATS.seen;
      navigator.sendBeacon(probeUrl, new Blob([seenProbe], { type: 'text/plain;charset=UTF-8' }));
      markResult('beacon', STATS.seen > before);
    } catch (e) { markResult('beacon', false); }

    addLog('TEST', 'прогон самодиагностики');
  }

  /* ------------------------------------------------------------------ */
  /*  Кнопка и панель                                                   */
  /* ------------------------------------------------------------------ */

  var button = null;

  function paint() {
    if (button) {
      button.textContent = state.on ? '👻' : '🕶';
      button.style.opacity = state.on ? '1' : '0.55';
      button.style.background = state.on ? 'rgba(38,165,90,0.92)' : 'rgba(60,60,60,0.85)';
    }
    if (!panel) return;
    var st = panel.querySelector('[data-state]');
    var sb = panel.querySelector('[data-stats]');
    var lg = panel.querySelector('[data-log]');
    var tr = panel.querySelector('[data-tests]');
    var dm = panel.querySelector('[data-dump]');
    if (st) st.textContent = state.on ? 'перехват включён' : 'перехват ВЫКЛЮЧЕН';
    if (dm) {
      dm.textContent = state.dump ? 'дамп тел: вкл' : 'дамп тел: выкл';
      dm.style.color = state.dump ? '#7ee787' : '#eee';
    }
    if (sb) sb.textContent = statsLine();
    if (tr) {
      tr.innerHTML = ['fetch', 'xhr', 'beacon'].map(function (k) {
        var v = TEST_RESULTS[k];
        var color = v === 'OK' ? '#7ee787' : (v === '—' ? '#e3b341' : '#ff7b72');
        return '<div>' + k + ': <b style="color:' + color + '">' + escapeHtml(v) + '</b></div>';
      }).join('');
    }
    if (lg) {
      lg.innerHTML = LOG.length
        ? LOG.map(function (r) {
            return '<div style="margin-bottom:4px"><b>' + r.t + ' ' + escapeHtml(r.kind) + '</b><br>' +
              '<span style="color:#8ab4f8">' + escapeHtml(r.info) + '</span></div>';
          }).join('')
        : '<div style="color:#888">пусто — открой сторис</div>';
    }
  }

  function toggle() {
    state.on = !state.on;
    try { localStorage.setItem(STORE_KEY, state.on ? '1' : '0'); } catch (e) {}
    addLog(state.on ? 'ON' : 'OFF', 'переключатель');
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

    // Проверяем, видны ли наши перехваты самому сайту: инлайн-скрипт выполняется в мире страницы.
    var pageHook = (function () {
      try {
        var s = document.createElement('script');
        s.textContent = "(function(){try{var f=window.fetch;document.documentElement.setAttribute('data-igghost-hook',(f&&f.__igGhost)?'1':'0')}catch(e){document.documentElement.setAttribute('data-igghost-hook','err')}})()";
        document.documentElement.appendChild(s);
        s.remove();
        return document.documentElement.getAttribute('data-igghost-hook');
      } catch (e) {
        return null;
      }
    })();
    var diag = button.getAttribute('data-diag') || '';
    if (pageHook === '1') diag = 'хук виден странице: да';
    else if (pageHook === '0') diag = 'хук НЕ виден странице (изолят)';
    else if (pageHook === 'err') diag = 'инлайн-скрипт заблокирован CSP';
    button.setAttribute('data-diag', diag);

    document.addEventListener('keydown', function (e) {
      if ((e.key === 'g' || e.key === 'G' || e.key === 'п' || e.key === 'П') &&
          !e.ctrlKey && !e.metaKey && !e.altKey) {
        var t = e.target;
        if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
        toggle();
      }
    });

    setInterval(function () {
      if (button && !document.body.contains(button)) document.body.appendChild(button);
      if (panel && !document.body.contains(panel)) { panel = null; }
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
      '<span style="color:#666">v' + VERSION + '</span>' +
      '<span data-close style="padding:2px 8px;border:1px solid #555;border-radius:6px">закрыть</span>' +
      '</div>' +
      '<div data-stats style="color:#8ab4f8;margin-bottom:8px"></div>' +
      '<div data-hook style="margin-bottom:6px;color:#e3b341">' +
        escapeHtml(button ? button.getAttribute('data-diag') || 'проверка мира: нет данных' : '') +
      '</div>' +
      '<div data-tests style="margin-bottom:8px"></div>' +
      '<div style="display:flex;gap:6px;margin-bottom:10px">' +
      '<span data-test-run style="padding:4px 10px;border:1px solid #555;border-radius:6px">прогнать тест</span>' +
      '<span data-toggle style="padding:4px 10px;border:1px solid #555;border-radius:6px">вкл/выкл</span>' +
      '<span data-dump style="padding:4px 10px;border:1px solid #555;border-radius:6px"></span>' +
      '<span data-clear style="padding:4px 10px;border:1px solid #555;border-radius:6px">очистить</span>' +
      '</div>' +
      '<div style="border-top:1px solid #333;padding-top:8px" data-log></div>';

    panel.querySelector('[data-close]').addEventListener('click', showPanel);
    panel.querySelector('[data-test-run]').addEventListener('click', runTest);
    panel.querySelector('[data-toggle]').addEventListener('click', toggle);
    panel.querySelector('[data-clear]').addEventListener('click', function () {
      LOG = [];
      paint();
    });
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

  // Отладочный доступ к решателю (для проверки логики вне Safari).
  try {
    window.__igGhostTest = {
      decide: decide,
      strip: stripFromBatch,
      looksSeen: looksSeen
    };
  } catch (e) {}
})();
