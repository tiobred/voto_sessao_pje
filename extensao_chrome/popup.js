// Popup JS - Assistente de Sessão Virtual

document.addEventListener('DOMContentLoaded', async () => {
  const relatoresListEl = document.getElementById('relatores-list');
  const relatoresCountEl = document.getElementById('relatores-count');
  const newRelatorInput = document.getElementById('new-relator-input');
  const addRelatorBtn = document.getElementById('add-relator-btn');
  const speedProfileSelect = document.getElementById('speed-profile');
  const customSpeedFields = document.getElementById('custom-speed-fields');
  const customMinDelayInput = document.getElementById('custom-min-delay');
  const customMaxDelayInput = document.getElementById('custom-max-delay');
  const customMinBatchInput = document.getElementById('custom-min-batch');
  const customMaxBatchInput = document.getElementById('custom-max-batch');
  const soundAlertsCheckbox = document.getElementById('sound-alerts');

  // Load configuration
  let data = await chrome.storage.local.get(null);
  let trustedRelatores = data.trustedRelatores || [
    "Des. Joséfison Silva Oliveira",
    "José Fison",
    "Jose Fison",
    "Des. Paulo Alberto Nunes Chenaud",
    "Paulo Alberto Nunes Chenaud"
  ];

  if (data.speedProfile && speedProfileSelect) {
    speedProfileSelect.value = data.speedProfile;
  }
  if (customSpeedFields) {
    customSpeedFields.style.display = speedProfileSelect.value === 'custom' ? 'flex' : 'none';
  }
  if (data.customMinDelay && customMinDelayInput) customMinDelayInput.value = (data.customMinDelay / 1000).toFixed(1);
  if (data.customMaxDelay && customMaxDelayInput) customMaxDelayInput.value = (data.customMaxDelay / 1000).toFixed(1);
  if (data.customMinBatchPause && customMinBatchInput) customMinBatchInput.value = (data.customMinBatchPause / 1000).toFixed(1);
  if (data.customMaxBatchPause && customMaxBatchInput) customMaxBatchInput.value = (data.customMaxBatchPause / 1000).toFixed(1);
  if (data.soundAlerts !== undefined) soundAlertsCheckbox.checked = data.soundAlerts;

  let votingRules = Array.isArray(data.votingRules) ? data.votingRules : [];
  if (votingRules.length === 0 && trustedRelatores.length > 0) {
    votingRules = trustedRelatores.map((r, i) => ({
      id: `rule-${i + 1}`,
      enabled: true,
      orgao: r,
      tipoVoto: 'QUALQUER',
      assunto: ''
    }));
  }

  function renderRelatores() {
    relatoresCountEl.textContent = votingRules.filter(r => r.enabled !== false).length;
    if (votingRules.length === 0) {
      relatoresListEl.innerHTML = '<div style="color:#94a3b8; font-size:11px; text-align:center; padding:10px;">Nenhum critério ativo. Abra o painel no PJe para adicionar.</div>';
      return;
    }

    relatoresListEl.innerHTML = votingRules.map((rule, idx) => `
      <div class="relator-item" style="flex-direction:column; align-items:flex-start; gap:4px; padding:6px 8px; opacity:${rule.enabled !== false ? '1' : '0.5'};">
        <div style="display:flex; justify-content:space-between; width:100%; align-items:center;">
          <span class="relator-name" style="font-weight:600; color:#38bdf8;" title="${rule.orgao}">🏛️ ${rule.orgao || 'Qualquer Órgão'}</span>
          <button class="btn-remove" data-idx="${idx}" title="Excluir critério" aria-label="Excluir critério">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none; display:block;">
              <polyline points="3 6 5 6 21 6"></polyline>
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
              <line x1="10" y1="11" x2="10" y2="17"></line>
              <line x1="14" y1="11" x2="14" y2="17"></line>
            </svg>
          </button>
        </div>
        <div style="display:flex; gap:4px; flex-wrap:wrap; font-size:10px;">
          <span style="background:rgba(16,185,129,0.18); color:#34d399; padding:1px 5px; border-radius:3px;">📜 ${rule.tipoVoto && rule.tipoVoto !== 'QUALQUER' ? rule.tipoVoto : 'Qualquer voto'}</span>
          ${rule.assunto ? `<span style="background:rgba(245,158,11,0.18); color:#fbbf24; padding:1px 5px; border-radius:3px;">🔍 ${rule.assunto}</span>` : ''}
        </div>
      </div>
    `).join('');

    relatoresListEl.querySelectorAll('.btn-remove').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const idx = parseInt(e.currentTarget.getAttribute('data-idx'));
        const rule = votingRules[idx];
        if (confirm(`Deseja realmente excluir este critério?\n\n${rule.orgao || 'Qualquer Órgão'} [${rule.tipoVoto || 'Qualquer'}]`)) {
          votingRules.splice(idx, 1);
          await chrome.storage.local.set({ votingRules });
          renderRelatores();
        }
      });
    });
  }

  // Save Speed Profile & Timing Changes
  speedProfileSelect?.addEventListener('change', async () => {
    const val = speedProfileSelect.value;
    if (customSpeedFields) {
      customSpeedFields.style.display = val === 'custom' ? 'flex' : 'none';
    }
    await chrome.storage.local.set({ speedProfile: val });
  });

  async function saveCustomSpeeds() {
    const minDelay = Math.max(500, Math.round(parseFloat(customMinDelayInput.value || 1.8) * 1000));
    const maxDelay = Math.max(minDelay, Math.round(parseFloat(customMaxDelayInput.value || 3.2) * 1000));
    const minBatch = Math.max(500, Math.round(parseFloat(customMinBatchInput.value || 2.0) * 1000));
    const maxBatch = Math.max(minBatch, Math.round(parseFloat(customMaxBatchInput.value || 3.8) * 1000));
    await chrome.storage.local.set({
      customMinDelay: minDelay,
      customMaxDelay: maxDelay,
      customMinBatchPause: minBatch,
      customMaxBatchPause: maxBatch
    });
  }

  [customMinDelayInput, customMaxDelayInput, customMinBatchInput, customMaxBatchInput].forEach(inp => {
    inp?.addEventListener('change', saveCustomSpeeds);
  });

  soundAlertsCheckbox.addEventListener('change', async () => {
    await chrome.storage.local.set({ soundAlerts: soundAlertsCheckbox.checked });
  });

  // Panel Control Buttons
  const showPanelBtn = document.getElementById('show-panel-btn');
  const hidePanelBtn = document.getElementById('hide-panel-btn');
  const openWindowBtn = document.getElementById('open-window-btn');

  async function sendToActivePjeTab(action) {
    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tabs && tabs[0] && tabs[0].id) {
        chrome.tabs.sendMessage(tabs[0].id, { action });
      }
    } catch (e) {
      console.warn('Não foi possível enviar comando para a aba:', e);
    }
  }

  if (showPanelBtn) {
    showPanelBtn.addEventListener('click', () => sendToActivePjeTab('RESTORE_PANEL'));
  }
  if (hidePanelBtn) {
    hidePanelBtn.addEventListener('click', () => sendToActivePjeTab('CLOSE_PANEL'));
  }
  if (openWindowBtn) {
    openWindowBtn.addEventListener('click', () => {
      chrome.runtime.sendMessage({ action: 'OPEN_DETACHED_WINDOW' });
      window.close();
    });
  }

  renderRelatores();
});
