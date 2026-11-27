import sys
import argparse
from app_gui import run_gui
from voting_bot import VotingBot


def run_cli_mode(mode: str = "simulacao"):
    print("=" * 65)
    print("ASSISTENTE DE SESSÃO VIRTUAL - PJe (TJBA)")
    print("Perfil: Desembargador Raimundo Nonato")
    print(f"Modo: {mode.upper()}")
    print("Pressione ESC ou F12 para parar a qualquer momento.")
    print("=" * 65)

    bot = VotingBot()
    bot.run_automation_loop(mode=mode)
    txt_path = bot.export_report_txt()
    csv_path = bot.export_report_csv()
    print("\n" + "=" * 65)
    print(f"Relatório TXT: {txt_path}")
    print(f"Relatório CSV: {csv_path}")
    print("=" * 65)


def main():
    parser = argparse.ArgumentParser(description="Assistente de Sessão Virtual - Plenário Virtual")
    parser.add_argument("--cli", action="store_true", help="Executar em modo linha de comando (sem GUI)")
    parser.add_argument("--mode", choices=["simulacao", "assistido", "completo"], default="simulacao", help="Modo de execução no CLI")

    args = parser.parse_args()

    if args.cli:
        run_cli_mode(mode=args.mode)
    else:
        run_gui()


if __name__ == "__main__":
    main()
