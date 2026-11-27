// Janela Independente - Assistente de Sessão Virtual
// Permite mover o painel para qualquer monitor e controlar a sessão do PJe em tempo real

document.addEventListener('DOMContentLoaded', async () => {
  let targetTabId = null;
  let targetTabTitle = '';

  const connDot = document.getElementById('conn-dot');
  const connText = document.getElementById('conn-text');
  const btnReconnect = document.getElementById('btn-reconnect');

  const statusDot = document.getElementById('pje-status-dot');
  const statusText = document.getElementById('pje-status-text');
  const btnStart = document.getElementById('pje-btn-start-session');
  const btnPause = document.getElementById('pje-btn-pause');
  const btnStop = document.getElementById('pje-btn-stop');
  const btnFilterNao = document.getElementById('pje-btn-filter-nao');
  const btnRemoveVotes = document.getElementById('pje-btn-remove-votes');
  const chkRemoveAll = document.getElementById('pje-chk-remove-all');
  const btnSound = document.getElementById('pje-btn-sound');
  const speedSelect = document.getElementById('pje-speed-select');

  const cntVoted = document.getElementById('cnt-voted');
  const cntCrit = document.getElementById('cnt-crit');
  const cntRel = document.getElementById('cnt-rel');
  const cntAlready = document.getElementById('cnt-already');

  const logPreviewList = document.getElementById('pje-log-preview-list');
  const logsContainer = document.getElementById('pje-logs-container');
  const votedContainer = document.getElementById('pje-voted-container');
  const rulesContainer = document.getElementById('pje-rules-list-container');
  const cntTabRules = document.getElementById('cnt-tab-rules');
  const cntTabVotos = document.getElementById('cnt-tab-votos');

  let currentRules = [];
  let currentVotedRecords = [];
  let soundAlerts = true;

  // Busca aba do PJe aberta
  async function findPjeTab() {
    connDot.className = 'pje-conn-dot';
    connText.textContent = 'Localizando aba com sessão do PJe...';
    try {
      const tabs = await chrome.tabs.query({});
      // Procura primeiro abas com /sessao/ no PJe
      let pjeTabs = tabs.filter(t => t.url && (t.url.includes('tjba.jus.br') || t.url.includes('localhost') || t.url.includes('cnj.cloud')));
      let sessionTab = pjeTabs.find(t => t.url && /sessao/i.test(t.url)) || pjeTabs[0];

      if (sessionTab) {
        targetTabId = sessionTab.id;
        targetTabTitle = sessionTab.title || 'Sessão PJe';
        connDot.className = 'pje-conn-dot online';
        connText.innerHTML = `🟢 Conectado: <b style="color:#f8fafc;">${escapeHtml(targetTabTitle.substring(0, 36))}</b>`;
        requestTabState();
      } else {
        targetTabId = null;
        connDot.className = 'pje-conn-dot offline';
        connText.innerHTML = `⚠️ Nenhuma aba do PJe localizada. Abra o PJe no Chrome.`;
      }
    } catch (e) {
      connDot.className = 'pje-conn-dot offline';
      connText.textContent = 'Erro ao conectar à aba do PJe.';
    }
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  // Pede estado atual para a aba
  function requestTabState() {
    if (!targetTabId) return;
    chrome.tabs.sendMessage(targetTabId, { action: 'GET_PJE_STATE' }, (res) => {
      if (chrome.runtime.lastError || !res || res.status !== 'ok') {
        // Tenta reconectar se a aba foi fechada ou recarregada
        setTimeout(findPjeTab, 1500);
      } else if (res.data) {
        applyState(res.data);
      }
    });
  }

  // Envia comando para a aba do PJe
  // Envia comando para a aba do PJe
  function sendCommandToPje(cmdName, extraData = {}) {
    if (!targetTabId) {
      findPjeTab().then(() => {
        if (targetTabId) sendCommandToPje(cmdName, extraData);
        else alert('Abra a tela de sessão do PJe no navegador para executar comandos.');
      });
      return;
    }
    chrome.tabs.sendMessage(targetTabId, { action: 'ACTION_FROM_DETACHED', name: cmdName, ...extraData }, (res) => {
      if (chrome.runtime.lastError) {
        findPjeTab();
      }
    });
  }

  // ======================================================================
  // NOTA ADESIVA FLUTUANTE & CONFERÊNCIA DE PROCESSOS
  // ======================================================================
  let currentStickyEl = null;
  let stickyCloseTimeout = null;

  function destroyStickyNotePopover() {
    if (stickyCloseTimeout) {
      clearTimeout(stickyCloseTimeout);
      stickyCloseTimeout = null;
    }
    if (currentStickyEl) {
      try { currentStickyEl.remove(); } catch (e) { }
      currentStickyEl = null;
    }
  }

  function highlightTermsInText(text, terms) {
    if (!text) return '';
    let safe = escapeHtml(text);
    if (!terms || terms.length === 0) return safe;
    terms.forEach((term) => {
      const clean = String(term).trim();
      if (!clean || clean.length < 2) return;
      try {
        const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regex = new RegExp(`(${escaped})`, 'gi');
        safe = safe.replace(regex, '<mark class="pje-sticky-highlight">$1</mark>');
      } catch (e) { }
    });
    return safe;
  }

  function showStickyNotePopover(item, targetEl) {
    destroyStickyNotePopover();
    if (!item || !targetEl) return;

    const pop = document.createElement('div');
    pop.className = 'pje-sticky-note-popover';
    pop.id = 'pje-active-sticky-popover';

    const matchedTerms = item.matchedTerms || [];
    const safeEmenta = item.ementa
      ? highlightTermsInText(item.ementa, matchedTerms)
      : '<span style="color:#cbd5e1; font-style:italic;">Ementa não localizada ou não disponibilizada pelo relator no PJe.</span>';

    pop.innerHTML = `
      <div class="pje-sticky-note-header">
        <div style="display:flex; align-items:center; gap:6px; min-width:0;">
          <span style="font-size:14px; flex-shrink:0;">📌</span>
          <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-weight:700;">Ementa: ${escapeHtml(item.processNum)}</span>
        </div>
        <div class="pje-sticky-header-actions">
          <button type="button" class="pje-sticky-btn" title="Nota Adesiva">+</button>
          <button type="button" class="pje-sticky-btn" title="Opções">···</button>
          <button type="button" class="pje-sticky-btn pje-sticky-btn-close" id="pje-sticky-close-btn" title="Fechar (Esc)">✕</button>
        </div>
      </div>
      <div class="pje-sticky-note-body pje-sticky-pure-ementa">
        <div class="pje-sticky-ementa-box">
          ${safeEmenta}
        </div>
        <div class="pje-sticky-footer-hint">
          <span>💡</span>
          <span>Clique no processo para focar e rolar até ele no PJe</span>
        </div>
      </div>
    `;

    document.body.appendChild(pop);
    currentStickyEl = pop;

    const rect = targetEl.getBoundingClientRect();
    const popWidth = 440;
    const popHeight = Math.min(460, pop.offsetHeight || 380);

    let left = rect.left - popWidth - 12;
    if (left < 10) left = rect.right + 12;
    if (left + popWidth > window.innerWidth - 10) left = Math.max(10, window.innerWidth - popWidth - 16);

    let top = rect.top - 16;
    if (top + popHeight > window.innerHeight - 10) top = Math.max(10, window.innerHeight - popHeight - 16);
    if (top < 10) top = 10;

    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;

    pop.addEventListener('mouseenter', () => {
      if (stickyCloseTimeout) { clearTimeout(stickyCloseTimeout); stickyCloseTimeout = null; }
    });
    pop.addEventListener('mouseleave', () => {
      stickyCloseTimeout = setTimeout(destroyStickyNotePopover, 250);
    });
    pop.querySelector('#pje-sticky-close-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      destroyStickyNotePopover();
    });
  }

  function hideConfirmUiInDetached() {
    const box = document.getElementById('pje-confirm-box');
    if (box) {
      box.style.display = 'none';
      box.innerHTML = '';
    }
    destroyStickyNotePopover();
  }

  function showConfirmUiInDetached(plan) {
    const box = document.getElementById('pje-confirm-box');
    if (!box) return;
    document.querySelector('.pje-tab-btn[data-tab="voto"]')?.click();
    box.innerHTML = '';

  window.showConfirmUiInDetached = showConfirmUiInDetached;
  window.showStickyNotePopover = showStickyNotePopover;

    const itens = plan.itens || [];
    const selectedPids = new Set(itens.map((i) => i.pid));

    const isRemover = plan.acao === 'REMOVER';
    const titleText = isRemover
      ? `REMOVER votos em ${plan.total} processo(s)?`
      : `Página ${plan.pagina}: Votar em ${plan.total} processo(s)`;

    const descText = isRemover
      ? 'O PJe apagará os documentos de voto já preparados para os processos marcados abaixo:'
      : 'Conferência de voto: passe o mouse para ver a Nota Adesiva com o critério ou clique no processo para rolar no PJe:';

    const header = document.createElement('div');
    header.innerHTML = `
      <div class="pje-confirm-header-title">${escapeHtml(titleText)}</div>
      <div class="pje-confirm-header-desc">${escapeHtml(descText)}</div>
    `;
    box.appendChild(header);

    const toolbar = document.createElement('div');
    toolbar.className = 'pje-confirm-toolbar';
    toolbar.innerHTML = `
      <label class="pje-confirm-select-all-label">
        <input type="checkbox" id="pje-detached-confirm-chk-all" checked>
        <span>Selecionar todos (<b id="pje-detached-selected-count">${selectedPids.size}</b>/${itens.length})</span>
      </label>
      <span class="pje-confirm-hint">💡 Hover = Nota Adesiva | Clique = Rola no PJe</span>
    `;
    box.appendChild(toolbar);

    const list = document.createElement('div');
    list.className = 'pje-confirm-items-list';

    itens.forEach((item) => {
      const row = document.createElement('div');
      row.className = 'pje-confirm-item';
      row.dataset.pid = item.pid;

      row.innerHTML = `
        <div class="pje-confirm-item-main">
          <input type="checkbox" class="pje-confirm-item-chk" data-pid="${escapeHtml(item.pid)}" checked>
          <div class="pje-confirm-item-info">
            <a href="javascript:void(0)" class="pje-confirm-cnj-link" data-pid="${escapeHtml(item.pid)}" title="Clique para rolar e focar neste processo no PJe">
              ${escapeHtml(item.processNum)} ↗
            </a>
            <div class="pje-confirm-meta-row">
              <span class="pje-confirm-relator" title="${escapeHtml(item.relatorName)}">👤 ${escapeHtml(item.relatorName)}</span>
              ${item.tipoVotoRelator ? `<span class="pje-confirm-tipo-voto">⚖️ ${escapeHtml(item.tipoVotoRelator)}</span>` : ''}
              <span class="pje-confirm-crit-tag" title="${escapeHtml(item.criterioDesc)}">🎯 ${escapeHtml(item.criterioShort || 'Critério')}</span>
            </div>
          </div>
        </div>
        <button type="button" class="pje-btn-inspect-sticky" data-pid="${escapeHtml(item.pid)}" title="Ver Nota Adesiva com dados e ementa">
          📝 Nota
        </button>
      `;

      const chk = row.querySelector('.pje-confirm-item-chk');
      chk.addEventListener('change', () => {
        if (chk.checked) {
          selectedPids.add(item.pid);
          row.classList.remove('unchecked');
        } else {
          selectedPids.delete(item.pid);
          row.classList.add('unchecked');
        }
        updateButtonState();
      });

      const triggerElements = [row, row.querySelector('.pje-btn-inspect-sticky')];
      triggerElements.forEach((el) => {
        if (!el) return;
        el.addEventListener('mouseenter', () => {
          if (stickyCloseTimeout) { clearTimeout(stickyCloseTimeout); stickyCloseTimeout = null; }
          showStickyNotePopover(item, el);
        });
        el.addEventListener('mouseleave', () => {
          stickyCloseTimeout = setTimeout(destroyStickyNotePopover, 300);
        });
      });

      row.querySelector('.pje-confirm-cnj-link')?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        sendCommandToPje('INSPECT_PROCESS', { pid: item.pid });
      });

      list.appendChild(row);
    });

    box.appendChild(list);

    const actionsRow = document.createElement('div');
    actionsRow.className = 'pje-confirm-actions-row';

    const okBtn = document.createElement('button');
    okBtn.className = 'pje-btn pje-btn-primary';
    okBtn.style.flex = '1';
    okBtn.id = 'pje-detached-btn-confirm-ok';

    const cancelBtn = document.createElement('button');
    cancelBtn.className = 'pje-btn pje-btn-stop';
    cancelBtn.style.flex = '1';
    cancelBtn.id = 'pje-detached-btn-confirm-cancel';
    cancelBtn.textContent = '✖ Cancelar';

    function updateButtonState() {
      const count = selectedPids.size;
      const total = itens.length;
      okBtn.textContent = isRemover
        ? `✔ Confirmar remoção (${count})`
        : `✔ Confirmar ${count} de ${total} voto(s)`;
      okBtn.disabled = (count === 0);

      const countEl = document.getElementById('pje-detached-selected-count');
      if (countEl) countEl.textContent = count;
      const allChk = document.getElementById('pje-detached-confirm-chk-all');
      if (allChk) allChk.checked = (count === total && total > 0);
    }

    toolbar.querySelector('#pje-detached-confirm-chk-all')?.addEventListener('change', (e) => {
      const checked = e.target.checked;
      list.querySelectorAll('.pje-confirm-item-chk').forEach((chk) => {
        chk.checked = checked;
        const pid = chk.dataset.pid;
        const row = list.querySelector(`.pje-confirm-item[data-pid="${pid}"]`);
        if (checked) {
          selectedPids.add(pid);
          if (row) row.classList.remove('unchecked');
        } else {
          selectedPids.delete(pid);
          if (row) row.classList.add('unchecked');
        }
      });
      updateButtonState();
    });

    okBtn.addEventListener('click', () => {
      hideConfirmUiInDetached();
      sendCommandToPje('CONFIRM', { selectedPids: Array.from(selectedPids) });
    });

    cancelBtn.addEventListener('click', () => {
      hideConfirmUiInDetached();
      sendCommandToPje('CANCEL');
    });

    actionsRow.appendChild(okBtn);
    actionsRow.appendChild(cancelBtn);
    box.appendChild(actionsRow);

    updateButtonState();
    box.style.display = 'flex';
  }

  // Aplica estado recebido
  function applyState(data) {
    if (!data) return;
    const status = data.status || 'idle';
    statusDot.className = `pje-status-dot ${status}`;

    if (data.currentPlan) {
      showConfirmUiInDetached(data.currentPlan);
    } else if (status === 'idle' || status === 'stopped') {
      hideConfirmUiInDetached();
    }

    if (status === 'running') {
      statusText.textContent = 'Executando votação...';
      btnStart.disabled = true;
      btnPause.disabled = false;
      btnPause.textContent = '⏸ Pausar';
      btnStop.disabled = false;
      btnRemoveVotes.disabled = true;
    } else if (status === 'paused') {
      statusText.textContent = 'Automação Pausada';
      btnStart.disabled = true;
      btnPause.disabled = false;
      btnPause.textContent = '▶ Retomar';
      btnStop.disabled = false;
      btnRemoveVotes.disabled = true;
    } else {
      statusText.textContent = status === 'stopped' ? 'Parado' : 'Pronto para iniciar';
      btnStart.disabled = false;
      btnPause.disabled = true;
      btnPause.textContent = '⏸ Pausar';
      btnStop.disabled = true;
      btnRemoveVotes.disabled = false;
    }

    if (data.counters) {
      cntVoted.textContent = data.counters.voted || 0;
      cntCrit.textContent = data.counters.skippedCriteria || 0;
      cntRel.textContent = data.counters.skippedRelator || 0;
      cntAlready.textContent = data.counters.alreadyVoted || 0;
    }

    if (data.logs && Array.isArray(data.logs)) {
      renderLogs(data.logs);
    }

    if (data.votedRecords && Array.isArray(data.votedRecords)) {
      currentVotedRecords = data.votedRecords;
      renderVotedList(data.votedRecords);
    }

    if (data.soundAlerts !== undefined) {
      soundAlerts = !!data.soundAlerts;
      btnSound.textContent = soundAlerts ? '🔊' : '🔇';
    }

    if (data.speedProfile && speedSelect) {
      speedSelect.value = data.speedProfile;
    }
  }

  function renderLogs(logs) {
    if (logPreviewList) {
      logPreviewList.innerHTML = '';
      const recent = logs.slice(0, 4);
      if (recent.length === 0) {
        logPreviewList.innerHTML = '<div style="color:#64748b; font-size:11px; padding:4px 0;">Nenhuma atividade recente.</div>';
      } else {
        recent.forEach(log => {
          const item = document.createElement('div');
          item.className = 'pje-log-preview-item';
          const typeClass = String(log.type || '').replace(/[^a-z]/g, '');
          item.innerHTML = `<span class="pje-log-preview-time">[${escapeHtml(log.timestamp)}]</span> <span class="pje-log-preview-msg ${typeClass}">${escapeHtml(log.message)}</span>`;
          logPreviewList.appendChild(item);
        });
      }
    }

    if (logsContainer) {
      logsContainer.innerHTML = '';
      logs.forEach(log => {
        const row = document.createElement('div');
        row.className = `pje-log-item ${String(log.type).replace(/[^a-z]/g, '')}`;
        row.innerHTML = `<span class="pje-log-time">[${escapeHtml(log.timestamp)}]</span> <span>${escapeHtml(log.message)}</span>`;
        logsContainer.appendChild(row);
      });
    }
  }

  function renderVotedList(records) {
    if (cntTabVotos) cntTabVotos.textContent = records.length;
    if (!votedContainer) return;
    if (records.length === 0) {
      votedContainer.innerHTML = '<div style="color:#94a3b8; font-size:11px; text-align:center; padding:16px 8px;">Nenhum processo votado registrado nesta sessão.</div>';
      return;
    }
    votedContainer.innerHTML = '';
    records.slice(0, 50).forEach(rec => {
      const item = document.createElement('div');
      item.className = 'pje-voted-item';
      item.innerHTML = `
        <div class="pje-voted-row-top">
          <span class="pje-voted-cnj">${escapeHtml(rec.processNum)}</span>
          <span class="pje-voted-time">${escapeHtml(rec.data)} ${escapeHtml(rec.hora)}</span>
        </div>
        <div class="pje-voted-row-bottom">
          <span class="pje-voted-relator">👤 ${escapeHtml(rec.relatorName)}</span>
          <span class="pje-voted-vote-badge">Acompanha</span>
        </div>
      `;
      votedContainer.appendChild(item);
    });
  }

  // Carrega e renderiza critérios do storage
  async function loadRules() {
    const data = await chrome.storage.local.get(['votingRules']);
    currentRules = data.votingRules || [];
    renderRules();
  }

  function renderRules() {
    if (cntTabRules) cntTabRules.textContent = currentRules.length;
    const summaryTitle = document.getElementById('pje-summary-rules-title');
    const summaryDesc = document.getElementById('pje-summary-rules-desc');
    const activeCount = currentRules.filter(r => r.enabled).length;

    if (summaryTitle && summaryDesc) {
      if (currentRules.length === 0) {
        summaryTitle.textContent = 'Nenhum Critério Cadastrado';
        summaryDesc.textContent = 'Clique para configurar critérios de votação';
      } else {
        summaryTitle.textContent = `${activeCount} Critério(s) de Votação Ativo(s)`;
        summaryDesc.textContent = 'O assistente votará quando atender a qualquer uma das regras';
      }
    }

    if (!rulesContainer) return;
    rulesContainer.innerHTML = '';
    if (currentRules.length === 0) {
      rulesContainer.innerHTML = `
        <div class="pje-rules-empty-card">
          <div class="pje-rules-empty-icon">📋</div>
          <div style="font-weight:700; font-size:14px; color:#f8fafc; margin-bottom:4px;">Nenhum critério configurado</div>
          <div>Clique no botão acima <b>"➕ Adicionar Novo Critério"</b> para definir quando o assistente deve votar.</div>
        </div>`;
      return;
    }

    currentRules.forEach((rule, idx) => {
      const card = document.createElement('div');
      card.className = `pje-rule-card ${rule.enabled ? 'active' : 'disabled'}`;
      card.innerHTML = `
        <div class="pje-rule-card-header">
          <label class="pje-rule-toggle-label" title="${rule.enabled ? 'Critério ATIVO (clique para pausar)' : 'Critério INATIVO (clique para ativar)'}">
            <input type="checkbox" class="pje-rule-toggle-input" data-idx="${idx}" ${rule.enabled ? 'checked' : ''} />
            <span class="pje-rule-toggle-slider"></span>
            <span class="pje-rule-status-badge ${rule.enabled ? 'badge-active' : 'badge-inactive'}">
              ${rule.enabled ? 'ATIVO' : 'PAUSADO'}
            </span>
          </label>
          <div class="pje-rule-card-actions">
            <button type="button" class="pje-rule-action-btn btn-delete-rule" data-idx="${idx}" title="Excluir critério">🗑️</button>
          </div>
        </div>
        <div class="pje-rule-chips-row">
          <span class="pje-chip chip-orgao">🏛️ ${escapeHtml(rule.orgao || 'Qualquer Órgão')}</span>
          <span class="pje-chip chip-voto">⚖️ ${escapeHtml(rule.tipoVoto || 'Qualquer Voto')}</span>
          ${rule.assunto ? `<span class="pje-chip chip-assunto">📑 ${escapeHtml(rule.assunto)}</span>` : ''}
          ${rule.ementa ? `<span class="pje-chip chip-ementa">📝 ${escapeHtml(rule.ementa)}</span>` : ''}
        </div>
      `;
      rulesContainer.appendChild(card);
    });

    // Toggle switch
    rulesContainer.querySelectorAll('.pje-rule-toggle-input').forEach(inp => {
      inp.addEventListener('change', async (e) => {
        const idx = parseInt(e.target.dataset.idx, 10);
        if (currentRules[idx]) {
          currentRules[idx].enabled = e.target.checked;
          await chrome.storage.local.set({ votingRules: currentRules });
          renderRules();
        }
      });
    });

    // Delete rule
    rulesContainer.querySelectorAll('.btn-delete-rule').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const idx = parseInt(btn.dataset.idx, 10);
        if (confirm('Tem certeza que deseja remover este critério?')) {
          currentRules.splice(idx, 1);
          await chrome.storage.local.set({ votingRules: currentRules });
          renderRules();
        }
      });
    });
  }

  // Drawer de adicionar critério
  const drawer = document.getElementById('pje-add-rule-drawer');
  const btnShowDrawer = document.getElementById('pje-btn-show-add-drawer');
  const btnCloseDrawer = document.getElementById('pje-btn-close-drawer');
  const btnCancelDrawer = document.getElementById('pje-btn-cancel-drawer');
  const btnSaveRule = document.getElementById('pje-btn-add-rule');

  btnShowDrawer?.addEventListener('click', () => { drawer.style.display = 'flex'; });
  btnCloseDrawer?.addEventListener('click', () => { drawer.style.display = 'none'; });
  btnCancelDrawer?.addEventListener('click', () => { drawer.style.display = 'none'; });

  btnSaveRule?.addEventListener('click', async () => {
    const orgao = document.getElementById('pje-rule-orgao')?.value.trim();
    const tipoVoto = document.getElementById('pje-rule-tipovoto-select')?.value || 'QUALQUER';
    const assunto = document.getElementById('pje-rule-assunto')?.value.trim();
    const ementa = document.getElementById('pje-rule-ementa')?.value.trim();

    currentRules.push({
      id: 'rule-' + Date.now(),
      enabled: true,
      orgao: orgao || 'QUALQUER',
      tipoVoto,
      assunto,
      ementa
    });

    await chrome.storage.local.set({ votingRules: currentRules });
    renderRules();
    drawer.style.display = 'none';
    document.getElementById('pje-rule-orgao').value = '';
    document.getElementById('pje-rule-assunto').value = '';
    document.getElementById('pje-rule-ementa').value = '';
  });

  // Botões principais
  btnStart?.addEventListener('click', () => sendCommandToPje('START'));
  btnPause?.addEventListener('click', () => sendCommandToPje('PAUSE'));
  btnStop?.addEventListener('click', () => sendCommandToPje('STOP'));
  btnFilterNao?.addEventListener('click', () => sendCommandToPje('FILTER_ONLY'));
  btnRemoveVotes?.addEventListener('click', () => {
    const all = chkRemoveAll && chkRemoveAll.checked;
    sendCommandToPje(all ? 'REMOVE_ALL_VOTES' : 'REMOVE_VOTES');
  });

  document.getElementById('pje-btn-export-excel-footer')?.addEventListener('click', () => sendCommandToPje('EXPORT_EXCEL'));
  document.getElementById('pje-btn-export-excel-tab')?.addEventListener('click', () => sendCommandToPje('EXPORT_EXCEL'));
  document.getElementById('pje-btn-export-csv-tab')?.addEventListener('click', () => sendCommandToPje('EXPORT_CSV'));
  document.getElementById('pje-btn-clear-votos')?.addEventListener('click', () => sendCommandToPje('CLEAR_VOTES'));

  btnSound?.addEventListener('click', async () => {
    soundAlerts = !soundAlerts;
    btnSound.textContent = soundAlerts ? '🔊' : '🔇';
    await chrome.storage.local.set({ soundAlerts });
  });

  speedSelect?.addEventListener('change', async (e) => {
    await chrome.storage.local.set({ speedProfile: e.target.value });
  });

  btnReconnect?.addEventListener('click', findPjeTab);

  // Tabs de navegação
  const tabs = document.querySelectorAll('.pje-tab-btn');
  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      tabs.forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      const target = tab.getAttribute('data-tab');
      ['voto', 'criterios', 'votos', 'logs'].forEach(t => {
        const pane = document.getElementById(`tab-${t}`);
        if (pane) {
          if (t === target) {
            pane.classList.add('active');
            pane.style.display = 'flex';
          } else {
            pane.classList.remove('active');
            pane.style.display = 'none';
          }
        }
      });
    });
  });

  document.getElementById('pje-btn-go-to-criterios')?.addEventListener('click', () => {
    document.querySelector('.pje-tab-btn[data-tab="criterios"]')?.click();
  });
  document.getElementById('pje-summary-rules-card')?.addEventListener('click', () => {
    document.querySelector('.pje-tab-btn[data-tab="criterios"]')?.click();
  });

  // Escuta broadcast vindo da aba do PJe
  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg) return;
    if (msg.action === 'PJE_STATE_CHANGE' && msg.data) {
      applyState(msg.data);
    } else if (msg.action === 'PJE_CONFIRM_PLAN' && msg.plan) {
      showConfirmUiInDetached(msg.plan);
    } else if (msg.action === 'PJE_CONFIRM_HIDE') {
      hideConfirmUiInDetached();
    }
  });

  // Inicialização
  await loadRules();
  await findPjeTab();

  // Polling suave a cada 2.5s para manter conexão ativa caso a aba do PJe mude de URL
  setInterval(() => {
    if (!targetTabId) findPjeTab();
    else requestTabState();
  }, 2500);
});
