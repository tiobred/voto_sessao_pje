import os
import unicodedata
import cv2
import numpy as np
from PIL import Image, ImageGrab
import pyautogui
from typing import List, Dict, Tuple, Optional, Any
from rapidocr_onnxruntime import RapidOCR
import ctypes
import ctypes.wintypes

# Inicializa o motor RapidOCR
_ocr_instance: Optional[RapidOCR] = None


def get_ocr() -> RapidOCR:
    global _ocr_instance
    if _ocr_instance is None:
        _ocr_instance = RapidOCR()
    return _ocr_instance


def normalize_text(text: str) -> str:
    """Normaliza texto removendo acentos, pontuações extras e padronizando em minúsculas."""
    if not text:
        return ""
    nfkd = unicodedata.normalize("NFKD", text)
    sem_acento = "".join([c for c in nfkd if not unicodedata.combining(c)])
    return " ".join(sem_acento.lower().split())


class WindowHelper:
    """Utilitário para busca e foco de janelas do Chrome/PJe no Windows via ctypes."""

    @staticmethod
    def find_and_focus_window(keywords: List[str]) -> bool:
        user32 = ctypes.windll.user32
        kernel32 = ctypes.windll.kernel32
        current_pid = os.getpid()
        found_hwnd = None

        def enum_windows_callback(hwnd, lparam):
            nonlocal found_hwnd
            if not user32.IsWindowVisible(hwnd):
                return True

            # Ignora a própria janela do robô (compara PID)
            win_pid = ctypes.c_ulong()
            user32.GetWindowThreadProcessId(hwnd, ctypes.byref(win_pid))
            if win_pid.value == current_pid:
                return True

            length = user32.GetWindowTextLengthW(hwnd)
            if length > 0:
                buff = ctypes.create_unicode_buffer(length + 1)
                user32.GetWindowTextW(hwnd, buff, length + 1)
                title = buff.value.lower()

                # Verifica classe da janela (Chrome/Edge usam Chrome_WidgetWin_1)
                class_buff = ctypes.create_unicode_buffer(256)
                user32.GetClassNameW(hwnd, class_buff, 256)
                class_name = class_buff.value

                for kw in keywords:
                    if kw.lower() in title:
                        found_hwnd = hwnd
                        return False  # achou a janela do navegador

                # Se a classe for do Chrome/Edge e tiver qualquer menção jurídica ou de tribunal
                if "Chrome_WidgetWin_1" in class_name and any(k in title for k in ["tjba", "jus.br", "pje", "virtual", "tribunal"]):
                    found_hwnd = hwnd
                    return False
            return True

        WNDENUMPROC = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_int, ctypes.c_int)
        user32.EnumWindows(WNDENUMPROC(enum_windows_callback), 0)

        if found_hwnd:
            try:
                # Se minimizada, restaura
                if user32.IsIconic(found_hwnd):
                    user32.ShowWindow(found_hwnd, 9)  # SW_RESTORE
                else:
                    user32.ShowWindow(found_hwnd, 3)  # SW_MAXIMIZE

                # Burlar a restrição de Foreground Lock do Windows usando evento Alt
                user32.keybd_event(0x12, 0, 0, 0)  # Alt pressionado
                user32.SetForegroundWindow(found_hwnd)
                user32.keybd_event(0x12, 0, 2, 0)  # Alt solto

                user32.BringWindowToTop(found_hwnd)
                return True
            except Exception:
                pass
        return False


