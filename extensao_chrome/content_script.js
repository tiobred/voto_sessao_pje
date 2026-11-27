/**
 * Assistente de Sessão Virtual - Plenário Virtual TJBA
 * Extensão Chrome Manifest V3 para Acompanhamento de Relator
 * Perfil: Des. Raimundo Nonato
 * Versão: 1.5.0
 *
 * 1.4.0: Remover votos aplica o filtro "Situação do voto = Sim" antes (repete se houver mais de uma página); a votação (filtro "Não") ignora de saída as linhas "Não votante".
 * 1.3.2: Remover votos não aborta quando a página bloqueia script injetado; só para se o PJe exigir confirmação nativa.
 * 1.3.1: A caixa de confirmação rola até ficar visível; o log resumido mostra as 4 ações mais recentes (antes mostrava as mais antigas).
 * 1.3.0: Botão "Remover meus votos (teste)": remove o voto "Acompanha o relator" (só os registrados pela extensão, salvo opção), com confirmação no painel.
 * 1.2.3: A aba EMENTA é localizada pelo rótulo (a ordem das abas varia); nunca usa o texto do voto/relatório.
 * 1.2.2: Assunto/bloqueios lidos só do bloco do processo (o painel da ementa aberto contaminava) e só vota o que foi confirmado.
 * 1.2.1: Critério de ementa: o painel do relator agora é aberto e lido de verdade (antes a célula do processo era confundida com a ementa).
 * 1.2.0: Motor de critérios compostos (Órgão Julgador + Tipo de Voto do Relator + Assunto/Palavra-chave).
 *        Permite criar regras flexíveis onde cada critério pode ser exato ou 'QUALQUER'.
 *        Preserva bloqueios de segurança (divergência, vista, destaque, voto não liberado).
 *
 * 1.5.0: o voto só ocorre se o RELATOR (nome depois de "Des./Desa.") E o ÓRGÃO JULGADOR (nome do placar,
 *        em maiúsculas) estiverem na lista de confiança; confirmação visual antes de cada página de votos.
 *
 * Mudanças da 1.4.0 em relação à 1.3.0:
 *  - Painel só no frame principal; a automação roda SÓ no frame da sessão (sessao.seam).
 *  - Comunicação entre frames por postMessage com origem validada (antes: '*' sem checagem).
 *  - Leitura do texto da linha pelo conteúdo VISÍVEL (antes: cloneNode + innerText lia o menu oculto
 *    e marcava toda linha como "Pedido de Vista").
 *  - Relator lido do início da linha ("Desa. NOME - PARTES"), não do texto inteiro da célula.
 *  - Clique somente dentro da própria linha (removido o fallback que clicava no 1º item do documento).
 *  - Linha localizada de novo pelo id do processo a cada voto (o A4J re-renderiza a tabela) e voto
 *    confirmado pela presença de "Remover voto" na linha; sem confirmação não conta como votado.
 *  - "Já votado" = linha tem o item "Remover voto".
 *  - Paginação: vai para a página atual + 1 (antes: primeiro número inativo, que voltava à página 1).
 *  - Parada de emergência só em janelas/diálogos visíveis (antes: "503" em qualquer parte da página).
 *  - Log, relatores e CSV sem innerHTML com texto vindo da página.
 */

