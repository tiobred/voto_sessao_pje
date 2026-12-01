"""Gera pacote portátil do Assistente de Sessão Virtual SEM PyInstaller.

Usa exclusivamente:
- Python Embeddable oficial da Python Software Foundation (assinado digitalmente);
- Biblioteca `websockets` em modo 100% Python puro (sem binários .pyd de terceiros);
- Código-fonte aberto (.py / .js / .css / .html) auditável pela TI.

Saída:
- dist_portatil/AssistenteSessaoVirtual/
- dist_portatil/AssistenteSessaoVirtual_Portatil.zip
"""

from __future__ import annotations

import shutil
import sys
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PYTHON_VERSION = "3.12.8"
PYTHON_EMBED_URL = f"https://www.python.org/ftp/python/{PYTHON_VERSION}/python-{PYTHON_VERSION}-embed-amd64.zip"
CACHE_DIR = ROOT / "build" / "python_embed_cache"
OUT_BASE = ROOT / "dist_portatil"
APP_DIR = OUT_BASE / "AssistenteSessaoVirtual"
ZIP_PATH = OUT_BASE / "AssistenteSessaoVirtual_Portatil.zip"


def download_python_embed() -> Path:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    zip_file = CACHE_DIR / f"python-{PYTHON_VERSION}-embed-amd64.zip"
    if zip_file.is_file() and zip_file.stat().st_size > 5_000_000:
        print(f"[1/6] Usando cache oficial do Python {PYTHON_VERSION}: {zip_file.name}")
        return zip_file

    print(f"[1/6] Baixando Python Embeddable oficial ({PYTHON_VERSION}) de python.org...")
    urllib.request.urlretrieve(PYTHON_EMBED_URL, zip_file)
    print(f"      Download concluído ({zip_file.stat().st_size / (1024 * 1024):.2f} MB)")
    return zip_file


def extract_python_runtime(embed_zip: Path, runtime_dir: Path) -> None:
    print(f"[2/6] Extraindo runtime oficial assinado em {runtime_dir}...")
    runtime_dir.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(embed_zip, "r") as zf:
        zf.extractall(runtime_dir)

    # Ajusta python312._pth para incluir a pasta raiz do app (..) e site-packages
    pth_files = list(runtime_dir.glob("python*._pth"))
    if not pth_files:
        raise RuntimeError("Arquivo python*._pth não encontrado no pacote embeddable.")
    pth_file = pth_files[0]
    lines = [ln.strip() for ln in pth_file.read_text(encoding="utf-8").splitlines() if ln.strip()]
    new_lines: list[str] = []
    for ln in lines:
        if ln == "#import site":
            new_lines.append("import site")
        else:
            new_lines.append(ln)
    for extra in ("..", "site-packages"):
        if extra not in new_lines:
            new_lines.append(extra)
    pth_file.write_text("\r\n".join(new_lines) + "\r\n", encoding="utf-8")


def copy_pure_python_websockets(runtime_dir: Path) -> None:
    print("[3/6] Copiando biblioteca 'websockets' em modo 100% Python puro (sem .pyd de terceiros)...")
    import websockets  # type: ignore

    ws_src = Path(websockets.__file__).resolve().parent
    ws_dst = runtime_dir / "site-packages" / "websockets"
    ws_dst.parent.mkdir(parents=True, exist_ok=True)

    def _ignore(directory: str, names: list[str]) -> set[str]:
        ignored: set[str] = set()
        for name in names:
            # Ignora caches e binários nativos opcionais (.pyd/.so/.c) para manter 0 binários não assinados
            if name == "__pycache__" or name.endswith((".pyc", ".pyo", ".pyd", ".so", ".c")):
                ignored.add(name)
        return ignored

    shutil.copytree(ws_src, ws_dst, ignore=_ignore)


def copy_app_sources(app_dir: Path) -> None:
    print("[4/6] Copiando código-fonte aberto do Assistente (launcher + extensao_chrome)...")
    shutil.copy2(ROOT / "assistente_launcher.py", app_dir / "assistente_launcher.py")

    shutil.copytree(
        ROOT / "launcher",
        app_dir / "launcher",
        ignore=shutil.ignore_patterns("__pycache__", "*.pyc", "*.pyo"),
    )
    shutil.copytree(
        ROOT / "extensao_chrome",
        app_dir / "extensao_chrome",
        ignore=shutil.ignore_patterns("__pycache__", "*.pyc", "*.pyo"),
    )


def write_crlf_ascii(path: Path, text: str) -> None:
    normalized = text.replace("\r\n", "\n").replace("\n", "\r\n")
    path.write_bytes(normalized.encode("ascii"))


def write_crlf_utf8(path: Path, text: str) -> None:
    normalized = text.replace("\r\n", "\n").replace("\n", "\r\n")
    path.write_bytes(normalized.encode("utf-8"))


