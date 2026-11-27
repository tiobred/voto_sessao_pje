# ⚖️ Extensão Chrome: Assistente de Sessão Virtual (Plenário Virtual)
**Perfil:** Desembargador Raimundo Nonato (TJBA)  
**Objetivo:** Assistente seguro para acompanhamento e automação de voto do relator no Plenário Virtual do PJe 2º Grau.

---

## 🚀 Por que a Extensão é Superior à Automação por Mouse/OCR?

| Característica | Robô Desktop (OCR/Mouse) | Extensão Chrome (Manifest V3) |
| :--- | :--- | :--- |
| **Acesso a Iframes** | Bloqueado / precisa de print | **Nativo com `all_frames: true`** |
| **Sessão / Login** | Risco de deslogar por SSO | **Mantém o login ativo 100%** |
| **Controle do Mouse** | Toma o controle da tela | **Roda em segundo plano sem travar o PC** |
| **Precisão** | Sujeito a falha de OCR / DPI | **100% exato (inspeção direta do DOM)** |
| **Velocidade** | Lento (~6s por processo) | **Rápido e seguro (~1.5s por voto)** |
| **Feedback Visual** | Nenhum na página web | **Realce colorido e badges nas linhas** |

---

## 📦 Como Instalar no Google Chrome (1 Minuto)

1. Abra o **Google Chrome** (onde você já está logado no PJe).
2. Na barra de endereços, digite:
   ```text
   chrome://extensions
   ```
   e pressione `Enter`.
3. No canto superior direito, ative a chave **"Modo do desenvolvedor"** *(Developer mode)*.
4. No canto superior esquerdo, clique no botão **"Carregar sem compactação"** *(Load unpacked)*.
5. Selecione a pasta:
   ```text
   c:\Users\Anderson\robo_voto_deso_raimundo\extensao_chrome
   ```
6. Pronto! A extensão **"Assistente de Sessão Virtual"** aparecerá instalada e ativa.

---

## 🧪 Como Testar Imediatamente (Ambiente Local Seguro)

Criamos uma página idêntica à tela de sessão do Plenário Virtual do TJBA para você testar com total tranquilidade:

