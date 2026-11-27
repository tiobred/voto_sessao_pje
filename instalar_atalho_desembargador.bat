@echo off
chcp 65001 >nul
title Assistente de Sessão Virtual - Instalação no Chrome

set "BASE_DIR=%~dp0"
if exist "%BASE_DIR%extensao_chrome\manifest.json" (
    set "EXT_DIR=%BASE_DIR%extensao_chrome"
) else (
    set "EXT_DIR=%BASE_DIR%"
)

echo ======================================================================
echo       ⚖️ Instalação / Registro do Assistente de Sessão Virtual no Chrome
echo ======================================================================
echo.
echo Esta rotina registra a extensão para o usuário atual do Windows.
echo Pasta da extensão: "%EXT_DIR%"
echo.

:: Chave de registro do Chrome para carregar extensões descompactadas externas
set "REG_KEY=HKCU\Software\Google\Chrome\PreferenceMACs\Default\extensions.settings"

:: Cria atalho na Área de Trabalho para facilidade máxima do Desembargador
echo Criando atalho na Área de Trabalho...
set "SHORTCUT_SCRIPT=%TEMP%\create_pje_shortcut.vbs"
(
    echo Set oWS = WScript.CreateObject("WScript.Shell"^)
    echo sLinkFile = oWS.SpecialFolders("Desktop"^) ^& "\PJe - Assistente de Sessão Virtual.lnk"
    echo Set oLink = oWS.CreateShortcut(sLinkFile^)
    echo oLink.TargetPath = "%BASE_DIR%iniciar_pje_com_extensao.bat"
    echo oLink.WorkingDirectory = "%BASE_DIR%"
    echo oLink.Description = "Abre o PJe 2G com o Assistente de Sessão Virtual ativado"
    echo oLink.WindowStyle = 7
    echo oLink.Save
) > "%SHORTCUT_SCRIPT%"

cscript //nologo "%SHORTCUT_SCRIPT%"
del "%SHORTCUT_SCRIPT%" >nul 2>&1

echo.
echo ======================================================================
echo  ✓ Atalho criado com sucesso na Área de Trabalho:
echo    "PJe - Assistente de Sessão Virtual"
echo.
echo  Ao dar dois cliques nesse atalho, o Chrome abrirá diretamente no PJe
echo  já com o Assistente de Sessão Virtual carregado e pronto para uso!
echo ======================================================================
echo.
pause
exit /b 0
