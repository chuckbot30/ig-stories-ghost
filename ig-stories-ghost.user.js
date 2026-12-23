// ==UserScript==
// @name         IG Stories Ghost — невидимый просмотр сторис
// @namespace    ig-stories-ghost
// @version      1.9.0
// @description  Вырезает из запросов Instagram отметку «просмотрено», поэтому ты не попадаешь в список зрителей. Работает и на закрытых аккаунтах, где уже подписан. Панель диагностики.
// @author       local
// @match        https://www.instagram.com/*
// @match        https://instagram.com/*
// @run-at       document-start
// @noframes
// @grant        none
// @license      MIT
// ==/UserScript==

/*
  УСТРОЙСТВО
  Расширения Safari выполняют userscript в изолированном мире: DOM общий, а window и fetch свои.
  Подмена fetch в изолированном мире странице не видна, поэтому весь рабочий код здесь
  заворачивается в строку PAGE_SRC и запускается уже в мире страницы. Запуск — через blob: URL,
  потому что CSP Инстаграма запрещает инлайновые скрипты без nonce, но blob: в script-src разрешён.
  Этот файл в изолированном мире только внедряет PAGE_SRC и сторожит, что тот действительно стартовал.

  УСТАНОВКА (iPhone, Safari): Userscripts из App Store → Настройки → Safari → Расширения → включить.
  Затем открыть instagram.com в Safari, войти, обновить страницу.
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
  var VERSION = '1.9.0';
  var state = { on: true, dump: true, sample: false };
  var SAMPLES = [];
  try {
    state.on = localStorage.getItem(STORE_KEY) !== '0';
    state.dump = localStorage.getItem(DUMP_KEY) !== '0';
  } catch (e) {}

  var STATS = { seen: 0, stripped: 0, dropped: 0, passed: 0, unreadable: 0 };

  var MARKERS = [
    'viewseenat', 'usestoriesseen', 'polarisstoriesseen', 'markstoryseen',
    'stories_seen', 'story_seen', 'seen_story', 'storyseen', 'seenat',
    'storiesviewed', 'storyviewed', 'viewedstory', 'seen_by', 'reel_seen', 'reels_seen',
    'story_media_id', 'story_reel_media', 'reel_media_ids', 'ticket_id',
    'viewed_at', 'seen_at', 'story_ids', 'story_media_ids', 'tray_session_id',
    'seen'
  ];

  // Блобы иногда создаются до установки перехвата, поэтому учим Blob помнить своё содержимое.
  try {
    var OrigBlob = window.Blob;
    if (OrigBlob && !OrigBlob.__igGhost) {
      var GhostBlob = function (parts, opts) {
        var blob = new OrigBlob(parts, opts);
        try {
          var text = '';
          if (parts) for (var i = 0; i < parts.length; i++) if (typeof parts[i] === 'string') text += parts[i];
          if (text) Object.defineProperty(blob, '__igGhostText', { value: text });
        } catch (e) {}
        return blob;
      };
      GhostBlob.prototype = OrigBlob.prototype;
      GhostBlob.__igGhost = true;
      window.Blob = GhostBlob;
    }
  } catch (e) {}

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
      if (typeof Blob !== 'undefined' && body instanceof Blob) return 'blob:' + body.type + ':' + body.size;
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

  // Имя операции из тела запроса: fb_api_req_friendly_name=PolarisStoriesV3SeenMutation
  function opNameOf(text) {
    var m = String(text || '').match(/fb_api_req_friendly_name"?\s*[:=]\s*"?([A-Za-z0-9_]+)/);
    return m ? m[1] : '';
  }

  // Отметка просмотра — операция, в имени которой есть seen/view.
  function isSeenOp(text) {
    var name = opNameOf(text);
    if (name) return /seen|view/i.test(name);
    return false;
  }

  // Вырезает операцию «просмотрено» из пачки. null — формат незнаком.
  function stripFromBatch(text) {
    var trimmed = String(text).trim();
    if (!trimmed) return null;

    if (trimmed.charAt(0) === '[') {
      try {
        var arr = JSON.parse(trimmed);
        if (!Array.isArray(arr)) return null;
        var kept = arr.filter(function (op) {
          var s = JSON.stringify(op);
          return !looksSeen(s) && !isSeenOp(s);
        });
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
        var survivors = list.filter(function (op) {
          var s = JSON.stringify(op);
          return !looksSeen(s) && !isSeenOp(s);
        });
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
    return 'увидено: ' + STATS.seen + ' · вырезано: ' + STATS.stripped +
      ' · отброшено: ' + STATS.dropped + ' · пропущено: ' + STATS.passed +
      (STATS.unreadable ? ' · без тела: ' + STATS.unreadable : '');
  }

  // Шпион имён операций: чтобы не гонять длинные образцы, собираем короткие
  // названия graphql-операций и показываем счётчиком. По ним видно цель.
  var NAMES = {};

  function noteNames(text) {
    if (!text) return;
    var re = /"?fb_api_req_friendly_name"?\s*[:=]\s*"?([A-Za-z0-9_]+)/g;
    var m, found = 0;
    while ((m = re.exec(text)) && found < 5) {
      var n = m[1];
      NAMES[n] = (NAMES[n] || 0) + 1;
      found++;
    }
    if (!found) {
      var d = text.match(/"?doc_id"?\s*[:=]\s*"?(\d{6,})/);
      if (d) NAMES['doc:' + d[1]] = (NAMES['doc:' + d[1]] || 0) + 1;
    }
  }

  function decide(url, body, method) {
    STATS.seen++;
    var m = String(method || '').toUpperCase() || 'GET';
    var shown = textOf(body);
    if (isBatchUrl(url) && m === 'POST' && !shown) STATS.unreadable++;
    if (isBatchUrl(url)) noteNames(shown);
    if (state.dump) addLog('REQ', m + ' ' + String(url).split('?')[0] + ' :: ' + shown.slice(0, 220));
    if (state.sample && SAMPLES.length < 12) {
      SAMPLES.push(m + ' ' + url + '\nBODY: ' + shown.slice(0, 2000));
      addLog('SAMPLE', 'снято ' + SAMPLES.length + ' из 12');
    }
    if (isSeenUrl(url)) {
      if (!shown) return { action: 'drop', body: body };
      return { action: 'strip', body: shown };
    }
    if (isBatchUrl(url)) {
      var res = stripFromBatch(shown);
      if (res && res.removed > 0) {
        if (res.left === 0) return { action: 'drop', body: body };
        return { action: 'strip', body: res.body };
      }
      // Одиночная операция: тело без параметра queries, имя операции прямо в форме.
      // Такие запросы глушим целиком — в них нет ничего, кроме самой операции.
      if (isSeenOp(shown)) return { action: 'drop', body: body };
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

    function route(url, body, input, init) {
      var method = (init && init.method) || (input && input.method) || 'GET';
      var verdict = decide(url, body, method);
      if (verdict.action === 'drop') {
        STATS.dropped++;
        addLog('DROP', String(url).split('?')[0]);
        return Promise.resolve(fakeResponse());
      }
      if (verdict.action === 'strip') {
        STATS.stripped++;
        addLog('STRIP', String(url).split('?')[0] + ' → ' + String(verdict.body).slice(0, 120));
        if (init) {
          init.body = verdict.body;
          return origFetch.call(window, input, init);
        }
        return origFetch.call(window, new Request(input, { body: verdict.body }));
      }
      STATS.passed++;
      return init ? origFetch.call(window, input, init) : origFetch.call(window, input);
    }

    window.fetch = function (input, init) {
      try {
        var url = typeof input === 'string' ? input : (input && input.url) || '';
        if (state.on) {
          if (init && init.body) return route(url, init.body, input, init);
          // Тело запроса может быть внутри Request — достаём его из клона.
          if (input && typeof input.clone === 'function') {
            var clone = input.clone();
            return clone.text().then(function (t) {
              if (t) return route(url, t, input, null);
              return origFetch.call(window, input);
            }).catch(function () { return origFetch.call(window, input); });
          }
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
          var verdict = decide(this.__igUrl, body, this.__igMethod);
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
            var verdict = decide(url, data, 'BEACON');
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

  var TEST_RESULTS = { fetch: '—', xhr: '—', beacon: '—' };

  function markResult(kind, ok) {
    TEST_RESULTS[kind] = ok ? 'OK' : 'НЕ РАБОТАЕТ';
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

    addLog('TEST', 'прогон самодиагностики');
  }

  var button = null;

  function paint() {
    try { document.documentElement.setAttribute('data-igghost-stats', statsLine()); } catch (e) {}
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
    var bx = panel.querySelector('[data-box]');
    var nm = panel.querySelector('[data-names]');
    if (bx) bx.value = SAMPLES.length ? SAMPLES.join('\n\n———\n\n') : 'образцов нет';
    if (nm) {
      var list = Object.keys(NAMES).map(function (k) { return [k, NAMES[k]]; })
        .sort(function (a, b) { return b[1] - a[1]; }).slice(0, 12);
      nm.innerHTML = list.length
        ? list.map(function (p) { return '<div>' + escapeHtml(p[0]) + ' ×' + p[1] + '</div>'; }).join('')
        : '<div style="color:#888">имена появятся после открытия сторис</div>';
    }
    if (st) st.textContent = state.on ? 'перехват включён' : 'перехват ВЫКЛЮЧЕН';
    if (dm) {
      dm.textContent = state.dump ? 'дамп: вкл' : 'дамп: выкл';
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
      '<span style="color:#666">v' + VERSION + ' · мир страницы</span>' +
      '<span data-close style="padding:2px 8px;border:1px solid #555;border-radius:6px">закрыть</span>' +
      '</div>' +
      '<div data-stats style="color:#8ab4f8;margin-bottom:8px"></div>' +
      '<div style="color:#9ad0a5;margin-bottom:4px">имена запросов:</div>' +
      '<div data-names style="color:#ddd;margin-bottom:8px"></div>' +
      '<div data-tests style="margin-bottom:8px"></div>' +
      '<div style="display:flex;gap:6px;margin-bottom:10px">' +
      '<span data-test-run style="padding:4px 10px;border:1px solid #555;border-radius:6px">прогнать тест</span>' +
      '<span data-toggle style="padding:4px 10px;border:1px solid #555;border-radius:6px">вкл/выкл</span>' +
      '<span data-dump style="padding:4px 10px;border:1px solid #555;border-radius:6px"></span>' +
      '<span data-clear style="padding:4px 10px;border:1px solid #555;border-radius:6px">очистить</span>' +
      '</div>' +
      '<div style="display:flex;gap:6px;margin-bottom:6px">' +
      '<span data-sample style="padding:4px 10px;border:1px solid #555;border-radius:6px">снять образец</span>' +
      '<span data-copy style="padding:4px 10px;border:1px solid #555;border-radius:6px">копировать</span>' +
      '</div>' +
      '<textarea data-box readonly style="width:100%;box-sizing:border-box;height:92px;margin:0 0 8px;' +
      'background:#000;color:#ddd;border:1px solid #333;border-radius:6px;font:10px/1.3 monospace"></textarea>' +
      '<div style="border-top:1px solid #333;padding-top:8px" data-log></div>';

    panel.querySelector('[data-close]').addEventListener('click', showPanel);
    panel.querySelector('[data-test-run]').addEventListener('click', runTest);
    panel.querySelector('[data-toggle]').addEventListener('click', toggle);
    panel.querySelector('[data-clear]').addEventListener('click', function () { LOG = []; paint(); });
    panel.querySelector('[data-sample]').addEventListener('click', function () {
      SAMPLES = [];
      state.sample = true;
      addLog('SAMPLE', 'снимаю 20 с — открой сторис');
      paint();
      setTimeout(function () { state.sample = false; paint(); }, 20000);
    });
    panel.querySelector('[data-copy]').addEventListener('click', function () {
      var box = panel.querySelector('[data-box]');
      if (!box) return;
      box.focus();
      box.setSelectionRange(0, box.value.length);
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) {}
      if (!ok && navigator.clipboard) navigator.clipboard.writeText(box.value).catch(function () {});
      addLog('SAMPLE', 'скопировано в буфер');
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

  try {
    window.__igGhostTest = { decide: decide, strip: stripFromBatch, looksSeen: looksSeen };
  } catch (e) {}
})();
`;

  /* ------------------------------------------------------------------ */
  /*  Загрузчик: запускает PAGE_SRC в мире страницы и сторожит старт.    */
  /* ------------------------------------------------------------------ */

  var tries = 0;
  var LOADER_VERSION = '1.9.0';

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
        // blob не прошёл — пробуем инлайн с nonce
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
  /*  Плашка состояния — всегда на экране, чтобы сбой не был молчаливым  */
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
        var stats = root.getAttribute('data-igghost-stats') || '';
        setChip('IG Ghost: перехват работает (v' + LOADER_VERSION + ')' + (stats ? ' · ' + stats : ''),
          'rgba(30,120,70,0.92)');
      } else if (started) {
        setChip('IG Ghost: скрипт запущен, но хук не встал — тап', 'rgba(150,110,20,0.95)');
      } else {
        setChip('IG Ghost: не внедрился в страницу — тап', 'rgba(140,30,30,0.95)');
      }
    } catch (e) {}
  }

  function chipHint() {
    var root = document.documentElement;
    var started = root && root.getAttribute('data-igghost') === '1';
    var hooked = root && root.getAttribute('data-igghost-hooked') === '1';
    if (hooked) {
      setChip('Открой панель (долгий тап) → блок «имена запросов»: пришли скрин этих строк пока открыта сторис. Если там есть строка со seen/view — она и есть цель.', 'rgba(30,120,70,0.92)');
    } else if (started) {
      setChip('Код страницы выполнился, но window.fetch не переопределился. Скорее всего Инстаграм успел раньше — перезагрузи страницу.', 'rgba(150,110,20,0.95)');
    } else {
      setChip('Userscripts не дал выполнить скрипт на странице. Проверь доступ к instagram.com в настройках расширения. Если повторяется — нужен другой менеджер (Stay, Scripting).', 'rgba(140,30,30,0.95)');
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Ждём корень документа, внедряем, следим за результатом             */
  /* ------------------------------------------------------------------ */

  function waitForRoot() {
    if (document.documentElement) {
      injectPage();
      setTimeout(loop, 300);
      return;
    }
    tries++;
    if (tries > 200) {
      setChip('IG Ghost: документ так и не появился', 'rgba(140,30,30,0.95)');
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