1. Dê um duplo clique no arquivo [`testar_simulacao.bat`](file:///c:/Users/Anderson/robo_voto_deso_raimundo/testar_simulacao.bat).
2. Uma aba abrirá em `http://localhost:8080/test_pje_simulacao.html`.
3. O painel flutuante escuro aparecerá no canto superior direito.
4. Clique em **"▶ Votar nesta Sessão"**:
   - O robô identificará os processos de **Des. Joséfison Silva Oliveira** e **Des. Paulo Alberto Nunes Chenaud**;
   - Votará "Acompanha o relator" automaticamente;
   - Marcará o processo com divergência como **⚠ Pulado (Divergência)**;
   - Pulará processos de relatores fora da lista de confiança;
   - Atualizará os contadores em tempo real.

---

## 🖥️ Uso com Dois Monitores (Janela Independente)

Para desobstruir 100% da tela do PJe e acompanhar a votação em uma segunda tela:
1. Pressione **`Alt + J`** (ou clique no botão **`↗️`** no cabeçalho do painel ou na pílula flutuante).
2. Uma **Janela Independente nativa do Chrome** se abrirá.
3. Você pode **arrastá-la livremente para o segundo monitor**!
4. Todos os botões, contadores, critérios e logs sincronizam instantaneamente em tempo real com a aba do PJe.

---

## 🔄 Como Atualizar a Extensão no Chrome Após as Alterações

Se a extensão já estiver carregada no seu Chrome:
1. Abra `chrome://extensions`
2. No card **"Assistente de Sessão Virtual"**, clique no ícone de **recarga circular (🔄)**.
3. Volte para a aba do PJe onde a sessão está aberta e pressione **F5** (atualizar a página).
4. O assistente iniciará como uma **pílula flutuante discreta** (`⚖️ Assistente: Pronto`), expandindo apenas quando você clicar nela ou pressionar **`Alt + V`**.


---

## 🏛️ Como Usar no PJe Real (Simulação ou Produção)

1. Com a extensão instalada e atualizada, abra a sessão do PJe:
   - **Simulação 210:** `https://pje2g-simulacao-210.tjba.jus.br/`
2. Abra a sessão de julgamento desejada (ou deixe a listagem aberta).
3. No painel flutuante no canto superior direito:
   - Clique em **"⚡ Filtrar 'Não'"** para testar isoladamente o filtro (ele altera o Select2 para "Não" e aciona o botão PESQUISAR azul).
   - Ou clique em **"▶ Votar nesta Sessão"** para rodar o ciclo completo:
     1. Aplica o filtro `Proferi voto? = Não` e clica em PESQUISAR;
     2. Aguarda a lista de processos carregar;
     3. Identifica processos de **Des. Joséfison Silva Oliveira** e **Des. Paulo Alberto Nunes Chenaud**;
     4. Clica em "Acompanha o relator" diretamente no menu do processo;
     5. Pula com segurança divergências, pedidos de vista e destaques;
     6. Faz pausas de 2s a cada lote de 2 votos;
     7. Avança as páginas automaticamente até o fim da pauta!

---

## 🛡️ Regras e Travas de Segurança Imutáveis

1. **Lista de Relatores de Confiança Estrita:**
   - Des. Joséfison Silva Oliveira
   - Des. Paulo Alberto Nunes Chenaud
   - *(Novos relatores podem ser adicionados diretamente pelo painel flutuante ou pelo ícone da extensão).*
2. **Critérios de Decisão Manual (Pula Automaticamente):**
   - Se houver qualquer indicação de **divergência**, **pedido de vista**, **destaque** ou **retirada de pauta**, o processo é preservado e NUNCA votado.
3. **Parada Imediata em Solicitação de Senha/PIN:**
   - Se surgir solicitação de PIN, token, certificado ou erro **503 / Service Unavailable**, a extensão trava e emite alerta sonoro.
4. **Opção de Voto Exata:**
   - Clica estritamente em **"Acompanha o relator"**. Jamais clica em opções com ressalva, divergência ou vista.
5. **Ritmo de Execução:**
   - 1.6s por voto com verificação de sucesso e pausa de 2s a cada 2 processos (evita sobrecarga no servidor do PJe).

---

## 📊 Relatório em Excel (.xls) por Desembargador

A extensão possui um gerador de relatórios em **formato Excel nativo**:
1. **Dados Inclusos:**
   - **Processo (CNJ):** Formatado estritamente como texto (`mso-number-format: "\@"`) para impedir que o Excel altere ou subtraia números de processo.
   - **Nome do Desembargador(a):** Identificação completa do relator.
   - **Órgão Julgador:** Turma, Câmara ou Pleno do processo.
   - **Data que Votou:** Data de registro do voto (DD/MM/AAAA).
   - **Hora do Voto:** Horário exato (HH:MM:SS).
   - **Voto Proferido:** Texto da decisão ("Acompanha o relator").
2. **Filtro e Agrupamento por Desembargador:**
   - No rodapé do painel flutuante, utilize o seletor para escolher um **Desembargador específico** ou **"Todos Relatores"**.
   - Ao exportar com **"Todos Relatores"**, a planilha cria automaticamente um **Resumo Consolidado** com contagem e percentual por Desembargador e organiza a listagem com cabeçalhos de seção para cada magistrado.
3. **Aba "Processos Votados":**
   - No painel flutuante, a aba **"Processos Votados"** exibe a lista dos processos votados em tempo real com contador dinâmico e opção de filtro rápido.
   - Os registros são persistidos no armazenamento local (`chrome.storage.local`), garantindo que não se percam ao atualizar a página.

