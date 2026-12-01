"""Gerenciador CDP puro (Chrome/Edge) sem extensões e sem banner de automação."""

from __future__ import annotations

import asyncio
import json
import logging
import os
import socket
import subprocess
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import websockets
from websockets.asyncio.client import ClientConnection, connect

from .bridge_scripts import build_cdp_injection_bundle
from .local_server import LocalBridgeServer
from .storage import LocalStorageManager, get_app_data_dir

log = logging.getLogger("assistente.cdp")


def find_browser_executable(preference: str = "auto") -> tuple[str, Path]:
    """Localiza o Chrome instalado (com fallback automático para Microsoft Edge)."""
    pf = os.environ.get("ProgramFiles", r"C:\Program Files")
    pf86 = os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")
    local_app = os.environ.get("LocalAppData", "")

    chrome_candidates = [
        Path(pf) / "Google" / "Chrome" / "Application" / "chrome.exe",
        Path(pf86) / "Google" / "Chrome" / "Application" / "chrome.exe",
        Path(local_app) / "Google" / "Chrome" / "Application" / "chrome.exe",
    ]
    edge_candidates = [
        Path(pf86) / "Microsoft" / "Edge" / "Application" / "msedge.exe",
        Path(pf) / "Microsoft" / "Edge" / "Application" / "msedge.exe",
        Path(local_app) / "Microsoft" / "Edge" / "Application" / "msedge.exe",
    ]

    if preference == "chrome":
        ordered = [("Google Chrome", p) for p in chrome_candidates]
    elif preference == "edge":
        ordered = [("Microsoft Edge", p) for p in edge_candidates]
    else:
        ordered = [("Google Chrome", p) for p in chrome_candidates] + [
            ("Microsoft Edge", p) for p in edge_candidates
        ]

    for name, candidate in ordered:
        if candidate.is_file():
            return name, candidate

    raise FileNotFoundError(
        "Nenhum navegador compatível encontrado (Google Chrome ou Microsoft Edge)."
    )


