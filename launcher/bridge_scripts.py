"""Gerador dos shims JS (CDP e WebSocket) mantendo extensao_chrome/ como fonte única."""

from __future__ import annotations

import json
from pathlib import Path


def build_cdp_injection_bundle(ext_dir: Path, http_base_url: str) -> str:
    """Monta o bundle JS injetado via CDP em páginas e iframes do PJe.

    - Instala um shim de `window.chrome` via `window.__pjeBridgeSend` (Runtime.addBinding)
      somente quando não estiver rodando como extensão real do Chrome.
    - Aguarda `DOMContentLoaded` (equivalente a `run_at: document_end`).
    - Injeta `floating_panel.css` (via adoptedStyleSheets com fallback `<style>`) apenas em páginas do PJe.
    - Executa `extensao_chrome/content_script.js` sem alterar uma linha da fonte original.
    """
    content_script_src = (ext_dir / "content_script.js").read_text(encoding="utf-8")
    floating_css_src = (ext_dir / "floating_panel.css").read_text(encoding="utf-8")

    css_literal = json.dumps(floating_css_src)
    base_url_literal = json.dumps(http_base_url.rstrip("/"))

    shim_and_loader = f"""
(function () {{
  'use strict';

  // Se uma extensão real do Chrome já estiver ativa neste contexto, não interfere
  if (typeof window.chrome !== 'undefined' && window.chrome.runtime && window.chrome.runtime.id) {{
    return;
  }}

  function isPjeTargetPage() {{
    try {{
      var host = (location.hostname || '').toLowerCase();
      var path = (location.pathname || '').toLowerCase();
      var isPjeHost = (host.indexOf('pje') !== -1 && (host.endsWith('tjba.jus.br') || host.endsWith('jus.br'))) || host.indexOf('cnj.cloud') !== -1;
      var isLocalMock = (host === 'localhost' || host === '127.0.0.1') && (path.indexOf('pje') !== -1 || path.indexOf('sessao') !== -1);
      return isPjeHost || isLocalMock;
    }} catch (e) {{
      return false;
    }}
  }}

  if (!isPjeTargetPage()) {{
    return;
  }}

  if (!window.__PJE_CDP_SHIM_INSTALLED__) {{
    window.__PJE_CDP_SHIM_INSTALLED__ = true;

    var HTTP_BASE_URL = {base_url_literal};
    var reqSeq = 0;
    var pendingRequests = new Map();
    var storageListeners = [];
    var messageListeners = [];

    function sendToHost(payload) {{
      try {{
        if (typeof window.__pjeBridgeSend === 'function') {{
          window.__pjeBridgeSend(JSON.stringify(payload));
          return true;
        }}
      }} catch (e) {{}}
      return false;
    }}

    function callHost(type, extra, callback) {{
      var reqId = 'cdp-' + (++reqSeq) + '-' + Date.now();
      return new Promise(function (resolve) {{
        var timer = setTimeout(function () {{
          if (pendingRequests.has(reqId)) {{
            pendingRequests.delete(reqId);
            chromeObj.runtime.lastError = {{ message: 'Timeout aguardando bridge local' }};
            if (typeof callback === 'function') {{
              try {{ callback(undefined); }} catch (e) {{}}
            }}
            chromeObj.runtime.lastError = null;
            resolve(undefined);
          }}
        }}, 8000);

        pendingRequests.set(reqId, {{ resolve: resolve, callback: callback, timer: timer }});
        var payload = Object.assign({{ type: type, reqId: reqId }}, extra || {{}});
        var sent = sendToHost(payload);
        if (!sent) {{
          clearTimeout(timer);
          pendingRequests.delete(reqId);
          chromeObj.runtime.lastError = {{ message: 'Bridge CDP indisponível' }};
          if (typeof callback === 'function') {{
            try {{ callback(undefined); }} catch (e) {{}}
          }}
          chromeObj.runtime.lastError = null;
          resolve(undefined);
        }}
      }});
    }}

    var chromeObj = window.chrome || {{}};
    chromeObj.storage = {{
      local: {{
        get: function (keys, callback) {{
          return callHost('STORAGE_GET', {{ keys: keys === undefined ? null : keys }}, callback);
        }},
        set: function (items, callback) {{
          return callHost('STORAGE_SET', {{ items: items || {{}} }}, callback);
        }}
      }},
      onChanged: {{
        addListener: function (fn) {{
          if (typeof fn === 'function' && storageListeners.indexOf(fn) === -1) {{
            storageListeners.push(fn);
          }}
        }},
        removeListener: function (fn) {{
          var idx = storageListeners.indexOf(fn);
          if (idx !== -1) storageListeners.splice(idx, 1);
        }}
      }}
    }};

    chromeObj.runtime = {{
      lastError: null,
      getURL: function (path) {{
        var clean = String(path || '').replace(/^\\/+/, '');
        return HTTP_BASE_URL + '/ext/' + clean;
      }},
      sendMessage: function (message, callback) {{
        return callHost('RUNTIME_SEND_MESSAGE', {{ message: message }}, callback);
      }},
      onMessage: {{
        addListener: function (fn) {{
          if (typeof fn === 'function' && messageListeners.indexOf(fn) === -1) {{
            messageListeners.push(fn);
          }}
        }},
        removeListener: function (fn) {{
          var idx = messageListeners.indexOf(fn);
          if (idx !== -1) messageListeners.splice(idx, 1);
        }}
      }}
    }};

    window.chrome = chromeObj;

    window.__pjeBridgeReceive = function (msg) {{
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'RESPONSE' && msg.reqId) {{
        var entry = pendingRequests.get(msg.reqId);
        if (!entry) return;
        pendingRequests.delete(msg.reqId);
        clearTimeout(entry.timer);
        chromeObj.runtime.lastError = msg.error ? {{ message: String(msg.error) }} : null;
        if (typeof entry.callback === 'function') {{
          try {{ entry.callback(msg.result); }} catch (e) {{}}
        }}
        chromeObj.runtime.lastError = null;
        entry.resolve(msg.result);
        return;
      }}

      if (msg.type === 'STORAGE_CHANGED' && msg.changes) {{
        var area = msg.area || 'local';
        storageListeners.slice().forEach(function (fn) {{
          try {{ fn(msg.changes, area); }} catch (e) {{}}
        }});
        return;
      }}

      if (msg.type === 'RUNTIME_MESSAGE') {{
        var responded = false;
        var replyOnce = function (resp) {{
          if (responded) return;
          responded = true;
          if (msg.reqId) {{
            sendToHost({{ type: 'MSG_RESPONSE', reqId: msg.reqId, response: resp }});
          }}
        }};

        var asyncExpected = false;
        messageListeners.slice().forEach(function (fn) {{
          try {{
            var ret = fn(msg.message, msg.sender || {{}}, replyOnce);
            if (ret === true) asyncExpected = true;
          }} catch (e) {{}}
        }});

        if (!responded && !asyncExpected && msg.reqId) {{
          sendToHost({{ type: 'MSG_RESPONSE', reqId: msg.reqId, unhandled: true }});
        }}
      }}
    }};
  }}

  function injectFloatingCss() {{
    if (window !== window.top) return;
    if (window.__PJE_FLOATING_CSS_INJECTED__) return;
    window.__PJE_FLOATING_CSS_INJECTED__ = true;

    var cssText = {css_literal};
    try {{
      if (typeof CSSStyleSheet !== 'undefined' && 'adoptedStyleSheets' in document) {{
        var sheet = new CSSStyleSheet();
        sheet.replaceSync(cssText);
        document.adoptedStyleSheets = Array.prototype.slice.call(document.adoptedStyleSheets).concat([sheet]);
        return;
      }}
    }} catch (e) {{}}

    try {{
      var style = document.createElement('style');
      style.id = 'pje-assistente-floating-css';
      style.textContent = cssText;
      (document.head || document.documentElement).appendChild(style);
    }} catch (e) {{}}
  }}

  function bootContentScript() {{
    if (window.__PJE_VOTO_INJECTED__) return;
    injectFloatingCss();
    // --- INÍCIO extensao_chrome/content_script.js ---
{content_script_src}
    // --- FIM extensao_chrome/content_script.js ---
  }}

  if (document.readyState === 'loading') {{
    document.addEventListener('DOMContentLoaded', bootContentScript, {{ once: true }});
  }} else {{
    bootContentScript();
  }}
}})();
"""
    return shim_and_loader


