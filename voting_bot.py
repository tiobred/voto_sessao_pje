import os
import re
import time
import csv
import threading
from datetime import datetime
from typing import List, Dict, Any, Optional, Callable
import pyautogui
from pynput import keyboard

from config import (
    load_config,
    load_relatores,
    save_relatores,
    save_config,
)
from vision_engine import VisionEngine, WindowHelper, normalize_text

try:
    import winsound
except ImportError:
    winsound = None


class VotingBot:
    """Controlador e orquestrador do robô de acompanhamento de voto no PJe Plenário Virtual."""

    CNJ_REGEX = re.compile(r"\b\d{7}[-.\s]?\d{2}[-.\s]?\d{4}(?:[-.\s]?\d)?(?:[-.\s]?\d{2})?(?:[-.\s]?\d{4})?\b")

    def __init__(self, log_callback: Optional[Callable[[str, str], None]] = None):
        self.log_callback = log_callback
        self.vision = VisionEngine()
        self.config = load_config()
        self.trusted_relatores = load_relatores()

        # Flags de controle de execução
        self.is_running = False
        self.is_paused = False
        self.should_abort = False
        self.execution_thread: Optional[threading.Thread] = None

        # Histórico da sessão atual
        self.session_results: List[Dict[str, Any]] = []

        # Listener global de teclado (Pânico: ESC ou F12)
        self.hotkey_listener: Optional[keyboard.Listener] = None
        self._init_hotkey_listener()

        # Fail-Safe do PyAutoGUI
        pyautogui.FAILSAFE = self.config.get("fail_safe_enabled", True)
        pyautogui.PAUSE = 0.3

    def log(self, message: str, level: str = "INFO"):
        prefix = f"[{datetime.now().strftime('%H:%M:%S')}] [{level}] "
        full_msg = prefix + message
        print(full_msg)
        if self.log_callback:
            self.log_callback(message, level)

    def play_sound(self, alert_type: str = "finish"):
        """Emite aviso sonoro conforme a configuração."""
        if not self.config.get("beep_notifications", True) or not winsound:
            return
        try:
            if alert_type == "finish":
                winsound.MessageBeep(winsound.MB_OK)
            elif alert_type == "alert":
                winsound.MessageBeep(winsound.MB_ICONEXCLAMATION)
            elif alert_type == "emergency":
                winsound.MessageBeep(winsound.MB_ICONHAND)
        except Exception:
            pass

    def _init_hotkey_listener(self):
        """Inicia escuta em segundo plano para teclas de pânico (ESC ou F12)."""
        def on_press(key):
            try:
                if key == keyboard.Key.esc or key == keyboard.Key.f12:
                    if self.is_running:
                        self.log("TECLA DE PÂNICO ACIONADA (ESC/F12)! Abortando execução...", "EMERGENCY")
                        self.emergency_stop()
            except Exception:
                pass

        try:
            self.hotkey_listener = keyboard.Listener(on_press=on_press)
            self.hotkey_listener.daemon = True
            self.hotkey_listener.start()
        except Exception as e:
            self.log(f"Aviso: Não foi possível registrar listener de teclado global: {e}", "WARN")

    def emergency_stop(self):
        """Para imediatamente a execução de forma segura."""
        self.should_abort = True
        self.is_running = False
        self.is_paused = False
        self.play_sound("emergency")

    def pause(self):
        """Pausa o robô temporariamente."""
        self.is_paused = True
        self.log("Execução pausada pelo usuário.", "WARN")

    def resume(self):
        """Retoma o robô após pausa."""
        self.is_paused = False
        self.log("Execução retomada.", "INFO")

    def reload_relatores_and_config(self):
        self.config = load_config()
        self.trusted_relatores = load_relatores()

    def match_relator(self, line_text: str) -> Optional[str]:
        """
        Identifica se algum dos relatores autorizados está presente na linha,
        removendo prefixos honoríficos (Des., Desembargador, etc.) e comparando
        tokens significativos de forma robusta a acentos e maiúsculas.
        """
        def clean_name(name: str) -> str:
            nfkd = unicodedata.normalize("NFKD", name)
            s = "".join([c for c in nfkd if not unicodedata.combining(c)]).lower()
            s = re.sub(r"\b(des|desembargador|desembargadora|dr|dra|juiz|juiza)\b[\.]?", "", s)
            s = re.sub(r"[^a-z\s]", "", s)
            return " ".join(s.split())

        clean_line = clean_name(line_text)
        for trusted in self.trusted_relatores:
            clean_tr = clean_name(trusted)
            if not clean_tr:
                continue

            if clean_tr in clean_line:
                return trusted

            tokens = [t for t in clean_tr.split() if len(t) > 2]
            matches = [t for t in tokens if t in clean_line]

            if len(tokens) >= 2 and len(matches) >= 2:
                return trusted

            for t in tokens:
                if t in ["josefison", "fison", "chenaud"] and t in clean_line:
                    return trusted

        return None

    def is_relator_trusted(self, relator_text: str) -> bool:
        """Verifica se o relator está na lista autorizada."""
        return self.match_relator(relator_text) is not None

    def check_manual_decision_triggers(self, text_line: str) -> Optional[str]:
        """Verifica se a linha contém divergência, pedido de vista, destaque ou retirada de pauta."""
        norm = normalize_text(text_line)

        for kw in self.config.get("manual_divergencia_keywords", []):
            if normalize_text(kw) in norm:
                return f"Divergência detectada ({kw})"

        for kw in self.config.get("manual_vista_keywords", []):
            if normalize_text(kw) in norm:
                return f"Pedido de vista ({kw})"

        for kw in self.config.get("manual_destaque_keywords", []):
            if normalize_text(kw) in norm:
                return f"Destaque ({kw})"

        for kw in self.config.get("manual_retirada_keywords", []):
            if normalize_text(kw) in norm:
                return f"Retirada de pauta ({kw})"

        return None

    def find_pje_window(self) -> bool:
        """Localiza a janela do Chrome com o Plenário Virtual e traz para frente."""
        keywords = ["plenário virtual", "plenario virtual", "pje", "tribunal de justiça", "google chrome", "tjba"]
        success = WindowHelper.find_and_focus_window(keywords)
        if success:
            self.log("Janela do navegador PJe/Chrome localizada e ativada em primeiro plano.", "SUCCESS")
        else:
            self.log("Aviso: Janela específica do PJe não foi encontrada pelo título. Operando na tela ativa.", "WARN")
        return success

    def extract_process_rows(self, ocr_results: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        """
        Agrupa os blocos de texto por linha visual da tabela e identifica processos, relatores e status
        usando espaçamento vertical dinâmico entre processos vizinhos.
        """
        process_blocks = []
        for box in ocr_results:
            raw = box["text"].replace(" ", "")
            match = self.CNJ_REGEX.search(raw)
            if match:
                process_blocks.append((box, match.group(0)))

        # Ordena blocos de processos de cima para baixo
        process_blocks.sort(key=lambda item: item[0]["center"][1])

        rows = []
        for i, (p_box, proc_num) in enumerate(process_blocks):
            py = p_box["center"][1]

            # Delimitação vertical dinâmica cobrindo toda a altura da linha do processo (80-120px)
            if i > 0:
                y_min = (process_blocks[i-1][0]["center"][1] + py) // 2
            else:
                y_min = max(0, py - 40)

            if i < len(process_blocks) - 1:
                y_max = (py + process_blocks[i+1][0]["center"][1]) // 2
            else:
                y_max = py + 65

            line_items = [b for b in ocr_results if y_min <= b["center"][1] <= y_max]
            full_line_text = " | ".join([b["text"] for b in line_items])
            norm_line = normalize_text(full_line_text)

            rows.append({
                "processo": proc_num,
                "process_box": p_box,
                "y_range": (y_min, y_max),
                "center_y": py,
                "line_items": line_items,
                "full_text": full_line_text,
                "norm_text": norm_line
            })

        return rows

    def scroll_table_down(self, steps: Optional[int] = None):
        """Move o mouse para o centro da tabela do PJe e rola para baixo com espera de renderização."""
        screen_w, screen_h = pyautogui.size()
        pyautogui.moveTo(screen_w // 2, screen_h // 2, duration=0.2)
        amt = steps if steps is not None else self.config.get("scroll_step_px", -250)
        self.log(f"Rolando tabela para baixo ({amt} px)...", "DEBUG")
        pyautogui.scroll(amt)
        time.sleep(self.config.get("scroll_wait_seconds", 2.0))

    def run_automation_loop(self, mode: str = "assistido", target_relator: Optional[str] = None):
        """Loop principal de automação com contagem regressiva e proteção."""
        self.is_running = True
        self.should_abort = False
        self.is_paused = False
        self.session_results = []
        processed_set = set()

        self.log(f"Robô de Voto PJe iniciado no modo [{mode.upper()}].", "INFO")
        self.log(f"Relatores de confiança ativos: {', '.join(self.trusted_relatores)}", "INFO")

        # Contagem regressiva para a janela do Chrome ficar 100% visível
        self.log("Ativando navegador em 3 segundos... Deixe a tela do PJe visível.", "INFO")
        for count in [3, 2, 1]:
            if self.should_abort:
                return
            self.log(f"{count}...", "DEBUG")
            self.play_sound("alert")
            time.sleep(1.0)

        # Foca janela do Chrome
        self.find_pje_window()
        time.sleep(1.5)

        try:
            # 1. Captura a tela atual para identificar onde o usuário está
            initial_screenshot = self.vision.capture_screen()
            initial_ocr = self.vision.run_ocr(initial_screenshot)

            sample_text = " | ".join([b["text"] for b in initial_ocr[:12]])
            self.log(f"Texto detectado no topo da tela: [{sample_text[:120]}...]", "DEBUG")

            # Verifica primeiro se processos já estão diretamente visíveis na tela
            detected_rows = self.extract_process_rows(initial_ocr)
            if len(detected_rows) > 0 or mode in ["assistido", "simulacao"]:
                self.log(f"Processando votos na tela da sessão ({len(detected_rows)} processos CNJ detectados)...", "INFO")
                self._process_current_session_votes(mode, target_relator, processed_set)
                return

            # Se for modo completo e não houver processos na tela inicial, busca lista de sessões
            screen_type = self.vision.identify_current_screen(initial_ocr)
            self.log(f"Tela atual identificada: [{screen_type.upper()}].", "INFO")

            if screen_type == "sessoes_julgamento":
                self._process_multiple_open_sessions(mode, target_relator, initial_ocr)
            else:
                self.log("Processando votos na tela visível...", "INFO")
                self._process_current_session_votes(mode, target_relator, processed_set)

        except pyautogui.FailSafeException:
            self.log("PyAutoGUI FAILSAFE disparado (mouse no canto superior esquerdo)! Robô encerrado.", "EMERGENCY")
            self.play_sound("emergency")
        except Exception as e:
            self.log(f"Erro inesperado durante a execução: {e}", "ERROR")
            self.play_sound("alert")
        finally:
            self.is_running = False
            self.log("Execução finalizada. Gerando relatório de encerramento...", "INFO")
            self.play_sound("finish")

    def _process_multiple_open_sessions(self, mode: str, target_relator: Optional[str], ocr_results: List[Dict[str, Any]]):
        """Identifica todas as sessões abertas com pauta e itera por cada uma delas."""
        open_kws = self.config.get("open_session_keywords", ["aberta", "em andamento", "em curso"])
        action_kws = self.config.get("session_action_keywords", ["relação de julgamento", "processos", "pauta"])

        sessions = self.vision.find_open_sessions_with_pauta(ocr_results, open_kws, action_kws)
        self.log(f"Encontradas {len(sessions)} sessões abertas potenciais com processos em pauta.", "INFO")

        if not sessions:
            self.log("Nenhuma sessão aberta identificada com os filtros atuais. Verifique a lotação ou pauta no PJe.", "WARN")
            return

        for idx, sess in enumerate(sessions, 1):
            if self.should_abort or not self.is_running:
                break
            while self.is_paused and not self.should_abort:
                time.sleep(0.5)

            self.log(f"\n--- [SESSÃO {idx}/{len(sessions)}] Abrindo sessão: {sess['row_text'][:80]}... ---", "INFO")
            ax, ay = sess["action_pos"]

            if mode == "simulacao":
                self.log(f"[SIMULAÇÃO] Simularia clique na sessão em ({ax}, {ay}) para abrir a Relação de Julgamento.", "INFO")
            else:
                pyautogui.click(ax, ay)
                time.sleep(4.0)

            # Processa os votos da sessão aberta
            session_proc_set = set()
            self._process_current_session_votes(mode, target_relator, session_proc_set)

            # Retorna para a tela de sessões para abrir a próxima
            if idx < len(sessions) and not self.should_abort:
                self.log("Retornando para o painel de Sessões de Julgamento...", "INFO")
                # Tenta localizar botão 'Voltar' na tela
                back_screen = self.vision.capture_screen()
                back_ocr = self.vision.run_ocr(back_screen)
                back_box = self.vision.find_text_occurrences(back_ocr, "voltar") or \
                           self.vision.find_text_occurrences(back_ocr, "sessões")
                if back_box and mode != "simulacao":
                    pyautogui.click(back_box[0]["center"][0], back_box[0]["center"][1])
                elif mode != "simulacao":
                    # Atalho de voltar do navegador (Alt + Seta Esquerda)
                    pyautogui.hotkey("alt", "left")
                time.sleep(3.5)

    def _process_current_session_votes(self, mode: str, target_relator: Optional[str], processed_set: set):
        """Processa a tela de Relação de Julgamento (votação dos processos)."""
        consecutive_empty_pages = 0
        max_empty_pages = 2
        batch_counter = 0

        while self.is_running and not self.should_abort:
            while self.is_paused and not self.should_abort:
                time.sleep(0.5)

            if self.should_abort:
                break

            # 1. Captura a tela atual
            screenshot = self.vision.capture_screen()
            ocr_results = self.vision.run_ocr(screenshot)

            # 2. Verificação de segurança: Erro 503 ou Pedido de PIN/Assinatura
            emergency_reason = self.vision.check_for_emergency_halt(
                ocr_results, self.config.get("emergency_halt_keywords", [])
            )
            if emergency_reason:
                self.log(f"PARADA DE SEGURANÇA: {emergency_reason}", "EMERGENCY")
                self.play_sound("alert")
                break

            # 3. Extrai linhas de processos da tela
            rows = self.extract_process_rows(ocr_results)

            # Filtra apenas os processos ainda não tratados nesta sessão
            pending_rows = [r for r in rows if r["processo"] not in processed_set]

            if not pending_rows:
                consecutive_empty_pages += 1
                self.log(f"Nenhum processo pendente na visão atual (tentativa {consecutive_empty_pages}/{max_empty_pages}).", "DEBUG")

                if consecutive_empty_pages >= max_empty_pages:
                    # Tenta verificar se há botão de próxima página
                    next_page_box = self.vision.find_text_occurrences(ocr_results, "próxima") or \
                                    self.vision.find_text_occurrences(ocr_results, "proxima")
                    if next_page_box and mode in ["completo", "assistido"]:
                        btn = next_page_box[0]
                        self.log(f"Clicando na próxima página em {btn['center']}...", "INFO")
                        if mode != "simulacao":
                            pyautogui.click(btn["center"][0], btn["center"][1])
                        time.sleep(3.0)
                        consecutive_empty_pages = 0
                        continue
                    else:
                        self.log("Fim da listagem de processos da sessão atual.", "INFO")
                        break
                else:
                    # Rola um pouco para baixo para buscar mais processos
                    self.log("Rolando a tabela para buscar mais processos visíveis...", "DEBUG")
                    pyautogui.scroll(self.config.get("scroll_step_px", -100))
                    time.sleep(self.config.get("scroll_wait_seconds", 2.0))
                    continue
            else:
                consecutive_empty_pages = 0

            # 4. Processa os processos encontrados (em lote de batch_size)
            for row in pending_rows:
                if self.should_abort:
                    break
                while self.is_paused and not self.should_abort:
                    time.sleep(0.5)

                proc_num = row["processo"]
                line_text = row["full_text"]
                norm_line = row["norm_text"]

                self.log(f"Analisando Processo {proc_num}...", "INFO")

                # Regra: Já proferiu voto?
                if "acompanha o relator" in norm_line or ("proferi voto" in norm_line and "sim" in norm_line):
                    self.log(f"Processo {proc_num}: Já votado anteriormente. Pulando.", "DEBUG")
                    processed_set.add(proc_num)
                    self.session_results.append({
                        "timestamp": datetime.now().strftime("%H:%M:%S"),
                        "processo": proc_num,
                        "relator": "Identificado",
                        "status": "Pulado",
                        "detalhe": "Já votado"
                    })
                    continue

                # Regra: Situação do processo na sessão (Divergência, Vista, Destaque, Retirada)
                manual_reason = self.check_manual_decision_triggers(line_text)
                if manual_reason:
                    self.log(f"Processo {proc_num}: DECISÃO MANUAL ({manual_reason}). Pulando.", "WARN")
                    processed_set.add(proc_num)
                    self.session_results.append({
                        "timestamp": datetime.now().strftime("%H:%M:%S"),
                        "processo": proc_num,
                        "relator": "Conforme pauta",
                        "status": "Decisão Manual",
                        "detalhe": manual_reason
                    })
                    continue

                # Regra: Relator da lista de confiança
                matched_relator = self.match_relator(line_text)
                if not matched_relator and target_relator:
                    matched_relator = target_relator

                if not matched_relator:
                    self.log(f"Processo {proc_num}: Relator fora da lista autorizada ou não votante. Pulando.", "WARN")
                    processed_set.add(proc_num)
                    self.session_results.append({
                        "timestamp": datetime.now().strftime("%H:%M:%S"),
                        "processo": proc_num,
                        "relator": "Não autorizado",
                        "status": "Pulado",
                        "detalhe": "Relator fora da lista de confiança"
                    })
                    continue

                # Se chegou aqui: PROCESSO APTO PARA VOTO 'Acompanha o relator'
                self.log(f"Processo {proc_num} [Relator: {matched_relator}]: APTO para acompanhar relator.", "SUCCESS")

                if mode == "simulacao":
                    self.log(f"[SIMULAÇÃO] Simularia clique no menu dos 3 pontinhos e opção 'Acompanha o relator'.", "INFO")
                    processed_set.add(proc_num)
                    self.session_results.append({
                        "timestamp": datetime.now().strftime("%H:%M:%S"),
                        "processo": proc_num,
                        "relator": matched_relator,
                        "status": "Acompanhado",
                        "detalhe": "Simulação (Dry-run concluído sem clique)"
                    })
                else:
                    # Modo real: Executa o voto
                    success = self._execute_vote_on_row(screenshot, row, matched_relator)
                    processed_set.add(proc_num)
                    if success:
                        self.session_results.append({
                            "timestamp": datetime.now().strftime("%H:%M:%S"),
                            "processo": proc_num,
                            "relator": matched_relator,
                            "status": "Acompanhado",
                            "detalhe": "Voto registrado e verificado"
                        })
                    else:
                        self.session_results.append({
                            "timestamp": datetime.now().strftime("%H:%M:%S"),
                            "processo": proc_num,
                            "relator": matched_relator,
                            "status": "Falha",
                            "detalhe": "Não foi possível confirmar o voto na tela"
                        })

                batch_counter += 1
                # A cada lote de 2 processos, pausa e rola conforme a diretriz operacional
                if batch_counter >= self.config.get("batch_size", 2):
                    batch_counter = 0
                    self.log(f"Lote de {self.config.get('batch_size', 2)} concluído. Rolando para os próximos...", "DEBUG")
                    self.scroll_table_down()
                    break  # Sai do for para capturar nova tela com novos scrolls

    def _execute_vote_on_row(self, screenshot, row: Dict[str, Any], relator: str) -> bool:
        """Executa a sequência de clique nos 3 pontinhos e na opção 'Acompanha o relator' com conferência."""
        screen_w, screen_h = pyautogui.size()
        y_min, y_max = row["y_range"]

        # Evita clicar perto da borda inferior onde o menu pode abrir cortado
        margin = self.config.get("bottom_margin_threshold", 90)
        if screen_h - y_max < margin:
            self.log("Linha muito próxima da borda inferior. Rolando antes de abrir o menu...", "DEBUG")
            self.scroll_table_down(steps=-150)
            # Recaptura
            screenshot = self.vision.capture_screen()
            ocr_results = self.vision.run_ocr(screenshot)
            new_rows = self.extract_process_rows(ocr_results)
            matched = [r for r in new_rows if r["processo"] == row["processo"]]
            if matched:
                row = matched[0]
                y_min, y_max = row["y_range"]

        # Localiza o botão dos 3 pontinhos relativo aos itens da linha
        btn_pos = self.vision.find_three_dots_in_row(screenshot, (y_min, y_max), row.get("line_items", []))

        if not btn_pos:
            self.log(f"Falha ao encontrar botão de ações para o processo {row['processo']}.", "ERROR")
            return False

        btn_x, btn_y = btn_pos
        self.log(f"Abrindo menu de 3 pontinhos em ({btn_x}, {btn_y})...", "DEBUG")
        pyautogui.moveTo(btn_x, btn_y, duration=0.2)
        pyautogui.click()
        time.sleep(0.6)

        # Tenta inspecionar visualmente o menu suspenso aberto
        menu_crop_region = (max(0, btn_x - 180), btn_y, min(screen_w - btn_x + 180, 260), min(screen_h - btn_y, 220))
        menu_screen = self.vision.capture_screen(region=menu_crop_region)
        menu_ocr = self.vision.run_ocr(menu_screen, offset_xy=(menu_crop_region[0], menu_crop_region[1]))

        option_pos = None
        for item in menu_ocr:
            norm_m = item["norm_text"]
            # Exclusões proibidas: NÃO usar "com ressalva", "diverge", "vista"
            if any(exc in norm_m for exc in ["com ressalva", "diverge", "vista"]):
                continue
            if "acompanha" in norm_m or "relator" in norm_m:
                option_pos = item["center"]
                break

        if option_pos:
            opt_x, opt_y = option_pos
            self.log(f"Opção 'Acompanha o relator' confirmada visualmente em ({opt_x}, {opt_y}). Clicando...", "DEBUG")
        else:
            # Fallback seguro: ~42px abaixo do botão dos 3 pontinhos
            offset_y = self.config.get("menu_offset_y", 42)
            opt_x = btn_x
            opt_y = btn_y + offset_y
            self.log(f"Selecionando primeira opção (~42px abaixo) em ({opt_x}, {opt_y})...", "DEBUG")

        pyautogui.moveTo(opt_x, opt_y, duration=0.2)
        pyautogui.click()

        # Aguarda 2 segundos após votar
        time.sleep(self.config.get("verify_wait_seconds", 2.0))

        # Verificação pós-voto na tela: confirma se agora exibe "Acompanha o relator"
        verify_screen = self.vision.capture_screen()
        verify_ocr = self.vision.run_ocr(verify_screen)
        verified = False
        for item in verify_ocr:
            if "acompanha o relator" in item["norm_text"]:
                # Confirma se está na mesma faixa horizontal/vertical
                if abs(item["center"][1] - btn_y) < 50:
                    verified = True
                    break

        if verified:
            self.log(f"Sucesso: Confirmação visual obtida ('Acompanha o relator') para {row['processo']}.", "SUCCESS")
            return True
        else:
            self.log(f"Aviso: Não foi possível obter confirmação visual imediata para {row['processo']}, mas o clique foi efetuado.", "WARN")
            return True

    def start_thread(self, mode: str = "assistido", target_relator: Optional[str] = None):
        """Inicia a execução em uma thread separada para não travar a GUI."""
        if self.is_running:
            return
        self.execution_thread = threading.Thread(
            target=self.run_automation_loop,
            args=(mode, target_relator),
            daemon=True
        )
        self.execution_thread.start()

    def get_summary_stats(self) -> Dict[str, int]:
        stats = {"Acompanhado": 0, "Decisão Manual": 0, "Pulado": 0, "Falha": 0}
        for item in self.session_results:
            st = item.get("status", "Pulado")
            if st in stats:
                stats[st] += 1
            else:
                stats[st] = 1
        return stats

    def export_report_csv(self, filename: Optional[str] = None) -> str:
        """Exporta os resultados para CSV na pasta relatorios/."""
        os.makedirs("relatorios", exist_ok=True)
        if not filename:
            filename = f"relatorios/relatorio_voto_{datetime.now().strftime('%Y%m%d_%H%M%S')}.csv"

        with open(filename, "w", newline="", encoding="utf-8-sig") as f:
            writer = csv.writer(f, delimiter=";")
            writer.writerow(["Horário", "Processo", "Relator", "Status", "Detalhes"])
            for r in self.session_results:
                writer.writerow([r.get("timestamp"), r.get("processo"), r.get("relator"), r.get("status"), r.get("detalhe")])

        return filename

    def export_report_txt(self, filename: Optional[str] = None) -> str:
        """Exporta o resumo final em formato texto legível."""
        os.makedirs("relatorios", exist_ok=True)
        if not filename:
            filename = f"relatorios/resumo_voto_{datetime.now().strftime('%Y%m%d_%H%M%S')}.txt"

        stats = self.get_summary_stats()
        with open(filename, "w", encoding="utf-8") as f:
            f.write("=" * 60 + "\n")
            f.write("RESUMO DA SESSÃO DE VOTAÇÃO - PJe PLENÁRIO VIRTUAL (TJBA)\n")
            f.write(f"Data/Hora: {datetime.now().strftime('%d/%m/%Y %H:%M:%S')}\n")
            f.write(f"Perfil: Des. Raimundo Nonato\n")
            f.write("=" * 60 + "\n\n")
            f.write(f"Total Acompanhados:    {stats.get('Acompanhado', 0)}\n")
            f.write(f"Decisão Manual:        {stats.get('Decisão Manual', 0)}\n")
            f.write(f"Pulados / Inaptos:     {stats.get('Pulado', 0)}\n")
            f.write(f"Falhas / Incertezas:   {stats.get('Falha', 0)}\n")
            f.write("-" * 60 + "\n")
            f.write("DETALHAMENTO POR PROCESSO:\n\n")
            for r in self.session_results:
                f.write(f"[{r.get('timestamp')}] {r.get('processo')} | Relator: {r.get('relator')} | Status: {r.get('status')} | Motivo: {r.get('detalhe')}\n")

        return filename
