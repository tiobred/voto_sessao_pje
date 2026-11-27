// Background Service Worker - Assistente de Sessão Virtual

const DEFAULT_SETTINGS = {
  trustedRelatores: [
    "Des. Joséfison Silva Oliveira",
    "José Fison",
    "Jose Fison",
    "Des. Paulo Alberto Nunes Chenaud",
    "Paulo Alberto Nunes Chenaud"
  ],
  delayVoteMs: 1600,
  pauseBatchMs: 2000,
  batchSize: 2,
  soundAlerts: true,
  autoScroll: true,
  highlightRows: true,
  lotacoes: [
    "2ª Câmara Cível",
    "Seção Cível de Direito Público",
    "Tribunal Pleno"
  ],
  divergenciaKeywords: ["divergência", "divergencia", "divergente"],
  vistaKeywords: ["pedido de vista", "vista", "com vista"],
  destaqueKeywords: ["destaque", "com destaque", "pedido de destaque"],
  retiradaKeywords: ["retirada de pauta", "retirado de pauta", "retirar de pauta"],
  emergencyHaltKeywords: ["503", "service temporarily unavailable", "assinatura digital", "certificado", "digite o pin", "senha do token", "pjeoffice"]
};

// Initialize settings on installation
chrome.runtime.onInstalled.addListener(async (details) => {
  const existing = await chrome.storage.local.get(null);
  const toSet = {};
  for (const [key, val] of Object.entries(DEFAULT_SETTINGS)) {
    if (existing[key] === undefined) {
      toSet[key] = val;
    }
  }
  if (Object.keys(toSet).length > 0) {
    await chrome.storage.local.set(toSet);
  }
  console.log("[Assistente Sessão Virtual] Extensão instalada/atualizada com sucesso.");
});

// Listener for messages from content scripts
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "GET_CONFIG") {
    chrome.storage.local.get(null).then((data) => {
      sendResponse({ status: "ok", config: { ...DEFAULT_SETTINGS, ...data } });
    });
    return true; // Keep channel open for async response
  }

  if (message.action === "SAVE_LOG_ENTRY") {
    chrome.storage.local.get(["sessionLogs"]).then((data) => {
      const logs = data.sessionLogs || [];
      logs.unshift(message.entry);
      // Keep up to 500 logs
      if (logs.length > 500) logs.pop();
      chrome.storage.local.set({ sessionLogs: logs });
    });
    sendResponse({ status: "ok" });
    return true;
  }

  let detachedWindowId = null;

  if (message.action === "OPEN_DETACHED_WINDOW") {
    const url = chrome.runtime.getURL("janela_assistente.html");

    // Se já houver uma janela aberta, apenas foca nela
    if (detachedWindowId !== null) {
      chrome.windows.get(detachedWindowId, (existingWin) => {
        if (chrome.runtime.lastError || !existingWin) {
          detachedWindowId = null;
          criarNovaJanela();
        } else {
          chrome.windows.update(detachedWindowId, { focused: true }, () => {
            sendResponse({ status: "ok", windowId: detachedWindowId, reopened: false });
          });
        }
      });
      return true;
    }

    function criarNovaJanela() {
      chrome.windows.getCurrent((curWin) => {
        const left = curWin ? Math.max(20, curWin.left + curWin.width + 10) : 100;
        const top = curWin ? Math.max(20, curWin.top) : 100;
        chrome.windows.create({
          url: url,
          type: "popup",
          width: 480,
          height: 820,
          left: left,
          top: top,
          focused: true
        }, (win) => {
          detachedWindowId = win ? win.id : null;
          sendResponse({ status: "ok", windowId: detachedWindowId, reopened: true });
        });
      });
    }

    criarNovaJanela();
    return true;
  }
});

chrome.windows.onRemoved.addListener((winId) => {
  if (winId === detachedWindowId) {
    detachedWindowId = null;
  }
});

