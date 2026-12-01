@echo off
title Build - Assistente de Sessao Virtual (Pacote Portatil Python Oficial)
cd /d "%~dp0"
python build_pacote_portatil.py
if errorlevel 1 (
    echo [ERRO] Falha ao gerar pacote portatil.
    if not "%~1"=="--nopause" pause
    exit /b 1
)
if not "%~1"=="--nopause" pause
exit /b 0