def write_helper_scripts(app_dir: Path) -> None:
    print("[5/6] Criando inicializadores e instruções de uso...")

    iniciar_bat = """@echo off
title Assistente de Sessao Virtual (PJe TJBA)
cd /d "%~dp0"
start "" "%~dp0runtime\\pythonw.exe" "%~dp0assistente_launcher.py" %*
exit /b 0
"""
    write_crlf_ascii(app_dir / "Iniciar Assistente (PJe).bat", iniciar_bat)

    atalho_bat = '''@echo off
title Assistente de Sessao Virtual - Criar Atalho na Area de Trabalho
set "APP_DIR=%~dp0"
if "%APP_DIR:~-1%"=="\\" set "APP_DIR=%APP_DIR:~0,-1%"

set "PYTHONW=%APP_DIR%\\runtime\\pythonw.exe"
set "SCRIPT=%APP_DIR%\\assistente_launcher.py"
set "ICON=%APP_DIR%\\extensao_chrome\\icons\\icon.ico"

if not exist "%PYTHONW%" (
    echo [ERRO] Arquivo runtime\\pythonw.exe nao encontrado.
    echo Certifique-se de ter extraido TODOS os arquivos do ZIP antes de executar.
    pause
    exit /b 1
)

set "VBS=%TEMP%\\criar_atalho_assistente_pje.vbs"
(
    echo Set oWS = WScript.CreateObject("WScript.Shell"^)
    echo sLink = oWS.SpecialFolders("Desktop"^) ^& "\\Assistente de Sessao Virtual (PJe).lnk"
    echo Set oLink = oWS.CreateShortcut(sLink^)
    echo oLink.TargetPath = "%PYTHONW%"
    echo oLink.Arguments = """%SCRIPT%"""
    echo oLink.WorkingDirectory = "%APP_DIR%"
    echo oLink.Description = "Abre o PJe 2G com o Assistente de Sessao Virtual (sem extensao Chrome)"
    echo If CreateObject("Scripting.FileSystemObject"^).FileExists("%ICON%"^) Then
    echo     oLink.IconLocation = "%ICON%, 0"
    echo End If
    echo oLink.Save
) > "%VBS%"

cscript //nologo "%VBS%"
del "%VBS%" >nul 2>&1

echo ======================================================================
echo  [OK] Atalho criado com sucesso na Area de Trabalho!
echo       "Assistente de Sessao Virtual (PJe)"
echo.
echo  Basta dar dois cliques no icone da Area de Trabalho para abrir o PJe.
echo ======================================================================
echo.
pause
exit /b 0
'''
    write_crlf_ascii(app_dir / "Criar Atalho na Area de Trabalho.bat", atalho_bat)

    leiame = f"""ASSISTENTE DE SESSAO VIRTUAL - PJe 2G (TJBA)
Pacote Portatil com Python Oficial Assinado (Sem PyInstaller / Sem Extensao Chrome)
====================================================================================

COMO INSTALAR E USAR (3 PASSOS):

1. Extraia TODA esta pasta para um local fixo no seu computador
   (exemplo: C:\\Users\\SeuUsuario\\Documentos\\AssistenteSessaoVirtual).
   Nao execute diretamente de dentro do arquivo .zip.

2. De dois cliques em "Criar Atalho na Area de Trabalho.bat".
   Isso criara o icone "Assistente de Sessao Virtual (PJe)" na Area de Trabalho.

3. Para usar no dia a dia, de dois cliques no icone da Area de Trabalho
   (ou em "Iniciar Assistente (PJe).bat").
   O navegador Chrome (ou Edge) abrira direto no PJe 2G com o assistente ativo,
   sem instalar nenhuma extensao em chrome://extensions.

ONDE FICAM SALVOS SEUS CRITERIOS E HISTORICO:
- Em %LOCALAPPDATA%\\AssistenteSessaoVirtual\\storage.json
- Mesmo ao atualizar esta pasta no futuro, seus criterios e relatores permanecem salvos.

NOTA DE TRANSPARENCIA PARA A TI / SEGURANCA:
- Nenhum executavel empacotado/nao assinado e utilizado neste pacote.
- Todos os binarios em runtime\\ pertencem ao Python {PYTHON_VERSION} Embeddable oficial
  baixado de python.org (assinados digitalmente pela Python Software Foundation).
- Todo o codigo da aplicacao (assistente_launcher.py, launcher\\ e extensao_chrome\\)
  esta em texto aberto para auditoria direta.
"""
    write_crlf_utf8(app_dir / "LEIA-ME.txt", leiame)


def build_zip(app_dir: Path, zip_path: Path) -> None:
    print(f"[6/6] Gerando arquivo ZIP pronto para envio: {zip_path.name}...")
    if zip_path.exists():
        zip_path.unlink()
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for file_path in sorted(app_dir.rglob("*")):
            if file_path.is_file():
                arcname = Path(app_dir.name) / file_path.relative_to(app_dir)
                zf.write(file_path, arcname)
    size_mb = zip_path.stat().st_size / (1024 * 1024)
    print(f"\n[OK] Pacote portatil gerado com sucesso!")
    print(f"     Pasta: {app_dir}")
    print(f"     ZIP:   {zip_path} ({size_mb:.2f} MB)")


def main() -> int:
    embed_zip = download_python_embed()

    if APP_DIR.exists():
        shutil.rmtree(APP_DIR)
    APP_DIR.mkdir(parents=True, exist_ok=True)

    runtime_dir = APP_DIR / "runtime"
    extract_python_runtime(embed_zip, runtime_dir)
    copy_pure_python_websockets(runtime_dir)
    copy_app_sources(APP_DIR)
    write_helper_scripts(APP_DIR)
    build_zip(APP_DIR, ZIP_PATH)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
