// ==UserScript==
// @name         IG Stories Ghost — невидимый просмотр сторис
// @namespace    ig-stories-ghost
// @version      1.0.0
// @description  Глушит исходящие отчёты «просмотрено» у сторис Instagram, поэтому ты не попадаешь в список зрителей. Работает и на закрытых аккаунтах, где ты уже подписан. Кнопка-переключатель, клавиша G, журнал запросов.
// @author       local
// @match        https://www.instagram.com/*
// @match        https://instagram.com/*
// @run-at       document-start
// @grant        none
// @license      MIT
// ==/UserScript==

/*
  УСТАНОВКА (iPhone, Safari):
  1) Приложение «Userscripts» из App Store → Настройки → Safari → Расширения → Userscripts → включить,
     затем в Safari «аA» → Userscripts → для instagram.com выбрать «Всегда разрешать».
  2) Положить этот файл в папку Userscripts (Файлы → «На iPhone» → Userscripts).
  3) Открыть instagram.com в Safari, войти, обновить страницу.

  ПРОВЕРКА: посмотреть сторис, обновить страницу. Истории должны остаться НЕпросмотренными
  (кружок вверху не стал серым). Если стали серыми — скрипт не сработал, смотри журнал.

  ЖУРНАЛ: долгий тап по кнопке-призраку в правом нижнем углу. Там видно, что заблокировано (BLOCK)
  и какие запросы прошли (PASS). Если Instagram сменил формат — берёшь из PASS кусок запроса
  с отметкой просмотра и добавляешь его маркер в MARKERS ниже.
*/

