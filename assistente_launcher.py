"""Assistente de Sessão Virtual (PJe TJBA) - Launcher sem Extensão de Navegador.

Abre o Google Chrome (ou Microsoft Edge como fallback) com perfil dedicado e injeta
automaticamente os scripts de `extensao_chrome/` via CDP puro, sem instalar nada
em `chrome://extensions` e sem exibir banners de automação.
"""

from __future__ import annotations

import argparse
import asyncio
import ctypes
import logging
import sys
from pathlib import Path

from launcher.cdp_manager import CdpAssistenteHub
from launcher.storage import get_app_data_dir

URL_PRODUCAO = "https://pje2g.tjba.jus.br/pje-2g/"
URL_SIMULACAO = "https://pje2g-simulacao-210.tjba.jus.br/"


def resolve_ext_dir() -> Path:
    """Resolve a pasta extensao_chrome tanto em dev quanto empacotado via PyInstaller."""
    candidates: list[Path] = []
    meipass = getattr(sys, "_MEIPASS", None)
    if meipass:
        candidates.append(Path(meipass) / "extensao_chrome")
    exe_dir = Path(sys.executable).resolve().parent if getattr(sys, "frozen", False) else Path(__file__).resolve().parent
    candidates.append(exe_dir / "extensao_chrome")
    candidates.append(Path.cwd() / "extensao_chrome")

    for path in candidates:
        if (path / "content_script.js").is_file():
            return path
    raise FileNotFoundError(
        "Pasta 'extensao_chrome' com content_script.js não encontrada ao lado do executável."
    )


def show_error_dialog(title: str, message: str) -> None:
    """Exibe caixa de diálogo nativa do Windows se rodando sem console (--noconsole)."""
    try:
        ctypes.windll.user32.MessageBoxW(0, message, title, 0x10)
    except Exception:
        print(f"[ERRO] {title}: {message}", file=sys.stderr)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Assistente de Sessão Virtual - Execução sem Extensão de Navegador (PJe TJBA)"
    )
    env_group = parser.add_mutually_exclusive_group()
    env_group.add_argument(
        "--producao",
        action="store_true",
        help="Abrir PJe 2º Grau Produção (padrão)",
    )
    env_group.add_argument(
        "--simulacao",
        action="store_true",
        help="Abrir ambiente de Simulação 210 do TJBA",
    )
    env_group.add_argument(
        "--local",
        action="store_true",
        help="Abrir página de simulação local embutida (test_pje_simulacao.html)",
    )
    env_group.add_argument(
        "--url",
        type=str,
        default="",
        help="Abrir uma URL específica no navegador do Assistente",
    )
    parser.add_argument(
        "--browser",
        choices=["auto", "chrome", "edge"],
        default="auto",
        help="Navegador preferencial (padrão: auto = Chrome com fallback para Edge)",
    )
    parser.add_argument(
        "--detached",
        action="store_true",
        help="Abrir a Janela Independente (2º monitor) automaticamente ao iniciar",
    )
    parser.add_argument(
        "--debug",
        action="store_true",
        help="Exibir logs detalhados no console",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)

    log_file = get_app_data_dir() / "launcher.log"
    handlers: list[logging.Handler] = []
    try:
        handlers.append(logging.FileHandler(log_file, mode="w", encoding="utf-8"))
    except OSError:
        pass
    if sys.stderr is not None:
        handlers.append(logging.StreamHandler(sys.stderr))

    logging.basicConfig(
        level=logging.DEBUG if args.debug else logging.INFO,
        format="%(asctime)s [%(levelname)s] %(message)s",
        handlers=handlers or None,
    )

    if args.url:
        initial_url = args.url
    elif args.local:
        initial_url = "__LOCAL_SIM__"
    elif args.simulacao:
        initial_url = URL_SIMULACAO
    else:
        initial_url = URL_PRODUCAO

    try:
        ext_dir = resolve_ext_dir()
        hub = CdpAssistenteHub(
            ext_dir=ext_dir,
            initial_url=initial_url,
            browser_preference=args.browser,
            open_detached_on_start=args.detached,
        )
        asyncio.run(hub.run())
        return 0
    except KeyboardInterrupt:
        return 0
    except Exception as exc:
        logging.exception("Falha ao iniciar o Assistente de Sessão Virtual")
        if getattr(sys, "frozen", False) or sys.stderr is None:
            show_error_dialog(
                "Assistente de Sessão Virtual - Erro",
                f"Não foi possível iniciar o Assistente:\n\n{exc}\n\nLog detalhado em:\n{log_file}",
            )
        return 1


if __name__ == "__main__":
    raise SystemExit(main())

