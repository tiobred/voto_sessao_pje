@echo off
title Build - Assistente de Sessao Virtual (.exe portatil)
cd /d "%~dp0"

echo ======================================================================
echo   Gerando executavel portatil: dist\AssistenteSessaoVirtual.exe
echo ======================================================================
echo.

python -m PyInstaller --version >nul 2>&1
if errorlevel 1 (
    echo [1/3] Instalando dependencias do launcher e PyInstaller...
    python -m pip install -r requirements_launcher.txt
    if errorlevel 1 (
        echo [ERRO] Falha ao instalar PyInstaller.
        if not "%~1"=="--nopause" pause
        exit /b 1
    )
)

echo [2/3] Preparando icone do executavel...
set "ICON_FLAG="
if exist "extensao_chrome\icons\icon.ico" (
    set "ICON_FLAG=--icon=extensao_chrome\icons\icon.ico"
)

echo [3/3] Compilando executavel unico (--onefile --noconsole)...
python -m PyInstaller ^
    --noconfirm ^
    --clean ^
    --onefile ^
    --noconsole ^
    --name "AssistenteSessaoVirtual" ^
    %ICON_FLAG% ^
    --add-data "extensao_chrome;extensao_chrome" ^
    --exclude-module cv2 ^
    --exclude-module numpy ^
    --exclude-module scipy ^
    --exclude-module matplotlib ^
    --exclude-module PIL ^
    --exclude-module tkinter ^
    --exclude-module customtkinter ^
    --exclude-module onnxruntime ^
    --exclude-module rapidocr_onnxruntime ^
    --exclude-module pyautogui ^
    --exclude-module pynput ^
    --exclude-module fastapi ^
    --exclude-module uvicorn ^
    assistente_launcher.py

if errorlevel 1 (
    echo.
    echo [ERRO] Falha na compilacao do executavel.
    if not "%~1"=="--nopause" pause
    exit /b 1
)

echo.
echo ======================================================================
echo  [OK] Executavel gerado com sucesso!
echo       Arquivo: %~dp0dist\AssistenteSessaoVirtual.exe
echo.
echo  Basta copiar esse arquivo .exe para a maquina do gabinete e dar
echo  dois cliques (ou usar instalar_atalho_sem_extensao.bat).
echo ======================================================================
echo.
if not "%~1"=="--nopause" pause
exit /b 0
