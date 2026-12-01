# ⚖️ Assistente de Sessão Virtual - Plenário Virtual (TJBA)
**Perfil:** Gabinete do Desembargador Raimundo Nonato  
**Objetivo:** Automatizar com segurança o acompanhamento de voto do relator no Plenário Virtual do PJe 2º Grau do TJBA.

---

## 🛡️ Solução Principal (Recomendada): Aplicativo Portátil Sem Extensão (CDP)

Ideal para ambientes corporativos onde a infraestrutura remove extensões instaladas no Chrome. O aplicativo abre o **Google Chrome real** (com fallback automático para **Microsoft Edge**) usando um perfil dedicado, **sem instalar nada em `chrome://extensions`** e mantendo 100% de compatibilidade com **certificado digital A3 / PJeOffice**.

### Vantagens:
- **Imune à remoção de extensões:** Não utiliza `chrome://extensions`, `--load-extension` nem banners de automação.
- **Fonte única de verdade:** Injeta automaticamente os mesmos scripts e estilos de [`extensao_chrome`](file:///c:/Users/Anderson/robo_voto_deso_raimundo/extensao_chrome) em todas as páginas e iframes do PJe via CDP.
- **Dois monitores:** Botão `↗️` ou `Alt + J` abre a **Janela Independente** sincronizada em tempo real via servidor local.
- **Dados persistentes:** Critérios, relatores de confiança e histórico de votos são salvos em `%LOCALAPPDATA%\AssistenteSessaoVirtual\storage.json` (preservados ao atualizar o `.exe`).

### Como Gerar e Distribuir o Pacote Portátil (Recomendado para Rede Corporativa / TJBA):
Para evitar falsos positivos de antivírus corporativo causados pelo empacotamento PyInstaller, utilize o **Pacote Portátil com Python Oficial Assinado**:
1. Execute [`build_pacote_portatil.bat`](file:///c:/Users/Anderson/robo_voto_deso_raimundo/build_pacote_portatil.bat) (ou `python build_pacote_portatil.py`).
2. Ele gera `dist_portatil\AssistenteSessaoVirtual_Portatil.zip` (~11 MB), contendo **apenas binários oficiais assinados pela Python Software Foundation** (zero `.exe`/`.pyd` não assinados) e o código-fonte do Assistente em texto aberto.
3. Na máquina do gabinete: extraia o `.zip` (pode ser até em pasta de rede ou Downloads) e dê dois cliques em `Instalar Assistente (PJe).bat` — ele copia tudo para `%LOCALAPPDATA%\AssistenteSessaoVirtual\app\` e cria o ícone na Área de Trabalho!

*(Alternativa PyInstaller `.exe` único: [`build_exe.bat`](file:///c:/Users/Anderson/robo_voto_deso_raimundo/build_exe.bat) gera `dist\AssistenteSessaoVirtual.exe`, mas pode exigir exceção de antivírus corporativo por não possuir assinatura digital.)*

### Opções de Linha de Comando (no launcher ou via `python assistente_launcher.py`):
   - Padrão (sem argumentos): abre o PJe 2º Grau Produção (`https://pje2g.tjba.jus.br/pje-2g/`).
   - `--simulacao`: abre `https://pje2g-simulacao-210.tjba.jus.br/`.
   - `--local`: abre a simulação local embutida (`test_pje_simulacao.html`) sem precisar de servidor separado.
   - `--browser edge`: força abertura pelo Microsoft Edge (padrão: `auto` = Chrome com fallback para Edge).
   - `--detached`: já abre a Janela Independente ao iniciar.

---

## 🧩 Alternativa: Extensão Chrome Manifest V3

O mesmo código de [`extensao_chrome`](file:///c:/Users/Anderson/robo_voto_deso_raimundo/extensao_chrome) continua 100% compatível como extensão tradicional (para desenvolvimento ou ambientes onde a TI liberou via GPO/allowlist):

### Como Ativar como Extensão:
1. No Google Chrome, acesse `chrome://extensions`.
2. Ative o **Modo do desenvolvedor** (canto superior direito).
3. Clique em **Carregar sem compactação** e selecione a pasta [`extensao_chrome`](file:///c:/Users/Anderson/robo_voto_deso_raimundo/extensao_chrome).
4. Para testar localmente antes de usar no PJe, execute [`testar_simulacao.bat`](file:///c:/Users/Anderson/robo_voto_deso_raimundo/testar_simulacao.bat).
5. Abra o PJe (`https://pje2g-simulacao-210.tjba.jus.br/` ou produção) e use o painel flutuante!

Consulte o guia completo da interface em: [`extensao_chrome/README.md`](file:///c:/Users/Anderson/robo_voto_deso_raimundo/extensao_chrome/README.md).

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
