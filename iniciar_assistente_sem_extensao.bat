@echo off
title Assistente de Sessao Virtual (Modo Sem Extensao)
cd /d "%~dp0"

if exist "%~dp0dist\AssistenteSessaoVirtual.exe" (
    start "" "%~dp0dist\AssistenteSessaoVirtual.exe" %*
    exit /b 0
)

python assistente_launcher.py %*
if errorlevel 1 pause
exit /b 0