def find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def fetch_json_sync(url: str, timeout: float = 2.0) -> Any:
    req = urllib.request.Request(url, headers={"Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


@dataclass
class AttachedSession:
    session_id: str
    target_id: str
    target_type: str
    url: str = ""
    title: str = ""
    main_frame_id: str = ""
    # context_id -> {"frame_id": str, "is_default": bool, "is_top": bool}
    contexts: dict[int, dict[str, Any]] = field(default_factory=dict)


class CdpAssistenteHub:
    """Orquestra navegador real + CDP + servidor local + storage persistente."""

    def __init__(
        self,
        ext_dir: Path,
        initial_url: str,
        browser_preference: str = "auto",
        open_detached_on_start: bool = False,
        profile_dir: Path | None = None,
        storage: LocalStorageManager | None = None,
    ) -> None:
        self.ext_dir = ext_dir.resolve()
        self.initial_url = initial_url
        self.browser_preference = browser_preference
        self.open_detached_on_start = open_detached_on_start
        self.app_dir = get_app_data_dir()
        self.profile_dir = profile_dir or (self.app_dir / "browser_profile")
        self.session_meta_path = self.app_dir / "active_session.json"
        self.storage = storage or LocalStorageManager()

        self.server = LocalBridgeServer(self.ext_dir, self._handle_ws_request)
        self.browser_name: str = ""
        self.browser_exe: Path | None = None
        self.browser_proc: subprocess.Popen[bytes] | None = None
        self.cdp_port: int = 0
        self.cdp_ws: ClientConnection | None = None

        self._cdp_cmd_id = 0
        self._cdp_pending: dict[int, asyncio.Future[Any]] = {}
        self._page_msg_pending: dict[str, asyncio.Future[Any]] = {}
        self._sessions: dict[str, AttachedSession] = {}
        self._target_to_session: dict[str, str] = {}
        self._bundle_js: str = ""
        self._stop_event = asyncio.Event()
        self._bg_tasks: set[asyncio.Task[Any]] = set()

    def _spawn_task(self, coro: Any) -> asyncio.Task[Any]:
        task = asyncio.create_task(coro)
        self._bg_tasks.add(task)
        task.add_done_callback(self._bg_tasks.discard)
        return task

    async def _try_reuse_existing_session(self) -> bool:
        """Se o Assistente já estiver rodando no perfil dedicado, abre a URL nele e foca a janela."""
        if not self.session_meta_path.is_file():
            return False
        try:
            meta = json.loads(self.session_meta_path.read_text(encoding="utf-8"))
            cdp_port = int(meta.get("cdp_port", 0))
            if not cdp_port:
                return False
            info = await asyncio.to_thread(
                fetch_json_sync, f"http://127.0.0.1:{cdp_port}/json/version", 1.5
            )
            ws_url = info.get("webSocketDebuggerUrl")
            if not ws_url:
                return False

            target_url = self.initial_url
            if target_url == "__LOCAL_SIM__":
                http_port = int(meta.get("http_port", 0))
                if http_port:
                    target_url = f"http://localhost:{http_port}/ext/test_pje_simulacao.html"
                else:
                    return False

            async with connect(str(ws_url), max_size=4 * 1024 * 1024) as ws:
                await ws.send(
                    json.dumps(
                        {
                            "id": 1,
                            "method": "Target.createTarget",
                            "params": {"url": target_url},
                        }
                    )
                )
                resp_raw = await asyncio.wait_for(ws.recv(), timeout=3.0)
                resp = json.loads(resp_raw)
                tid = (resp.get("result") or {}).get("targetId")
                if tid:
                    await ws.send(
                        json.dumps(
                            {
                                "id": 2,
                                "method": "Target.activateTarget",
                                "params": {"targetId": tid},
                            }
                        )
                    )
                    await asyncio.wait_for(ws.recv(), timeout=2.0)
            return True
        except Exception:
            self._clear_session_meta()
            return False

    async def run(self) -> None:
        """Executa o ciclo completo do launcher até o usuário fechar o navegador."""
        if await self._try_reuse_existing_session():
            log.info("Sessão ativa do Assistente detectada; aba aberta e focada no navegador já em execução.")
            return

        self.browser_name, self.browser_exe = find_browser_executable(self.browser_preference)
        await self.server.start(port=0)
        log.info("Servidor local da Janela Independente ativo em %s", self.server.base_url)

        # Se initial_url usa o marcador __LOCAL_SIM__, aponta para o próprio servidor local
        if self.initial_url == "__LOCAL_SIM__":
            self.initial_url = f"{self.server.base_url}/ext/test_pje_simulacao.html"

        self._bundle_js = build_cdp_injection_bundle(self.ext_dir, self.server.base_url)

        self.cdp_port = find_free_port()
        self.profile_dir.mkdir(parents=True, exist_ok=True)

        launch_args = [
            str(self.browser_exe),
            f"--remote-debugging-port={self.cdp_port}",
            f"--user-data-dir={self.profile_dir}",
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-background-timer-throttling",
            "--disable-renderer-backgrounding",
            self.initial_url,
        ]

        log.info("Iniciando %s (sem extensões) na porta CDP %d...", self.browser_name, self.cdp_port)
        self.browser_proc = subprocess.Popen(
            launch_args,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

        try:
            ws_url = await self._wait_for_cdp_endpoint(timeout=20.0)
            self._write_session_meta()
            await self._connect_and_loop(ws_url)
        finally:
            await self.shutdown()

    def _write_session_meta(self) -> None:
        try:
            self.session_meta_path.write_text(
                json.dumps(
                    {
                        "cdp_port": self.cdp_port,
                        "http_port": self.server.port,
                        "browser_exe": str(self.browser_exe),
                        "pid": os.getpid(),
                    },
                    indent=2,
                ),
                encoding="utf-8",
            )
        except OSError:
            pass

    def _clear_session_meta(self) -> None:
        try:
            if self.session_meta_path.is_file():
                self.session_meta_path.unlink()
        except OSError:
            pass

    async def _wait_for_cdp_endpoint(self, timeout: float = 20.0) -> str:
        deadline = asyncio.get_running_loop().time() + timeout
        version_url = f"http://127.0.0.1:{self.cdp_port}/json/version"
        last_err: Exception | None = None
        while asyncio.get_running_loop().time() < deadline:
            if self.browser_proc and self.browser_proc.poll() is not None:
                raise RuntimeError(
                    f"O navegador ({self.browser_name}) encerrou antes de abrir o canal CDP."
                )
            try:
                info = await asyncio.to_thread(fetch_json_sync, version_url, 1.5)
                ws_url = info.get("webSocketDebuggerUrl")
                if ws_url:
                    return str(ws_url)
            except Exception as exc:
                last_err = exc
            await asyncio.sleep(0.25)
        raise TimeoutError(f"Não foi possível conectar ao CDP na porta {self.cdp_port}: {last_err}")

    async def _connect_and_loop(self, ws_url: str) -> None:
        async with connect(ws_url, max_size=16 * 1024 * 1024, ping_interval=20, ping_timeout=20) as ws:
            self.cdp_ws = ws
            reader_task = asyncio.create_task(self._cdp_reader_loop(ws))

            try:
                await self._send_cdp("Target.setDiscoverTargets", {"discover": True})
                await self._send_cdp(
                    "Target.setAutoAttach",
                    {
                        "autoAttach": True,
                        "waitForDebuggerOnStart": False,
                        "flatten": True,
                    },
                )

                # Garante anexo a quaisquer alvos já existentes antes do setAutoAttach
                targets_resp = await self._send_cdp("Target.getTargets")
                for t in targets_resp.get("targetInfos", []):
                    t_type = t.get("type")
                    t_id = t.get("targetId")
                    if t_type in ("page", "iframe") and t_id and t_id not in self._target_to_session:
                        try:
                            res = await self._send_cdp(
                                "Target.attachToTarget",
                                {"targetId": t_id, "flatten": True},
                            )
                            sid = res.get("sessionId")
                            if sid and sid not in self._sessions:
                                self._register_session(sid, t)
                                self._spawn_task(self._setup_session(sid))
                        except Exception:
                            pass

                if self.open_detached_on_start:
                    await asyncio.sleep(0.8)
                    await self.open_or_focus_detached_window()

                # Aguarda encerramento do navegador ou fechamento do WebSocket CDP
                await reader_task
            finally:
                if not reader_task.done():
                    reader_task.cancel()
                self.cdp_ws = None

    async def shutdown(self) -> None:
        self._stop_event.set()
        self._clear_session_meta()
        for fut in list(self._cdp_pending.values()):
            if not fut.done():
                fut.cancel()
        self._cdp_pending.clear()
        for fut in list(self._page_msg_pending.values()):
            if not fut.done():
                fut.cancel()
        self._page_msg_pending.clear()
        for task in list(self._bg_tasks):
            task.cancel()
        self._bg_tasks.clear()
        await self.server.stop()

    async def _send_cdp(
        self,
        method: str,
        params: dict[str, Any] | None = None,
        session_id: str | None = None,
        timeout: float = 10.0,
    ) -> dict[str, Any]:
        if self.cdp_ws is None:
            raise RuntimeError("Conexão CDP não está ativa.")
        self._cdp_cmd_id += 1
        cmd_id = self._cdp_cmd_id
        payload: dict[str, Any] = {"id": cmd_id, "method": method}
        if params:
            payload["params"] = params
        if session_id:
            payload["sessionId"] = session_id

        fut: asyncio.Future[Any] = asyncio.get_running_loop().create_future()
        self._cdp_pending[cmd_id] = fut
        try:
            await self.cdp_ws.send(json.dumps(payload))
            return await asyncio.wait_for(fut, timeout=timeout)
        finally:
            self._cdp_pending.pop(cmd_id, None)

    def _register_session(self, session_id: str, target_info: dict[str, Any]) -> AttachedSession:
        target_id = str(target_info.get("targetId", ""))
        sess = AttachedSession(
            session_id=session_id,
            target_id=target_id,
            target_type=str(target_info.get("type", "")),
            url=str(target_info.get("url", "")),
            title=str(target_info.get("title", "")),
            main_frame_id=target_id,
        )
        self._sessions[session_id] = sess
        if target_id:
            self._target_to_session[target_id] = session_id
        return sess

    async def _setup_session(self, session_id: str) -> None:
        sess = self._sessions.get(session_id)
        if not sess or sess.target_type not in ("page", "iframe"):
            return

        # Não injeta content_script em páginas internas do Chrome ou na própria Janela Independente
        if (
            sess.url.startswith("devtools://")
            or sess.url.startswith("chrome://")
            or "/janela_assistente.html" in sess.url
        ):
            return

        try:
            await self._send_cdp("Runtime.enable", session_id=session_id)
            await self._send_cdp("Page.enable", session_id=session_id)

            if sess.target_type == "page":
                # Auto-attach para iframes cross-origin (OOPIFs) dentro desta aba
                try:
                    await self._send_cdp(
                        "Target.setAutoAttach",
                        {
                            "autoAttach": True,
                            "waitForDebuggerOnStart": False,
                            "flatten": True,
                        },
                        session_id=session_id,
                    )
                except Exception:
                    pass

                try:
                    ft = await self._send_cdp("Page.getFrameTree", session_id=session_id)
                    frame_id = ft.get("frameTree", {}).get("frame", {}).get("id")
                    if frame_id:
                        sess.main_frame_id = str(frame_id)
                except Exception:
                    pass

            await self._send_cdp(
                "Runtime.addBinding",
                {"name": "__pjeBridgeSend"},
                session_id=session_id,
            )
            await self._send_cdp(
                "Page.addScriptToEvaluateOnNewDocument",
                {"source": self._bundle_js},
                session_id=session_id,
            )

            # Injeta também nos contextos já carregados (idempotente por flags JS)
            if sess.contexts:
                for ctx_id, meta in list(sess.contexts.items()):
                    if meta.get("is_default"):
                        await self._inject_into_context(session_id, ctx_id)
            else:
                await self._inject_into_context(session_id, None)
        except Exception as exc:
            log.debug("Setup parcial/encerrado para sessão %s (%s): %s", session_id, sess.url, exc)

    async def _inject_into_context(self, session_id: str, context_id: int | None) -> None:
        params: dict[str, Any] = {
            "expression": self._bundle_js,
            "silent": True,
        }
        if context_id is not None:
            params["contextId"] = context_id
        try:
            await self._send_cdp("Runtime.evaluate", params, session_id=session_id, timeout=5.0)
        except Exception:
            pass

    async def _cdp_reader_loop(self, ws: ClientConnection) -> None:
        try:
            async for raw in ws:
                try:
                    msg = json.loads(raw)
                except Exception:
                    continue

                if "id" in msg:
                    cmd_id = msg["id"]
                    fut = self._cdp_pending.get(cmd_id)
                    if fut and not fut.done():
                        if "error" in msg:
                            fut.set_exception(RuntimeError(str(msg["error"])))
                        else:
                            fut.set_result(msg.get("result", {}))
                    continue

                method = msg.get("method")
                params = msg.get("params") or {}
                session_id = msg.get("sessionId")
                self._handle_cdp_event(method, params, session_id)
        except websockets.exceptions.ConnectionClosed:
            log.info("Navegador fechado — encerrando Assistente de Sessão Virtual.")

    def _handle_cdp_event(self, method: str | None, params: dict[str, Any], session_id: str | None) -> None:
        if method == "Target.attachedToTarget":
            sid = params.get("sessionId")
            t_info = params.get("targetInfo") or {}
            if sid and t_info.get("type") in ("page", "iframe"):
                self._register_session(sid, t_info)
                self._spawn_task(self._setup_session(sid))
            return

        if method == "Target.detachedFromTarget":
            sid = params.get("sessionId")
            if sid and sid in self._sessions:
                old = self._sessions.pop(sid)
                if self._target_to_session.get(old.target_id) == sid:
                    self._target_to_session.pop(old.target_id, None)
            return

        if method == "Target.targetInfoChanged":
            t_info = params.get("targetInfo") or {}
            tid = t_info.get("targetId")
            sid = self._target_to_session.get(tid) if tid else None
            if sid and sid in self._sessions:
                sess = self._sessions[sid]
                if "url" in t_info:
                    sess.url = str(t_info["url"])
                if "title" in t_info:
                    sess.title = str(t_info["title"])
            return

        if not session_id or session_id not in self._sessions:
            return
        sess = self._sessions[session_id]

        if method == "Runtime.executionContextCreated":
            ctx = params.get("context") or {}
            ctx_id = ctx.get("id")
            aux = ctx.get("auxData") or {}
            if isinstance(ctx_id, int):
                frame_id = str(aux.get("frameId", ""))
                is_default = bool(aux.get("isDefault", False))
                is_top = bool(is_default and frame_id and frame_id == sess.main_frame_id)
                sess.contexts[ctx_id] = {
                    "frame_id": frame_id,
                    "is_default": is_default,
                    "is_top": is_top,
                }
            return

        if method == "Runtime.executionContextDestroyed":
            ctx_id = params.get("executionContextId")
            if isinstance(ctx_id, int):
                sess.contexts.pop(ctx_id, None)
            return

        if method == "Runtime.executionContextsCleared":
            sess.contexts.clear()
            return

        if method == "Runtime.bindingCalled" and params.get("name") == "__pjeBridgeSend":
            raw_payload = params.get("payload", "")
            ctx_id = params.get("executionContextId")
            self._spawn_task(self._handle_cdp_binding(session_id, ctx_id, raw_payload))

    async def _send_to_cdp_context(
        self, session_id: str, context_id: int | None, message: dict[str, Any]
    ) -> None:
        expr = f"window.__pjeBridgeReceive && window.__pjeBridgeReceive({json.dumps(message, ensure_ascii=False)})"
        params: dict[str, Any] = {"expression": expr, "silent": True}
        if context_id is not None:
            params["contextId"] = context_id
        try:
            await self._send_cdp("Runtime.evaluate", params, session_id=session_id, timeout=5.0)
        except Exception:
            pass

    async def _broadcast_storage_changes(self, changes: dict[str, dict[str, Any]]) -> None:
        if not changes:
            return
        event_msg = {"type": "STORAGE_CHANGED", "area": "local", "changes": changes}
        await self.server.broadcast(event_msg)

        for sid, sess in list(self._sessions.items()):
            if sess.target_type not in ("page", "iframe"):
                continue
            default_ctxs = [cid for cid, meta in sess.contexts.items() if meta.get("is_default")]
            if default_ctxs:
                for cid in default_ctxs:
                    self._spawn_task(self._send_to_cdp_context(sid, cid, event_msg))
            else:
                self._spawn_task(self._send_to_cdp_context(sid, None, event_msg))

    async def _handle_cdp_binding(
        self, session_id: str, context_id: int | None, raw_payload: str
    ) -> None:
        try:
            data = json.loads(raw_payload)
        except Exception:
            return
        if not isinstance(data, dict):
            return

        msg_type = data.get("type")
        req_id = data.get("reqId")

        if msg_type == "MSG_RESPONSE" and req_id:
            fut = self._page_msg_pending.get(str(req_id))
            if fut and not fut.done():
                if data.get("unhandled"):
                    fut.set_result({"unhandled": True})
                else:
                    fut.set_result({"response": data.get("response")})
            return

        result: Any = None
        error: str | None = None

        try:
            if msg_type == "STORAGE_GET":
                result = self.storage.get(data.get("keys"))
            elif msg_type == "STORAGE_SET":
                changes = self.storage.set(data.get("items") or {})
                if changes:
                    await self._broadcast_storage_changes(changes)
                result = None
            elif msg_type == "RUNTIME_SEND_MESSAGE":
                result = await self._handle_runtime_message(data.get("message") or {})
            else:
                error = f"Tipo de mensagem desconhecido: {msg_type}"
        except Exception as exc:
            error = str(exc)

        if req_id is not None:
            reply: dict[str, Any] = {"type": "RESPONSE", "reqId": req_id}
            if error is not None:
                reply["error"] = error
            else:
                reply["result"] = result
            await self._send_to_cdp_context(session_id, context_id, reply)

    async def _handle_runtime_message(self, message: dict[str, Any]) -> Any:
        action = message.get("action")

        if action == "GET_CONFIG":
            return {"status": "ok", "config": self.storage.get_full_config()}

        if action == "SAVE_LOG_ENTRY":
            changes = self.storage.save_log_entry(message.get("entry"))
            if changes:
                await self._broadcast_storage_changes(changes)
            return {"status": "ok"}

        if action == "OPEN_DETACHED_WINDOW":
            return await self.open_or_focus_detached_window()

        # Broadcast da aba do PJe -> Janela Independente (PJE_STATE_CHANGE, PJE_CONFIRM_PLAN, PJE_CONFIRM_HIDE)
        await self.server.broadcast({"type": "RUNTIME_MESSAGE", "message": message})
        return {"status": "ok"}

    async def open_or_focus_detached_window(self) -> dict[str, Any]:
        """Abre a Janela Independente em modo --app (ou foca se já estiver aberta)."""
        for sid, sess in list(self._sessions.items()):
            if sess.target_type == "page" and "/janela_assistente.html" in sess.url:
                try:
                    await self._send_cdp("Page.bringToFront", session_id=sid)
                    return {"status": "ok", "reopened": False}
                except Exception:
                    pass

        if self.browser_exe is None:
            return {"status": "error", "error": "Navegador não inicializado"}

        detached_url = f"{self.server.base_url}/janela_assistente.html"
        subprocess.Popen(
            [
                str(self.browser_exe),
                f"--user-data-dir={self.profile_dir}",
                f"--app={detached_url}",
                "--window-size=490,840",
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        return {"status": "ok", "reopened": True}

    def _list_tabs_for_query(self) -> list[dict[str, Any]]:
        tabs: list[dict[str, Any]] = []
        for sess in self._sessions.values():
            if sess.target_type != "page":
                continue
            if not sess.url or sess.url.startswith("devtools://") or sess.url.startswith("chrome://"):
                continue
            if "/janela_assistente.html" in sess.url:
                continue
            tabs.append(
                {
                    "id": sess.target_id,
                    "url": sess.url,
                    "title": sess.title or sess.url,
                    "active": True,
                }
            )
        return tabs

    async def _send_message_to_tab(self, tab_id: str, message: dict[str, Any]) -> dict[str, Any]:
        sid = self._target_to_session.get(str(tab_id))
        if not sid or sid not in self._sessions:
            return {"error": "Aba do PJe não localizada."}
        sess = self._sessions[sid]

        # Prioriza o contexto default do frame principal (onde o painel + listener onMessage residem)
        top_ctx_id: int | None = None
        for cid, meta in sess.contexts.items():
            if meta.get("is_top"):
                top_ctx_id = cid
                break
        if top_ctx_id is None:
            for cid, meta in sess.contexts.items():
                if meta.get("is_default"):
                    top_ctx_id = cid
                    break

        req_id = f"tabmsg-{id(message)}-{asyncio.get_running_loop().time():.6f}"
        fut: asyncio.Future[Any] = asyncio.get_running_loop().create_future()
        self._page_msg_pending[req_id] = fut
        try:
            await self._send_to_cdp_context(
                sid,
                top_ctx_id,
                {"type": "RUNTIME_MESSAGE", "reqId": req_id, "message": message},
            )
            outcome = await asyncio.wait_for(fut, timeout=4.0)
            if outcome.get("unhandled"):
                return {"error": "Nenhum receptor respondeu na aba do PJe."}
            return {"result": outcome.get("response")}
        except asyncio.TimeoutError:
            return {"error": "Timeout ao comunicar com a aba do PJe."}
        finally:
            self._page_msg_pending.pop(req_id, None)

    async def _handle_ws_request(self, data: dict[str, Any]) -> dict[str, Any]:
        msg_type = data.get("type")

        if msg_type == "STORAGE_GET":
            return {"result": self.storage.get(data.get("keys"))}

        if msg_type == "STORAGE_SET":
            changes = self.storage.set(data.get("items") or {})
            if changes:
                await self._broadcast_storage_changes(changes)
            return {"result": None}

        if msg_type == "TABS_QUERY":
            return {"result": self._list_tabs_for_query()}

        if msg_type == "TABS_SEND_MESSAGE":
            tab_id = data.get("tabId")
            message = data.get("message") or {}
            return await self._send_message_to_tab(str(tab_id), message)

        if msg_type == "RUNTIME_SEND_MESSAGE":
            res = await self._handle_runtime_message(data.get("message") or {})
            return {"result": res}

        return {"error": f"Comando WebSocket não suportado: {msg_type}"}
