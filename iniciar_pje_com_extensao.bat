@echo off
chcp 65001 >nul
title Assistente de Sessão Virtual - Inicializador Rápido

:: Define o caminho da pasta da extensão (mesma pasta deste arquivo ou subpasta extensao_chrome)
set "BASE_DIR=%~dp0"
if exist "%BASE_DIR%extensao_chrome\manifest.json" (
    set "EXT_DIR=%BASE_DIR%extensao_chrome"
) else (
    set "EXT_DIR=%BASE_DIR%"
)

echo ======================================================================
echo       ⚖️ Assistente de Sessão Virtual - Des. Raimundo Nonato
echo ======================================================================
echo.
echo [1/2] Localizando a extensão...
echo Pasta: "%EXT_DIR%"
echo.

:: Localiza o executável do Google Chrome
set "CHROME_BIN="
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" (
    set "CHROME_BIN=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
) else if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" (
    set "CHROME_BIN=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
) else if exist "%LocalAppData%\Google\Chrome\Application\chrome.exe" (
    set "CHROME_BIN=%LocalAppData%\Google\Chrome\Application\chrome.exe"
)

if "%CHROME_BIN%"=="" (
    echo [ERRO] Google Chrome não foi encontrado nos caminhos padrão.
    echo Por favor, certifique-se de que o Chrome está instalado nesta máquina.
    pause
    exit /b 1
)

echo [2/2] Abrindo o Google Chrome com o Assistente de Sessão Virtual carregado...
echo.

:: Inicia o Chrome com a extensão carregada diretamente
start "" "%CHROME_BIN%" --load-extension="%EXT_DIR%" "https://pje2g.tjba.jus.br/pje-2g/"

echo ======================================================================
echo Pronto! O Chrome foi iniciado com o assistente ativo e na página do PJe.
echo ======================================================================
timeout /t 5 >nul
exit /b 0