(function () {
  'use strict';

  if (window.__igGhostLoaded) return;
  window.__igGhostLoaded = true;

  var STORE_KEY = 'igghost:on';
  var state = { on: true };
  try {
    state.on = localStorage.getItem(STORE_KEY) !== '0';
  } catch (e) {}

  /* ------------------------------------------------------------------ */
  /*  Что считаем отчётом «просмотрено»                                  */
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
    'seenat'
  ];

  function bodyToText(body) {
    if (!body) return '';
    try {
      if (typeof body === 'string') return body;
      if (body.__igGhostText) return body.__igGhostText;
      if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
        return body.toString();
      }
      if (typeof FormData !== 'undefined' && body instanceof FormData) {
        var out = '';
        body.forEach(function (v, k) {
          out += k + '=' + (typeof v === 'string' ? v : '') + '&';
        });
        return out;
      }
      if (typeof body === 'object' && (body.doc_id || body.variables)) {
        return JSON.stringify(body);
      }
    } catch (e) {}
    return '';
  }

  function isSeenEndpoint(url) {
    return /\/api\/v1\/media\/[^/]+\/seen/i.test(url) ||
           /\/seen\/?(\?|$)/i.test(url) ||
           /stories_seen/i.test(url);
  }

  function isCandidate(url) {
    var u = String(url || '').toLowerCase();
    return u.indexOf('/api/graphql') !== -1 || u.indexOf('/seen') !== -1;
  }

  function isSeenReport(url, body) {
    try {
      if (!url || !isCandidate(url)) return false;
      if (isSeenEndpoint(url)) return true;
      var hay = (String(url) + ' ' + bodyToText(body)).toLowerCase();
      for (var i = 0; i < MARKERS.length; i++) {
        if (hay.indexOf(MARKERS[i]) !== -1) return true;
      }
    } catch (e) {}
    return false;
  }

  /* ------------------------------------------------------------------ */
  /*  Журнал                                                            */
  /* ------------------------------------------------------------------ */

  var LOG = [];
  var overlay = null;

  function addLog(kind, url, extra) {
    LOG.unshift({
      t: new Date().toLocaleTimeString('ru-RU'),
      kind: kind,
      url: String(url || '').slice(0, 110),
      extra: String(extra || '').slice(0, 160)
    });
    if (LOG.length > 40) LOG.pop();
    renderLog();
  }

  function renderLog() {
    if (!overlay) return;
    var rows = LOG.map(function (r) {
      return '<div style="margin:0 0 6px"><b>' + r.t + ' ' + r.kind + '</b><br>' +
        escapeHtml(r.url) +
        (r.extra ? '<br><span style="color:#8ab4f8">' + escapeHtml(r.extra) + '</span>' : '') +
        '</div>';
    }).join('');
    overlay.querySelector('[data-body]').innerHTML =
      rows || '<div style="color:#888">Пока пусто. Открой сторис — здесь появятся запросы.</div>';
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  /* ------------------------------------------------------------------ */
  /*  Подмена тела запроса, чтобы поймать текст блоба                    */
  /* ------------------------------------------------------------------ */

  (function wrapBlob() {
    try {
      var OrigBlob = window.Blob;
      if (!OrigBlob || OrigBlob.__igGhost) return;
      var GhostBlob = function (parts, opts) {
        var blob = new OrigBlob(parts, opts);
        try {
          var text = '';
          if (parts) {
            for (var i = 0; i < parts.length; i++) {
              if (typeof parts[i] === 'string') text += parts[i];
            }
          }
          if (text) {
            Object.defineProperty(blob, '__igGhostText', { value: text });
          }
        } catch (e) {}
        return blob;
      };
      GhostBlob.prototype = OrigBlob.prototype;
      GhostBlob.__igGhost = true;
      window.Blob = GhostBlob;
    } catch (e) {}
  })();

  /* ------------------------------------------------------------------ */
  /*  Перехват fetch / XHR / sendBeacon                                  */
  /* ------------------------------------------------------------------ */

  var FAKE = '{"data":{},"status":"ok"}';

  try {
    var origFetch = window.fetch;
    window.fetch = function (input, init) {
      try {
        var url = typeof input === 'string' ? input : (input && input.url) || '';
        var body = init && init.body;
        if (state.on && isSeenReport(url, body)) {
          addLog('BLOCK', url, 'fetch');
          return Promise.resolve(new Response(FAKE, {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          }));
        }
        if (state.on && isCandidate(url) && body) {
          addLog('PASS', url, bodyToText(body));
        }
      } catch (e) {}
      return origFetch.apply(this, arguments);
    };
  } catch (e) {}

  try {
    var XHR = window.XMLHttpRequest;
    var origOpen = XHR.prototype.open;
    var origSend = XHR.prototype.send;

    XHR.prototype.open = function (method, url) {
      try {
        this.__igUrl = url;
        this.__igMethod = method;
      } catch (e) {}
      return origOpen.apply(this, arguments);
    };

    XHR.prototype.send = function (body) {
      try {
        if (state.on && this.__igMethod && String(this.__igMethod).toUpperCase() === 'POST') {
          if (isSeenReport(this.__igUrl, body)) {
            addLog('BLOCK', this.__igUrl, 'xhr');
            var self = this;
            Object.defineProperty(self, 'readyState', { value: 4, configurable: true });
            Object.defineProperty(self, 'status', { value: 200, configurable: true });
            Object.defineProperty(self, 'responseText', { value: FAKE, configurable: true });
            Object.defineProperty(self, 'response', { value: FAKE, configurable: true });
            setTimeout(function () {
              try {
                self.dispatchEvent(new Event('readystatechange'));
                self.dispatchEvent(new Event('load'));
                self.dispatchEvent(new Event('loadend'));
              } catch (e) {}
            }, 0);
            return;
          }
          if (isCandidate(this.__igUrl) && body) {
            addLog('PASS', this.__igUrl, bodyToText(body));
          }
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
          if (state.on && isSeenReport(url, data)) {
            addLog('BLOCK', url, 'beacon');
            return true;
          }
          if (state.on && isCandidate(url)) {
            addLog('PASS', url, bodyToText(data));
          }
        } catch (e) {}
        return origBeacon.apply(navigator, arguments);
      };
    }
  } catch (e) {}

  /* ------------------------------------------------------------------ */
  /*  Кнопка-переключатель                                               */
  /* ------------------------------------------------------------------ */

  var button = null;

  function paint() {
    if (!button) return;
    button.textContent = state.on ? '👻' : '🕶';
    button.title = state.on ? 'Сторис скрытно: включено' : 'Сторис скрытно: выключено';
    button.style.opacity = state.on ? '1' : '0.55';
    button.style.background = state.on ? 'rgba(38,165,90,0.92)' : 'rgba(60,60,60,0.85)';
  }

  function toggle() {
    state.on = !state.on;
    try {
      localStorage.setItem(STORE_KEY, state.on ? '1' : '0');
    } catch (e) {}
    paint();
    addLog(state.on ? 'ON' : 'OFF', 'переключатель');
  }

  function buildUi() {
    if (button || !document.body) return;

    button = document.createElement('div');
    button.style.cssText = [
      'position:fixed',
      'right:10px',
      'bottom:96px',
      'z-index:2147483647',
      'width:40px',
      'height:40px',
      'border-radius:50%',
      'display:flex',
      'align-items:center',
      'justify-content:center',
      'font-size:19px',
      'line-height:1',
      'color:#fff',
      'box-shadow:0 2px 8px rgba(0,0,0,0.35)',
      'user-select:none',
      '-webkit-user-select:none',
      'cursor:pointer'
    ].join(';');

    var holdTimer = null;
    var held = false;
    var down = false;

    button.addEventListener('pointerdown', function (e) {
      down = true;
      held = false;
      clearTimeout(holdTimer);
      holdTimer = setTimeout(function () {
        held = true;
        showLog();
      }, 550);
    });

    button.addEventListener('pointerup', function (e) {
      clearTimeout(holdTimer);
      if (!down) return;
      down = false;
      e.preventDefault();
      if (!held) toggle();
    });

    button.addEventListener('pointercancel', function () {
      clearTimeout(holdTimer);
      down = false;
      held = false;
    });

    button.addEventListener('contextmenu', function (e) {
      e.preventDefault();
    });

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

    // Instagram перерисовывает разметку — возвращаем кнопку, если её снесли.
    setInterval(function () {
      if (button && !document.body.contains(button)) document.body.appendChild(button);
    }, 2500);
  }

  function showLog() {
    if (overlay) {
      overlay.remove();
      overlay = null;
      return;
    }
    overlay = document.createElement('div');
    overlay.style.cssText = [
      'position:fixed',
      'inset:auto 8px 146px 8px',
      'max-height:55vh',
      'overflow:auto',
      'z-index:2147483647',
      'background:rgba(18,18,18,0.96)',
      'color:#eee',
      'font:11px/1.45 ui-monospace,Menlo,monospace',
      'padding:10px',
      'border-radius:10px',
      'box-shadow:0 4px 18px rgba(0,0,0,0.5)',
      'white-space:pre-wrap',
      'word-break:break-all'
    ].join(';');

    var head = document.createElement('div');
    head.textContent = 'Журнал: BLOCK — заглушено, PASS — ушло. Тап — закрыть.';
    head.style.cssText = 'color:#9ad0a5;margin-bottom:8px';
    head.addEventListener('click', showLog);

    var bodyEl = document.createElement('div');
    bodyEl.setAttribute('data-body', '');

    overlay.appendChild(head);
    overlay.appendChild(bodyEl);
    document.body.appendChild(overlay);
    renderLog();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', buildUi);
  } else {
    buildUi();
  }
})();
