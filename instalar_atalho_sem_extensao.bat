@echo off
title Assistente de Sessao Virtual - Instalar Atalho (Sem Extensao)

set "BASE_DIR=%~dp0"
set "TARGET_PATH=%BASE_DIR%dist\AssistenteSessaoVirtual.exe"
set "WORK_DIR=%BASE_DIR%dist"
set "WIN_STYLE=1"

if not exist "%TARGET_PATH%" (
    if exist "%BASE_DIR%AssistenteSessaoVirtual.exe" (
        set "TARGET_PATH=%BASE_DIR%AssistenteSessaoVirtual.exe"
        set "WORK_DIR=%BASE_DIR%"
    ) else (
        set "TARGET_PATH=%BASE_DIR%iniciar_assistente_sem_extensao.bat"
        set "WORK_DIR=%BASE_DIR%"
        set "WIN_STYLE=7"
    )
)

echo ======================================================================
echo   Assistente de Sessao Virtual - Atalho na Area de Trabalho
echo ======================================================================
echo.
echo Alvo selecionado: "%TARGET_PATH%"
echo.

set "SHORTCUT_SCRIPT=%TEMP%\create_assistente_standalone_shortcut.vbs"
(
    echo Set oWS = WScript.CreateObject("WScript.Shell"^)
    echo sLinkFile = oWS.SpecialFolders("Desktop"^) ^& "\Assistente de Sessao Virtual (PJe).lnk"
    echo Set oLink = oWS.CreateShortcut(sLinkFile^)
    echo oLink.TargetPath = "%TARGET_PATH%"
    echo oLink.WorkingDirectory = "%WORK_DIR%"
    echo oLink.Description = "Abre o PJe 2G com o Assistente de Sessao Virtual (sem extensao Chrome)"
    echo oLink.WindowStyle = %WIN_STYLE%
    echo oLink.Save
) > "%SHORTCUT_SCRIPT%"

cscript //nologo "%SHORTCUT_SCRIPT%"
del "%SHORTCUT_SCRIPT%" >nul 2>&1

echo ======================================================================
echo  [OK] Atalho criado na Area de Trabalho:
echo       "Assistente de Sessao Virtual (PJe)"
echo.
echo  Nao depende de extensoes no Chrome e mantem seus dados salvos em:
echo       %%LOCALAPPDATA%%\AssistenteSessaoVirtual\
echo ======================================================================
echo.
pause
exit /b 0
