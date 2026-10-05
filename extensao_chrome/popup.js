// Popup JS - PJe Voto Automático

document.addEventListener('DOMContentLoaded', async () => {
  const relatoresListEl = document.getElementById('relatores-list');
  const relatoresCountEl = document.getElementById('relatores-count');
  const newRelatorInput = document.getElementById('new-relator-input');
  const addRelatorBtn = document.getElementById('add-relator-btn');
  const voteDelaySelect = document.getElementById('vote-delay');
  const batchPauseSelect = document.getElementById('batch-pause');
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

  if (data.delayVoteMs) voteDelaySelect.value = String(data.delayVoteMs);
  if (data.pauseBatchMs) batchPauseSelect.value = String(data.pauseBatchMs);
  if (data.soundAlerts !== undefined) soundAlertsCheckbox.checked = data.soundAlerts;

  function renderRelatores() {
    relatoresCountEl.textContent = trustedRelatores.length;
    relatoresListEl.innerHTML = trustedRelatores.map((name, idx) => `
      <div class="relator-item">
        <span class="relator-name" title="${name}">👤 ${name}</span>
        <button class="btn-remove" data-idx="${idx}" title="Excluir relator da lista" aria-label="Excluir ${name}">
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none; display:block;">
            <polyline points="3 6 5 6 21 6"></polyline>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
            <line x1="10" y1="11" x2="10" y2="17"></line>
            <line x1="14" y1="11" x2="14" y2="17"></line>
          </svg>
        </button>
      </div>
    `).join('');

    relatoresListEl.querySelectorAll('.btn-remove').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const idx = parseInt(e.currentTarget.getAttribute('data-idx'));
        const name = trustedRelatores[idx];
        if (confirm(`Deseja realmente excluir "${name}" da lista de relatores de confiança?`)) {
          trustedRelatores.splice(idx, 1);
          await chrome.storage.local.set({ trustedRelatores });
          renderRelatores();
        }
      });
    });
  }

  // Add Relator
  addRelatorBtn.addEventListener('click', async () => {
    const val = newRelatorInput.value.trim();
    if (val && !trustedRelatores.includes(val)) {
      trustedRelatores.push(val);
      newRelatorInput.value = '';
      await chrome.storage.local.set({ trustedRelatores });
      renderRelatores();
    }
  });

  newRelatorInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addRelatorBtn.click();
  });

  // Save Settings Changes
  voteDelaySelect.addEventListener('change', async () => {
    await chrome.storage.local.set({ delayVoteMs: parseInt(voteDelaySelect.value) });
  });

  batchPauseSelect.addEventListener('change', async () => {
    await chrome.storage.local.set({ pauseBatchMs: parseInt(batchPauseSelect.value) });
  });

  soundAlertsCheckbox.addEventListener('change', async () => {
    await chrome.storage.local.set({ soundAlerts: soundAlertsCheckbox.checked });
  });

  renderRelatores();
});
