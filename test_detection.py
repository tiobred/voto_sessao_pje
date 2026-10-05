import os
import cv2
import numpy as np
from PIL import Image
from voting_bot import VotingBot
from vision_engine import VisionEngine, normalize_text


def run_test():
    print("=" * 65)
    print("TESTE VISUAL DE DETECÇÃO E CALIBRAÇÃO DO PJe")
    print("Deixe a janela do PJe visível na tela.")
    print("=" * 65)

    os.makedirs("relatorios", exist_ok=True)
    bot = VotingBot()
    vision = bot.vision

    bot.find_pje_window()
    print("Aguardando 3 segundos com foco no PJe...")
    import time
    for i in [3, 2, 1]:
        print(f"Capturando em {i}s...")
        time.sleep(1.0)

    screenshot = vision.capture_screen()
    ocr_results = vision.run_ocr(screenshot)

    print(f"\n[DIAGNÓSTICO OCR] Total de blocos de texto identificados: {len(ocr_results)}")
    if ocr_results:
        preview = " | ".join([b["text"] for b in ocr_results[:10]])
        print(f"Amostra dos textos detectados: [{preview[:120]}...]")

    screen_type = vision.identify_current_screen(ocr_results)
    print(f"Tipo de tela reconhecida pelo robô: [{screen_type.upper()}]")

    if screen_type == "sessoes_julgamento":
        open_kws = bot.config.get("open_session_keywords", ["aberta", "em andamento", "em curso"])
        act_kws = bot.config.get("session_action_keywords", ["relação de julgamento", "processos", "pauta"])
        sessions = vision.find_open_sessions_with_pauta(ocr_results, open_kws, act_kws)
        print(f"Total de sessões abertas com pauta encontradas: {len(sessions)}")
        for s in sessions:
            print(f"  -> Sessão: {s['row_text'][:80]} | Clique em: {s['action_pos']}")

    # Desenha na imagem para depuração visual
    np_img = np.array(screenshot.convert("RGB"))
    cv_img = cv2.cvtColor(np_img, cv2.COLOR_RGB2BGR)

    rows = bot.extract_process_rows(ocr_results)
    print(f"\nTotal de processos CNJ identificados na tabela: {len(rows)}\n")

    for idx, r in enumerate(rows, 1):
        proc = r["processo"]
        y_min, y_max = r["y_range"]
        full_text = r["full_text"]
        norm_text = r["norm_text"]

        # Verifica relator
        relator_matched = None
        for tr in bot.trusted_relatores:
            if normalize_text(tr) in norm_text:
                relator_matched = tr
                break

        # Verifica decisão manual
        manual_trigger = bot.check_manual_decision_triggers(full_text)

        status_previsto = "APTO PARA ACOMPANHAR RELATOR"
        cor_box = (0, 255, 0)  # Verde

        if manual_trigger:
            status_previsto = f"DECISÃO MANUAL ({manual_trigger})"
            cor_box = (0, 165, 255)  # Laranja
        elif not relator_matched:
            status_previsto = "PULAR (Relator fora da lista / não votante)"
            cor_box = (128, 128, 128)  # Cinza
        elif "acompanha o relator" in norm_text:
            status_previsto = "JÁ VOTADO"
            cor_box = (255, 255, 0)  # Ciano

        print(f"[{idx}] Processo: {proc}")
        print(f"    Relator: {relator_matched or 'Não identificado na lista de confiança'}")
        print(f"    Decisão: {status_previsto}")

        # Localiza o botão de 3 pontinhos
        screen_w, _ = screenshot.size
        btn_pos = vision.find_three_dots_in_row(screenshot, (y_min, y_max), int(screen_w * 0.70))
        if btn_pos:
            bx, by = btn_pos
            print(f"    Posição estimada do Menu (3 pontinhos): ({bx}, {by})")
            cv2.circle(cv_img, (bx, by), 8, (0, 0, 255), 2)
            cv2.putText(cv_img, "Menu", (bx - 20, by - 12), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (0, 0, 255), 1)

        # Destaca a linha
        cv2.rectangle(cv_img, (50, y_min), (screen_w - 50, y_max), cor_box, 2)
        cv2.putText(cv_img, f"{proc} - {status_previsto}", (60, y_min - 6), cv2.FONT_HERSHEY_SIMPLEX, 0.45, cor_box, 1)
        print("-" * 50)

    out_file = "relatorios/debug_detection.png"
    cv2.imwrite(out_file, cv_img)
    print(f"\n[OK] Imagem anotada salva para conferência em: {os.path.abspath(out_file)}")


if __name__ == "__main__":
    run_test()
