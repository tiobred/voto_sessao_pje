import os
import sys
import time
import tkinter as tk
from tkinter import messagebox, filedialog
import customtkinter as ctk
from datetime import datetime
from typing import Optional

from config import (
    load_relatores,
    save_relatores,
    load_config,
    save_config,
    DEFAULT_RELATORES,
)
from voting_bot import VotingBot
from vision_engine import VisionEngine

# Define a aparência padrão do CustomTkinter
ctk.set_appearance_mode("Dark")
ctk.set_default_color_theme("blue")


class VotingApp(ctk.CTk):
    def __init__(self):
        super().__init__()

        self.title("Assistente de Sessão Virtual - Plenário Virtual (TJBA)")
        self.geometry("1180x780")
        self.minsize(1040, 680)

        # Inicializa o bot com callback para os logs
        self.bot = VotingBot(log_callback=self.on_log_received)
        self.relatores_list = list(self.bot.trusted_relatores)
        self.lotacoes_list = list(self.bot.config.get("lotacoes", ["2ª Câmara Cível", "Seção Cível de Direito Público", "Tribunal Pleno"]))

        self._create_widgets()
        self._setup_periodic_status_checker()

    def _create_widgets(self):
        # 1. Header Frame
        header = ctk.CTkFrame(self, corner_radius=10, fg_color=("#1e293b", "#0f172a"))
        header.pack(fill="x", padx=16, pady=(12, 6))

        title_box = ctk.CTkFrame(header, fg_color="transparent")
        title_box.pack(side="left", padx=16, pady=10)

        title_lbl = ctk.CTkLabel(
            title_box,
            text="🗳️ Assistente de Sessão Virtual - Plenário Virtual",
            font=ctk.CTkFont(size=20, weight="bold"),
            text_color="#f8fafc"
        )
        title_lbl.pack(anchor="w")

        sub_lbl = ctk.CTkLabel(
            title_box,
            text="Perfil: Desembargador Raimundo Nonato | Tribunal de Justiça da Bahia",
            font=ctk.CTkFont(size=12),
            text_color="#94a3b8"
        )
        sub_lbl.pack(anchor="w")

        badge_box = ctk.CTkFrame(header, fg_color="transparent")
        badge_box.pack(side="right", padx=16, pady=10)

        self.env_badge = ctk.CTkLabel(
            badge_box,
            text="Ambiente: Simulação 210",
            fg_color="#0369a1",
            text_color="#ffffff",
            corner_radius=6,
            font=ctk.CTkFont(size=12, weight="bold"),
            padx=10,
            pady=3
        )
        self.env_badge.pack(side="top", pady=2)

        panic_badge = ctk.CTkLabel(
            badge_box,
            text="🚨 Pânico: Tecla F12 ou ESC para abortar",
            fg_color="#dc2626",
            text_color="#ffffff",
            corner_radius=6,
            font=ctk.CTkFont(size=11, weight="bold"),
            padx=8,
            pady=3
        )
        panic_badge.pack(side="top", pady=2)

        # 2. Barra de Seleção de Ambiente & URL
        url_frame = ctk.CTkFrame(self, corner_radius=10, fg_color=("#1e293b", "#1e293b"))
        url_frame.pack(fill="x", padx=16, pady=(0, 6))

        lbl_env = ctk.CTkLabel(url_frame, text="Ambiente do PJe:", font=ctk.CTkFont(size=12, weight="bold"), text_color="#cbd5e1")
        lbl_env.pack(side="left", padx=(14, 6), pady=8)

        self.env_options = [
            "Simulação 210 (TJBA)",
            "Simulação Geral (TJBA)",
            "Produção 2º Grau (TJBA)",
            "Personalizado"
        ]
        self.env_selector = ctk.CTkOptionMenu(
            url_frame,
            values=self.env_options,
            command=self._on_env_selected,
            width=180
        )
        self.env_selector.set("Simulação 210 (TJBA)")
        self.env_selector.pack(side="left", padx=4, pady=8)

        self.url_entry = ctk.CTkEntry(
            url_frame,
            placeholder_text="https://pje2g-simulacao-210.tjba.jus.br/",
            font=ctk.CTkFont(family="Consolas", size=12)
        )
        self.url_entry.insert(0, self.bot.config.get("pje_url", "https://pje2g-simulacao-210.tjba.jus.br/"))
        self.url_entry.pack(side="left", fill="x", expand=True, padx=8, pady=8)

        btn_focus_window = ctk.CTkButton(
            url_frame,
            text="🎯 Focar Janela do PJe",
            fg_color="#0284c7",
            hover_color="#0369a1",
            width=165,
            command=self._focus_pje_window
        )
        btn_focus_window.pack(side="right", padx=(4, 14), pady=8)

        # 3. Main Content (Dividido em 2 Colunas)
        main_content = ctk.CTkFrame(self, fg_color="transparent")
        main_content.pack(fill="both", expand=True, padx=16, pady=4)

        # ================= COLUNA ESQUERDA: Configurações & Ações =================
        left_col = ctk.CTkFrame(main_content, width=420, corner_radius=10)
        left_col.pack(side="left", fill="y", padx=(0, 8), pady=0)
        left_col.pack_propagate(False)

        # --- Seção Lotações Vinculadas ---
        lot_header = ctk.CTkLabel(
            left_col,
            text="🏛️ Lotações Vinculadas (Des. Raimundo)",
            font=ctk.CTkFont(size=14, weight="bold")
        )
        lot_header.pack(anchor="w", padx=14, pady=(10, 2))

        self.lotacoes_frame = ctk.CTkScrollableFrame(left_col, height=75, corner_radius=8)
        self.lotacoes_frame.pack(fill="x", padx=12, pady=2)
        self._refresh_lotacoes_ui()

        # Entrada para nova lotação
        add_lot_box = ctk.CTkFrame(left_col, fg_color="transparent")
        add_lot_box.pack(fill="x", padx=12, pady=3)

        self.lot_input = ctk.CTkEntry(
            add_lot_box,
            placeholder_text="Adicionar câmara / lotação...",
            font=ctk.CTkFont(size=11)
        )
        self.lot_input.pack(side="left", fill="x", expand=True, padx=(0, 4))

        btn_add_lot = ctk.CTkButton(
            add_lot_box,
            text="+",
            width=36,
            height=28,
            command=self._add_lotacao,
            fg_color="#0284c7",
            hover_color="#0369a1"
        )
        btn_add_lot.pack(side="right")

        # --- Seção Relatores Confiáveis ---
        rel_header = ctk.CTkLabel(
            left_col,
            text="📋 Relatores de Confiança",
            font=ctk.CTkFont(size=14, weight="bold")
        )
        rel_header.pack(anchor="w", padx=14, pady=(8, 2))

        # Lista de relatores (Scrollable)
        self.relatores_frame = ctk.CTkScrollableFrame(left_col, height=105, corner_radius=8)
        self.relatores_frame.pack(fill="x", padx=12, pady=2)
        self._refresh_relatores_ui()

        # Entrada para novo relator
        add_box = ctk.CTkFrame(left_col, fg_color="transparent")
        add_box.pack(fill="x", padx=12, pady=3)

        self.rel_input = ctk.CTkEntry(
            add_box,
            placeholder_text="Nome do desembargador relator...",
            font=ctk.CTkFont(size=11)
        )
        self.rel_input.pack(side="left", fill="x", expand=True, padx=(0, 4))

        btn_add = ctk.CTkButton(
            add_box,
            text="+ Add",
            width=50,
            height=28,
            command=self._add_relator,
            fg_color="#0284c7",
            hover_color="#0369a1"
        )
        btn_add.pack(side="right")

        # --- Seletor de Modo ---
        mode_header = ctk.CTkLabel(
            left_col,
            text="⚙️ Escopo de Execução",
            font=ctk.CTkFont(size=13, weight="bold")
        )
        mode_header.pack(anchor="w", padx=14, pady=(8, 2))

        self.mode_var = ctk.StringVar(value="simulacao")
        self.mode_dropdown = ctk.CTkSegmentedButton(
            left_col,
            values=["Simulação (Teste)", "Sessão Atual", "Todas Sessões Abertas"],
            command=self._on_mode_change
        )
        self.mode_dropdown.set("Simulação (Teste)")
        self.mode_dropdown.pack(fill="x", padx=12, pady=3)

        # Botões de Ação
        actions_frame = ctk.CTkFrame(left_col, fg_color="transparent")
        actions_frame.pack(fill="x", padx=12, pady=(10, 6))

        self.btn_start = ctk.CTkButton(
            actions_frame,
            text="▶ INICIAR ASSISTENTE",
            font=ctk.CTkFont(size=15, weight="bold"),
            fg_color="#16a34a",
            hover_color="#15803d",
            height=42,
            command=self._start_bot
        )
        self.btn_start.pack(fill="x", pady=3)

        control_row = ctk.CTkFrame(actions_frame, fg_color="transparent")
        control_row.pack(fill="x", pady=2)

        self.btn_pause = ctk.CTkButton(
            control_row,
            text="⏸ Pausar",
            fg_color="#d97706",
            hover_color="#b45309",
            state="disabled",
            command=self._toggle_pause
        )
        self.btn_pause.pack(side="left", fill="x", expand=True, padx=(0, 3))

        self.btn_stop = ctk.CTkButton(
            control_row,
            text="⏹ PARAR",
            fg_color="#dc2626",
            hover_color="#b91c1c",
            state="disabled",
            command=self._stop_bot
        )
        self.btn_stop.pack(side="right", fill="x", expand=True, padx=(3, 0))

        # Teste de Calibração / Foco
        self.btn_test_window = ctk.CTkButton(
            left_col,
            text="🔍 Testar Foco na Janela do PJe",
            fg_color="#475569",
            hover_color="#334155",
            height=30,
            command=self._test_pje_window
        )
        self.btn_test_window.pack(fill="x", padx=12, pady=(4, 8))

        # ================= COLUNA DIREITA: Métricas & Logs em Tempo Real =================
        right_col = ctk.CTkFrame(main_content, corner_radius=10)
        right_col.pack(side="right", fill="both", expand=True, padx=(8, 0), pady=0)

        # 4 Cards de Métricas
        metrics_bar = ctk.CTkFrame(right_col, fg_color="transparent")
        metrics_bar.pack(fill="x", padx=12, pady=8)

        self.card_acompanhado = self._create_metric_card(metrics_bar, "Acompanhados", "0", "#16a34a")
        self.card_manual = self._create_metric_card(metrics_bar, "Decisão Manual", "0", "#ea580c")
        self.card_pulado = self._create_metric_card(metrics_bar, "Pulados", "0", "#64748b")
        self.card_falha = self._create_metric_card(metrics_bar, "Falhas", "0", "#dc2626")

        # Terminal de Log
        log_header_box = ctk.CTkFrame(right_col, fg_color="transparent")
        log_header_box.pack(fill="x", padx=14, pady=(4, 2))

        lbl_log = ctk.CTkLabel(
            log_header_box,
            text="📜 Log de Atividades em Tempo Real",
            font=ctk.CTkFont(size=14, weight="bold")
        )
        lbl_log.pack(side="left")

        btn_clear_log = ctk.CTkButton(
            log_header_box,
            text="Limpar Log",
            width=80,
            height=24,
            font=ctk.CTkFont(size=11),
            fg_color="#334155",
            hover_color="#1e293b",
            command=self._clear_logs
        )
        btn_clear_log.pack(side="right")

        self.log_textbox = ctk.CTkTextbox(
            right_col,
            font=ctk.CTkFont(family="Consolas", size=12),
            wrap="word",
            corner_radius=8
        )
        self.log_textbox.pack(fill="both", expand=True, padx=12, pady=(4, 8))

        # 4. Footer Frame (Exportações e Status)
        footer = ctk.CTkFrame(self, height=44, corner_radius=8)
        footer.pack(fill="x", padx=16, pady=(0, 10))

        self.status_lbl = ctk.CTkLabel(
            footer,
            text="🟢 Assistente pronto para iniciar.",
            font=ctk.CTkFont(size=12, weight="bold"),
            text_color="#22c55e"
        )
        self.status_lbl.pack(side="left", padx=16, pady=8)

        btn_export_txt = ctk.CTkButton(
            footer,
            text="📄 Exportar TXT",
            width=110,
            height=28,
            fg_color="#3b82f6",
            hover_color="#2563eb",
            command=self._export_txt
        )
        btn_export_txt.pack(side="right", padx=(4, 16), pady=8)

        btn_export_csv = ctk.CTkButton(
            footer,
            text="📊 Exportar CSV",
            width=110,
            height=28,
            fg_color="#059669",
            hover_color="#047857",
            command=self._export_csv
        )
        btn_export_csv.pack(side="right", padx=4, pady=8)

    def _create_metric_card(self, parent, title: str, init_val: str, color: str):
        card = ctk.CTkFrame(parent, fg_color=("#334155", "#1e293b"), corner_radius=8)
        card.pack(side="left", fill="both", expand=True, padx=4)

        t_lbl = ctk.CTkLabel(card, text=title, font=ctk.CTkFont(size=11), text_color="#94a3b8")
        t_lbl.pack(pady=(4, 0))

        v_lbl = ctk.CTkLabel(card, text=init_val, font=ctk.CTkFont(size=20, weight="bold"), text_color=color)
        v_lbl.pack(pady=(0, 4))
        return v_lbl

    def _on_env_selected(self, choice: str):
        environments = self.bot.config.get("known_environments", {})
        if choice in environments:
            url = environments[choice]
            self.url_entry.delete(0, "end")
            self.url_entry.insert(0, url)
            self.bot.config["pje_url"] = url
            save_config(self.bot.config)

            if "Produção" in choice:
                self.env_badge.configure(text="Ambiente: PRODUÇÃO", fg_color="#b91c1c")
                self.on_log_received(f"Atenção: Ambiente configurado para PRODUÇÃO ({url}).", "WARN")
            else:
                self.env_badge.configure(text=f"Ambiente: {choice.split('(')[0].strip()}", fg_color="#0369a1")
                self.on_log_received(f"Ambiente configurado: {choice} -> {url}", "INFO")

    def _focus_pje_window(self):
        url = self.url_entry.get().strip()
        if url:
            self.bot.config["pje_url"] = url
            save_config(self.bot.config)

        found = self.bot.find_pje_window()
        if found:
            self.on_log_received("Janela do PJe/Chrome localizada e ativada na tela.", "SUCCESS")
        else:
            messagebox.showwarning(
                "Janela Não Encontrada",
                "Certifique-se de que a janela do Google Chrome com o PJe já esteja aberta.\n"
                "O robô utilizará diretamente a sua sessão já logada sem recarregar a página."
            )

    def _refresh_lotacoes_ui(self):
        for widget in self.lotacoes_frame.winfo_children():
            widget.destroy()

        for lot in self.lotacoes_list:
            row = ctk.CTkFrame(self.lotacoes_frame, fg_color=("gray85", "gray20"), corner_radius=6)
            row.pack(fill="x", pady=1, padx=2)

            lbl = ctk.CTkLabel(row, text=lot, font=ctk.CTkFont(size=11))
            lbl.pack(side="left", padx=6, pady=2)

            btn_del = ctk.CTkButton(
                row,
                text="✕",
                width=20,
                height=18,
                fg_color="#ef4444",
                hover_color="#dc2626",
                command=lambda l=lot: self._remove_lotacao(l)
            )
            btn_del.pack(side="right", padx=3, pady=1)

    def _add_lotacao(self):
        new_lot = self.lot_input.get().strip()
        if new_lot and new_lot not in self.lotacoes_list:
            self.lotacoes_list.append(new_lot)
            self.bot.config["lotacoes"] = self.lotacoes_list
            save_config(self.bot.config)
            self._refresh_lotacoes_ui()
            self.lot_input.delete(0, "end")
            self.on_log_received(f"Lotação '{new_lot}' adicionada às vinculadas do Desembargador.", "INFO")

    def _remove_lotacao(self, lot: str):
        if lot in self.lotacoes_list:
            self.lotacoes_list.remove(lot)
            self.bot.config["lotacoes"] = self.lotacoes_list
            save_config(self.bot.config)
            self._refresh_lotacoes_ui()
            self.on_log_received(f"Lotação '{lot}' removida.", "INFO")

    def _refresh_relatores_ui(self):
        for widget in self.relatores_frame.winfo_children():
            widget.destroy()

        for name in self.relatores_list:
            row = ctk.CTkFrame(self.relatores_frame, fg_color=("gray85", "gray20"), corner_radius=6)
            row.pack(fill="x", pady=1, padx=2)

            lbl = ctk.CTkLabel(row, text=name, font=ctk.CTkFont(size=11))
            lbl.pack(side="left", padx=6, pady=2)

            btn_del = ctk.CTkButton(
                row,
                text="✕",
                width=20,
                height=18,
                fg_color="#ef4444",
                hover_color="#dc2626",
                command=lambda n=name: self._remove_relator(n)
            )
            btn_del.pack(side="right", padx=3, pady=1)

    def _add_relator(self):
        new_name = self.rel_input.get().strip()
        if new_name and new_name not in self.relatores_list:
            self.relatores_list.append(new_name)
            save_relatores(self.relatores_list)
            self.bot.reload_relatores_and_config()
            self._refresh_relatores_ui()
            self.rel_input.delete(0, "end")
            self.on_log_received(f"Relator '{new_name}' adicionado à lista de confiança.", "INFO")

    def _remove_relator(self, name: str):
        if name in self.relatores_list:
            self.relatores_list.remove(name)
            save_relatores(self.relatores_list)
            self.bot.reload_relatores_and_config()
            self._refresh_relatores_ui()
            self.on_log_received(f"Relator '{name}' removido da lista.", "INFO")

    def _on_mode_change(self, val: str):
        if "Simulação" in val:
            self.mode_var.set("simulacao")
            self.on_log_received("Escopo configurado: Simulação (Dry-Run sem clique real).", "INFO")
        elif "Sessão Atual" in val:
            self.mode_var.set("assistido")
            self.on_log_received("Escopo configurado: Sessão Atual (Votação na tela atual com cliques reais).", "WARN")
        else:
            self.mode_var.set("completo")
            self.on_log_received("Escopo configurado: Todas Sessões Abertas (Abre e processa todas as sessões abertas com pauta).", "WARN")

    def _start_bot(self):
        if self.bot.is_running:
            return

        current_url = self.url_entry.get().strip()
        if current_url:
            self.bot.config["pje_url"] = current_url
            save_config(self.bot.config)

        mode = self.mode_var.get()
        if mode != "simulacao":
            ans = messagebox.askyesno(
                "Confirmar Início da Votação",
                f"O robô iniciará no modo [{mode.upper()}].\n\n"
                "Para não cobrir a página do PJe, esta janela será MINIMIZADA e uma mini-barra de controle flutuante ficará no topo da tela.\n\n"
                "Regras ativas:\n"
                "1. Acompanhar relator apenas da lista autorizada.\n"
                "2. Pular divergências, pedidos de vista e destaques.\n"
                "3. Para interromper a qualquer instante, tecle F12 ou ESC.\n\n"
                "Deseja iniciar agora?"
            )
            if not ans:
                return

        self.btn_start.configure(state="disabled", fg_color="#475569")
        self.btn_pause.configure(state="normal")
        self.btn_stop.configure(state="normal")
        self.status_lbl.configure(text="🟡 Executando...", text_color="#eab308")

        # Minimiza a janela principal para não cobrir o Chrome/PJe
        self.iconify()
        self._show_overlay_bar()

        self.bot.start_thread(mode=mode)

    def _show_overlay_bar(self):
        """Cria uma barra de controle flutuante compacta no topo da tela."""
        if hasattr(self, "mini_bar") and self.mini_bar:
            try:
                self.mini_bar.destroy()
            except Exception:
                pass

        self.mini_bar = ctk.CTkToplevel(self)
        self.mini_bar.title("Assistente de Sessão - Ativo")
        self.mini_bar.overrideredirect(True)
        self.mini_bar.attributes("-topmost", True)

        screen_w = self.winfo_screenwidth()
        bar_w = 620
        bar_h = 46
        bar_x = max(10, int((screen_w - bar_w) / 2))
        bar_y = 6
        self.mini_bar.geometry(f"{bar_w}x{bar_h}+{bar_x}+{bar_y}")

        container = ctk.CTkFrame(self.mini_bar, corner_radius=10, fg_color=("#0f172a", "#0f172a"), border_width=1, border_color="#38bdf8")
        container.pack(fill="both", expand=True)

        self.mini_status_lbl = ctk.CTkLabel(
            container,
            text="🟢 Votando no PJe...",
            font=ctk.CTkFont(size=12, weight="bold"),
            text_color="#22c55e"
        )
        self.mini_status_lbl.pack(side="left", padx=(12, 6))

        self.mini_stats_lbl = ctk.CTkLabel(
            container,
            text="Acomp: 0 | Manual: 0 | Pulados: 0",
            font=ctk.CTkFont(size=11),
            text_color="#94a3b8"
        )
        self.mini_stats_lbl.pack(side="left", padx=6)

        btn_expand = ctk.CTkButton(
            container,
            text="🗖 Painel",
            width=65,
            height=26,
            font=ctk.CTkFont(size=11),
            fg_color="#334155",
            hover_color="#475569",
            command=self._restore_main_window
        )
        btn_expand.pack(side="right", padx=(4, 10))

        self.mini_btn_stop = ctk.CTkButton(
            container,
            text="⏹ PARAR (F12)",
            width=110,
            height=26,
            font=ctk.CTkFont(size=11, weight="bold"),
            fg_color="#dc2626",
            hover_color="#b91c1c",
            command=self._stop_bot
        )
        self.mini_btn_stop.pack(side="right", padx=4)

        self.mini_btn_pause = ctk.CTkButton(
            container,
            text="⏸ Pausar",
            width=75,
            height=26,
            font=ctk.CTkFont(size=11),
            fg_color="#d97706",
            hover_color="#b45309",
            command=self._toggle_pause
        )
        self.mini_btn_pause.pack(side="right", padx=4)

    def _restore_main_window(self):
        """Restaura a janela principal completa."""
        self.deiconify()
        self.lift()
        self.focus_force()

    def _toggle_pause(self):
        if not self.bot.is_running:
            return
        if self.bot.is_paused:
            self.bot.resume()
            self.btn_pause.configure(text="⏸ Pausar", fg_color="#d97706")
            self.status_lbl.configure(text="🟡 Executando...", text_color="#eab308")
            if hasattr(self, "mini_status_lbl"):
                self.mini_status_lbl.configure(text="🟢 Votando no PJe...", text_color="#22c55e")
                self.mini_btn_pause.configure(text="⏸ Pausar", fg_color="#d97706")
        else:
            self.bot.pause()
            self.btn_pause.configure(text="▶ Retomar", fg_color="#16a34a")
            self.status_lbl.configure(text="🟠 Pausado pelo usuário.", text_color="#f97316")
            if hasattr(self, "mini_status_lbl"):
                self.mini_status_lbl.configure(text="🟠 Pausado", text_color="#f97316")
                self.mini_btn_pause.configure(text="▶ Retomar", fg_color="#16a34a")

    def _stop_bot(self):
        if self.bot.is_running:
            self.bot.emergency_stop()
            self.status_lbl.configure(text="🔴 Interrupção solicitada...", text_color="#ef4444")
            self._restore_main_window()

    def _test_pje_window(self):
        found = self.bot.find_pje_window()
        if found:
            messagebox.showinfo("Foco do Navegador", "Janela do PJe/Chrome localizada e ativada com sucesso!")
        else:
            messagebox.showwarning(
                "Janela Não Encontrada",
                "Não foi possível identificar automaticamente uma janela com título 'Plenário Virtual' ou 'PJe'.\n"
                "Certifique-se de que a aba do PJe esteja aberta e visível no Google Chrome."
            )

    def _setup_periodic_status_checker(self):
        """Atualiza periodicamente as métricas e o estado dos botões."""
        if not self.bot.is_running and self.btn_start.cget("state") == "disabled":
            # Acabou de finalizar
            self.btn_start.configure(state="normal", fg_color="#16a34a")
            self.btn_pause.configure(state="disabled", text="⏸ Pausar", fg_color="#d97706")
            self.btn_stop.configure(state="disabled")
            self.status_lbl.configure(text="🟢 Assistente pronto para iniciar.", text_color="#22c55e")
            # Restaura janela principal se estava em overlay
            if hasattr(self, "mini_bar") and self.mini_bar:
                try:
                    self.mini_bar.destroy()
                    self.mini_bar = None
                except Exception:
                    pass
            self._restore_main_window()

        # Atualiza métricas na interface
        stats = self.bot.get_summary_stats()
        self.card_acompanhado.configure(text=str(stats.get("Acompanhado", 0)))
        self.card_manual.configure(text=str(stats.get("Decisão Manual", 0)))
        self.card_pulado.configure(text=str(stats.get("Pulado", 0)))
        self.card_falha.configure(text=str(stats.get("Falha", 0)))

        # Atualiza métricas na mini-barra se ativa
        if hasattr(self, "mini_stats_lbl") and hasattr(self, "mini_bar") and self.mini_bar:
            try:
                self.mini_stats_lbl.configure(
                    text=f"Acomp: {stats.get('Acompanhado', 0)} | Manual: {stats.get('Decisão Manual', 0)} | Pulados: {stats.get('Pulado', 0)}"
                )
            except Exception:
                pass

        self.after(500, self._setup_periodic_status_checker)

    def on_log_received(self, message: str, level: str):
        """Callback thread-safe para inserir logs no Textbox."""
        def append():
            timestamp = datetime.now().strftime("%H:%M:%S")
            line = f"[{timestamp}] [{level}] {message}\n"
            self.log_textbox.insert("end", line)
            self.log_textbox.see("end")
        self.after(0, append)

    def _clear_logs(self):
        self.log_textbox.delete("1.0", "end")

    def _export_csv(self):
        if not self.bot.session_results:
            messagebox.showinfo("Exportar", "Nenhum resultado processado na sessão atual para exportar.")
            return
        path = self.bot.export_report_csv()
        messagebox.showinfo("Exportação Concluída", f"Relatório CSV salvo com sucesso em:\n{os.path.abspath(path)}")

    def _export_txt(self):
        if not self.bot.session_results:
            messagebox.showinfo("Exportar", "Nenhum resultado processado na sessão atual para exportar.")
            return
        path = self.bot.export_report_txt()
        messagebox.showinfo("Exportação Concluída", f"Resumo TXT salvo com sucesso em:\n{os.path.abspath(path)}")


def run_gui():
    app = VotingApp()
    app.mainloop()


if __name__ == "__main__":
    run_gui()
