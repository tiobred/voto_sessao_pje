import json
import os
from typing import List, Dict, Any

DEFAULT_RELATORES = [
    "Des. Joséfison Silva Oliveira",
    "José Fison",
    "Des. Paulo Alberto Nunes Chenaud",
    "Paulo Alberto Nunes Chenaud",
]

CONFIG_FILE = "config.json"
RELATORES_FILE = "relatores.json"

DEFAULT_CONFIG: Dict[str, Any] = {
    "environment": "pje2g-simulacao-210",
    "pje_url": "https://pje2g-simulacao-210.tjba.jus.br/",
    "known_environments": {
        "Simulação 210 (TJBA)": "https://pje2g-simulacao-210.tjba.jus.br/",
        "Simulação Geral (TJBA)": "https://pje2g-simulacao.tjba.jus.br/",
        "Produção 2º Grau (TJBA)": "https://pje2g.tjba.jus.br/pje-2g/",
    },
    "lotacoes": [
        "2ª Câmara Cível",
        "Seção Cível de Direito Público",
        "Tribunal Pleno",
    ],
    "open_session_keywords": [
        "aberta",
        "em andamento",
        "em curso",
        "julgamento em curso",
        "sessao virtual aberta",
        "sessão virtual aberta",
    ],
    "session_action_keywords": [
        "relação de julgamento",
        "relacao de julgamento",
        "processos",
        "pauta",
    ],
    "scroll_wait_seconds": 2.0,
    "verify_wait_seconds": 2.0,
    "batch_size": 2,
    "menu_offset_y": 42,
    "scroll_step_px": -250,  # negativo para rolar para baixo no pyautogui (-250 para rolagem adequada no Windows)
    "bottom_margin_threshold": 90,  # distância mínima da borda inferior para clicar no menu
    "fail_safe_enabled": True,
    "beep_notifications": True,
    "manual_divergencia_keywords": [
        "divergência",
        "divergencia",
        "divergente",
    ],
    "manual_vista_keywords": [
        "pedido de vista",
        "vista",
        "com vista",
    ],
    "manual_destaque_keywords": [
        "destaque",
        "com destaque",
        "pedido de destaque",
    ],
    "manual_retirada_keywords": [
        "retirada de pauta",
        "retirado de pauta",
        "retirar de pauta",
    ],
    "emergency_halt_keywords": [
        "503",
        "service temporarily unavailable",
        "assinatura digital",
        "certificado",
        "digite o pin",
        "senha do token",
        "pjeoffice",
        "erro de comunicacao",
    ],
}


def load_relatores() -> List[str]:
    """Carrega a lista de relatores de confiança do arquivo JSON ou retorna padrão."""
    if os.path.exists(RELATORES_FILE):
        try:
            with open(RELATORES_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
                if isinstance(data, list) and len(data) > 0:
                    return [str(item).strip() for item in data if str(item).strip()]
        except Exception:
            pass
    return list(DEFAULT_RELATORES)


def save_relatores(relatores: List[str]) -> bool:
    """Salva a lista de relatores de confiança no arquivo JSON."""
    try:
        with open(RELATORES_FILE, "w", encoding="utf-8") as f:
            json.dump(sorted(list(set(relatores))), f, indent=4, ensure_ascii=False)
        return True
    except Exception:
        return False


def load_config() -> Dict[str, Any]:
    """Carrega as configurações gerais."""
    cfg = dict(DEFAULT_CONFIG)
    if os.path.exists(CONFIG_FILE):
        try:
            with open(CONFIG_FILE, "r", encoding="utf-8") as f:
                saved = json.load(f)
                if isinstance(saved, dict):
                    cfg.update(saved)
        except Exception:
            pass
    return cfg


def save_config(cfg: Dict[str, Any]) -> bool:
    """Salva as configurações gerais."""
    try:
        with open(CONFIG_FILE, "w", encoding="utf-8") as f:
            json.dump(cfg, f, indent=4, ensure_ascii=False)
        return True
    except Exception:
        return False
