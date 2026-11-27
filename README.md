# ⚖️ Assistente de Sessão Virtual - Plenário Virtual (TJBA)
**Perfil:** Gabinete do Desembargador Raimundo Nonato  
**Objetivo:** Automatizar com segurança o acompanhamento de voto do relator no Plenário Virtual do PJe 2º Grau do TJBA.

---

## 🌟 Solução Principal (Recomendada): Extensão Chrome Manifest V3

A extensão do Chrome roda **direto dentro do navegador onde você já está autenticado no PJe**, eliminando riscos de deslogar por SSO, problemas de captura de tela ou conflitos de mouse.

### Vantagens da Extensão:
- **`all_frames: true`:** Acessa e manipula diretamente os elementos de qualquer iframe do PJe.
- **Não rouba o cursor do mouse:** Você pode continuar usando seu computador normalmente.
- **Painel Flutuante Integrado:** Aparece dentro do próprio PJe com botões *Iniciar*, *Pausar*, *Parar*, contadores em tempo real e realces coloridos nas linhas da tabela.
- **Auditoria Instantânea:** Botão para exportar relatório CSV completo da sessão com um clique.

### Como Ativar:
1. No Google Chrome, acesse `chrome://extensions`.
2. Ative o **Modo do desenvolvedor** (canto superior direito).
3. Clique em **Carregar sem compactação** e selecione a pasta [`extensao_chrome`](file:///c:/Users/Anderson/robo_voto_deso_raimundo/extensao_chrome).
4. Para testar localmente antes de usar no PJe, execute [`testar_simulacao.bat`](file:///c:/Users/Anderson/robo_voto_deso_raimundo/testar_simulacao.bat).
5. Abra o PJe (`https://pje2g-simulacao-210.tjba.jus.br/` ou produção) e use o painel flutuante!

Consulte o guia completo em: [`extensao_chrome/README.md`](file:///c:/Users/Anderson/robo_voto_deso_raimundo/extensao_chrome/README.md).

---

## 🖥️ Solução Alternativa: Robô Desktop Python (OCR/Visão Computacional)

Caso prefira executar via aplicação desktop autônoma:
- Execute [`iniciar_robo.bat`](file:///c:/Users/Anderson/robo_voto_deso_raimundo/iniciar_robo.bat).
- Para testar a captura e OCR da tela: `python test_detection.py`.

---

## 🛡️ Regras de Negócio e Segurança

1. **Relatores de Confiança:**
   - Des. Joséfison Silva Oliveira (José Fison)
   - Des. Paulo Alberto Nunes Chenaud
2. **Pula Automaticamente se:**
   - Houver *divergência*, *pedido de vista*, *destaque* ou *retirada de pauta*.
   - O voto já tiver sido proferido (*"Proferi voto?" = Sim*).
   - O relator for desconhecido / fora da lista.
3. **Parada Imediata em:**
   - Erro HTTP 503 / indisponibilidade.
   - Solicitação de PIN/senha de certificado digital ou token.
   - Pressionamento das teclas `Esc` ou `F12`.