(function () {
  'use strict';

  if (window.__PJE_VOTO_INJECTED__) return;
  window.__PJE_VOTO_INJECTED__ = true;

  const VERSION = '1.5.0';

  const TIPOS_VOTO_PADRAO = [
    'QUALQUER',
    'Procedente',
    'Improcedente',
    'Procedente em parte',
    'Conhecido e provido',
    'Conhecido e não provido',
    'Conhecido em parte e provido',
    'Conhecido em parte e não provido',
    'Acolhido',
    'Rejeitado',
    'Acolhido em parte',
    'Concedido',
    'Denegado',
    'Concessão em parte',
    'Não conhecido',
    'Prejudicado',
    'Extinto com resolução do mérito',
    'Extinto sem resolução do mérito'
  ];

  function isPjePage() {
    const host = location.hostname.toLowerCase();
    const path = location.pathname.toLowerCase();
    // Domínios reais do PJe (ex: pje2g.tjba.jus.br, pje2g-simulacao-210.tjba.jus.br)
    const isPjeHost = (host.includes('pje') && (host.endsWith('tjba.jus.br') || host.endsWith('jus.br'))) || host.includes('cnj.cloud');
    // Ambiente local de mock/teste
    const isLocalMock = (host === 'localhost' || host === '127.0.0.1') && (path.includes('pje') || path.includes('sessao'));
    return isPjeHost || isLocalMock;
  }

  // Trava estrita: NUNCA executa nem injeta pop-up em outras abas ou sites normais
  if (!isPjePage()) return;

  const IS_TOP = window === window.top;
  const IS_WORKER = /sessao\.seam/.test(location.pathname); // tela da sessão (PJe legado)

  // Frames que não são nem o principal nem a sessão (ex.: iframe do CNJ) não fazem nada nesta versão.
  if (!IS_TOP && !IS_WORKER) return;

  console.log(`[Assistente Sessão Virtual v${VERSION}] Ativo em: ${location.origin}${location.pathname} | ${IS_TOP ? 'TOP' : 'IFRAME'}${IS_WORKER ? ' + SESSAO' : ''}`);

  const MSG = '__PJE_VOTO__';

  const SPEED_PROFILES = {
    natural: {
      name: 'Natural / Humano',
      voteDelayMin: 1800,
      voteDelayMax: 3200,
      batchPauseMin: 2000,
      batchPauseMax: 3800,
      hesitationMin: 180,
      hesitationMax: 400
    },
    rapido: {
      name: 'Rápido Dinâmico',
      voteDelayMin: 1200,
      voteDelayMax: 2000,
      batchPauseMin: 1500,
      batchPauseMax: 2500,
      hesitationMin: 120,
      hesitationMax: 250
    },
    cauteloso: {
      name: 'Cauteloso / Seguro',
      voteDelayMin: 2500,
      voteDelayMax: 4500,
      batchPauseMin: 3000,
      batchPauseMax: 5000,
      hesitationMin: 250,
      hesitationMax: 500
    },
    custom: {
      name: 'Personalizado',
      voteDelayMin: 1800,
      voteDelayMax: 3200,
      batchPauseMin: 2000,
      batchPauseMax: 3800,
      hesitationMin: 150,
      hesitationMax: 350
    }
  };

  let config = {
    trustedRelatores: [
      'Des. Joséfison Silva Oliveira',
      'José Fison',
      'Jose Fison',
      'Des. Paulo Alberto Nunes Chenaud',
      'Paulo Alberto Nunes Chenaud'
    ],
    votingRules: [
      {
        id: 'default-rule-1',
        enabled: true,
        orgao: 'Des. Joséfison Silva Oliveira',
        tipoVoto: 'QUALQUER',
        assunto: ''
      },
      {
        id: 'default-rule-2',
        enabled: true,
        orgao: 'Des. Paulo Alberto Nunes Chenaud',
        tipoVoto: 'QUALQUER',
        assunto: ''
      }
    ],
    speedProfile: 'natural',
    customMinDelay: 1800,
    customMaxDelay: 3200,
    customMinBatchPause: 2000,
    customMaxBatchPause: 3800,
    delayVoteMs: 1800,
    pauseBatchMs: 2000,
    batchSize: 2,
    maxVotos: 200,          // trava de segurança por execução
    maxPaginas: 20,
    aplicarFiltroNao: true, // filtra "Situação do voto = Não" antes de votar
    exigirPlacarNaLista: false, // se true, exige que o nome do placar (coluna da direita) TAMBÉM esteja na lista
    confirmarAntes: true,     // mostra o que vai ser votado e pede confirmação a cada página
    soundAlerts: true,
    autoScroll: true,
    highlightRows: true,
    divergenciaKeywords: ['divergência', 'divergencia', 'divergente'],
    vistaKeywords: ['pedido de vista', 'vista', 'com vista'],
    destaqueKeywords: ['destaque', 'com destaque', 'pedido de destaque'],
    retiradaKeywords: ['retirada de pauta', 'retirado de pauta', 'retirar de pauta'],
    votoNaoLiberadoKeywords: [
      'o relator nao proferiu ou nao liberou o voto',
      'nao proferiu ou nao liberou o voto',
      'nao liberou o voto',
      'nao proferiu voto'
    ],
    // Só são procurados em diálogos/janelas visíveis (e o 503 no título/início da página)
    emergencyHaltKeywords: ['service temporarily unavailable', 'assinatura digital', 'certificado', 'digite o pin', 'senha do token', 'pjeoffice']
  };

  const state = {
    isRunning: false,
    isPaused: false,
    shouldStop: false,
    counters: { voted: 0, skippedCriteria: 0, skippedRelator: 0, alreadyVoted: 0 },
    logs: [],
    votedRecords: [],
    currentBatchCount: 0
  };

  // ======================================================================
  // UTILIDADES
  // ======================================================================

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function randomBetween(min, max) {
    const lo = Math.min(min, max);
    const hi = Math.max(min, max);
    return Math.floor(Math.random() * (hi - lo + 1)) + lo;
  }

  function getVoteDelayMs() {
    if (config.speedProfile === 'custom') {
      return randomBetween(config.customMinDelay || 1800, config.customMaxDelay || 3200);
    }
    const prof = SPEED_PROFILES[config.speedProfile] || SPEED_PROFILES.natural;
    return randomBetween(prof.voteDelayMin, prof.voteDelayMax);
  }

  function getBatchPauseMs() {
    if (config.speedProfile === 'custom') {
      return randomBetween(config.customMinBatchPause || 2000, config.customMaxBatchPause || 3800);
    }
    const prof = SPEED_PROFILES[config.speedProfile] || SPEED_PROFILES.natural;
    return randomBetween(prof.batchPauseMin, prof.batchPauseMax);
  }

  function getHesitationMs() {
    const prof = SPEED_PROFILES[config.speedProfile] || SPEED_PROFILES.natural;
    return randomBetween(prof.hesitationMin, prof.hesitationMax);
  }

  async function waitFor(fn, timeout = 15000, step = 150) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      const v = fn();
      if (v) return v;
      await sleep(step);
    }
    return null;
  }

  function normalizeText(str) {
    if (!str) return '';
    return str.toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  }

  const TITULOS = /\b(des|desa|desembargador|desembargadora|dr|dra|juiz|juiza)\b\.?/g;
  const stripTitulo = (s) => normalizeText(s).replace(TITULOS, '').replace(/\s+/g, ' ').trim();

  // "Desa. Maria do Socorro Barreto Santiago - PARTES ..." -> "Maria do Socorro Barreto Santiago"
  function parseRelator(visibleText) {
    const t = String(visibleText || '').replace(/\s+/g, ' ').trim();
    const m = t.match(/(?:^|\s)(?:desa?\.?|desembargador(?:a)?)\s+(.+?)\s+-\s+/i);
    return m ? m[1].trim() : '';
  }

  // Igualdade exata do nome do magistrado (sem título/acento), ou igualdade exata de todas as palavras significativas.
  // Retorna o item da lista que casou (truthy) ou null.
  function matchTrustedRelator(relatorName) {
    const n = phraseNorm(relatorName);
    if (!n) return null;
    const nt = n.split(' ').filter((x) => x.length > 2);
    for (const trusted of config.trustedRelatores) {
      const c = phraseNorm(trusted);
      if (!c) continue;
      if (c === n) return trusted;
      // Para nomes de pessoas, só aceita se ambos tiverem pelo menos 2 palavras e forem exatamente iguais no conjunto
      const ct = c.split(' ').filter((x) => x.length > 2);
      if (ct.length >= 2 && nt.length >= 2 && ct.length === nt.length) {
        if (ct.every((x) => nt.includes(x)) && nt.every((x) => ct.includes(x))) return trusted;
      }
    }
    return null;
  }

  // Sem acento/título e só letras e dígitos separados por espaço ("2ª Vice-Presidência" -> "2 vice presidencia")
  function phraseNorm(s) {
    return stripTitulo(s).replace(/[^a-z0-9]+/g, ' ').trim();
  }

  // PRIORIDADE E REGRA RESTRITA: cabeçalho da COLUNA DA ESQUERDA (órgão julgador).
  // Exige que o nome cadastrado na lista seja correspondente ao órgão julgador exato:
  // 1) O cabeçalho completo normalizado é exatamente igual ao item cadastrado; OU
  // 2) A parte do órgão julgador (antes do " - ") é exatamente igual ao item cadastrado; OU
  // 3) O nome do magistrado do órgão julgador (depois do " - ") é exatamente igual ao item cadastrado.
  // NÃO faz busca por pedaços soltos de palavras nem faz varredura no texto inteiro da linha (fullText).
  function findTrustedMatch(det) {
    const normHeader = phraseNorm(det.header);
    const normOrgao = phraseNorm(det.orgaoJulgador);
    const normMagistrado = phraseNorm(det.magistrado);

    if (!normHeader && !normOrgao && !normMagistrado) return null;

    for (const t of config.trustedRelatores) {
      const c = phraseNorm(t);
      if (!c) continue;

      // 1. Casamento exato com o cabeçalho completo da esquerda
      if (normHeader && normHeader === c) return t;

      // 2. Casamento exato com a parte do órgão (antes do "-")
      if (normOrgao && normOrgao === c) return t;

      // 3. Casamento exato com o magistrado daquele órgão (depois do "-")
      if (normMagistrado && normMagistrado === c) return t;
    }

    // 4. Verificação de segurança estrita por nome do magistrado (sem falsos positivos de substring)
    if (normMagistrado) {
      const matchMag = matchTrustedRelator(det.magistrado);
      if (matchMag) return matchMag;
    }

    return null;
  }

  // Verifica se o processo satisfaz uma regra de votação composta específica
  function matchSingleRule(det, rule) {
    if (!rule || rule.enabled === false) return null;

    // 1. Critério de Órgão Julgador / Relator (se preenchido e não for 'Qualquer')
    const ruleOrgao = (rule.orgao || '').trim();
    const isQualquerOrgao = !ruleOrgao ||
      normalizeText(ruleOrgao) === 'qualquer' ||
      normalizeText(ruleOrgao).startsWith('qualquer') ||
      normalizeText(ruleOrgao).includes('qualquer orgao');

    if (!isQualquerOrgao) {
      const c = phraseNorm(ruleOrgao);
      const normHeader = phraseNorm(det.header);
      const normOrgao = phraseNorm(det.orgaoJulgador);
      const normMagistrado = phraseNorm(det.magistrado);

      const matchExact = (normHeader && normHeader === c) ||
        (normOrgao && normOrgao === c) ||
        (normMagistrado && normMagistrado === c);

      if (!matchExact) {
        // Checagem estrita de nome do magistrado
        const nt = normMagistrado.split(' ').filter((x) => x.length > 2);
        const ct = c.split(' ').filter((x) => x.length > 2);
        const matchMag = ct.length >= 2 && nt.length >= 2 && ct.length === nt.length &&
          ct.every((x) => nt.includes(x)) && nt.every((x) => ct.includes(x));
        if (!matchMag) return null;
      }
    }

    // 2. Critério de Tipo de Voto do Relator (se preenchido e não for 'Qualquer')
    const ruleTipo = (rule.tipoVoto || '').trim();
    const isQualquerTipo = !ruleTipo ||
      normalizeText(ruleTipo) === 'qualquer' ||
      normalizeText(ruleTipo).startsWith('qualquer') ||
      normalizeText(ruleTipo).includes('qualquer tipo');

    if (!isQualquerTipo) {
      const normTipoRow = normalizeText(det.tipoVotoRelator || '');
      const normTipoRule = normalizeText(ruleTipo);
      if (!normTipoRow) return null; // processo não tem voto do relator identificado na linha

      if (normTipoRow !== normTipoRule) {
        // Polaridade de negação (evita casar Procedente com Improcedente, Provido com Não Provido/Desprovido)
        const isNegRow = normTipoRow.includes('NAO') || normTipoRow.includes('IMPROCEDENTE') || normTipoRow.includes('DESPROVIDO');
        const isNegRule = normTipoRule.includes('NAO') || normTipoRule.includes('IMPROCEDENTE') || normTipoRule.includes('DESPROVIDO');
        if (isNegRow !== isNegRule) return null;

        // Limite de palavra para evitar falso positivo de substring
        const escaped = normTipoRule.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regex = new RegExp(`(^|\\s)${escaped}(\\s|$)`, 'i');
        const escapedRow = normTipoRow.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regexRow = new RegExp(`(^|\\s)${escapedRow}(\\s|$)`, 'i');

        if (!regex.test(normTipoRow) && !regexRow.test(normTipoRule)) {
          return null;
        }
      }
    }

    // 3. Critério de Palavras-chave no Assunto (se preenchido)
    const ruleAssunto = (rule.assunto || '').trim();
    if (ruleAssunto) {
      const normAssuntoRow = normalizeText(det.assunto || '');
      const normKeywords = normalizeText(ruleAssunto).split(/[,;]+/).map((k) => k.trim()).filter(Boolean);
      const hasAnyKw = normKeywords.some((kw) => containsWord(normAssuntoRow, kw) || normAssuntoRow.includes(kw));
      if (!hasAnyKw) return null;
    }

    // 4. Critério de Palavras-chave na Ementa / Voto do Relator (se preenchido)
    const ruleEmenta = (rule.ementa || '').trim();
    if (ruleEmenta) {
      const normEmentaRow = normalizeText(det.ementa || '');
      const normKeywords = normalizeText(ruleEmenta).split(/[,;]+/).map((k) => k.trim()).filter(Boolean);
      const hasAnyKw = normKeywords.some((kw) => containsWord(normEmentaRow, kw) || normEmentaRow.includes(kw));
      if (!hasAnyKw) return null;
    }

    return rule;
  }

  // Texto legível do critério que levou ao voto (vai para o relatório Excel/CSV e para a aba "Votados")
  function palavrasEncontradas(textoNorm, listaRegra) {
    const kws = normalizeText(listaRegra || '').split(/[,;]+/).map((k) => k.trim()).filter(Boolean);
    return kws.filter((kw) => containsWord(textoNorm, kw) || textoNorm.includes(kw));
  }

  function describeCriterio(hit, det) {
    if (!hit) return 'Não registrado';
    if (hit.id === 'legacy') return `Lista de relatores de confiança: ${hit.orgao || '-'}`;
    const qualquer = (v) => { const n = normalizeText(v || ''); return !n || n.startsWith('qualquer'); };
    const partes = [];
    if (!qualquer(hit.orgao)) partes.push(`Órgão/Relator: ${String(hit.orgao).trim()}`);
    if (!qualquer(hit.tipoVoto)) partes.push(`Tipo de voto do relator: ${String(hit.tipoVoto).trim()}`);
    if ((hit.assunto || '').trim()) {
      const ach = palavrasEncontradas(normalizeText(det.assunto || ''), hit.assunto);
      partes.push(`Assunto contém: ${ach.length ? ach.join(', ') : String(hit.assunto).trim()}`);
    }
    if ((hit.ementa || '').trim()) {
      const ach = palavrasEncontradas(normalizeText(det.ementa || ''), hit.ementa);
      partes.push(`Ementa contém: ${ach.length ? ach.join(', ') : String(hit.ementa).trim()}`);
    }
    return partes.length ? partes.join(' | ') : 'Regra sem restrições (qualquer processo)';
  }

  function getMatchedTerms(hit, det) {
    if (!hit) return [];
    const terms = [];
    if (hit.ementa && (hit.ementa || '').trim()) {
      const ach = palavrasEncontradas(normalizeText(det.ementa || ''), hit.ementa);
      terms.push(...ach);
    }
    if (hit.assunto && (hit.assunto || '').trim()) {
      const ach = palavrasEncontradas(normalizeText(det.assunto || ''), hit.assunto);
      terms.push(...ach);
    }
    if (hit.tipoVoto && !String(hit.tipoVoto).startsWith('QUALQUER')) {
      terms.push(String(hit.tipoVoto).trim());
    }
    if (hit.orgao && !String(hit.orgao).startsWith('QUALQUER')) {
      terms.push(String(hit.orgao).trim());
    }
    return [...new Set(terms.filter(Boolean))];
  }

  function highlightTermsInText(text, terms) {
    if (!text) return '';
    let safe = escapeXml(text);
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

  // Avalia o processo contra todas as regras ativas configuradas
  function evaluateVotingRules(det) {
    const rules = Array.isArray(config.votingRules) ? config.votingRules : [];
    const activeRules = rules.filter((r) => r && r.enabled !== false);

    // Se houver regras cadastradas, usa o motor de regras
    if (activeRules.length > 0) {
      for (const rule of activeRules) {
        const hit = matchSingleRule(det, rule);
        if (hit) return hit;
      }
      return null;
    }

    // Fallback de retrocompatibilidade: se nenhuma regra estiver cadastrada, usa trustedRelatores
    const fallbackHit = findTrustedMatch(det);
    if (fallbackHit) {
      return { id: 'legacy', orgao: fallbackHit, tipoVoto: 'QUALQUER', assunto: '' };
    }
    return null;
  }

  // Texto do próprio elemento, sem o conteúdo dos filhos (o placar tem tooltip oculto dentro do <a>)
  const ownText = (el) => Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ').replace(/\s+/g, ' ').trim();

  function containsWord(normText, kw) {
    const k = normalizeText(kw).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp('(^|[^a-z0-9])' + k + '([^a-z0-9]|$)').test(normText);
  }

  function realClick(el) {
    for (const t of ['mouseover', 'mousedown', 'mouseup', 'click']) {
      el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window }));
    }
  }

  function playBeep(type = 'success') {
    if (!config.soundAlerts) return;
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      if (type === 'success') {
        osc.frequency.setValueAtTime(587.33, ctx.currentTime);
        osc.frequency.setValueAtTime(880, ctx.currentTime + 0.1);
        gain.gain.setValueAtTime(0.15, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.25);
        osc.start(); osc.stop(ctx.currentTime + 0.25);
      } else if (type === 'warning') {
        osc.frequency.setValueAtTime(440, ctx.currentTime);
        osc.frequency.setValueAtTime(349.23, ctx.currentTime + 0.15);
        gain.gain.setValueAtTime(0.2, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.35);
        osc.start(); osc.stop(ctx.currentTime + 0.35);
      } else {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(220, ctx.currentTime);
        osc.frequency.setValueAtTime(164.81, ctx.currentTime + 0.2);
        gain.gain.setValueAtTime(0.3, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.5);
        osc.start(); osc.stop(ctx.currentTime + 0.5);
      }
    } catch (e) { /* sem áudio */ }
  }

  /**
   * Tema da Vitória (Ayrton Senna) - Fanfarra Triunfal de Conclusão da Sessão
   * Eduardo Souto Neto / arranjo sintetizado em Web Audio API
   */
  function playSennaVictoryTheme() {
    if (!config.soundAlerts) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();

      // Notas do clássico Tema da Vitória
      // [frequência Hz, duração ms, pausa após ms]
      const melody = [
        // Frase 1: Tã, tã, tã... TÃÃÃ!
        { f: 392.00, d: 150, p: 35 },  // Sol4 (G4)
        { f: 523.25, d: 240, p: 35 },  // Dó5  (C5)
        { f: 659.25, d: 200, p: 35 },  // Mi5  (E5)
        { f: 783.99, d: 520, p: 180 }, // Sol5 (G5) sustentado

        // Frase 2: Tã, tã, tã... TÃÃÃ! (eleva para Lá)
        { f: 392.00, d: 150, p: 35 },  // Sol4 (G4)
        { f: 523.25, d: 240, p: 35 },  // Dó5  (C5)
        { f: 659.25, d: 200, p: 35 },  // Mi5  (E5)
        { f: 880.00, d: 580, p: 180 }, // Lá5  (A5) clímax triunfante

        // Frase 3: Tã, tã, tã, tã... TÃÃÃÃÃN! (final consagrador)
        { f: 783.99, d: 190, p: 30 },  // Sol5 (G5)
        { f: 659.25, d: 190, p: 30 },  // Mi5  (E5)
        { f: 523.25, d: 220, p: 30 },  // Dó5  (C5)
        { f: 587.33, d: 260, p: 30 },  // Ré5  (D5)
        { f: 523.25, d: 850, p: 80 }   // Dó5  (C5) acorde final de vitória
      ];

      let t = ctx.currentTime + 0.05;

      melody.forEach(({ f, d, p }) => {
        const durSec = d / 1000;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const filter = ctx.createBiquadFilter();

        // Timbre brass triunfal (trompete de fanfarra)
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(f, t);

        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(2000, t);
        filter.frequency.exponentialRampToValueAtTime(1400, t + durSec);

        // Envelope: ataque rápido e firme, sustentação nítida, decay elegante
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.18, t + 0.025);
        gain.gain.setValueAtTime(0.18, t + durSec * 0.7);
        gain.gain.exponentialRampToValueAtTime(0.001, t + durSec);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);

        osc.start(t);
        osc.stop(t + durSec);

        t += durSec + (p / 1000);
      });
    } catch (e) {
      console.warn('[Assistente Sessão Virtual] Falha ao reproduzir áudio da vitória:', e);
    }
  }

  if (IS_TOP) {
    window.__pjePlayVictorySound = playSennaVictoryTheme;
  }

  // ======================================================================
  // COMUNICAÇÃO ENTRE FRAMES (origem validada)
  // ======================================================================

  function toTop(payload) {
    try { window.top.postMessage(Object.assign({ [MSG]: true }, payload), location.origin); } catch (e) { /* ignora */ }
  }

  function childWindows(win, depth = 0, out = []) {
    try {
      for (let i = 0; i < win.frames.length; i++) {
        const f = win.frames[i];
        out.push(f);
        if (depth < 3) childWindows(f, depth + 1, out);
      }
    } catch (e) { /* ignora */ }
    return out;
  }

  let pendingAck = null;

  // TOP -> sessão. Só recebem os frames de mesma origem do TOP (targetOrigin), isto é, o frame sessao.seam.
  function sendCmd(name, payload) {
    if (IS_WORKER) { runCmd(name, payload); return; } // tela da sessão aberta direto, sem iframes
    const wins = childWindows(window);
    wins.forEach((w) => { try { w.postMessage({ [MSG]: true, kind: 'CMD', name, payload }, location.origin); } catch (e) { /* ignora */ } });
    if (name === 'START' || name === 'FILTER_ONLY' || name === 'INSPECT' || name === 'REMOVE_VOTES' || name === 'REMOVE_ALL_VOTES') {
      clearTimeout(pendingAck);
      pendingAck = setTimeout(() => {
        addLog('Nenhuma tela de sessão respondeu. Abra uma sessão (Plenário Virtual) e tente de novo.', 'warning');
        updateUiStatus('idle');
      }, 2000);
    }
  }

  window.addEventListener('message', (event) => {
    const d = event.data;
    if (!d || d[MSG] !== true) return;
    if (event.origin !== location.origin) return; // só mesma origem do PJe

    if (IS_TOP && event.source !== window) {
      if (d.kind === 'SESSION_OPENED') {
        const root = document.getElementById('pje-voto-root');
        if (root && root.style.display === 'none') {
          root.style.display = 'block';
        }
        let saved = null;
        try { saved = sessionStorage.getItem('pje_panel_state'); } catch (e) { }
        // Se o usuário já tiver expandido explicitamente nesta aba, respeita; caso contrário, mantém flutuante
        if (saved === 'expanded') {
          restorePanel();
        } else {
          minimizePanel();
        }
        addLog('Sessão de julgamento detectada. Assistente pronto (flutuante).', 'info');
      }
      else if (d.kind === 'LOG') { pushLog(d.entry); }
      else if (d.kind === 'COUNTERS') { state.counters = d.counters; updateUiCounters(); }
      else if (d.kind === 'STATUS') { updateUiStatus(d.status); }
      else if (d.kind === 'ACK') { clearTimeout(pendingAck); }
      else if (d.kind === 'PLAN') { showConfirmUi(d.plan); }
      else if (d.kind === 'VOTED_RECORD') { registerVotedRecord(d.record); }
      else if (d.kind === 'VOTE_REMOVED') { unregisterVotedRecord(d.processNum); }
      else if (d.kind === 'SOUND') {
        if (config.soundAlerts) {
          if (d.sound === 'victory') playSennaVictoryTheme();
          else playBeep(d.sound);
        }
      }
    }
    if (IS_WORKER && !IS_TOP && d.kind === 'CMD' && event.source === window.top) {
      toTop({ kind: 'ACK', name: d.name });
      runCmd(d.name, d.payload);
    }
  });

  function runCmd(name, payload) {
    if (name === 'START') startVotingSession();
    else if (name === 'FILTER_ONLY') applyFilterProferiVotoNao().then(() => addLog('Filtro aplicado (somente filtro).', 'info'));
    else if (name === 'INSPECT') executeInspect();
    else if (name === 'REMOVE_VOTES') startRemoveVotes(false);
    else if (name === 'REMOVE_ALL_VOTES') startRemoveVotes(true);
    else if (name === 'PAUSE') pauseAutomation();
    else if (name === 'STOP') stopAutomation();
    else if (name === 'CONFIRM') { if (planResolver) planResolver(payload || true); }
    else if (name === 'CANCEL') { if (planResolver) planResolver(false); }
    else if (name === 'INSPECT_PROCESS') { inspectAndScrollToProcess(payload && payload.pid ? payload.pid : payload); }
    if (IS_TOP && IS_WORKER) clearTimeout(pendingAck);
  }

  // ======================================================================
  // LOG / CONTADORES / STATUS
  // ======================================================================

  function pushLog(entry) {
    state.logs.unshift(entry);
    if (state.logs.length > 200) state.logs.pop();
    updateUiLogs();
    broadcastStateToExternalWindows();
  }

  function addLog(message, type = 'info', processNum = '', relator = '') {
    const entry = { timestamp: new Date().toLocaleTimeString('pt-BR'), message, type, processNum, relator };
    if (IS_TOP) pushLog(entry);
    else toTop({ kind: 'LOG', entry });
  }

  function syncCounters() {
    if (IS_TOP) updateUiCounters();
    else toTop({ kind: 'COUNTERS', counters: state.counters });
  }

  function syncStatus(status) {
    if (IS_TOP) updateUiStatus(status);
    else toTop({ kind: 'STATUS', status });
  }

  // ======================================================================
  // TABELA DA SESSÃO (frame sessao.seam)
  // ======================================================================

  const rowsEl = () => {
    const tb = document.querySelector('[id="relprocs:tb"]');
    return tb ? Array.from(tb.querySelectorAll(':scope > tr')) : [];
  };

  const pidOf = (tr) => {
    const e = tr.querySelector('[id^="relprocs:"]');
    const m = e && e.id.match(/^relprocs:(\d+):/);
    return m ? m[1] : null;
  };

  const cnjOf = (tr) => {
    if (!tr) return '';
    const m = (tr.innerText || '').match(CNJ_REGEX);
    return m ? m[0] : (tr.innerText || '').slice(0, 50).trim();
  };

  const findRowByPid = (pid) => rowsEl().find((tr) => pidOf(tr) === pid) || null;

  const menuItems = (tr) => {
    if (!tr) return [];
    const targets = [tr];
    const nextTr = tr.nextElementSibling;
    if (nextTr && !cnjOf(nextTr)) targets.push(nextTr);
    const list = [];
    targets.forEach((c) => {
      list.push(...Array.from(c.querySelectorAll('span.rich-menu-item-label')));
    });
    return list;
  };

  const hasMenu = (tr, label) => menuItems(tr).some((s) => normalizeText(s.textContent) === normalizeText(label));

  // Localiza qualquer elemento acionável para votar "Acompanha o relator" ou "ACOMPANHAR ESTE VOTO"
  // Funciona tanto na linha recolhida (menu ⋮) quanto na linha expandida (botão direto)
  function findVoteOption(tr) {
    if (!tr) return null;
    const targets = [tr];
    const nextTr = tr.nextElementSibling;
    if (nextTr && !cnjOf(nextTr)) targets.push(nextTr);

    // 1. Botão direto "ACOMPANHAR ESTE VOTO" ou similar
    for (const container of targets) {
      const candidates = Array.from(container.querySelectorAll('button, input[type="button"], input[type="submit"], a, [role="button"]'));
      const direct = candidates.find((b) => {
        const txt = normalizeText((b.innerText || b.value || b.textContent || '') + ' ' + (b.title || ''));
        return txt.includes('acompanhar este voto') || txt.includes('acompanha o relator') || txt.includes('acompanhar relator');
      });
      if (direct) return direct;
    }

    // 2. Item de menu suspenso RichFaces (span.rich-menu-item-label)
    for (const container of targets) {
      const items = Array.from(container.querySelectorAll('span.rich-menu-item-label'));
      const menuItem = items.find((s) => {
        const txt = normalizeText(s.textContent || '');
        return txt.includes('acompanha o relator') || txt.includes('acompanhar este voto') || txt.includes('acompanhar relator');
      });
      if (menuItem) return menuItem;
    }

    return null;
  }

  function hasAction(tr, label) {
    if (!tr) return false;
    const normTarget = normalizeText(label);
    const targets = [tr];
    const nextTr = tr.nextElementSibling;
    if (nextTr && !cnjOf(nextTr)) targets.push(nextTr);

    for (const container of targets) {
      const items = Array.from(container.querySelectorAll('span.rich-menu-item-label, button, a, input[type="button"], input[type="submit"], [role="button"]'));
      const found = items.some((s) => {
        const txt = normalizeText((s.innerText || s.value || s.textContent || '') + ' ' + (s.title || ''));
        return txt.includes(normTarget);
      });
      if (found) return true;
    }
    return false;
  }

  const CNJ_REGEX = /\b\d{7}[-.\s]?\d{2}[-.\s]?\d{4}[-.\s]?8[-.\s]?\d{2}[-.\s]?\d{4}\b/;

  // Cabeçalho da coluna da esquerda (linhas antes da linha do número CNJ):
  //   "<ÓRGÃO JULGADOR> <COLEGIADO> - <MAGISTRADO>"
  //   ex.: "2ª Vice Presidência Órgão Especial - MARIO AUGUSTO ALBIANI ALVES JUNIOR"
  //        "Desa. Maria do Socorro ... Habib Órgão Especial - MARIA DO SOCORRO ... HABIB"
  function parseHeader(td) {
    const raw = String(td.innerText || '');
    const lines = raw.split(/\n+/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const idxCnj = lines.findIndex((l) => CNJ_REGEX.test(l));
    let header = '';
    if (idxCnj > 0) {
      header = lines.slice(0, idxCnj).join(' ');
    } else if (idxCnj === 0) {
      const mCnj = lines[0].match(CNJ_REGEX);
      if (mCnj && mCnj.index > 0) {
        header = lines[0].slice(0, mCnj.index).replace(/[-–—\s]+$/, '');
      } else {
        header = lines[0];
      }
    } else if (lines.length) {
      header = lines[0];
    }
    header = header.trim();
    const m = header.match(/^(.+?)\s+[-–—]\s+(.+)$/);
    return {
      header,
      orgaoJulgador: m ? m[1].trim() : header,
      magistrado: m ? m[2].trim() : '',
      fullText: raw
    };
  }

  // Extrai SOMENTE o texto da aba EMENTA do painel do relator da própria linha.
  // O painel (form "...:painelVotoRelJulg") vem VAZIO até o nome do relator ser clicado; depois traz um tabpanel
  // com as abas EMENTA / VOTO / RELATÓRIO. A ordem das abas NÃO é fixa (às vezes a primeira é o VOTO), então a aba
  // é localizada pelo RÓTULO "EMENTA" e o conteúdo é o do mesmo índice, esteja ela visível ou não (as abas ocultas
  // continuam no DOM). Se não houver aba EMENTA, devolve vazio: nunca cai para o texto do voto/relatório.
  function textoLimpo(el) {
    if (!el) return '';
    const c = el.cloneNode(true);
    c.querySelectorAll('style,script').forEach((n) => n.remove());
    return (c.textContent || '').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\s+/g, ' ').trim();
  }

  function extractEmentaAndVoto(tr) {
    if (!tr) return '';
    const painel = tr.querySelector('[id$=":painelVotoRelJulg"]');
    if (!painel) return '';
    const labs = Array.from(painel.querySelectorAll('[id$="_lbl"]'));
    const conts = Array.from(painel.querySelectorAll('.rich-tabpanel-content'));
    if (labs.length && conts.length) {
      const idx = labs.findIndex((l) => /^\s*ementa\b/i.test(l.textContent || ''));
      if (idx < 0 || !conts[idx]) return '';
      const t = textoLimpo(conts[idx]);
      return t.length >= 20 ? t : '';
    }
    // estrutura de abas não encontrada: usa o texto visível do painel (comportamento anterior)
    const t = (painel.innerText || '').replace(/\s+/g, ' ').trim();
    return t.length >= 20 ? t : '';
  }

  function parseRow(tr) {
    // Texto VISÍVEL da célula do processo (o menu oculto não entra no innerText de elemento renderizado)
    // v1.2.1: lê SÓ o bloco do processo (form ...:procDiv: cabeçalho, CNJ, assunto/partes). A célula inteira
    // (td 2) passa a incluir o painel EMENTA/VOTO/RELATÓRIO depois que ele é aberto, e esse texto contaminava
    // assunto, palavras de bloqueio e "não votante", podendo gerar votos que não estavam na confirmação.
    const td2cel = tr.querySelector(':scope > td:nth-of-type(2)') || tr;
    const td2 = tr.querySelector('form[id$=":procDiv"]') || td2cel;
    const visible = (td2.innerText || '').replace(/\s+/g, ' ').trim();
    const hd = parseHeader(td2);
    const norm = normalizeText(visible);
    const cnj = (visible.match(CNJ_REGEX) || [''])[0];

    let manualReason = null;
    const groups = [
      ['Voto não liberado pelo relator', config.votoNaoLiberadoKeywords],
      ['Divergência', config.divergenciaKeywords],
      ['Pedido de Vista', config.vistaKeywords],
      ['Destaque', config.destaqueKeywords],
      ['Retirada de Pauta', config.retiradaKeywords]
    ];
    // "Boa Vista", "Bela Vista" etc. (municípios/endereços nas partes) não são "pedido de vista"
    const normKw = norm.replace(/\b(boa|bela|linda|alta) vista\b/g, ' ');
    for (const [rotulo, kws] of groups) {
      const kw = kws.find((k) => containsWord(normKw, k) || normKw.includes(normalizeText(k)));
      if (kw) { manualReason = `${rotulo} ("${kw}")`; break; }
    }

    // Dupla checagem no texto visível de toda a linha (caso o aviso esteja em outra coluna adjacente)
    if (!manualReason) {
      const rowNorm = normalizeText(Array.from(tr.children).map((c) => (c === td2cel ? (td2.innerText || '') : (c.innerText || ''))).join(' '));
      const unreleased = config.votoNaoLiberadoKeywords.find((k) => rowNorm.includes(normalizeText(k)));
      if (unreleased) {
        manualReason = `Voto não liberado pelo relator ("${unreleased}")`;
      }
    }

    const orgaoEl = tr.querySelector('[id$=":tbplacar_:orgaoPlacar"]');

    // Extração do tipo de voto do relator (ex: "ADI 8055390-27.2025.8.05.0000 - Procedente")
    // e extração de assunto / partes abaixo do CNJ
    let tipoVotoRelator = '';
    let assunto = '';
    const lines = (td2.innerText || '').split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const lineCnj = lines.find((l) => CNJ_REGEX.test(l)) || '';
    if (lineCnj) {
      // Pega o texto logo após o CNJ ou hífen (ex: "8055390-27.2025.8.05.0000 - Procedente" -> "Procedente")
      const mTipo = lineCnj.match(/(?:\d{7}[-.\s]?\d{2}[-.\s]?\d{4}[-.\s]?8[-.\s]?\d{2}[-.\s]?\d{4})\s*[-–—:]\s*(.+)$/i);
      if (mTipo && mTipo[1]) {
        tipoVotoRelator = mTipo[1].replace(/[-–—\s]+$/, '').trim();
      }
    }

    // Assunto / partes: linhas seguintes ao CNJ na célula
    const idxCnjLine = lines.findIndex((l) => CNJ_REGEX.test(l));
    if (idxCnjLine >= 0 && idxCnjLine + 1 < lines.length) {
      assunto = lines.slice(idxCnjLine + 1).join(' ').trim();
    }

    // Extração da Ementa / Voto / Relatório do Relator
    const pid = pidOf(tr);
    const ementa = extractEmentaAndVoto(tr);

    return {
      element: tr,
      pid: pid,
      processNum: cnj || ('PROC-' + pid),
      header: hd.header,                 // coluna da esquerda completa (critério principal)
      orgaoJulgador: hd.orgaoJulgador,   // antes do " - "
      magistrado: hd.magistrado,         // depois do " - "
      fullText: hd.fullText,             // texto completo da célula
      relatorName: hd.magistrado || parseRelator(visible) || hd.orgaoJulgador,
      orgaoName: hd.orgaoJulgador,
      tipoVotoRelator,                  // Tipo de voto do relator (ex: "Procedente", "Conhecido e não provido")
      assunto,                          // Linhas de assunto / partes abaixo do CNJ
      ementa,                           // Texto extraído da Ementa / Voto do Relator
      placarName: orgaoEl ? ownText(orgaoEl) : '',
      isAlreadyVoted: hasAction(tr, 'remover voto'),
      isNotVoter: norm.includes('nao votante'),
      hasVoteItem: Boolean(findVoteOption(tr)),
      manualReason
    };
  }

  function markRow(tr, type, text) {
    if (!config.highlightRows || !tr) return;
    tr.classList.remove('pje-auto-row-processing', 'pje-auto-row-voted', 'pje-auto-row-skipped-crit', 'pje-auto-row-skipped-rel', 'pje-auto-row-already');
    const old = tr.querySelector('.pje-auto-badge');
    if (old) old.remove();
    const map = {
      voted: ['pje-auto-row-voted', 'voted'],
      warning: ['pje-auto-row-skipped-crit', 'warning'],
      skipped: ['pje-auto-row-skipped-rel', 'skipped'],
      already: ['pje-auto-row-already', 'already'],
      processing: ['pje-auto-row-processing', '']
    };
    const m = map[type];
    if (m) tr.classList.add(m[0]);
    if (text) {
      const badge = document.createElement('span');
      badge.className = `pje-auto-badge ${m ? m[1] : ''}`;
      badge.textContent = text;
      (tr.querySelector(':scope > td') || tr).appendChild(badge);
    }
  }

  // Clica em "Acompanha o relator" ou no botão "ACOMPANHAR ESTE VOTO"
  function clickAcompanha(tr) {
    const btn = findVoteOption(tr);
    if (!btn) return false;
    realClick(btn);
    return true;
  }

  // Localiza a âncora que expande/recolhe a linha da ementa e voto do relator no PJe
  // Confirmado pela gravação real do PJe:
  // a[id*="tbplacar_:orgaoPlacar"] ou a[name*="tbplacar_:orgaoPlacar"]
  function findExpandAnchor(tr) {
    if (!tr) return null;
    const td2 = tr.querySelector(':scope > td:nth-of-type(2)') || tr;

    // 1. O elemento exato confirmado pela gravação real do PJe:
    // id/name com sufixo :tbplacar_:orgaoPlacar
    const exactPlacarAnchor = td2.querySelector('a[id*="tbplacar_:orgaoPlacar"], a[name*="tbplacar_:orgaoPlacar"], a[id$=":orgaoPlacar"], a[name$=":orgaoPlacar"], [id*="tbplacar_:orgaoPlacar"]');
    if (exactPlacarAnchor) return exactPlacarAnchor;

    // 2. Busca via XPath relativo à linha (tr)
    try {
      const xp = document.evaluate(
        './/td[2]//form[2]//table//tr[1]/td[2]//a | .//td[2]//form[2]//a | .//td[2]//form//table//tr[1]/td[2]//a',
        tr,
        null,
        XPathResult.FIRST_ORDERED_NODE_TYPE,
        null
      );
      if (xp && xp.singleNodeValue) return xp.singleNodeValue;
    } catch (e) { }

    // 3. Busca via seletor CSS específico da estrutura PJe
    const cssA = td2.querySelector('form:nth-of-type(2) table tr:nth-of-type(1) td:nth-of-type(2) a') ||
      td2.querySelector('form:nth-of-type(2) table td a') ||
      td2.querySelector('form:nth-of-type(2) a') ||
      td2.querySelector('form table tr td a');
    if (cssA) return cssA;

    // 4. Qualquer <a> que contenha o nome do Desembargador / Magistrado na célula
    const hd = parseHeader(td2);
    const magNorm = normalizeText(hd.magistrado || hd.orgaoJulgador || '');
    const allA = Array.from(td2.querySelectorAll('form table td a, form a, a'));
    if (magNorm) {
      const matchMag = allA.find((a) => {
        const txt = normalizeText(a.innerText || a.textContent || '');
        return txt && (magNorm.includes(txt) || txt.includes(magNorm));
      });
      if (matchMag) return matchMag;
    }

    // 5. Fallback: qualquer link <a> dentro de td2 que não seja item de menu suspenso
    const fallback = allA.find((a) => {
      const id = a.id || '';
      const cls = a.className || '';
      return !id.includes('anchor') && !cls.includes('rich-menu') && (a.innerText || a.textContent || '').trim().length > 3;
    });
    return fallback || allA[0] || null;
  }

  function clickAnchor(anchor) {
    if (!anchor) return false;
    anchor.scrollIntoView({ behavior: 'auto', block: 'nearest' });
    const opts = { bubbles: true, cancelable: true, view: window, button: 0 };
    anchor.dispatchEvent(new MouseEvent('mouseover', opts));
    anchor.dispatchEvent(new MouseEvent('mousedown', opts));
    anchor.dispatchEvent(new MouseEvent('mouseup', opts));
    anchor.dispatchEvent(new MouseEvent('click', opts));
    try {
      if (typeof anchor.click === 'function') {
        anchor.click();
      }
    } catch (e) { }
    return true;
  }

  // Expande a linha da ementa clicando na âncora (nome do Desembargador) e aguarda o carregamento do painel
  async function ensureRowExpanded(tr, maxWaitMs = 6000) {
    if (!tr) return '';
    let current = extractEmentaAndVoto(tr);
    if (current && current.length >= 20) return current;

    const anchor = findExpandAnchor(tr);
    if (!anchor) return current;

    clickAnchor(anchor);

    // Aguarda carregar via AJAX do RichFaces (até 6s, checando a cada 200ms)
    await waitFor(() => {
      const e = extractEmentaAndVoto(tr);
      return Boolean(e && e.length >= 20);
    }, maxWaitMs, 200);

    return extractEmentaAndVoto(tr);
  }

  // Verifica se o processo atende aos demais critérios de alguma regra ativa que EXIGE ementa
  function couldMatchRuleRequiringEmenta(det) {
    const rules = Array.isArray(config.votingRules) ? config.votingRules : [];
    const activeEmentaRules = rules.filter((r) => r && r.enabled !== false && (r.ementa || '').trim().length > 0);
    if (!activeEmentaRules.length) return false;

    for (const rule of activeEmentaRules) {
      // Testa os outros campos (órgão, tipo de voto, assunto) simulando ementa correspondente
      const testDet = { ...det, ementa: rule.ementa };
      if (matchSingleRule(testDet, rule)) {
        return true;
      }
    }
    return false;
  }

  // Resolve os detalhes da linha, expandindo a âncora para carregar ementa se houver regra aplicável
  async function resolveRowDetailsWithEmenta(tr, det) {
    if (!tr || !det) return det;
    if (det.manualReason || det.isAlreadyVoted || det.isNotVoter || !det.header) {
      return det;
    }

    // Se já possui ementa carregada no DOM
    if (det.ementa && det.ementa.length > 20) {
      return det;
    }

    // Se já foi cacheado nesta sessão
    if (state.ementaCache && state.ementaCache.has(det.pid)) {
      det.ementa = state.ementaCache.get(det.pid);
      det.hasVoteItem = Boolean(findVoteOption(tr));
      det.isAlreadyVoted = hasAction(tr, 'remover voto');
      return det;
    }

    // Se já atende diretamente a alguma regra sem exigir ementa
    const directHit = evaluateVotingRules(det);
    if (directHit && (!directHit.ementa || !directHit.ementa.trim())) {
      return det;
    }

    // Se atende potencialmente a uma regra que exige ementa
    if (couldMatchRuleRequiringEmenta(det)) {
      addLog(`Critério com Ementa ativo: abrindo âncora de ${det.processNum} para consultar voto/ementa...`, 'info', det.processNum);
      const ementa = await ensureRowExpanded(tr);
      // Re-obter linha atualizada caso o DOM tenha sido repintado pelo RichFaces
      const trAtual = findRowByPid(det.pid) || tr;
      det.ementa = ementa || extractEmentaAndVoto(trAtual) || '';
      det.hasVoteItem = Boolean(findVoteOption(trAtual));
      det.isAlreadyVoted = hasAction(trAtual, 'remover voto');

      if (!state.ementaCache) state.ementaCache = new Map();
      state.ementaCache.set(det.pid, det.ementa);

      if (det.ementa) {
        addLog(`✓ Ementa/Voto obtido para ${det.processNum} (${det.ementa.length} carac.).`, 'info', det.processNum);
      } else {
        addLog(`⚠ Voto/Ementa de ${det.processNum} não carregou após expandir âncora.`, 'warning', det.processNum);
      }
    }

    return det;
  }

  // Paginador RichFaces: vai para (página atual + 1). Existem dois paginadores (topo e rodapé).
  function currentPageNumber() {
    const act = document.querySelector('td.rich-datascr-act');
    const n = act ? parseInt(act.textContent.trim(), 10) : NaN;
    return Number.isNaN(n) ? null : n;
  }

  function findNextPageCell(atual) {
    const numTarget = String(atual + 1);
    const cells = Array.from(document.querySelectorAll('td.rich-datascr-inact, td.rich-datascr-btn'));
    const byNum = cells.find((td) => td.textContent.trim() === numTarget);
    if (byNum) return byNum;

    const nextBtn = Array.from(document.querySelectorAll('td.rich-datascr-button, td.rich-datascr-btn'))
      .find((td) => />|»|next|próxim/i.test((td.getAttribute('onclick') || '') + td.textContent) && !td.classList.contains('rich-datascr-btn-dsbld'));
    return nextBtn || null;
  }

  // Volta para a página 1 (usado na repassada quando o filtro "Não" está desligado)
  async function goToFirstPage() {
    const atual = currentPageNumber();
    if (!atual || atual === 1) return;
    const cell = Array.from(document.querySelectorAll('td.rich-datascr-inact')).find((td) => td.textContent.trim() === '1')
      || Array.from(document.querySelectorAll('td.rich-datascr-button, td.rich-datascr-btn')).find((td) => /first|«|primeir/i.test((td.getAttribute('onclick') || '') + td.textContent));
    if (!cell) { addLog('Não foi possível voltar à página 1 para a repassada.', 'warning'); return; }
    const r0 = rowsEl()[0];
    const primeiroCnj = cnjOf(r0);
    realClick(cell);
    await waitFor(() => {
      const pg = currentPageNumber();
      if (pg && pg === 1) return true;
      const r = rowsEl();
      return r.length && cnjOf(r[0]) !== primeiroCnj;
    }, 15000, 250);
    await sleep(800);
  }

  function checkEmergencyHalt() {
    const title = normalizeText(document.title);
    if (/\b503\b|service temporarily unavailable/.test(title)) return '503 (título)';
    const start = normalizeText(document.body ? document.body.innerText.slice(0, 500) : '');
    if (/503 service|service temporarily unavailable/.test(start)) return '503';
    const dialogs = Array.from(document.querySelectorAll('.rich-modalpanel, [role="dialog"], .modal.show, .swal2-popup, .ui-dialog'))
      .filter((e) => e.offsetParent !== null);
    for (const dlg of dialogs) {
      const txt = normalizeText(dlg.innerText);
      for (const kw of config.emergencyHaltKeywords) {
        if (txt.includes(normalizeText(kw))) return kw;
      }
    }
    return null;
  }

  // ======================================================================
  // FILTRO "SITUAÇÃO DO VOTO = NÃO" + PESQUISAR
  // ======================================================================

  async function waitRerender(oldFirstRow, timeout = 8000) {
    // A tabela é re-renderizada pelo A4J: a primeira linha antiga deixa de existir/ser a mesma.
    await waitFor(() => {
      const r = rowsEl();
      return r.length && r[0] !== oldFirstRow;
    }, timeout, 200);
    await sleep(600);
  }

  // Filtro "Situação do voto" (Proferi voto?): 'NAO' para votar (só o que falta), 'SIM' para remover votos (só o que já foi votado).
  async function applyFilterProferiVoto(alvo) {
    const quer = alvo === 'SIM' ? 'sim' : 'nao';
    const rotulo = alvo === 'SIM' ? 'Sim' : 'Não';
    addLog(`Aplicando filtro "Situação do voto = ${rotulo}"...`, 'info');

    const selectEl = document.querySelector('select[id$="situacaoVotoDecoration:situacaoVoto"]') ||
      document.querySelector('select[id*="situacaoVoto"]');
    let filterApplied = false;

    if (selectEl) {
      const opt = Array.from(selectEl.options).find((o) => {
        const v = normalizeText(o.value);
        const t = normalizeText(o.text);
        if (quer === 'sim') return t === 'sim' || v === 'sim' || v === 's' || v === 'true';
        return t === 'nao' || v === 'nao' || v === 'n' || v === 'false';
      });
      if (opt) {
        selectEl.value = opt.value;
        selectEl.dispatchEvent(new Event('input', { bubbles: true }));
        selectEl.dispatchEvent(new Event('change', { bubbles: true }));
        // Confere se o campo select2 refletiu a escolha (não editamos o texto do select2 à mão)
        await sleep(200);
        const shown = document.querySelector('[id$="situacaoVotoDecoration:situacaoVoto-container"]');
        filterApplied = !shown || normalizeText(shown.getAttribute('title') || shown.textContent) === normalizeText(opt.text);
        if (!filterApplied) addLog('Aviso: o valor do <select> mudou, mas o campo visual não refletiu.', 'warning');
      } else {
        addLog(`Aviso: opção "${rotulo}" não encontrada no campo. Opções: ` + Array.from(selectEl.options).map((o) => o.text).join(' | '), 'warning');
      }
    } else {
      addLog('Aviso: campo "Situação do voto" não localizado.', 'warning');
    }

    let searchBtn = document.querySelector('input[name$=":btPesq"]');
    if (!searchBtn) {
      searchBtn = Array.from(document.querySelectorAll('input[type="button"], input[type="submit"], button'))
        .find((b) => normalizeText(b.value || b.innerText) === 'pesquisar') || null;
    }
    if (searchBtn) {
      addLog('Clicando em PESQUISAR...', 'info');
      const first = rowsEl()[0];
      realClick(searchBtn);
      await waitRerender(first);
    } else {
      addLog('Aviso: botão PESQUISAR não encontrado.', 'warning');
    }
    return filterApplied;
  }

  const applyFilterProferiVotoNao = () => applyFilterProferiVoto('NAO');

  // "Não votante" (texto sob o gráfico): este magistrado não vota nesse processo. Olha só os blocos do processo,
  // sem o painel EMENTA/VOTO aberto, e é barato: serve para pular a linha antes de qualquer outro trabalho.
  function rowIsNotVoter(tr) {
    if (!tr) return false;
    const td2 = tr.querySelector(':scope > td:nth-of-type(2)') || tr;
    const forms = Array.from(td2.querySelectorAll('form')).filter((f) => !/painelVotoRelJulg$/.test(f.id || ''));
    const txt = forms.length ? forms.map((f) => f.innerText || '').join(' ') : (td2.innerText || '');
    return normalizeText(txt).includes('nao votante');
  }

  // ======================================================================
  // LOOP DE VOTAÇÃO
  // ======================================================================

  async function loadConfig() {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      try {
        const data = await chrome.storage.local.get(null);
        ['trustedRelatores', 'speedProfile', 'customMinDelay', 'customMaxDelay', 'customMinBatchPause', 'customMaxBatchPause', 'delayVoteMs', 'pauseBatchMs', 'batchSize', 'maxVotos', 'maxPaginas', 'aplicarFiltroNao', 'exigirPlacarNaLista', 'confirmarAntes', 'soundAlerts']
          .forEach((k) => { if (data[k] !== undefined) config[k] = data[k]; });

        if (Array.isArray(data.votingRules)) {
          config.votingRules = data.votingRules;
        } else if (Array.isArray(config.trustedRelatores) && config.trustedRelatores.length > 0) {
          // Migração suave inicial: converte trustedRelatores em votingRules se ainda não houver regras salvas
          config.votingRules = config.trustedRelatores.map((r, i) => ({
            id: `rule-migrated-${i + 1}`,
            enabled: true,
            orgao: r,
            tipoVoto: 'QUALQUER',
            assunto: ''
          }));
        }

        if (Array.isArray(data.pje_voted_records)) {
          state.votedRecords = data.pje_voted_records;
        }
        updateSpeedSelectorUi();
        renderRulesList();
      } catch (e) { /* ignora */ }
    }
  }

  function saveVotedRecords() {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ pje_voted_records: state.votedRecords });
    }
  }

  function registerVotedRecord(rec) {
    if (!rec || !rec.processNum) return;
    const idx = state.votedRecords.findIndex((r) => r.processNum === rec.processNum);
    if (idx >= 0) {
      state.votedRecords[idx] = rec;
    } else {
      state.votedRecords.unshift(rec);
    }
    saveVotedRecords();
    updateUiVotedTab();
    updateRelatoresExportDropdown();
  }

  function unregisterVotedRecord(processNum) {
    if (!processNum) return;
    const antes = state.votedRecords.length;
    state.votedRecords = state.votedRecords.filter((r) => r.processNum !== processNum);
    if (state.votedRecords.length !== antes) {
      saveVotedRecords();
      updateUiVotedTab();
      updateRelatoresExportDropdown();
    }
  }

  function clearVotedRecords() {
    if (confirm('Deseja realmente limpar o histórico de processos votados gravados para relatório?')) {
      state.votedRecords = [];
      saveVotedRecords();
      updateUiVotedTab();
      updateRelatoresExportDropdown();
      addLog('Histórico de processos votados foi limpo.', 'info');
    }
  }

  function getVotedRecordsForExport(selectedRelator = 'ALL') {
    let list = [...state.votedRecords];

    // Se estiver vazio e estivermos na tela de sessão com processos já votados, extrai das linhas com "Remover voto"
    if (list.length === 0) {
      const rows = document.querySelectorAll('#relprocs\\:tb > tr');
      rows.forEach((tr) => {
        if (hasMenu(tr, 'Remover voto')) {
          const det = parseRow(tr);
          list.push({
            processNum: det.processNum,
            relatorName: det.relatorName || 'Não identificado',
            orgaoName: det.orgaoName || '',
            voto: 'Acompanha o relator',
            timestamp: new Date().toISOString(),
            dataHoraFormatada: new Date().toLocaleString('pt-BR'),
            data: new Date().toLocaleDateString('pt-BR'),
            hora: new Date().toLocaleTimeString('pt-BR'),
            pagina: currentPageNumber() || 1,
            criterio: 'Não registrado (voto não feito por esta extensão)'
          });
        }
      });
    }

    if (selectedRelator && selectedRelator !== 'ALL') {
      const normSel = stripTitulo(selectedRelator);
      list = list.filter((r) => {
        const nr = stripTitulo(r.relatorName);
        return nr === normSel || nr.includes(normSel) || normSel.includes(nr);
      });
    }
    return list;
  }

  async function gate() {
    while (state.isPaused && !state.shouldStop) {
      syncStatus('paused');
      await sleep(500);
    }
    if (!state.shouldStop) syncStatus('running');
    return !state.shouldStop;
  }

  // Decide o que fazer com a linha. Regra: o voto é dado quando os critérios do processo
  // (órgão julgador, tipo de voto do relator e assunto) satisfazem uma das regras ativas de config.votingRules.
  function classify(det) {
    if (det.isNotVoter) return { skip: true, kind: 'rel', badge: '⏭ Não Votante', msg: 'não votante nesta turma' };
    if (det.isAlreadyVoted) return { skip: true, kind: 'already' };
    if (det.manualReason) return { skip: true, kind: 'crit', badge: `⚠ ${det.manualReason}`, msg: `pulado (${det.manualReason})` };
    if (!det.header) return { skip: true, kind: 'crit', badge: '⚠ Órgão julgador não identificado', msg: 'cabeçalho (órgão julgador) não identificado; pulado' };

    const hit = evaluateVotingRules(det);
    if (!hit) {
      const infoVoto = det.tipoVotoRelator ? ` | Voto: ${det.tipoVotoRelator}` : '';
      return { skip: true, kind: 'rel', badge: '⏭ Fora dos critérios', msg: `órgão "${det.header}"${infoVoto} não atende aos critérios configurados` };
    }

    if (config.exigirPlacarNaLista && !matchTrustedRelator(det.placarName)) {
      return { skip: true, kind: 'rel', placar: true, badge: '⏭ Placar fora da lista', msg: `placar "${det.placarName || '-'}" fora da lista (órgão julgador: ${det.header})` };
    }
    if (!det.hasVoteItem) return { skip: true, kind: 'crit', badge: '⚠ Sem opção de voto', msg: 'item "Acompanha o relator" não existe nesta linha; pulado' };
    return { skip: false, hit };
  }

  function applySkip(c, det, tr) {
    if (c.kind === 'already') {
      markRow(tr, 'already', '✔ Já Votado');
      state.counters.alreadyVoted++;
    } else {
      markRow(tr, c.kind === 'crit' ? 'warning' : 'skipped', c.badge);
      addLog(`Processo ${det.processNum}: ${c.msg}.`, c.kind === 'crit' ? 'warning' : 'info', det.processNum, det.relatorName);
      if (c.kind === 'crit') state.counters.skippedCriteria++; else state.counters.skippedRelator++;
    }
    syncCounters();
  }

  // Confirmação humana antes de cada página de votos
  let planResolver = null;
  function askConfirm(plano, pagina, acao) {
    const resumo = {};
    plano.forEach((p) => { const k = p.header || p.relatorName; resumo[k] = (resumo[k] || 0) + 1; });
    const plan = {
      acao: acao || 'VOTAR',
      pagina,
      total: plano.length,
      grupos: Object.entries(resumo).map(([nome, n]) => ({ nome, n })),
      processos: plano.slice(0, 40).map((p) => p.processNum),
      itens: plano.map((p) => {
        const c = classify(p);
        const hit = c.hit || null;
        const matchedTerms = getMatchedTerms(hit, p);
        const criterioDesc = describeCriterio(hit, p);
        let criterioShort = 'Geral';
        if (hit) {
          if (hit.ementa) criterioShort = 'Ementa: ' + String(hit.ementa).slice(0, 16);
          else if (hit.assunto) criterioShort = 'Assunto: ' + String(hit.assunto).slice(0, 16);
          else if (hit.tipoVoto && !String(hit.tipoVoto).startsWith('QUALQUER')) criterioShort = String(hit.tipoVoto);
          else if (hit.orgao && !String(hit.orgao).startsWith('QUALQUER')) criterioShort = String(hit.orgao).slice(0, 18);
        }
        return {
          pid: p.pid,
          processNum: p.processNum,
          relatorName: p.relatorName || p.magistrado || 'Não identificado',
          header: p.header || p.orgaoJulgador || p.orgaoName || '',
          tipoVotoRelator: p.tipoVotoRelator || 'Acompanha o relator',
          assunto: p.assunto || '',
          ementa: p.ementa || '',
          criterioDesc: criterioDesc,
          criterioShort: criterioShort,
          matchedTerms: matchedTerms,
          checked: true
        };
      })
    };
    state.activePlan = plan;
    return new Promise((resolve) => {
      let t = null;
      const done = (v) => {
        state.activePlan = null;
        if (planResolver === done) planResolver = null;
        clearTimeout(t);
        destroyStickyNotePopover();
        hideConfirmUi();
        resolve(v);
      };
      t = setTimeout(() => done(false), 5 * 60 * 1000); // sem resposta em 5 min = cancela
      planResolver = done;
      if (IS_TOP) {
        showConfirmUi(plan);
        broadcastConfirmPlan(plan);
      } else {
        toTop({ kind: 'PLAN', plan });
      }
    });
  }

  async function startVotingSession() {
    if (state.isRunning) return;
    await loadConfig();

    state.isRunning = true;
    state.isPaused = false;
    state.shouldStop = false;
    state.currentBatchCount = 0;
    state.counters = { voted: 0, skippedCriteria: 0, skippedRelator: 0, alreadyVoted: 0 };
    state.ementaCache = new Map();
    syncCounters();
    syncStatus('running');

    let falhasSeguidas = 0;
    // pids já contados (votados/pulados/já votados): evita contar e logar 2x nas repassadas
    const contados = new Set();
    const naoVotantesContados = new Set();
    const MAX_PASSADAS = 3;

    try {
      // Repassadas: após votar, o filtro "Não" re-consulta a lista e processos podem "subir" de página.
      // Repete a varredura desde a página 1 até uma passada não encontrar mais nenhum voto pendente.
      for (let passada = 1; passada <= MAX_PASSADAS && !state.shouldStop; passada++) {
        const votosAntes = state.counters.voted;
        if (passada > 1) addLog(`Repassada de verificação (${passada - 1}/${MAX_PASSADAS - 1}): conferindo se sobrou processo da lista sem voto...`, 'info');

        if (config.aplicarFiltroNao) await applyFilterProferiVotoNao();
        else if (passada > 1) await goToFirstPage();

        const tem = await waitFor(() => rowsEl().length, 15000);
        if (!tem) {
          addLog(passada === 1 ? 'Nenhum processo encontrado: a tabela #relprocs:tb está vazia ou ausente.' : '✓ Nenhum processo pendente na repassada.', passada === 1 ? 'warning' : 'success');
          break;
        }

        for (let pagina = 1; pagina <= config.maxPaginas && !state.shouldStop; pagina++) {
          const todasLinhas = rowsEl();
          const linhasVotante = todasLinhas.filter((tr) => !rowIsNotVoter(tr));
          const pids = linhasVotante.map(pidOf).filter(Boolean);
          const naoVotantes = todasLinhas.length - linhasVotante.length;
          if (naoVotantes > 0) {
            todasLinhas.filter(rowIsNotVoter).forEach((tr) => {
              const k = pidOf(tr);
              if (k && !naoVotantesContados.has(k)) { naoVotantesContados.add(k); state.counters.skippedRelator++; }
            });
            syncCounters();
          }
          addLog(`Página ${pagina}: ${pids.length} processo(s)` + (naoVotantes ? ` (${naoVotantes} "Não votante" ignorado(s))` : '') + '.', 'info');

          let planPids = null; // v1.2.1: com confirmação, só vota o que estava na lista confirmada
          if (config.confirmarAntes) {
            const plano = [];
            for (const pid of pids) {
              if (state.shouldStop) break;
              const r = findRowByPid(pid);
              if (!r) continue;
              let d = parseRow(r);
              d = await resolveRowDetailsWithEmenta(r, d);
              if (!classify(d).skip) {
                // Garante que a ementa seja apresentada para TODOS os processos identificados para votação
                if (!d.ementa || d.ementa.length < 20) {
                  const trAtual = findRowByPid(d.pid) || r;
                  try {
                    addLog(`Carregando ementa de ${d.processNum} para conferência...`, 'info', d.processNum);
                    const ementaText = await ensureRowExpanded(trAtual, 4500);
                    const trDepois = findRowByPid(d.pid) || trAtual;
                    d.ementa = ementaText || extractEmentaAndVoto(trDepois) || '';
                    if (!state.ementaCache) state.ementaCache = new Map();
                    state.ementaCache.set(d.pid, d.ementa);
                  } catch (e) {
                    warn('Erro ao carregar ementa para plano de votação:', e);
                  }
                }
                plano.push(d);
              }
            }
            if (plano.length) {
              addLog(`Página ${pagina}: ${plano.length} voto(s) aguardando a sua confirmação no painel.`, 'warning');
              playBeep('warning');
              const ok = await askConfirm(plano, pagina);
              if (!ok) {
                addLog('Votação cancelada na confirmação (ou sem resposta em 5 min).', 'warning');
                state.shouldStop = true;
                break;
              }
              if (Array.isArray(ok)) {
                planPids = new Set(ok);
              } else if (ok && ok.selectedPids) {
                planPids = new Set(ok.selectedPids);
              } else {
                planPids = new Set(plano.map((p) => p.pid));
              }
              if (planPids.size === 0) {
                addLog(`Nenhum processo foi selecionado para votar na página ${pagina}.`, 'warning');
                break;
              }
            } else {
              planPids = new Set();
            }
          }

          for (const pid of pids) {
            if (!(await gate())) { addLog('Operação interrompida (Parar/Esc).', 'warning'); break; }

            if (state.counters.voted >= config.maxVotos) {
              addLog(`Limite de ${config.maxVotos} votos por execução atingido.`, 'warning');
              state.shouldStop = true;
              break;
            }

            const halt = checkEmergencyHalt();
            if (halt) {
              addLog(`PARADA DE EMERGÊNCIA: detectado "${halt}".`, 'error');
              playBeep('error');
              state.shouldStop = true;
              break;
            }

            const tr = findRowByPid(pid); // a tabela é re-renderizada: sempre buscar de novo
            if (!tr) { addLog(`Processo (id ${pid}) não está mais na tabela; ignorado.`, 'warning'); continue; }
            let det = parseRow(tr);
            det = await resolveRowDetailsWithEmenta(tr, det);

            const c = classify(det);
            if (c.skip) {
              if (!contados.has(det.processNum)) { contados.add(det.processNum); applySkip(c, det, tr); }
              continue;
            }

            // Elegível, mas só se estava na lista confirmada pelo usuário
            if (planPids && !planPids.has(pid)) {
              addLog(`Processo ${det.processNum}: não estava na lista confirmada; pulado por segurança.`, 'warning', det.processNum, det.relatorName);
              continue;
            }
            if (config.autoScroll) tr.scrollIntoView({ behavior: 'smooth', block: 'center' });
            markRow(tr, 'processing');
            const ruleDesc = c.hit.orgao || c.hit.tipoVoto || 'Critério';
            const votoInfo = det.tipoVotoRelator ? ` [${det.tipoVotoRelator}]` : '';
            addLog(`Votando: ${det.processNum} (${det.header}${votoInfo} | Regra: ${ruleDesc})...`, 'info', det.processNum, det.relatorName);

            // Micro-hesitação humana natural antes do clique no menu
            await sleep(getHesitationMs());
            clickAcompanha(tr);

            // Confirma: após o A4J, a linha passa a ter "Remover voto"
            const confirmado = await waitFor(() => {
              const r = findRowByPid(pid);
              return r && hasMenu(r, 'Remover voto');
            }, 12000, 250);

            const trAgora = findRowByPid(pid);
            if (confirmado) {
              falhasSeguidas = 0;
              contados.add(det.processNum);
              state.counters.voted++;
              state.currentBatchCount++;
              if (trAgora) markRow(trAgora, 'voted', '✓ Votado: Acompanha o Relator');
              addLog(`✓ Voto registrado: ${det.processNum}`, 'success', det.processNum, det.relatorName);
              playBeep('success');
              syncCounters();

              const voteRecord = {
                processNum: det.processNum,
                relatorName: det.relatorName || 'Não identificado',
                orgaoName: det.orgaoName || '',
                voto: 'Acompanha o relator',
                timestamp: new Date().toISOString(),
                dataHoraFormatada: new Date().toLocaleString('pt-BR'),
                data: new Date().toLocaleDateString('pt-BR'),
                hora: new Date().toLocaleTimeString('pt-BR'),
                pagina: currentPageNumber() || 1,
                criterio: describeCriterio(c.hit, det)
              };
              if (IS_TOP) {
                registerVotedRecord(voteRecord);
              } else {
                toTop({ kind: 'VOTED_RECORD', record: voteRecord });
              }

              const dynamicDelay = getVoteDelayMs();
              await sleep(dynamicDelay);
              if (state.currentBatchCount % config.batchSize === 0) {
                const dynamicPause = getBatchPauseMs();
                addLog(`Pausa de ${(dynamicPause / 1000).toFixed(1)}s (lote de ${config.batchSize}).`, 'info');
                await sleep(dynamicPause);
              }
            } else {
              falhasSeguidas++;
              if (trAgora) markRow(trAgora, 'warning', '⚠ Voto não confirmado');
              addLog(`Processo ${det.processNum}: o voto NÃO foi confirmado (a linha não passou a ter "Remover voto"). Será tentado de novo na repassada.`, 'warning', det.processNum, det.relatorName);
              playBeep('warning');
              if (falhasSeguidas >= 3) {
                addLog('3 falhas seguidas de confirmação: parando por segurança.', 'error');
                playBeep('error');
                state.shouldStop = true;
                break;
              }
            }
            await sleep(300);
          }

          if (state.shouldStop) break;

          const atual = currentPageNumber() || pagina;
          const next = findNextPageCell(atual);
          if (!next) { addLog(`Sem próxima página após a ${atual}.`, 'info'); break; }
          const r0 = rowsEl()[0];
          const primeiroCnj = cnjOf(r0);
          addLog(`Avançando para a página ${atual + 1}...`, 'info');
          realClick(next);
          const mudou = await waitFor(() => {
            const pg = currentPageNumber();
            if (pg && pg > atual) return true;
            const r = rowsEl();
            return r.length && cnjOf(r[0]) !== primeiroCnj;
          }, 15000, 250);
          if (!mudou) {
            const pg2 = currentPageNumber();
            if (pg2 && pg2 > atual) {
              // Avançou
            } else {
              addLog('A tabela não mudou ao avançar de página; encerrando a passada.', 'warning');
              break;
            }
          }
          await sleep(800);
        }

        if (state.shouldStop) break;
        if (state.counters.voted === votosAntes) {
          if (passada > 1) addLog('✓ Repassada concluída: nenhum processo da lista ficou sem voto.', 'success');
          break; // nada novo nesta passada: todos os elegíveis já foram cobertos
        }
      }

      addLog(`Sessão finalizada! Votados com sucesso: ${state.counters.voted} | Pulados: ${state.counters.skippedCriteria + state.counters.skippedRelator} | Já votados: ${state.counters.alreadyVoted}`, 'success');
      // Tema da vitória: só quando a sessão termina (não em Parar/cancelar) e UMA vez, no frame principal
      if (!state.shouldStop) {
        if (IS_TOP) playSennaVictoryTheme();
        else toTop({ kind: 'SOUND', sound: 'victory' });
      }
    } catch (err) {
      console.error('[Assistente Sessão Virtual] Erro:', err);
      addLog(`Erro inesperado: ${err.message}`, 'error');
      playBeep('error');
    } finally {
      state.isRunning = false;
      state.isPaused = false;
      syncStatus('idle');
    }
  }

  // ======================================================================
  // REMOVER VOTOS (para testar a extensão)
  // ======================================================================
  // O item "Remover voto" do menu ⋮ chama confirm("Esta operação apagará o documento já preparado. Deseja
  // continuar?") no PJe. A confirmação REAL fica no painel da extensão (lista dos processos). O confirm nativo é
  // aceito só enquanto cada clique de remoção é disparado, e só para essa mensagem; qualquer outro confirm segue nativo.
  const CONFIRM_REMOVER_SRC = 'apagar[aá]\\s+o\\s+documento\\s+j[aá]\\s+preparado';

  function injectMainWorld(code) {
    const sc = document.createElement('script');
    sc.textContent = code;
    (document.head || document.documentElement).appendChild(sc);
    sc.remove();
  }

  function installConfirmBypass() {
    document.documentElement.removeAttribute('data-pje-voto-confirm');
    injectMainWorld(`(function(){try{
      if(!window.__pjeVotoConfirmOrig){window.__pjeVotoConfirmOrig=window.confirm;}
      window.confirm=function(m){ if(/${CONFIRM_REMOVER_SRC}/i.test(String(m))) return true; return window.__pjeVotoConfirmOrig.apply(window,arguments); };
      document.documentElement.setAttribute('data-pje-voto-confirm','1');
    }catch(e){}})();`);
    return document.documentElement.getAttribute('data-pje-voto-confirm') === '1';
  }

  function removeConfirmBypass() {
    try {
      injectMainWorld(`(function(){try{ if(window.__pjeVotoConfirmOrig){window.confirm=window.__pjeVotoConfirmOrig;delete window.__pjeVotoConfirmOrig;} document.documentElement.removeAttribute('data-pje-voto-confirm'); }catch(e){} })();`);
    } catch (e) { /* ignora */ }
  }

  // O onclick do item "Remover voto" traz `if(false) if(!confirm(...)) return false;` quando o PJe NÃO exige confirmação
  // (nenhum documento preparado). Armado = existe confirm( sem esse `if(false)` na frente.
  function confirmArmado(item) {
    const el = item && (item.closest('.rich-menu-item') || item.parentElement);
    const oc = (el && el.getAttribute('onclick')) || '';
    if (!/confirm\(/.test(oc)) return false;
    return !/if\(\s*false\s*\)\s*if\(\s*!\s*confirm\(/.test(oc);
  }

  // Texto do SEU voto na linha (span.text-into visível, fora do menu). '' se não achar.
  function ownVoteLabel(tr) {
    const el = Array.from(tr.querySelectorAll('span.text-into')).find((e) => !e.closest('.rich-menu-list-bg, .rich-ddmenu-list, .rich-menu-group'));
    return el ? normalizeText(el.textContent) : '';
  }

  // Avança para a próxima página do paginador. Retorna true se a tabela mudou.
  async function advanceToNextPage(paginaFallback) {
    const atual = currentPageNumber() || paginaFallback;
    const next = findNextPageCell(atual);
    if (!next) return false;
    const primeiroCnj = cnjOf(rowsEl()[0]);
    addLog(`Avançando para a página ${atual + 1}...`, 'info');
    realClick(next);
    await waitFor(() => {
      const pg = currentPageNumber();
      if (pg && pg > atual) return true;
      const r = rowsEl();
      return r.length && cnjOf(r[0]) !== primeiroCnj;
    }, 15000, 250);
    const pg2 = currentPageNumber();
    const r2 = rowsEl();
    const mudou = (pg2 && pg2 > atual) || (r2.length && cnjOf(r2[0]) !== primeiroCnj);
    if (mudou) await sleep(800);
    return !!mudou;
  }

  async function startRemoveVotes(incluirTodos) {
    if (state.isRunning) return;
    await loadConfig();

    state.isRunning = true;
    state.isPaused = false;
    state.shouldStop = false;
    syncStatus('running');

    let bypassAtivo = false;
    try {
      const MAX_PASSADAS_REMOCAO = 5;      // com mais de 50 votados, repete a pesquisa até acabar
      let totalRemovidos = 0;
      const jaTentados = new Set();        // pids já removidos/tentados: evita laço se a linha voltar
      // Melhor esforço: aceitar o confirm nativo só se a página permitir injetar script. Se não permitir (CSP), segue
      // sem isso: nas linhas em que o PJe NÃO arma o confirm (onclick com if(false)) ele nem aparece; nas que armam,
      // a remoção é interrompida (veja confirmArmado abaixo) em vez de travar a página.
      for (let passada = 1; passada <= MAX_PASSADAS_REMOCAO && !state.shouldStop; passada++) {
        // Para ganhar tempo: filtra "Situação do voto = Sim" (só o que já foi votado) e pesquisa
        await applyFilterProferiVoto('SIM');
        await waitFor(() => rowsEl().length, 8000);

        let removidosPassada = 0;
        let encerrar = false;
        for (let pagina = currentPageNumber() || 1; !state.shouldStop; pagina++) {
          const rows = rowsEl();
          if (!rows.length) {
            addLog(passada === 1 ? 'Remover votos: nenhum processo com voto seu na lista (filtro "Sim").' : 'Remover votos: não sobrou nenhum voto na lista.', passada === 1 ? 'info' : 'success');
            encerrar = true;
            break;
          }

          const registrados = new Set(state.votedRecords.map((r) => r.processNum));
          const plano = [];
          let outroTipo = 0;
          let foraHistorico = 0;
          for (const tr of rows) {
            if (rowIsNotVoter(tr)) continue; // "Não votante": nunca tem voto seu
            if (!hasMenu(tr, 'Remover voto')) continue;
            const det = parseRow(tr);
            if (jaTentados.has(det.pid)) continue;
            const tipo = ownVoteLabel(tr);
            if (tipo !== 'acompanha o relator') {
              outroTipo++;
              addLog(`Processo ${det.processNum}: o seu voto é "${tipo || 'não identificado'}", não "Acompanha o relator"; mantido.`, 'warning', det.processNum, det.relatorName);
              continue;
            }
            if (!incluirTodos && !registrados.has(det.processNum)) { foraHistorico++; continue; }
            plano.push({ pid: det.pid, processNum: det.processNum, relatorName: det.relatorName, header: det.header });
          }

          addLog(`Remover votos (rodada ${passada}, página ${pagina}): ${plano.length} para remover | ${outroTipo} com outro tipo de voto (mantidos) | ${foraHistorico} fora do histórico da extensão (mantidos).`, 'info');
          if (!plano.length) {
            addLog(`Página ${pagina}: nada para remover.`, 'info');
            if (!(await advanceToNextPage(pagina))) break;
            continue;
          }

          const maxRem = Math.min(plano.length, config.maxVotos || 200);
          const alvo = plano.slice(0, maxRem);
          if (plano.length > maxRem) addLog(`Limite de ${maxRem} remoções por rodada; o restante fica para a próxima.`, 'warning');

          playBeep('warning');
          const ok = await askConfirm(alvo, pagina, 'REMOVER');
          if (!ok) { addLog('Remoção cancelada na confirmação (ou sem resposta em 5 min). Nada foi removido nesta página.', 'warning'); encerrar = true; break; }

          if (!bypassAtivo) {
            bypassAtivo = installConfirmBypass();
            if (!bypassAtivo) addLog('Aviso: a página bloqueia a injeção de script; vou seguir sem aceitar confirmação nativa (só remove linhas em que o PJe não pede confirmação).', 'info');
          }

          let removidosRodada = 0;
          let falhas = 0;
          let parou = false;
          for (const p of alvo) {
            if (!(await gate())) { addLog('Operação interrompida (Parar/Esc).', 'warning'); parou = true; break; }
            jaTentados.add(p.pid);
            const tr = findRowByPid(p.pid);
            if (!tr) { addLog(`Processo ${p.processNum} não está mais na tabela; ignorado.`, 'warning'); continue; }
            // revalida no momento do clique
            const item = menuItems(tr).find((s2) => normalizeText(s2.textContent) === 'remover voto');
            if (!item || ownVoteLabel(tr) !== 'acompanha o relator') {
              addLog(`Processo ${p.processNum}: a linha mudou (sem "Remover voto" ou voto diferente); ignorado.`, 'warning', p.processNum, p.relatorName);
              continue;
            }
            if (!bypassAtivo && confirmArmado(item)) {
              addLog(`Processo ${p.processNum}: o PJe pede confirmação nativa para remover (há documento preparado) e a página não deixa a extensão aceitá-la. Parando; remova este pelo menu ⋮.`, 'error', p.processNum, p.relatorName);
              playBeep('error');
              parou = true;
              break;
            }

            addLog(`Removendo voto: ${p.processNum}...`, 'info', p.processNum, p.relatorName);
            await sleep(getHesitationMs());
            realClick(item);

            const removido = await waitFor(() => {
              const r = findRowByPid(p.pid);
              return !r || !hasMenu(r, 'Remover voto');
            }, 12000, 250);

            if (removido) {
              falhas = 0;
              removidosRodada++;
              removidosPassada++;
              totalRemovidos++;
              addLog(`✓ Voto removido: ${p.processNum}`, 'success', p.processNum, p.relatorName);
              playBeep('success');
              if (IS_TOP) unregisterVotedRecord(p.processNum);
              else toTop({ kind: 'VOTE_REMOVED', processNum: p.processNum });
              await sleep(getVoteDelayMs());
            } else {
              falhas++;
              addLog(`Processo ${p.processNum}: o voto NÃO foi removido (a linha ainda tem "Remover voto").`, 'warning', p.processNum, p.relatorName);
              playBeep('warning');
              if (falhas >= 3) {
                addLog('3 falhas seguidas: parando por segurança.', 'error');
                playBeep('error');
                parou = true;
                break;
              }
            }
            await sleep(300);
          }
          if (parou || state.shouldStop) { encerrar = true; break; }
          if (!(await advanceToNextPage(pagina))) { addLog(`Sem próxima página após a ${pagina}.`, 'info'); break; }
        } // fim do laço de páginas
        if (encerrar || state.shouldStop || removidosPassada === 0) break;
      }
      addLog(`Remoção finalizada: ${totalRemovidos} voto(s) removido(s).`, 'success');
    } catch (err) {
      console.error('[Assistente Sessão Virtual] Erro ao remover votos:', err);
      addLog(`Erro inesperado: ${err.message}`, 'error');
      playBeep('error');
    } finally {
      if (bypassAtivo) removeConfirmBypass();
      state.isRunning = false;
      state.isPaused = false;
      syncStatus('idle');
    }
  }

  function pauseAutomation() {
    if (!state.isRunning) return;
    state.isPaused = !state.isPaused;
    syncStatus(state.isPaused ? 'paused' : 'running');
    addLog(state.isPaused ? 'Automação pausada.' : 'Automação retomada.', 'info');
  }

  function stopAutomation() {
    if (!state.isRunning) return;
    state.shouldStop = true;
    state.isPaused = false;
    if (planResolver) planResolver(false);
    syncStatus('stopped');
    addLog('Comando de parada recebido. Encerrando...', 'warning');
  }

  function executeInspect() {
    addLog('--- INSPEÇÃO DA TELA DA SESSÃO ---', 'info');
    const sel = document.querySelector('select[id$="situacaoVotoDecoration:situacaoVoto"]') || document.querySelector('select[id*="situacaoVoto"]');
    addLog(sel ? `✓ Campo "Situação do voto" encontrado (valor atual: "${sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].text : ''}").` : '⚠ Campo "Situação do voto" não encontrado.', sel ? 'success' : 'warning');
    const btn = document.querySelector('input[name$=":btPesq"]');
    addLog(btn ? '✓ Botão PESQUISAR encontrado.' : '⚠ Botão PESQUISAR não encontrado.', btn ? 'success' : 'warning');
    const rows = rowsEl();
    if (!rows.length) { addLog('⚠ Nenhuma linha em #relprocs:tb.', 'warning'); return; }
    const parsed = rows.map(parseRow);
    const cls = parsed.map((p) => ({ p, c: classify(p) }));
    addLog(`✓ ${rows.length} linha(s). Já votadas ("Remover voto"): ${parsed.filter((p) => p.isAlreadyVoted).length}.`, 'success');
    const elegiveis = cls.filter((x) => !x.c.skip);
    addLog(`Elegíveis para voto agora (órgão julgador na lista): ${elegiveis.length}.`, 'info');
    const grupos = {};
    elegiveis.forEach(({ p }) => { const k = p.header || p.relatorName; grupos[k] = (grupos[k] || 0) + 1; });
    Object.entries(grupos).forEach(([k, n]) => addLog(`  • ${n}× ${k}`, 'info'));
    const barrados = cls.filter((x) => x.c.skip && x.c.placar);
    if (barrados.length) addLog(`⚠ ${barrados.length} processo(s) com órgão julgador na lista mas PLACAR fora da lista (NÃO serão votados).`, 'warning');
    parsed.slice(0, 3).forEach((p, i) => {
      addLog(`[#${i + 1}] ${p.processNum} | Órgão julgador: "${p.header || 'não identificado'}" | Placar: "${p.placarName || '-'}" | Votaria: ${classify(p).skip ? 'NÃO' : 'SIM'}`, 'info');
    });
    const pg = currentPageNumber();
    addLog(`Paginador: página atual ${pg || '?'}; próxima ${pg && findNextPageCell(pg) ? 'disponível' : 'indisponível'}.`, 'info');
  }

  // Esc = parada de emergência (em qualquer frame)
  // Alt + V = alternar / reabrir painel no frame principal
  // Alt + J = abrir em janela separada (arrastar para outro monitor)
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (IS_TOP) sendCmd('STOP'); else stopAutomation();
    }
    if (IS_TOP && e.altKey && (e.key === 'v' || e.key === 'V')) {
      togglePanel();
    }
    if (IS_TOP && e.altKey && (e.key === 'j' || e.key === 'J')) {
      e.preventDefault();
      openDetachedWindow();
    }
  }, true);

  function openDetachedWindow() {
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      chrome.runtime.sendMessage({ action: 'OPEN_DETACHED_WINDOW' }, (res) => {
        if (!chrome.runtime.lastError) {
          addLog('Assistente aberto em janela separada. Você pode arrastá-la para outro monitor!', 'info');
          // Recolhe para pílula flutuante na aba do PJe para desobstruir a visualização do processo
          minimizePanel();
        }
      });
    }
  }

  function getFullPjeState() {
    return {
      status: state.status,
      counters: state.counters,
      logs: state.logs.slice(0, 50),
      votedRecords: state.votedRecords.slice(0, 50),
      rules: config.votingRules || [],
      soundAlerts: config.soundAlerts,
      speedProfile: config.speedProfile,
      currentPlan: state.activePlan || null,
      hasSession: true
    };
  }

  function broadcastStateToExternalWindows() {
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      try {
        chrome.runtime.sendMessage({
          action: 'PJE_STATE_CHANGE',
          data: getFullPjeState()
        }).catch(() => { /* Sem receptor ativo no momento */ });
      } catch (e) { }
    }
  }

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (msg) {
        if (msg.action === 'RESTORE_PANEL' || msg.action === 'SHOW_PANEL') {
          restorePanel();
          if (sendResponse) sendResponse({ status: 'ok' });
        } else if (msg.action === 'MINIMIZE_PANEL') {
          minimizePanel();
          if (sendResponse) sendResponse({ status: 'ok' });
        } else if (msg.action === 'CLOSE_PANEL' || msg.action === 'HIDE_PANEL') {
          closePanel();
          if (sendResponse) sendResponse({ status: 'ok' });
        } else if (msg.action === 'TOGGLE_PANEL') {
          togglePanel();
          if (sendResponse) sendResponse({ status: 'ok' });
        } else if (msg.action === 'OPEN_DETACHED_WINDOW') {
          openDetachedWindow();
          if (sendResponse) sendResponse({ status: 'ok' });
        } else if (msg.action === 'GET_PJE_STATE') {
          if (sendResponse) sendResponse({ status: 'ok', data: getFullPjeState() });
        } else if (msg.action === 'ACTION_FROM_DETACHED') {
          const cmd = msg.name;
          if (cmd === 'START') {
            updateUiStatus('running');
            sendCmd('START');
          } else if (cmd === 'PAUSE') {
            sendCmd('PAUSE');
          } else if (cmd === 'STOP') {
            sendCmd('STOP');
          } else if (cmd === 'FILTER_ONLY') {
            updateUiStatus('running');
            sendCmd('FILTER_ONLY');
          } else if (cmd === 'REMOVE_VOTES') {
            updateUiStatus('running');
            sendCmd('REMOVE_VOTES');
          } else if (cmd === 'REMOVE_ALL_VOTES') {
            updateUiStatus('running');
            sendCmd('REMOVE_ALL_VOTES');
          } else if (cmd === 'CONFIRM') {
            hideConfirmUi();
            sendCmd('CONFIRM', msg.selectedPids || (msg.data && msg.data.selectedPids));
          } else if (cmd === 'CANCEL') {
            hideConfirmUi();
            sendCmd('CANCEL');
          } else if (cmd === 'INSPECT_PROCESS') {
            inspectAndScrollToProcess(msg.pid || (msg.data && msg.data.pid));
          } else if (cmd === 'EXPORT_EXCEL') {
            exportExcelReport();
          } else if (cmd === 'EXPORT_CSV') {
            exportCsvReport();
          } else if (cmd === 'CLEAR_VOTES') {
            clearVotedRecords();
          }
          if (sendResponse) sendResponse({ status: 'ok', cmd });
        }
      }
    });
  }

  // Sincronização em tempo real das configurações salvas no popup da extensão
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local') {
        if (changes.soundAlerts !== undefined) {
          config.soundAlerts = !!changes.soundAlerts.newValue;
          updateSoundButtonUi();
        }
        if (changes.trustedRelatores) {
          config.trustedRelatores = changes.trustedRelatores.newValue;
          renderRelatoresList();
          updateRelatoresExportDropdown();
        }
        if (changes.votingRules) {
          config.votingRules = changes.votingRules.newValue;
          renderRulesList();
        }
        if (changes.speedProfile !== undefined) {
          config.speedProfile = changes.speedProfile.newValue;
          updateSpeedSelectorUi();
        }
        if (changes.customMinDelay !== undefined) config.customMinDelay = changes.customMinDelay.newValue;
        if (changes.customMaxDelay !== undefined) config.customMaxDelay = changes.customMaxDelay.newValue;
        if (changes.customMinBatchPause !== undefined) config.customMinBatchPause = changes.customMinBatchPause.newValue;
        if (changes.customMaxBatchPause !== undefined) config.customMaxBatchPause = changes.customMaxBatchPause.newValue;
        if (changes.delayVoteMs) config.delayVoteMs = changes.delayVoteMs.newValue;
        if (changes.pauseBatchMs) config.pauseBatchMs = changes.pauseBatchMs.newValue;
      }
    });
  }

  function updateSoundButtonUi() {
    const btn = document.getElementById('pje-btn-sound');
    if (!btn) return;
    btn.textContent = config.soundAlerts ? '🔊' : '🔇';
    btn.title = config.soundAlerts ? 'Sons ativados (clique para silenciar)' : 'Sons silenciados (clique para ativar)';
    btn.style.opacity = config.soundAlerts ? '1' : '0.55';
  }

  function updateSpeedSelectorUi() {
    const sel = document.getElementById('pje-speed-select');
    if (sel && config.speedProfile) {
      sel.value = config.speedProfile;
    }
  }

  // ======================================================================
  // PAINEL FLUTUANTE (SOMENTE NO FRAME PRINCIPAL)
  // ======================================================================

  let openDrawerForEdit = null;

  function minimizePanel() {
    const card = document.getElementById('pje-card');
    const minibar = document.getElementById('pje-minibar');
    const root = document.getElementById('pje-voto-root');
    if (!card || !minibar || !root) return;
    root.style.display = 'block';
    card.classList.add('pje-minimized');
    card.setAttribute('data-minimized', 'true');
    card.style.setProperty('display', 'none', 'important');
    minibar.classList.add('pje-visible');
    minibar.setAttribute('data-visible', 'true');
    minibar.style.setProperty('display', 'inline-flex', 'important');
    try { sessionStorage.setItem('pje_panel_state', 'minimized'); } catch (e) { }
  }

  function restorePanel() {
    const card = document.getElementById('pje-card');
    const minibar = document.getElementById('pje-minibar');
    const root = document.getElementById('pje-voto-root');
    if (!card || !minibar || !root) return;
    root.style.display = 'block';
    card.classList.remove('pje-minimized');
    card.removeAttribute('data-minimized');
    card.style.setProperty('display', 'flex', 'important');
    card.style.setProperty('flex-direction', 'column', 'important');
    minibar.classList.remove('pje-visible');
    minibar.removeAttribute('data-visible');
    minibar.style.setProperty('display', 'none', 'important');
    try { sessionStorage.setItem('pje_panel_state', 'expanded'); } catch (e) { }

    // Garante que o painel caiba na tela horizontalmente se a janela foi redimensionada
    if (root.style.left && root.style.left !== 'auto') {
      const curLeft = parseFloat(root.style.left);
      const panelWidth = card.offsetWidth || 410;
      const maxLeft = Math.max(10, window.innerWidth - panelWidth - 10);
      if (curLeft > maxLeft) {
        root.style.left = maxLeft + 'px';
      }
    }
  }

  function closePanel() {
    const root = document.getElementById('pje-voto-root');
    if (!root) return;
    root.style.display = 'none';
    try { sessionStorage.setItem('pje_panel_state', 'closed'); } catch (e) { }
    addLog('Painel fechado. Pressione Alt+V ou abra o menu da extensão para reabrir.', 'info');
  }

  function togglePanel() {
    const root = document.getElementById('pje-voto-root');
    const card = document.getElementById('pje-card');
    if (!root) return;
    if (root.style.display === 'none') {
      restorePanel();
    } else if (card && !card.classList.contains('pje-minimized') && card.style.display !== 'none') {
      minimizePanel();
    } else {
      restorePanel();
    }
  }

  function toggleMaximizePanel() {
    const card = document.getElementById('pje-card');
    const root = document.getElementById('pje-voto-root');
    const btn = document.getElementById('pje-btn-expand-height');
    if (!card || !root) return;

    if (card.classList.contains('pje-maximized')) {
      card.classList.remove('pje-maximized');
      if (btn) { btn.textContent = '⤢'; btn.title = 'Expandir Altura Total'; }
    } else {
      card.classList.add('pje-maximized');
      root.style.top = '16px';
      if (btn) { btn.textContent = '⤡'; btn.title = 'Restaurar Altura Padrão'; }
    }
  }

  function buildFloatingWidget() {
    if (document.getElementById('pje-voto-root')) return;

    const root = document.createElement('div');
    root.id = 'pje-voto-root';
    // Estático (sem dados vindos da página): seguro usar innerHTML aqui
    root.innerHTML = `
      <div class="pje-floating-card" id="pje-card">
        <div class="pje-card-header" id="pje-drag-handle" title="Arraste para mover o painel ou dê duplo clique para expandir altura total">
          <div class="pje-header-title">
            <span class="pje-header-icon">⚖️</span>
            <span>Assistente de Sessão Virtual <small style="font-size:10px; color:#38bdf8; font-weight:normal;">v${VERSION} TJBA</small></span>
          </div>
          <div class="pje-header-actions">
            <button class="pje-btn-icon" id="pje-btn-detach" title="Abrir em Janela Separada (Arrastar para outro monitor - Alt+J)">↗️</button>
            <button class="pje-btn-icon" id="pje-btn-sound" title="Alternar som / música">🔊</button>
            <button class="pje-btn-icon" id="pje-btn-expand-height" title="Expandir/Restaurar Altura Total">⤢</button>
            <button class="pje-btn-icon" id="pje-btn-minimize" title="Minimizar para pílula">─</button>
            <button class="pje-btn-icon pje-btn-close" id="pje-btn-close" title="Fechar painel (Alt+V para reabrir)">✕</button>
          </div>
        </div>
        <div class="pje-status-banner">
          <div class="pje-status-indicator">
            <div class="pje-status-dot idle" id="pje-status-dot"></div>
            <span id="pje-status-text">Pronto para iniciar</span>
          </div>
          <div class="pje-profile-tag">Des. Raimundo Nonato</div>
        </div>
        <div class="pje-tabs-header">
          <button class="pje-tab-btn active" data-tab="voto">⚡ Votação</button>
          <button class="pje-tab-btn" data-tab="criterios">🎯 Critérios <span class="pje-tab-badge" id="cnt-tab-rules">0</span></button>
          <button class="pje-tab-btn" data-tab="votos">✓ Votados <span class="pje-tab-badge" id="cnt-tab-votos">0</span></button>
          <button class="pje-tab-btn" data-tab="logs">📋 Histórico</button>
        </div>

        <!-- ABA 1: SESSÃO & VOTAÇÃO -->
        <div class="pje-tab-content" id="tab-voto">
          <div class="pje-counters-grid">
            <div class="pje-counter-item"><div class="pje-counter-val voted" id="cnt-voted">0</div><div class="pje-counter-lbl">Votados</div></div>
            <div class="pje-counter-item"><div class="pje-counter-val skipped-crit" id="cnt-crit">0</div><div class="pje-counter-lbl">Atenção</div></div>
            <div class="pje-counter-item"><div class="pje-counter-val skipped-rel" id="cnt-rel">0</div><div class="pje-counter-lbl">Outro Rel.</div></div>
            <div class="pje-counter-item"><div class="pje-counter-val already" id="cnt-already">0</div><div class="pje-counter-lbl">Já Votados</div></div>
          </div>

          <div class="pje-active-rules-summary" id="pje-summary-rules-card" title="Clique para gerenciar os critérios de voto">
            <div style="display:flex; align-items:center; gap:10px;">
              <span style="font-size:22px;">🎯</span>
              <div>
                <div style="font-weight:700; font-size:13.5px; color:#f8fafc;" id="pje-summary-rules-title">Critérios de Votação em Vigor</div>
                <div style="font-size:12px; color:#94a3b8;" id="pje-summary-rules-desc">Carregando critérios...</div>
              </div>
            </div>
            <button type="button" class="pje-btn-link-criterios" id="pje-btn-go-to-criterios">Configurar Critérios →</button>
          </div>

          <div id="pje-confirm" style="display:none; margin:4px 0; padding:12px; border:2px solid #f59e0b; border-radius:8px; background:rgba(245,158,11,.15); font-size:13px; line-height:1.4;"></div>

          <div class="pje-actions-container" style="padding:0; margin-top:2px;">
            <button class="pje-btn pje-btn-primary" id="pje-btn-start-session" style="font-size:15px; padding:13px; font-weight:700; letter-spacing:0.3px; background:linear-gradient(135deg, #0284c7, #0369a1); border:none; box-shadow:0 4px 14px rgba(2,132,199,0.45);" title="Filtra 'Situação do voto = Não', pesquisa e vota nesta sessão">
              ▶ VOTAR NESTA SESSÃO
            </button>
            <div class="pje-btn-group-primary" style="margin-top:6px; display:flex; gap:8px;">
              <button class="pje-btn pje-btn-pause" id="pje-btn-pause" style="flex:1;" disabled>⏸ Pausar</button>
              <button class="pje-btn pje-btn-stop" id="pje-btn-stop" style="flex:1;" disabled>⏹ Parar (Esc)</button>
            </div>
            <div style="margin-top:10px; padding-top:8px; border-top:1px dashed rgba(148,163,184,.35);">
              <button class="pje-btn pje-btn-stop" id="pje-btn-remove-votes" style="width:100%; font-size:12px; padding:8px;" title="Remove o seu voto 'Acompanha o relator' das linhas da tabela atual (pede confirmação). Para testar a extensão.">
                🧹 Remover meus votos (teste)
              </button>
              <label style="display:flex; gap:6px; align-items:flex-start; margin-top:6px; font-size:11px; opacity:.85; cursor:pointer;">
                <input type="checkbox" id="pje-chk-remove-all" style="margin-top:2px;">
                <span>Incluir votos que NÃO estão no histórico da extensão (por padrão só remove os que ela registrou)</span>
              </label>
            </div>
          </div>

          <div class="pje-mini-log-box">
            <div class="pje-mini-log-title">Últimas Ações da Sessão:</div>
            <div class="pje-mini-log-feed" id="pje-mini-logs-feed">
              <div class="pje-log-item info">Pronto para iniciar. Clique em "▶ VOTAR NESTA SESSÃO" para começar.</div>
            </div>
          </div>
        </div>

        <!-- ABA 2: CRITÉRIOS (Espaço Dedicado Total) -->
        <div class="pje-tab-content" id="tab-criterios" style="display: none;">
          <div class="pje-criterios-header-bar">
            <div class="pje-criterios-main-title">🎯 Regras de Acompanhamento de Voto</div>
            <div class="pje-criterios-subtitle">O assistente votará "Acompanha o relator" quando o processo atender a qualquer critério ativo abaixo.</div>
          </div>

          <button type="button" class="pje-btn-open-add-rule" id="pje-btn-show-add-drawer">
            ➕ Adicionar Novo Critério
          </button>

          <!-- Drawer de Cadastro / Edição -->
          <div class="pje-add-rule-card" id="pje-add-rule-drawer" style="display: none;">
            <input type="hidden" id="pje-rule-editing-id" value="" />
            <div class="pje-add-rule-header">
              <span class="pje-add-rule-title" id="pje-add-rule-title">➕ Configurar Novo Critério de Voto</span>
              <button type="button" class="pje-btn-drawer-close" id="pje-btn-close-drawer" title="Fechar formulário">✕</button>
            </div>
            <div class="pje-rule-form-group">
              <label class="pje-rule-label">
                <span>🏛️ Órgão Julgador ou Relator:</span>
                <span class="pje-label-hint">(Deixe vazio para QUALQUER)</span>
              </label>
              <input type="text" class="pje-input-large" id="pje-rule-orgao" placeholder="Ex: 2ª Vice Presidência Órgão Especial ou Des. Mario Albiani..." />
            </div>
            <div class="pje-rule-form-group">
              <label class="pje-rule-label">
                <span>📜 Tipo de Voto do Relator:</span>
              </label>
              <div class="pje-custom-select-container" id="pje-custom-tipovoto-container">
                <input type="hidden" id="pje-rule-tipovoto" value="QUALQUER" />
                <button type="button" class="pje-custom-select-trigger" id="pje-rule-tipovoto-trigger" aria-haspopup="listbox" aria-expanded="false" title="Clique para escolher o tipo de voto">
                  <span class="pje-custom-select-label" id="pje-rule-tipovoto-label">⭐ Qualquer tipo de voto</span>
                  <span class="pje-custom-select-arrow">▼</span>
                </button>
                <div class="pje-custom-select-dropdown" id="pje-rule-tipovoto-dropdown" role="listbox">
                  <div class="pje-custom-option pje-selected" data-value="QUALQUER">⭐ Qualquer tipo de voto</div>
                  <div class="pje-custom-option" data-value="Procedente">✔ Procedente</div>
                  <div class="pje-custom-option" data-value="Improcedente">✖ Improcedente</div>
                  <div class="pje-custom-option" data-value="Procedente em parte">⚖️ Procedente em parte</div>
                  <div class="pje-custom-option" data-value="Conhecido e provido">✔ Conhecido e provido (Provido)</div>
                  <div class="pje-custom-option" data-value="Conhecido e não provido">✖ Conhecido e não provido (Não provido)</div>
                  <div class="pje-custom-option" data-value="Conhecido em parte e provido">⚖️ Conhecido em parte e provido</div>
                  <div class="pje-custom-option" data-value="Conhecido em parte e não provido">⚖️ Conhecido em parte e não provido</div>
                  <div class="pje-custom-option" data-value="Acolhido">✔ Acolhido</div>
                  <div class="pje-custom-option" data-value="Rejeitado">✖ Rejeitado</div>
                  <div class="pje-custom-option" data-value="Concedido">✔ Concedido</div>
                  <div class="pje-custom-option" data-value="Denegado">✖ Denegado</div>
                  <div class="pje-custom-option" data-value="Concessão em parte">⚖️ Concessão em parte</div>
                  <div class="pje-custom-option" data-value="Não conhecido">🚫 Não conhecido</div>
                  <div class="pje-custom-option" data-value="Prejudicado">⚠️ Prejudicado</div>
                </div>
              </div>
            </div>
            <div class="pje-rule-form-group">
              <label class="pje-rule-label">
                <span>🏷️ Palavras-chave no Assunto:</span>
                <span class="pje-label-hint">(Linhas abaixo do CNJ - Opcional)</span>
              </label>
              <input type="text" class="pje-input-large" id="pje-rule-assunto" placeholder="Ex: Processo Legislativo, IPTU, Servidor Público..." />
            </div>
            <div class="pje-rule-form-group">
              <label class="pje-rule-label">
                <span>📑 Palavras-chave na Ementa / Voto:</span>
                <span class="pje-label-hint">(Painel do Voto do Relator - Opcional)</span>
              </label>
              <input type="text" class="pje-input-large" id="pje-rule-ementa" placeholder="Ex: prescrição quinquenal, decadência, dano moral..." />
            </div>
            <div class="pje-rule-drawer-actions">
              <button type="button" class="pje-btn-save-rule" id="pje-btn-add-rule">
                ✔ Salvar Este Critério
              </button>
              <button type="button" class="pje-btn-cancel-rule" id="pje-btn-cancel-drawer">
                Cancelar
              </button>
            </div>
          </div>

          <!-- Lista de Regras (sem nada espremendo!) -->
          <div class="pje-rules-list" id="pje-rules-container"></div>
        </div>

        <!-- ABA 3: PROCESSOS VOTADOS -->
        <div class="pje-tab-content" id="tab-votos" style="display: none;">
          <div class="pje-votos-header-bar">
            <span class="pje-votos-header-lbl">Filtrar por Desembargador:</span>
            <button class="pje-btn-clear" id="pje-btn-clear-votos" title="Limpar histórico de processos votados">🗑 Limpar lista</button>
          </div>
          <div class="pje-votos-select-container">
            <select class="pje-select-full" id="pje-filter-votos-view" title="Filtrar processos exibidos por Desembargador">
              <option value="ALL">Todos os Desembargadores (Agrupado)</option>
            </select>
          </div>
          <div class="pje-voted-list" id="pje-voted-container">
            <div class="pje-empty-state">Nenhum processo votado registrado nesta sessão.</div>
          </div>
          <div class="pje-votos-actions">
            <button class="pje-btn-excel-tab" id="pje-btn-export-excel-tab" title="Baixar relatório formatado em Excel (.xls)">
              📊 Baixar Planilha Excel (.xls)
            </button>
            <button class="pje-btn-csv-tab" id="pje-btn-export-csv-tab" title="Baixar em CSV">
              📥 CSV
            </button>
          </div>
        </div>

        <!-- ABA 4: HISTÓRICO DE LOGS -->
        <div class="pje-tab-content" id="tab-logs" style="display: none;">
          <div class="pje-log-list" id="pje-logs-container">
            <div class="pje-log-item info">Versão ${VERSION} ativa. Abra uma sessão e clique em "▶ VOTAR NESTA SESSÃO".</div>
          </div>
        </div>
        <div class="pje-card-footer">
          <div style="display:flex; align-items:center; gap:6px;">
            <select class="pje-footer-speed-select" id="pje-speed-select" title="Velocidade e intervalos dinâmicos de votação">
              <option value="natural">👤 Natural (1.8s a 3.2s)</option>
              <option value="rapido">⚡ Rápido (1.2s a 2.0s)</option>
              <option value="cauteloso">🛡️ Seguro (2.5s a 4.5s)</option>
              <option value="custom">⚙️ Personalizado</option>
            </select>
          </div>
          <div style="display:flex; align-items:center; gap:8px;">
            <span class="pje-footer-court-tag">TJBA 2º Grau</span>
            <span class="pje-resize-handle" title="Arraste pelo canto para redimensionar (largura e altura)">⤡</span>
          </div>
        </div>
      </div>
      <div class="pje-minibar" id="pje-minibar" title="Clique para expandir o painel">
        <span class="pje-status-dot idle" id="pje-mini-dot"></span>
        <span class="pje-minibar-text" id="pje-mini-text">⚖️ Assistente: Pronto</span>
        <button class="pje-minibar-detach" id="pje-mini-detach" title="Abrir em Janela Separada (Outro monitor - Alt+J)">↗️</button>
        <button class="pje-minibar-close" id="pje-mini-close" title="Ocultar painel (Alt+V para reabrir)">✕</button>
      </div>
    `;
    document.body.appendChild(root);
    setupWidgetEvents();
    setupDraggableCard();
    renderRulesList();
    updateSoundButtonUi();
    updateSpeedSelectorUi();

    // Estado inicial:
    // Inicia sempre como pílula flutuante (minibar) discreta, tanto na tela de sessão quanto fora dela,
    // permanecendo flutuante até o usuário clicar nela para expandir (ou usar Alt+V).
    let savedState = null;
    try { savedState = sessionStorage.getItem('pje_panel_state'); } catch (e) { }

    if (savedState === 'closed') {
      root.style.display = 'none';
    } else if (savedState === 'expanded') {
      restorePanel();
    } else {
      minimizePanel();
    }
  }

  function setupDraggableCard() {
    const handle = document.getElementById('pje-drag-handle');
    const minibar = document.getElementById('pje-minibar');
    const root = document.getElementById('pje-voto-root');
    if (!root) return;

    let isDragging = false, startX = 0, startY = 0, initialLeft = 0, initialTop = 0;
    let didMove = false;

    function startDrag(e) {
      if (e.target.closest('button') || e.target.closest('select') || e.target.closest('input')) return;
      isDragging = true;
      didMove = false;
      startX = e.clientX;
      startY = e.clientY;
      const rect = root.getBoundingClientRect();
      initialLeft = rect.left;
      initialTop = rect.top;
      root.style.right = 'auto';
      root.style.left = initialLeft + 'px';
      root.style.top = initialTop + 'px';
      e.preventDefault();
    }

    if (handle) handle.addEventListener('mousedown', startDrag);
    if (minibar) {
      minibar.addEventListener('mousedown', startDrag);
      minibar.addEventListener('click', (e) => {
        if (didMove) {
          e.stopImmediatePropagation();
        }
      });
    }

    window.addEventListener('mousemove', (e) => {
      if (!isDragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
        didMove = true;
      }
      const card = document.getElementById('pje-card');
      const isCardVisible = card && !card.classList.contains('pje-minimized') && card.style.display !== 'none';
      const panelWidth = isCardVisible ? (card.offsetWidth || 410) : 180;
      root.style.left = Math.max(10, Math.min(window.innerWidth - panelWidth, initialLeft + dx)) + 'px';
      root.style.top = Math.max(10, Math.min(window.innerHeight - 50, initialTop + dy)) + 'px';
    });

    window.addEventListener('mouseup', () => { isDragging = false; });
  }

  function setupWidgetEvents() {
    const $ = (id) => document.getElementById(id);
    const minibar = $('pje-minibar');

    $('pje-btn-start-session').addEventListener('click', () => { updateUiStatus('running'); sendCmd('START'); });
    $('pje-btn-pause').addEventListener('click', () => sendCmd('PAUSE'));
    $('pje-btn-stop').addEventListener('click', () => sendCmd('STOP'));
    $('pje-btn-remove-votes')?.addEventListener('click', () => {
      updateUiStatus('running');
      sendCmd($('pje-chk-remove-all') && $('pje-chk-remove-all').checked ? 'REMOVE_ALL_VOTES' : 'REMOVE_VOTES');
    });
    $('pje-btn-export-excel-footer')?.addEventListener('click', () => exportExcelReport());
    $('pje-btn-export-excel-tab')?.addEventListener('click', () => exportExcelReport());
    $('pje-btn-export-csv-tab')?.addEventListener('click', exportCsvReport);
    $('pje-btn-clear-votos')?.addEventListener('click', clearVotedRecords);
    $('pje-filter-votos-view')?.addEventListener('change', updateUiVotedTab);

    $('pje-speed-select')?.addEventListener('change', (e) => {
      const val = e.target.value;
      config.speedProfile = val;
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ speedProfile: val });
      }
      const profName = (SPEED_PROFILES[val] && SPEED_PROFILES[val].name) || val;
      addLog(`Perfil de velocidade alterado para: ${profName}`, 'info');
    });

    $('pje-btn-sound')?.addEventListener('click', (e) => {
      e.stopPropagation();
      config.soundAlerts = !config.soundAlerts;
      updateSoundButtonUi();
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ soundAlerts: config.soundAlerts });
      }
      addLog(`Sinais sonoros e música: ${config.soundAlerts ? 'ATIVADOS 🔊' : 'DESATIVADOS 🔇'}.`, 'info');
    });

    $('pje-btn-detach')?.addEventListener('click', (e) => {
      e.stopPropagation();
      openDetachedWindow();
    });

    $('pje-mini-detach')?.addEventListener('click', (e) => {
      e.stopPropagation();
      openDetachedWindow();
    });

    $('pje-btn-minimize')?.addEventListener('click', (e) => {
      e.stopPropagation();
      minimizePanel();
    });
    $('pje-btn-close')?.addEventListener('click', (e) => {
      e.stopPropagation();
      closePanel();
    });
    minibar?.addEventListener('click', (e) => {
      if (e.target && (e.target.id === 'pje-mini-close' || e.target.id === 'pje-mini-detach')) return;
      restorePanel();
    });
    $('pje-mini-close')?.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      closePanel();
    });

    const drawer = $('pje-add-rule-drawer');
    const btnShowDrawer = $('pje-btn-show-add-drawer');

    function resetRuleForm() {
      const editingIdInput = $('pje-rule-editing-id');
      if (editingIdInput) editingIdInput.value = '';
      const drawerTitle = $('pje-add-rule-title');
      if (drawerTitle) drawerTitle.textContent = '➕ Configurar Novo Critério de Voto';
      const saveBtn = $('pje-btn-add-rule');
      if (saveBtn) saveBtn.textContent = '✔ Salvar Este Critério';
      const orgaoInput = $('pje-rule-orgao');
      if (orgaoInput) orgaoInput.value = '';
      const assuntoInput = $('pje-rule-assunto');
      if (assuntoInput) assuntoInput.value = '';
      const ementaInput = $('pje-rule-ementa');
      if (ementaInput) ementaInput.value = '';
      setCustomSelectValue('QUALQUER');
    }

    function openDrawer(isEdit = false) {
      if (drawer) drawer.style.display = 'flex';
      if (btnShowDrawer) btnShowDrawer.style.display = 'none';
      if (!isEdit) resetRuleForm();
      setTimeout(() => $('pje-rule-orgao')?.focus(), 50);
      const tabCrit = $('tab-criterios');
      if (tabCrit) tabCrit.scrollTop = 0;
    }

    openDrawerForEdit = function (rule) {
      if (!rule) return;
      openDrawer(true);
      const editingIdInput = $('pje-rule-editing-id');
      if (editingIdInput) editingIdInput.value = rule.id || '';
      const drawerTitle = $('pje-add-rule-title');
      if (drawerTitle) drawerTitle.textContent = '✏️ Editar Critério de Votação';
      const saveBtn = $('pje-btn-add-rule');
      if (saveBtn) saveBtn.textContent = '✔ Salvar Alterações';
      const orgaoInput = $('pje-rule-orgao');
      if (orgaoInput) orgaoInput.value = (rule.orgao && rule.orgao.toUpperCase() !== 'QUALQUER') ? rule.orgao : '';
      const assuntoInput = $('pje-rule-assunto');
      if (assuntoInput) assuntoInput.value = rule.assunto || '';
      const ementaInput = $('pje-rule-ementa');
      if (ementaInput) ementaInput.value = rule.ementa || '';
      setCustomSelectValue(rule.tipoVoto || 'QUALQUER');
    };

    // Componente Custom Dropdown de Tipo de Voto (100% no DOM, livre de bugs de camadas nativas do Chrome)
    const customSelectContainer = $('pje-custom-tipovoto-container');
    const customSelectTrigger = $('pje-rule-tipovoto-trigger');
    const customSelectDropdown = $('pje-rule-tipovoto-dropdown');
    const customSelectLabel = $('pje-rule-tipovoto-label');
    const customSelectInput = $('pje-rule-tipovoto');
    const customSelectOptions = customSelectDropdown?.querySelectorAll('.pje-custom-option');

    function toggleCustomSelect(forceOpen) {
      if (!customSelectDropdown || !customSelectTrigger) return;
      const isOpen = forceOpen !== undefined ? forceOpen : !customSelectDropdown.classList.contains('pje-open');
      if (isOpen) {
        customSelectDropdown.classList.add('pje-open');
        customSelectTrigger.classList.add('pje-open');
        customSelectTrigger.setAttribute('aria-expanded', 'true');
      } else {
        customSelectDropdown.classList.remove('pje-open');
        customSelectTrigger.classList.remove('pje-open');
        customSelectTrigger.setAttribute('aria-expanded', 'false');
      }
    }

    function setCustomSelectValue(val) {
      const targetVal = val || 'QUALQUER';
      if (customSelectInput) customSelectInput.value = targetVal;
      let targetText = '⭐ Qualquer tipo de voto';
      customSelectOptions?.forEach((opt) => {
        if (opt.getAttribute('data-value') === targetVal) {
          opt.classList.add('pje-selected');
          targetText = opt.textContent.trim();
        } else {
          opt.classList.remove('pje-selected');
        }
      });
      if (customSelectLabel) customSelectLabel.textContent = targetText;
      toggleCustomSelect(false);
    }

    customSelectTrigger?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      toggleCustomSelect();
    });

    customSelectOptions?.forEach((opt) => {
      opt.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const val = opt.getAttribute('data-value') || 'QUALQUER';
        setCustomSelectValue(val);
      });
    });

    document.addEventListener('click', (e) => {
      if (customSelectContainer && !customSelectContainer.contains(e.target)) {
        toggleCustomSelect(false);
      }
    });

    function closeDrawer() {
      if (drawer) drawer.style.display = 'none';
      if (btnShowDrawer) btnShowDrawer.style.display = 'flex';
      toggleCustomSelect(false);
      resetRuleForm();
    }

    btnShowDrawer?.addEventListener('click', () => openDrawer(false));
    $('pje-btn-close-drawer')?.addEventListener('click', closeDrawer);
    $('pje-btn-cancel-drawer')?.addEventListener('click', closeDrawer);

    $('pje-btn-add-rule')?.addEventListener('click', () => {
      const editingId = ($('pje-rule-editing-id')?.value || '').trim();
      const orgaoInput = $('pje-rule-orgao');
      const tipoVotoInput = $('pje-rule-tipovoto');
      const assuntoInput = $('pje-rule-assunto');
      const ementaInput = $('pje-rule-ementa');

      const orgao = (orgaoInput?.value || '').trim();
      const tipoVoto = tipoVotoInput?.value || 'QUALQUER';
      const assunto = (assuntoInput?.value || '').trim();
      const ementa = (ementaInput?.value || '').trim();

      if (!orgao && tipoVoto === 'QUALQUER' && !assunto && !ementa) {
        alert('Por favor, informe ao menos um critério (Órgão julgador, Tipo de voto, Palavras-chave no assunto ou Palavras-chave na ementa).');
        return;
      }

      if (!Array.isArray(config.votingRules)) config.votingRules = [];

      if (editingId) {
        // Atualização de regra existente
        const targetRule = config.votingRules.find((r) => r.id === editingId);
        if (targetRule) {
          targetRule.orgao = orgao || 'QUALQUER';
          targetRule.tipoVoto = tipoVoto;
          targetRule.assunto = assunto;
          targetRule.ementa = ementa;
        } else {
          config.votingRules.push({
            id: editingId,
            enabled: true,
            orgao: orgao || 'QUALQUER',
            tipoVoto,
            assunto,
            ementa
          });
        }
        addLog(`✓ Critério atualizado: ${orgao || 'Qualquer'} [${tipoVoto}]`, 'success');
      } else {
        // Nova regra
        const newRule = {
          id: 'rule-' + Date.now(),
          enabled: true,
          orgao: orgao || 'QUALQUER',
          tipoVoto,
          assunto,
          ementa
        };
        config.votingRules.push(newRule);
        const desc = orgao ? orgao : (tipoVoto !== 'QUALQUER' ? `Voto: ${tipoVoto}` : (assunto ? `Assunto: ${assunto}` : `Ementa: ${ementa}`));
        addLog(`✓ Critério de votação adicionado: ${desc}`, 'success');
      }

      saveConfig();
      renderRulesList();
      closeDrawer();
    });

    $('pje-btn-expand-height')?.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleMaximizePanel();
    });

    $('pje-drag-handle')?.addEventListener('dblclick', (e) => {
      if (e.target.closest('button')) return;
      toggleMaximizePanel();
    });

    $('pje-btn-go-to-criterios')?.addEventListener('click', () => {
      const tabBtn = document.querySelector('.pje-tab-btn[data-tab="criterios"]');
      if (tabBtn) tabBtn.click();
    });

    $('pje-summary-rules-card')?.addEventListener('click', () => {
      const tabBtn = document.querySelector('.pje-tab-btn[data-tab="criterios"]');
      if (tabBtn) tabBtn.click();
    });

    const tabs = document.querySelectorAll('.pje-tab-btn');
    tabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        tabs.forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        const target = tab.getAttribute('data-tab');
        if ($('tab-voto')) $('tab-voto').style.display = target === 'voto' ? 'flex' : 'none';
        if ($('tab-criterios')) $('tab-criterios').style.display = target === 'criterios' ? 'flex' : 'none';
        if ($('tab-votos')) $('tab-votos').style.display = target === 'votos' ? 'flex' : 'none';
        if ($('tab-logs')) $('tab-logs').style.display = target === 'logs' ? 'flex' : 'none';
      });
    });
  }

  function updateUiVotedTab() {
    const badge = document.getElementById('cnt-tab-votos');
    if (badge) badge.textContent = state.votedRecords.length;

    const container = document.getElementById('pje-voted-container');
    if (!container) return;

    const filterVal = document.getElementById('pje-filter-votos-view')?.value || 'ALL';
    let list = state.votedRecords;
    if (filterVal !== 'ALL') {
      const normFilter = normalizeText(filterVal);
      list = list.filter((r) => {
        const nr = normalizeText(r.relatorName);
        return nr === normFilter || nr.includes(normFilter) || normFilter.includes(nr);
      });
    }

    if (list.length === 0) {
      container.innerHTML = `
        <div style="color:#94a3b8; font-size:11px; text-align:center; padding:16px 8px;">
          ${state.votedRecords.length === 0 ? 'Nenhum processo votado registrado nesta sessão.' : 'Nenhum processo para este filtro.'}
        </div>`;
      return;
    }

    container.innerHTML = '';
    list.slice(0, 50).forEach((rec) => {
      const item = document.createElement('div');
      item.className = 'pje-voted-item';

      const topRow = document.createElement('div');
      topRow.className = 'pje-voted-row-top';
      const cnj = document.createElement('span');
      cnj.className = 'pje-voted-cnj';
      cnj.textContent = rec.processNum;
      const time = document.createElement('span');
      time.className = 'pje-voted-time';
      time.textContent = `${rec.data} ${rec.hora}`;
      topRow.appendChild(cnj);
      topRow.appendChild(time);

      const bottomRow = document.createElement('div');
      bottomRow.className = 'pje-voted-row-bottom';
      const rel = document.createElement('span');
      rel.className = 'pje-voted-relator';
      rel.title = rec.relatorName;
      rel.textContent = rec.relatorName + (rec.orgaoName ? ` (${rec.orgaoName})` : '');
      const tag = document.createElement('span');
      tag.className = 'pje-voted-tag';
      tag.textContent = rec.voto || 'Acompanha o relator';
      tag.title = rec.criterio ? `Critério: ${rec.criterio}` : '';
      bottomRow.appendChild(rel);
      bottomRow.appendChild(tag);

      item.appendChild(topRow);
      item.appendChild(bottomRow);
      container.appendChild(item);
    });
  }

  function formatJudgeName(name) {
    if (!name) return '';
    const clean = stripTitulo(name);
    const formatted = clean.toLowerCase().split(' ')
      .map((w) => ['de', 'da', 'do', 'dos', 'das', 'e'].includes(w) ? w : (w.charAt(0).toUpperCase() + w.slice(1)))
      .join(' ');
    return `Des. ${formatted}`;
  }

  function updateRelatoresExportDropdown() {
    const sel = document.getElementById('pje-filter-votos-view');
    if (!sel) return;

    // Deduplica usando stripTitulo para que variações (com e sem Des.) se unifiquem
    const map = new Map();

    state.votedRecords.forEach((r) => {
      const raw = r.relatorName;
      if (!raw || raw === 'Não identificado') return;
      const key = stripTitulo(raw);
      if (!key) return;
      if (!map.has(key)) {
        map.set(key, { name: formatJudgeName(raw), count: 0 });
      }
      map.get(key).count++;
    });

    // Se ainda não houve votos, usa os relatores configurados (sem duplicatas)
    if (map.size === 0) {
      config.trustedRelatores.forEach((n) => {
        const key = stripTitulo(n);
        if (!key || map.has(key)) return;
        map.set(key, { name: formatJudgeName(n), count: 0 });
      });
    }

    const curVal = sel.value;
    sel.innerHTML = '<option value="ALL">Todos os Desembargadores (Agrupado)</option>';

    const sorted = Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
    sorted.forEach((item) => {
      const opt = document.createElement('option');
      opt.value = item.name;
      opt.textContent = item.count > 0 ? `${item.name} (${item.count})` : item.name;
      sel.appendChild(opt);
    });

    if (curVal && Array.from(sel.options).some((o) => o.value === curVal)) {
      sel.value = curVal;
    }
  }

  function escapeXml(unsafe) {
    if (unsafe == null) return '';
    return String(unsafe)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function exportExcelReport(relatorFiltro) {
    const selected = relatorFiltro || document.getElementById('pje-filter-votos-view')?.value || 'ALL';
    const records = getVotedRecordsForExport(selected);

    if (!records || records.length === 0) {
      alert('Nenhum processo votado registrado para exportar no filtro selecionado.');
      return;
    }

    const dataHoraGeracao = new Date().toLocaleString('pt-BR');
    const tituloRelatorio = selected === 'ALL'
      ? 'Relatório de Processos Votados por Desembargador'
      : `Relatório de Processos Votados - Desembargador(a): ${selected}`;

    // Agrupar processos por Desembargador
    const grupos = new Map();
    records.forEach((r) => {
      const rel = r.relatorName || 'Não Informado';
      if (!grupos.has(rel)) grupos.set(rel, []);
      grupos.get(rel).push(r);
    });

    const relatoresOrdenados = Array.from(grupos.keys()).sort();

    // Resumo Estatístico por Desembargador
    let resumoHtml = '';
    if (selected === 'ALL' || relatoresOrdenados.length > 1) {
      resumoHtml = `
        <table style="border-collapse:collapse; width:100%; margin-bottom:25px; font-family:Calibri,Arial,sans-serif;">
          <thead>
            <tr>
              <th colspan="4" style="background-color:#1e293b; color:#f8fafc; font-size:12pt; text-align:left; padding:8px; border:1px solid #334155;">
                📊 RESUMO CONSOLIDADO POR DESEMBARGADOR(A)
              </th>
            </tr>
            <tr style="background-color:#0284c7; color:#ffffff; font-weight:bold;">
              <th style="border:1px solid #0369a1; padding:6px 10px; text-align:left;">Desembargador(a) Relator(a)</th>
              <th style="border:1px solid #0369a1; padding:6px 10px; text-align:center; width:140px;">Processos Votados</th>
              <th style="border:1px solid #0369a1; padding:6px 10px; text-align:center; width:120px;">% do Total</th>
              <th style="border:1px solid #0369a1; padding:6px 10px; text-align:left;">Órgão Julgador</th>
            </tr>
          </thead>
          <tbody>
      `;

      const totalVotos = records.length;
      relatoresOrdenados.forEach((nomeRel, idx) => {
        const procs = grupos.get(nomeRel);
        const orgaos = Array.from(new Set(procs.map((p) => p.orgaoName).filter(Boolean))).join(', ') || '-';
        const perc = ((procs.length / totalVotos) * 100).toFixed(1) + '%';
        const bg = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
        resumoHtml += `
          <tr style="background-color:${bg};">
            <td style="border:1px solid #cbd5e1; padding:6px 10px; font-weight:bold; color:#0f172a;">${escapeXml(nomeRel)}</td>
            <td style="border:1px solid #cbd5e1; padding:6px 10px; text-align:center; font-weight:bold; color:#0284c7;">${procs.length}</td>
            <td style="border:1px solid #cbd5e1; padding:6px 10px; text-align:center;">${perc}</td>
            <td style="border:1px solid #cbd5e1; padding:6px 10px; color:#475569;">${escapeXml(orgaos)}</td>
          </tr>
        `;
      });

      resumoHtml += `
          <tr style="background-color:#f1f5f9; font-weight:bold; font-size:11.5pt;">
            <td style="border:1px solid #94a3b8; padding:8px 10px; text-align:left;">TOTAL GERAL</td>
            <td style="border:1px solid #94a3b8; padding:8px 10px; text-align:center; color:#0369a1;">${totalVotos}</td>
            <td style="border:1px solid #94a3b8; padding:8px 10px; text-align:center;">100%</td>
            <td style="border:1px solid #94a3b8; padding:8px 10px;">-</td>
          </tr>
        </tbody>
      </table>
      `;
    }

    // Tabela Detalhada com Processo, Desembargador(a), Data que votou e Voto
    let detalhesHtml = `
      <table style="border-collapse:collapse; width:100%; font-family:Calibri,Arial,sans-serif;">
        <thead>
          <tr>
            <th colspan="8" style="background-color:#1e293b; color:#f8fafc; font-size:12pt; text-align:left; padding:8px; border:1px solid #334155;">
              📑 DETALHAMENTO DOS PROCESSOS VOTADOS
            </th>
          </tr>
          <tr style="background-color:#0284c7; color:#ffffff; font-weight:bold;">
            <th style="border:1px solid #0369a1; padding:6px 8px; width:45px; text-align:center;">#</th>
            <th style="border:1px solid #0369a1; padding:6px 10px; width:230px; text-align:center;">Processo (CNJ)</th>
            <th style="border:1px solid #0369a1; padding:6px 10px; text-align:left;">Nome do Desembargador(a)</th>
            <th style="border:1px solid #0369a1; padding:6px 10px; text-align:left;">Órgão Julgador</th>
            <th style="border:1px solid #0369a1; padding:6px 10px; width:110px; text-align:center;">Data que Votou</th>
            <th style="border:1px solid #0369a1; padding:6px 10px; width:90px; text-align:center;">Hora</th>
            <th style="border:1px solid #0369a1; padding:6px 10px; width:180px; text-align:center;">Voto Proferido</th>
            <th style="border:1px solid #0369a1; padding:6px 10px; width:360px; text-align:left;">Critério Utilizado para Votar</th>
          </tr>
        </thead>
        <tbody>
    `;

    let globalIndex = 1;
    relatoresOrdenados.forEach((nomeRel) => {
      const procs = grupos.get(nomeRel);

      detalhesHtml += `
        <tr style="background-color:#e0f2fe;">
          <td colspan="8" style="border:1px solid #bae6fd; padding:8px 10px; font-weight:bold; color:#0369a1; font-size:11.5pt;">
            ⚖️ Desembargador(a): ${escapeXml(nomeRel)} <span style="font-weight:normal; font-size:10pt; color:#0c4a6e;">(${procs.length} ${procs.length === 1 ? 'processo' : 'processos'})</span>
          </td>
        </tr>
      `;

      procs.forEach((p, idx) => {
        const bg = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
        detalhesHtml += `
          <tr style="background-color:${bg};">
            <td style="border:1px solid #cbd5e1; padding:6px 8px; text-align:center; color:#64748b;">${globalIndex++}</td>
            <td style="border:1px solid #cbd5e1; padding:6px 10px; text-align:center; font-family:Consolas,monospace; font-weight:bold; color:#0f172a; mso-number-format:'\\@';">${escapeXml(p.processNum)}</td>
            <td style="border:1px solid #cbd5e1; padding:6px 10px; color:#1e293b;">${escapeXml(p.relatorName)}</td>
            <td style="border:1px solid #cbd5e1; padding:6px 10px; color:#475569;">${escapeXml(p.orgaoName || '-')}</td>
            <td style="border:1px solid #cbd5e1; padding:6px 10px; text-align:center; mso-number-format:'dd\\/mm\\/yyyy';">${escapeXml(p.data)}</td>
            <td style="border:1px solid #cbd5e1; padding:6px 10px; text-align:center; mso-number-format:'hh\\:mm\\:ss';">${escapeXml(p.hora)}</td>
            <td style="border:1px solid #cbd5e1; padding:6px 10px; text-align:center; background-color:#dcfce7; color:#166534; font-weight:bold;">${escapeXml(p.voto)}</td>
            <td style="border:1px solid #cbd5e1; padding:6px 10px; color:#334155; text-align:left; mso-number-format:'\\@';">${escapeXml(p.criterio || 'Não registrado (voto anterior à v1.5.0)')}</td>
          </tr>
        `;
      });
    });

    detalhesHtml += `
        </tbody>
      </table>
    `;

    const excelDoc = `
      <html xmlns:o="urn:schemas-microsoft-com:office:office"
            xmlns:x="urn:schemas-microsoft-com:office:excel"
            xmlns="http://www.w3.org/TR/REC-html40">
      <head>
        <meta http-equiv="Content-Type" content="text/html; charset=utf-8">
        <!--[if gte mso 9]>
        <xml>
          <x:ExcelWorkbook>
            <x:ExcelWorksheets>
              <x:ExcelWorksheet>
                <x:Name>Processos Votados</x:Name>
                <x:WorksheetOptions>
                  <x:DisplayGridlines/>
                  <x:Selected/>
                </x:WorksheetOptions>
              </x:ExcelWorksheet>
            </x:ExcelWorksheets>
          </x:ExcelWorkbook>
        </xml>
        <![endif]-->
        <style>
          body { font-family: Calibri, Arial, sans-serif; font-size: 11pt; color: #0f172a; margin: 15px; }
          .header-box { margin-bottom: 20px; }
          .court-title { font-size: 14pt; font-weight: bold; color: #0f172a; }
          .report-title { font-size: 16pt; font-weight: bold; color: #0284c7; margin-top: 4px; }
          .meta-info { font-size: 10pt; color: #64748b; margin-top: 6px; }
        </style>
      </head>
      <body>
        <div class="header-box">
          <div class="court-title">PODER JUDICIÁRIO - TRIBUNAL DE JUSTIÇA DO ESTADO DA BAHIA</div>
          <div class="report-title">${escapeXml(tituloRelatorio)}</div>
          <div class="meta-info">
            <b>Gabinete:</b> Des. Raimundo Nonato Silva Santos &nbsp;|&nbsp;
            <b>Gerado em:</b> ${escapeXml(dataHoraGeracao)} &nbsp;|&nbsp;
            <b>Total de Processos:</b> ${records.length} &nbsp;|&nbsp;
            <b>Filtro:</b> ${escapeXml(selected === 'ALL' ? 'Todos os Desembargadores' : selected)}
          </div>
        </div>
        ${resumoHtml}
        ${detalhesHtml}
      </body>
      </html>
    `;

    const blob = new Blob([excelDoc], { type: 'application/vnd.ms-excel;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const sanitizedFilter = (selected === 'ALL' ? 'todos_desembargadores' : normalizeText(selected).replace(/\s+/g, '_')).slice(0, 30);
    const timeStamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    link.download = `relatorio_votos_desembargador_${sanitizedFilter}_${timeStamp}.xls`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    addLog(`✓ Relatório Excel exportado: ${records.length} processos (${selected === 'ALL' ? 'Todos os Desembargadores' : selected})`, 'success');
  }

  function exportCsvReport() {
    const selected = document.getElementById('pje-filter-votos-view')?.value || 'ALL';
    const records = getVotedRecordsForExport(selected);

    const cell = (v) => {
      let s = String(v == null ? '' : v);
      if (/^[=+\-@]/.test(s)) s = "'" + s;
      return `"${s.replace(/"/g, '""')}"`;
    };

    let csv = '';
    let filename = '';

    if (records.length > 0) {
      const headers = ['#', 'Processo CNJ', 'Nome do Desembargador(a)', 'Órgão Julgador', 'Data do Voto', 'Hora do Voto', 'Voto Proferido', 'Critério Utilizado', 'Status'];
      const rows = records.map((r, i) => [
        i + 1,
        r.processNum || '-',
        r.relatorName || '-',
        r.orgaoName || '-',
        r.data || '-',
        r.hora || '-',
        r.voto || 'Acompanha o relator',
        r.criterio || 'Não registrado (voto anterior à v1.5.0)',
        'Registrado no PJe'
      ].map(cell));
      csv = '\uFEFF' + [headers.join(';'), ...rows.map((r) => r.join(';'))].join('\r\n');
      const sanitized = (selected === 'ALL' ? 'todos_desembargadores' : normalizeText(selected).replace(/\s+/g, '_')).slice(0, 30);
      filename = `relatorio_votos_${sanitized}_${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.csv`;
    } else {
      if (state.logs.length === 0) { alert('Nenhum dado ou log registrado para exportar.'); return; }
      const headers = ['Hora', 'Tipo', 'Processo CNJ', 'Relator', 'Mensagem'];
      const rows = state.logs.map((l) => [l.timestamp, l.type, l.processNum || '-', l.relator || '-', l.message || ''].map(cell));
      csv = '\uFEFF' + [headers.join(';'), ...rows.map((r) => r.join(';'))].join('\r\n');
      filename = `relatorio_logs_pje_${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.csv`;
    }

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    addLog(`✓ Relatório CSV exportado: ${filename}`, 'success');
  }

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
          <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-weight:700;">Ementa: ${escapeXml(item.processNum)}</span>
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

  function inspectAndScrollToProcess(pid) {
    if (!pid) return;
    const tr = findRowByPid(pid);
    if (!tr) {
      addLog(`Processo id ${pid} não encontrado na tabela visível.`, 'warning');
      return;
    }
    document.querySelectorAll('.pje-row-inspected-spotlight').forEach((el) => el.classList.remove('pje-row-inspected-spotlight'));
    tr.scrollIntoView({ behavior: 'smooth', block: 'center' });
    tr.classList.add('pje-row-inspected-spotlight');
    setTimeout(() => { tr.classList.remove('pje-row-inspected-spotlight'); }, 4500);
    ensureRowExpanded(tr);
    addLog(`Inspecionando na tabela do PJe: ${cnjOf(tr) || pid}`, 'info');
  }

  function broadcastConfirmPlan(plan) {
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      try {
        chrome.runtime.sendMessage({ action: 'PJE_CONFIRM_PLAN', plan }).catch(() => { });
      } catch (e) { }
    }
  }

  function broadcastConfirmHide() {
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      try {
        chrome.runtime.sendMessage({ action: 'PJE_CONFIRM_HIDE' }).catch(() => { });
      } catch (e) { }
    }
  }

  function hideConfirmUi() {
    const b = document.getElementById('pje-confirm');
    if (b) { b.style.display = 'none'; b.innerHTML = ''; }
    destroyStickyNotePopover();
    broadcastConfirmHide();
  }

  function showConfirmUi(plan) {
    const box = document.getElementById('pje-confirm');
    if (!box) return;
    restorePanel();
    const tabVotoBtn = document.querySelector('.pje-tab-btn[data-tab="voto"]');
    if (tabVotoBtn) tabVotoBtn.click();
    box.innerHTML = '';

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
      <div class="pje-confirm-header-title">${escapeXml(titleText)}</div>
      <div class="pje-confirm-header-desc">${escapeXml(descText)}</div>
    `;
    box.appendChild(header);

    // Toolbar de seleção
    const toolbar = document.createElement('div');
    toolbar.className = 'pje-confirm-toolbar';
    toolbar.innerHTML = `
      <label class="pje-confirm-select-all-label">
        <input type="checkbox" id="pje-confirm-chk-all" checked>
        <span>Selecionar todos (<b id="pje-confirm-selected-count">${selectedPids.size}</b>/${itens.length})</span>
      </label>
      <span class="pje-confirm-hint">💡 Hover = Nota Adesiva | Clique = Rola no PJe</span>
    `;
    box.appendChild(toolbar);

    // Lista de itens
    const list = document.createElement('div');
    list.className = 'pje-confirm-items-list';

    itens.forEach((item) => {
      const row = document.createElement('div');
      row.className = 'pje-confirm-item';
      row.dataset.pid = item.pid;

      row.innerHTML = `
        <div class="pje-confirm-item-main">
          <input type="checkbox" class="pje-confirm-item-chk" data-pid="${escapeXml(item.pid)}" checked>
          <div class="pje-confirm-item-info">
            <a href="javascript:void(0)" class="pje-confirm-cnj-link" data-pid="${escapeXml(item.pid)}" title="Clique para rolar e focar neste processo no PJe">
              ${escapeXml(item.processNum)} ↗
            </a>
            <div class="pje-confirm-meta-row">
              <span class="pje-confirm-relator" title="${escapeXml(item.relatorName)}">👤 ${escapeXml(item.relatorName)}</span>
              ${item.tipoVotoRelator ? `<span class="pje-confirm-tipo-voto">⚖️ ${escapeXml(item.tipoVotoRelator)}</span>` : ''}
              <span class="pje-confirm-crit-tag" title="${escapeXml(item.criterioDesc)}">🎯 ${escapeXml(item.criterioShort || 'Critério')}</span>
            </div>
          </div>
        </div>
        <button type="button" class="pje-btn-inspect-sticky" data-pid="${escapeXml(item.pid)}" title="Ver Nota Adesiva com dados e ementa">
          📝 Nota
        </button>
      `;

      // Checkbox change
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

      // Hover para exibir a Nota Adesiva Flutuante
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

      // Clique no CNJ para rolar até o processo no PJe
      row.querySelector('.pje-confirm-cnj-link')?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        inspectAndScrollToProcess(item.pid);
      });

      list.appendChild(row);
    });

    box.appendChild(list);

    // Botões de confirmação
    const actionsRow = document.createElement('div');
    actionsRow.className = 'pje-confirm-actions-row';

    const okBtn = document.createElement('button');
    okBtn.className = 'pje-btn pje-btn-primary';
    okBtn.style.flex = '1';
    okBtn.id = 'pje-btn-confirm-ok';

    const cancelBtn = document.createElement('button');
    cancelBtn.className = 'pje-btn pje-btn-stop';
    cancelBtn.style.flex = '1';
    cancelBtn.id = 'pje-btn-confirm-cancel';
    cancelBtn.textContent = '✖ Cancelar';

    function updateButtonState() {
      const count = selectedPids.size;
      const total = itens.length;
      okBtn.textContent = isRemover
        ? `✔ Confirmar remoção (${count})`
        : `✔ Confirmar ${count} de ${total} voto(s)`;
      okBtn.disabled = (count === 0);

      const countEl = document.getElementById('pje-confirm-selected-count');
      if (countEl) countEl.textContent = count;
      const allChk = document.getElementById('pje-confirm-chk-all');
      if (allChk) allChk.checked = (count === total && total > 0);
    }

    // Checkbox selecionar todos
    toolbar.querySelector('#pje-confirm-chk-all')?.addEventListener('change', (e) => {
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
      hideConfirmUi();
      sendCmd('CONFIRM', Array.from(selectedPids));
    });

    cancelBtn.addEventListener('click', () => {
      hideConfirmUi();
      sendCmd('CANCEL');
    });

    actionsRow.appendChild(okBtn);
    actionsRow.appendChild(cancelBtn);
    box.appendChild(actionsRow);

    updateButtonState();
    box.style.display = 'flex';
    try { box.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) { }

    broadcastConfirmPlan(plan);
  }

  function updateUiStatus(status) {
    const dot = document.getElementById('pje-status-dot');
    const text = document.getElementById('pje-status-text');
    if (!dot || !text) return;
    const miniDot = document.getElementById('pje-mini-dot');
    const miniText = document.getElementById('pje-mini-text');
    const btnStart = document.getElementById('pje-btn-start-session');
    const btnPause = document.getElementById('pje-btn-pause');
    const btnStop = document.getElementById('pje-btn-stop');
    const btnRemove = document.getElementById('pje-btn-remove-votes');
    if (btnRemove) btnRemove.disabled = (status === 'running' || status === 'paused');

    dot.className = `pje-status-dot ${status}`;
    state.status = status;
    if (status === 'idle' || status === 'stopped') hideConfirmUi();
    if (miniDot) miniDot.className = `pje-status-dot ${status}`;

    if (status === 'running') {
      text.textContent = 'Executando votação...';
      if (miniText) miniText.textContent = '⚖️ Votando...';
      if (btnStart) btnStart.disabled = true;
      if (btnPause) { btnPause.disabled = false; btnPause.textContent = '⏸ Pausar'; }
      if (btnStop) btnStop.disabled = false;
    } else if (status === 'paused') {
      text.textContent = 'Automação Pausada';
      if (miniText) miniText.textContent = '⏸ Pausado';
      if (btnPause) btnPause.textContent = '▶ Retomar';
    } else {
      text.textContent = status === 'stopped' ? 'Parado' : 'Pronto para iniciar';
      if (miniText) miniText.textContent = '⚖️ Assistente: Pronto';
      if (btnStart) btnStart.disabled = false;
      if (btnPause) { btnPause.disabled = true; btnPause.textContent = '⏸ Pausar'; }
      if (btnStop) btnStop.disabled = true;
    }
    broadcastStateToExternalWindows();
  }

  function updateUiCounters() {
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    set('cnt-voted', state.counters.voted);
    set('cnt-crit', state.counters.skippedCriteria);
    set('cnt-rel', state.counters.skippedRelator);
    set('cnt-already', state.counters.alreadyVoted);
    broadcastStateToExternalWindows();
  }

  function updateUiLogs() {
    const container = document.getElementById('pje-logs-container');
    if (container) {
      container.textContent = '';
      state.logs.slice(0, 50).forEach((log) => {
        const row = document.createElement('div');
        row.className = `pje-log-item ${String(log.type).replace(/[^a-z]/g, '')}`;
        const time = document.createElement('span');
        time.className = 'pje-log-time';
        time.textContent = `[${log.timestamp}]`;
        const msg = document.createElement('span');
        msg.textContent = ' ' + log.message;
        row.appendChild(time);
        row.appendChild(msg);
        container.appendChild(row);
      });
    }

    const miniFeed = document.getElementById('pje-mini-logs-feed');
    if (miniFeed) {
      miniFeed.textContent = '';
      const recent = state.logs.slice(0, 4); // mais recentes primeiro
      if (recent.length === 0) {
        miniFeed.innerHTML = '<div class="pje-log-item info">Pronto para iniciar. Clique em "▶ VOTAR NESTA SESSÃO".</div>';
      } else {
        recent.forEach((log) => {
          const row = document.createElement('div');
          row.className = `pje-log-item ${String(log.type).replace(/[^a-z]/g, '')}`;
          const time = document.createElement('span');
          time.className = 'pje-log-time';
          time.textContent = `[${log.timestamp}]`;
          const msg = document.createElement('span');
          msg.textContent = ' ' + log.message;
          row.appendChild(time);
          row.appendChild(msg);
          miniFeed.appendChild(row);
        });
      }
    }
  }

  function renderRulesList() {
    const container = document.getElementById('pje-rules-container');
    const badgeTab = document.getElementById('cnt-tab-rules');
    const rules = Array.isArray(config.votingRules) ? config.votingRules : [];
    const activeCount = rules.filter((r) => r.enabled !== false).length;

    if (badgeTab) {
      badgeTab.textContent = activeCount;
    }

    const summaryTitle = document.getElementById('pje-summary-rules-title');
    const summaryDesc = document.getElementById('pje-summary-rules-desc');
    if (summaryTitle && summaryDesc) {
      if (activeCount === 0) {
        summaryTitle.textContent = 'Nenhum critério ativo';
        summaryDesc.textContent = 'Clique para configurar critérios de votação';
      } else {
        summaryTitle.textContent = `${activeCount} Critério(s) de Votação Ativo(s)`;
        summaryDesc.textContent = 'O assistente votará quando atender a qualquer uma das regras';
      }
    }

    if (!container) return;
    container.textContent = '';

    if (rules.length === 0) {
      container.innerHTML = `
        <div class="pje-rules-empty-card">
          <div class="pje-rules-empty-icon">📋</div>
          <div style="font-weight:700; font-size:14px; color:#f8fafc; margin-bottom:4px;">Nenhum critério configurado</div>
          <div>Clique no botão acima <b>"➕ Adicionar Novo Critério"</b> para definir quando o assistente deve votar.</div>
        </div>`;
      return;
    }

    rules.forEach((rule, idx) => {
      const card = document.createElement('div');
      card.className = `pje-rule-item-card ${rule.enabled !== false ? 'active' : 'disabled'}`;

      // Linha 1: Órgão Julgador + Ações (Ativar/Pausar e Excluir)
      const topRow = document.createElement('div');
      topRow.className = 'pje-rule-item-top';

      const orgaoDiv = document.createElement('div');
      orgaoDiv.className = 'pje-rule-item-orgao';
      const orgaoText = (rule.orgao && rule.orgao.toUpperCase() !== 'QUALQUER') ? rule.orgao : 'Qualquer Órgão Julgador';
      orgaoDiv.innerHTML = `<span style="font-size:16px;">🏛️</span> <span>${escapeXml(orgaoText)}</span>`;
      topRow.appendChild(orgaoDiv);

      // Ações no Topo (Toggle ATIVO/PAUSADO e Excluir)
      const actions = document.createElement('div');
      actions.className = 'pje-rule-actions';

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = `pje-rule-toggle-btn ${rule.enabled !== false ? 'on' : 'off'}`;
      toggleBtn.title = rule.enabled !== false ? 'Critério ativo (clique para pausar)' : 'Critério pausado (clique para ativar)';
      toggleBtn.innerHTML = rule.enabled !== false ? '<span>🟢</span> <span>ATIVO</span>' : '<span>⏸</span> <span>PAUSADO</span>';
      toggleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        rule.enabled = rule.enabled === false ? true : false;
        saveConfig();
        renderRulesList();
        addLog(`Critério ${rule.enabled ? 'ATIVADO' : 'PAUSADO'}: ${rule.orgao || 'Qualquer'}`, 'info');
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'pje-btn-remove';
      delBtn.title = 'Excluir este critério';
      delBtn.innerHTML = `
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none; display:block;">
          <polyline points="3 6 5 6 21 6"></polyline>
          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
          <line x1="10" y1="11" x2="10" y2="17"></line>
          <line x1="14" y1="11" x2="14" y2="17"></line>
        </svg>
      `;
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (confirm(`Deseja realmente excluir este critério de votação?\n\n${rule.orgao || 'Qualquer Órgão'} [${rule.tipoVoto || 'Qualquer'}]`)) {
          config.votingRules.splice(idx, 1);
          saveConfig();
          renderRulesList();
          addLog('Critério de votação excluído.', 'warning');
        }
      });

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'pje-btn-edit';
      editBtn.title = 'Editar este critério de votação';
      editBtn.innerHTML = `
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none; display:block;">
          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
          <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
        </svg>
      `;
      editBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (typeof openDrawerForEdit === 'function') {
          openDrawerForEdit(rule);
        }
      });

      actions.appendChild(toggleBtn);
      actions.appendChild(editBtn);
      actions.appendChild(delBtn);
      topRow.appendChild(actions);
      card.appendChild(topRow);

      // Linha 2: Badges informativos (Tipo de Voto, Assunto e Ementa)
      const tagsWrap = document.createElement('div');
      tagsWrap.className = 'pje-rule-tags-wrap';

      // Badge Voto
      const tagVoto = document.createElement('span');
      if (rule.tipoVoto && rule.tipoVoto !== 'QUALQUER') {
        tagVoto.className = 'pje-rule-tag tipovoto';
        tagVoto.innerHTML = `📜 <b>Voto:</b> ${escapeXml(rule.tipoVoto)}`;
      } else {
        tagVoto.className = 'pje-rule-tag tipovoto-any';
        tagVoto.innerHTML = `📜 <b>Voto:</b> Qualquer tipo`;
      }
      tagsWrap.appendChild(tagVoto);

      // Badge Assunto (se preenchido)
      if (rule.assunto) {
        const tagAssunto = document.createElement('span');
        tagAssunto.className = 'pje-rule-tag assunto';
        tagAssunto.innerHTML = `🏷️ <b>Assunto:</b> ${escapeXml(rule.assunto)}`;
        tagsWrap.appendChild(tagAssunto);
      }

      // Badge Ementa (se preenchido)
      if (rule.ementa) {
        const tagEmenta = document.createElement('span');
        tagEmenta.className = 'pje-rule-tag ementa';
        tagEmenta.innerHTML = `📑 <b>Ementa:</b> ${escapeXml(rule.ementa)}`;
        tagsWrap.appendChild(tagEmenta);
      }

      card.appendChild(tagsWrap);
      container.appendChild(card);
    });
  }

  function renderRelatoresList() {
    renderRulesList();
  }

  function saveConfig() {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({
        votingRules: config.votingRules,
        trustedRelatores: config.trustedRelatores
      });
    }
  }

  async function init() {
    await loadConfig();
    if (IS_TOP) {
      const render = () => {
        buildFloatingWidget();
        renderRulesList();
        updateUiVotedTab();
        updateRelatoresExportDropdown();
      };
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render);
      else render();
    }
    if (IS_WORKER && !IS_TOP) {
      toTop({ kind: 'SESSION_OPENED' });
      setTimeout(() => toTop({ kind: 'SESSION_OPENED' }), 600);
    }
  }

  init();
})();