class VisionEngine:
    def __init__(self):
        self.ocr = get_ocr()

    @staticmethod
    def _grab_screen_gdi(region: Optional[Tuple[int, int, int, int]] = None) -> Image.Image:
        """Captura direta via GDI do Windows (100% imune a OSError de screen grab do PIL)."""
        user32 = ctypes.windll.user32
        gdi32 = ctypes.windll.gdi32

        total_w = user32.GetSystemMetrics(0)
        total_h = user32.GetSystemMetrics(1)

        if region:
            rx, ry, rw, rh = region
            x = max(0, rx)
            y = max(0, ry)
            w = max(1, min(total_w - x, rw))
            h = max(1, min(total_h - y, rh))
        else:
            x, y, w, h = 0, 0, total_w, total_h

        hdesktop = user32.GetDesktopWindow()
        desktop_dc = user32.GetWindowDC(hdesktop)
        mem_dc = gdi32.CreateCompatibleDC(desktop_dc)

        bitmap = gdi32.CreateCompatibleBitmap(desktop_dc, w, h)
        gdi32.SelectObject(mem_dc, bitmap)

        # 0x00CC0020 is SRCCOPY
        gdi32.BitBlt(mem_dc, 0, 0, w, h, desktop_dc, x, y, 0x00CC0020)

        class BITMAPINFOHEADER(ctypes.Structure):
            _fields_ = [
                ('biSize', ctypes.wintypes.DWORD),
                ('biWidth', ctypes.wintypes.LONG),
                ('biHeight', ctypes.wintypes.LONG),
                ('biPlanes', ctypes.wintypes.WORD),
                ('biBitCount', ctypes.wintypes.WORD),
                ('biCompression', ctypes.wintypes.DWORD),
                ('biSizeImage', ctypes.wintypes.DWORD),
                ('biXPelsPerMeter', ctypes.wintypes.LONG),
                ('biYPelsPerMeter', ctypes.wintypes.LONG),
                ('biClrUsed', ctypes.wintypes.DWORD),
                ('biClrImportant', ctypes.wintypes.DWORD)
            ]

        bmi = BITMAPINFOHEADER()
        bmi.biSize = ctypes.sizeof(BITMAPINFOHEADER)
        bmi.biWidth = w
        bmi.biHeight = -h
        bmi.biPlanes = 1
        bmi.biBitCount = 32
        bmi.biCompression = 0

        buf = (ctypes.c_char * (w * h * 4))()
        gdi32.GetDIBits(mem_dc, bitmap, 0, h, buf, ctypes.byref(bmi), 0)

        gdi32.DeleteObject(bitmap)
        gdi32.DeleteDC(mem_dc)
        user32.ReleaseDC(hdesktop, desktop_dc)

        img = Image.frombuffer('RGBA', (w, h), buf, 'raw', 'BGRA', 0, 1)
        return img.convert('RGB')

    def capture_screen(self, region: Optional[Tuple[int, int, int, int]] = None) -> Image.Image:
        """Captura a tela inteira ou uma região (x, y, width, height) de forma confiável."""
        try:
            return self._grab_screen_gdi(region)
        except Exception:
            if region:
                return pyautogui.screenshot(region=region)
            return pyautogui.screenshot()

    def run_ocr(self, image: Image.Image, offset_xy: Tuple[int, int] = (0, 0)) -> List[Dict[str, Any]]:
        """
        Executa OCR na imagem e retorna lista estruturada de palavras/frases com bounding boxes
        em coordenadas absolutas da tela (aplicando offset_xy).
        """
        np_img = np.array(image.convert("RGB"))
        ocr_res, _ = self.ocr(np_img)
        boxes = []
        if not ocr_res:
            return boxes

        off_x, off_y = offset_xy
        for item in ocr_res:
            poly, text, score = item[0], item[1], float(item[2])
            pts = np.array(poly, dtype=np.int32)
            x_min = int(np.min(pts[:, 0])) + off_x
            x_max = int(np.max(pts[:, 0])) + off_x
            y_min = int(np.min(pts[:, 1])) + off_y
            y_max = int(np.max(pts[:, 1])) + off_y
            cx = int((x_min + x_max) / 2)
            cy = int((y_min + y_max) / 2)

            boxes.append({
                "text": text.strip(),
                "norm_text": normalize_text(text),
                "score": score,
                "center": (cx, cy),
                "rect": (x_min, y_min, x_max - x_min, y_max - y_min),
                "poly": [[p[0] + off_x, p[1] + off_y] for p in poly]
            })
        return boxes

    def check_for_emergency_halt(self, ocr_results: List[Dict[str, Any]], keywords: List[str]) -> Optional[str]:
        """Verifica se há aviso de 503, erro ou pedido de PIN/certificado na tela."""
        for item in ocr_results:
            norm = item["norm_text"]
            for kw in keywords:
                if normalize_text(kw) in norm:
                    return f"Detectado texto de interrupção: '{item['text']}' correspondente a '{kw}'"
        return None

    def find_text_occurrences(self, ocr_results: List[Dict[str, Any]], target: str, min_score: float = 0.5) -> List[Dict[str, Any]]:
        """Encontra todas as caixas de OCR que contenham o texto procurado."""
        norm_target = normalize_text(target)
        matches = []
        for item in ocr_results:
            if item["score"] >= min_score and norm_target in item["norm_text"]:
                matches.append(item)
        return matches

    def create_three_dots_template(self, dot_radius: int = 2, dot_gap: int = 4, dark: bool = True) -> np.ndarray:
        """Cria um template sintético de 3 pontos verticais para busca via template matching."""
        h = dot_radius * 2 * 3 + dot_gap * 2 + 6
        w = dot_radius * 2 + 6
        bg_val = 255 if dark else 0
        dot_val = 50 if dark else 220
        tpl = np.full((h, w), bg_val, dtype=np.uint8)

        cx = w // 2
        y1 = 3 + dot_radius
        y2 = y1 + dot_radius * 2 + dot_gap
        y3 = y2 + dot_radius * 2 + dot_gap

        cv2.circle(tpl, (cx, y1), dot_radius, dot_val, -1)
        cv2.circle(tpl, (cx, y2), dot_radius, dot_val, -1)
        cv2.circle(tpl, (cx, y3), dot_radius, dot_val, -1)
        return tpl

    def find_three_dots_in_row(
        self,
        screenshot: Image.Image,
        row_y_range: Tuple[int, int],
        row_items: Optional[List[Dict[str, Any]]] = None,
        min_x: Optional[int] = None
    ) -> Optional[Tuple[int, int]]:
        """
        Localiza o botão de três pontinhos no canto direito de uma linha específica da tabela.
        Combina busca por caractere OCR (⋮, :, ..., etc.) e template matching.
        """
        y_min, y_max = row_y_range
        w_total, h_total = screenshot.size

        # 1. Se row_items foi fornecido, verifica se algum item já é o próprio caractere dos 3 pontinhos
        if row_items:
            for b in row_items:
                txt = b["text"]
                if any(sym in txt for sym in ["⋮", "...", "···", "•••", "8", ":"]) or b["rect"][2] < 22:
                    return b["center"]

        # Calcula a área de recorte relativa à tabela real
        if row_items and len(row_items) > 0:
            rightmost_content = max(b["rect"][0] + b["rect"][2] for b in row_items)
            crop_x = max(10, rightmost_content - 40)
            crop_w = min(w_total - crop_x, 160)
        else:
            default_min_x = min_x if min_x is not None else int(w_total * 0.65)
            crop_x = max(default_min_x, int(w_total * 0.65))
            crop_w = w_total - crop_x

        crop_h = max(24, y_max - y_min)

        if crop_w <= 10 or crop_h <= 10:
            return None

        cropped = screenshot.crop((crop_x, y_min, crop_x + crop_w, y_min + crop_h))
        np_crop = np.array(cropped.convert("L"))

        # 2. Tenta OCR no pedaço recortado
        crop_ocr = self.run_ocr(cropped, offset_xy=(crop_x, y_min))
        for item in crop_ocr:
            txt = item["text"]
            if any(sym in txt for sym in ["⋮", "...", "···", "•••", "8", ":"]) or item["rect"][2] < 25:
                return item["center"]

        # 3. Template matching com múltiplos tamanhos de 3 pontinhos
        for dot_r in [2, 3]:
            for dot_g in [3, 4, 5]:
                for is_dark in [True, False]:
                    tpl = self.create_three_dots_template(dot_radius=dot_r, dot_gap=dot_g, dark=is_dark)
                    res = cv2.matchTemplate(np_crop, tpl, cv2.TM_CCOEFF_NORMED)
                    min_val, max_val, min_loc, max_loc = cv2.minMaxLoc(res)
                    if max_val > 0.60:
                        th, tw = tpl.shape
                        btn_cx = crop_x + max_loc[0] + tw // 2
                        btn_cy = y_min + max_loc[1] + th // 2
                        return (btn_cx, btn_cy)

        # 4. Posição estimada baseada no fim do conteúdo da linha
        if row_items and len(row_items) > 0:
            default_cx = min(w_total - 20, max(b["rect"][0] + b["rect"][2] for b in row_items) + 35)
        else:
            default_cx = int(w_total - 60)
        default_cy = int((y_min + y_max) / 2)
        return (default_cx, default_cy)

    def identify_current_screen(self, ocr_results: List[Dict[str, Any]]) -> str:
        """
        Identifica em qual tela do PJe o usuário está no momento:
        - 'relacao_julgamento': Tela de votos/processos da sessão
        - 'sessoes_julgamento': Painel de listagem das sessões do Plenário Virtual
        - 'painel_inicial': Painel inicial do magistrado
        - 'desconhecida': Outra tela
        """
        all_text = " ".join([b["norm_text"] for b in ocr_results])
        if "relacao de julgamento" in all_text or ("proferi voto" in all_text and "orgao julgador" in all_text):
            return "relacao_julgamento"
        if "sessoes de julgamento" in all_text or "sessao virtual" in all_text or "plenario virtual" in all_text:
            return "sessoes_julgamento"
        if "painel do magistrado" in all_text or "pje - 2o grau" in all_text or "tarefas" in all_text:
            return "painel_inicial"
        return "desconhecida"

    def find_open_sessions_with_pauta(
        self,
        ocr_results: List[Dict[str, Any]],
        open_keywords: List[str],
        action_keywords: List[str]
    ) -> List[Dict[str, Any]]:
        """
        Localiza sessões de julgamento abertas que possuam processos em pauta.
        Retorna lista de sessões com bounding box de ação para clicar e abrir.
        """
        open_boxes = []
        for kw in open_keywords:
            norm_kw = normalize_text(kw)
            for box in ocr_results:
                if norm_kw in box["norm_text"]:
                    open_boxes.append(box)

        sessions = []
        for s_box in open_boxes:
            sy = s_box["center"][1]
            y_min = sy - 30
            y_max = sy + 30

            # Elementos na mesma linha horizontal da sessão
            row_items = [b for b in ocr_results if y_min <= b["center"][1] <= y_max]
            row_text = " | ".join([b["text"] for b in row_items])
            norm_row = normalize_text(row_text)

            # Verifica se há processos em pauta (descarta se explicitamente zerado: "0 processo", "processos: 0")
            if "0 processo" in norm_row or "processos: 0" in norm_row or "processos 0" in norm_row:
                continue

            # Procura botão/link de ação (ex: "Relação de julgamento", ícone de martelo, processos)
            action_box = None
            for item in row_items:
                for akw in action_keywords:
                    if normalize_text(akw) in item["norm_text"]:
                        action_box = item
                        break
                if action_box:
                    break

            # Se não achou texto de ação explícito pelo nome, o botão de ação fica na coluna da direita da linha
            if not action_box:
                right_items = [b for b in row_items if b["center"][0] > int(ocr_results[0]["rect"][2] * 0.6 if ocr_results else 500)]
                if right_items:
                    # Pega o elemento mais à direita da linha
                    action_box = max(right_items, key=lambda b: b["center"][0])
                else:
                    action_box = s_box

            sessions.append({
                "center_y": sy,
                "y_range": (y_min, y_max),
                "row_text": row_text,
                "norm_text": norm_row,
                "status_box": s_box,
                "action_box": action_box,
                "action_pos": action_box["center"]
            })

        # Remove duplicatas verticais próximas
        unique_sessions = []
        for sess in sessions:
            if not any(abs(sess["center_y"] - u["center_y"]) < 20 for u in unique_sessions):
                unique_sessions.append(sess)

        return unique_sessions

    @staticmethod
    def open_browser_url(url: str):
        """Abre a URL indicada no navegador padrão do sistema."""
        import webbrowser
        webbrowser.open(url)