def build_ws_shim_js() -> str:
    """Retorna o shim JS servido em /bridge/chrome_shim_ws.js para a Janela Independente."""
    return r"""
(function () {
  'use strict';

  // Se rodando dentro da extensão real, não sobrescreve
  if (typeof window.chrome !== 'undefined' && window.chrome.runtime && window.chrome.runtime.id) {
    return;
  }

  var ws = null;
  var reqSeq = 0;
  var sendQueue = [];
  var pendingRequests = new Map();
  var storageListeners = [];
  var messageListeners = [];

  function connectWs() {
    var proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    var url = proto + '//' + location.host + '/ws';
    try {
      ws = new WebSocket(url);
    } catch (e) {
      setTimeout(connectWs, 1000);
      return;
    }

    ws.addEventListener('open', function () {
      while (sendQueue.length > 0 && ws && ws.readyState === WebSocket.OPEN) {
        ws.send(sendQueue.shift());
      }
    });

    ws.addEventListener('message', function (ev) {
      var msg;
      try {
        msg = JSON.parse(ev.data);
      } catch (e) {
        return;
      }

      if (msg.type === 'RESPONSE' && msg.reqId) {
        var entry = pendingRequests.get(msg.reqId);
        if (!entry) return;
        pendingRequests.delete(msg.reqId);
        clearTimeout(entry.timer);
        chromeObj.runtime.lastError = msg.error ? { message: String(msg.error) } : null;
        if (typeof entry.callback === 'function') {
          try { entry.callback(msg.result); } catch (e) {}
        }
        chromeObj.runtime.lastError = null;
        entry.resolve(msg.result);
        return;
      }

      if (msg.type === 'STORAGE_CHANGED' && msg.changes) {
        var area = msg.area || 'local';
        storageListeners.slice().forEach(function (fn) {
          try { fn(msg.changes, area); } catch (e) {}
        });
        return;
      }

      if (msg.type === 'RUNTIME_MESSAGE') {
        messageListeners.slice().forEach(function (fn) {
          try { fn(msg.message, msg.sender || {}, function () {}); } catch (e) {}
        });
      }
    });

    ws.addEventListener('close', function () {
      ws = null;
      setTimeout(connectWs, 1000);
    });

    ws.addEventListener('error', function () {
      try { if (ws) ws.close(); } catch (e) {}
    });
  }

  function rawSend(obj) {
    var text = JSON.stringify(obj);
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(text);
    } else {
      sendQueue.push(text);
    }
  }

  function callHost(type, extra, callback) {
    var reqId = 'ws-' + (++reqSeq) + '-' + Date.now();
    return new Promise(function (resolve) {
      var timer = setTimeout(function () {
        if (pendingRequests.has(reqId)) {
          pendingRequests.delete(reqId);
          chromeObj.runtime.lastError = { message: 'Timeout de comunicação com o launcher local' };
          if (typeof callback === 'function') {
            try { callback(undefined); } catch (e) {}
          }
          chromeObj.runtime.lastError = null;
          resolve(undefined);
        }
      }, 8000);

      pendingRequests.set(reqId, { resolve: resolve, callback: callback, timer: timer });
      rawSend(Object.assign({ type: type, reqId: reqId }, extra || {}));
    });
  }

  var chromeObj = window.chrome || {};
  chromeObj.storage = {
    local: {
      get: function (keys, callback) {
        return callHost('STORAGE_GET', { keys: keys === undefined ? null : keys }, callback);
      },
      set: function (items, callback) {
        return callHost('STORAGE_SET', { items: items || {} }, callback);
      }
    },
    onChanged: {
      addListener: function (fn) {
        if (typeof fn === 'function' && storageListeners.indexOf(fn) === -1) {
          storageListeners.push(fn);
        }
      },
      removeListener: function (fn) {
        var idx = storageListeners.indexOf(fn);
        if (idx !== -1) storageListeners.splice(idx, 1);
      }
    }
  };

  chromeObj.tabs = {
    query: function (queryInfo, callback) {
      return callHost('TABS_QUERY', { queryInfo: queryInfo || {} }, callback);
    },
    sendMessage: function (tabId, message, callback) {
      return callHost('TABS_SEND_MESSAGE', { tabId: tabId, message: message }, callback);
    }
  };

  chromeObj.runtime = {
    lastError: null,
    getURL: function (path) {
      var clean = String(path || '').replace(/^\/+/, '');
      return location.origin + '/ext/' + clean;
    },
    sendMessage: function (message, callback) {
      return callHost('RUNTIME_SEND_MESSAGE', { message: message }, callback);
    },
    onMessage: {
      addListener: function (fn) {
        if (typeof fn === 'function' && messageListeners.indexOf(fn) === -1) {
          messageListeners.push(fn);
        }
      },
      removeListener: function (fn) {
        var idx = messageListeners.indexOf(fn);
        if (idx !== -1) messageListeners.splice(idx, 1);
      }
    }
  };

  window.chrome = chromeObj;
  connectWs();
})();
"""

