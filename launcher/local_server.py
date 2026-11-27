"""Servidor HTTP + WebSocket local em 127.0.0.1 para a Janela Independente e mocks."""

from __future__ import annotations

import asyncio
import json
import logging
import mimetypes
from http import HTTPStatus
from pathlib import Path
from typing import Any, Awaitable, Callable
from urllib.parse import unquote, urlsplit

import websockets
from websockets.asyncio.server import Server, ServerConnection, serve
from websockets.datastructures import Headers
from websockets.http11 import Request, Response

from .bridge_scripts import build_ws_shim_js

WsDispatchFn = Callable[[dict[str, Any]], Awaitable[dict[str, Any]]]

_ws_server_logger = logging.getLogger("assistente.ws_internal")
_ws_server_logger.setLevel(logging.CRITICAL)


class LocalBridgeServer:
    """Serve janela_assistente.html, assets de extensao_chrome/ e WebSocket /ws."""

    def __init__(self, ext_dir: Path, on_ws_request: WsDispatchFn) -> None:
        self.ext_dir = ext_dir.resolve()
        self.on_ws_request = on_ws_request
        self._server: Server | None = None
        self._clients: set[ServerConnection] = set()
        self._ws_shim_bytes = build_ws_shim_js().encode("utf-8")
        self.port: int = 0

    @property
    def base_url(self) -> str:
        return f"http://localhost:{self.port}"

    async def start(self, port: int = 0) -> int:
        self._server = await serve(
            self._handle_ws,
            host="127.0.0.1",
            port=port,
            process_request=self._process_http_request,
            max_size=16 * 1024 * 1024,
            logger=_ws_server_logger,
        )
        sockets = self._server.sockets
        if sockets:
            self.port = int(sockets[0].getsockname()[1])
        return self.port

    async def stop(self) -> None:
        for client in list(self._clients):
            try:
                await client.close()
            except Exception:
                pass
        self._clients.clear()
        if self._server is not None:
            self._server.close()
            await self._server.wait_closed()
            self._server = None

    async def broadcast(self, payload: dict[str, Any]) -> None:
        if not self._clients:
            return
        text = json.dumps(payload, ensure_ascii=False)
        stale: list[ServerConnection] = []
        for client in list(self._clients):
            try:
                await client.send(text)
            except Exception:
                stale.append(client)
        for client in stale:
            self._clients.discard(client)

    async def _handle_ws(self, websocket: ServerConnection) -> None:
        self._clients.add(websocket)
        try:
            async for raw_msg in websocket:
                try:
                    data = json.loads(raw_msg)
                except Exception:
                    continue
                if not isinstance(data, dict):
                    continue
                req_id = data.get("reqId")
                try:
                    resp = await self.on_ws_request(data)
                except Exception as exc:
                    resp = {"error": str(exc)}
                if req_id is not None:
                    out = {"type": "RESPONSE", "reqId": req_id}
                    if "error" in resp:
                        out["error"] = resp["error"]
                    else:
                        out["result"] = resp.get("result")
                    try:
                        await websocket.send(json.dumps(out, ensure_ascii=False))
                    except Exception:
                        break
        finally:
            self._clients.discard(websocket)

    def _make_response(self, status: HTTPStatus, body: bytes, content_type: str) -> Response:
        headers = Headers(
            [
                ("Content-Type", content_type),
                ("Content-Length", str(len(body))),
                ("Connection", "close"),
                ("Cache-Control", "no-store, no-cache, must-revalidate"),
                ("Access-Control-Allow-Origin", "*"),
            ]
        )
        return Response(status.value, status.phrase, headers, body)

    def _safe_resolve_ext_file(self, rel_path: str) -> Path | None:
        clean = unquote(rel_path).lstrip("/")
        candidate = (self.ext_dir / clean).resolve()
        try:
            candidate.relative_to(self.ext_dir)
        except ValueError:
            return None
        if candidate.is_file():
            return candidate
        return None

    async def _process_http_request(
        self, connection: ServerConnection, request: Request
    ) -> Response | None:
        path = urlsplit(request.path).path

        # Upgrade para WebSocket apenas em /ws
        if path == "/ws":
            return None

        if path == "/health":
            return self._make_response(HTTPStatus.OK, b'{"status":"ok"}', "application/json; charset=utf-8")

        if path == "/bridge/chrome_shim_ws.js":
            return self._make_response(
                HTTPStatus.OK, self._ws_shim_bytes, "application/javascript; charset=utf-8"
            )

        # Janela Independente: injeta o shim WebSocket antes de janela_assistente.js
        if path in ("/", "/janela_assistente.html", "/ext/janela_assistente.html"):
            html_file = self.ext_dir / "janela_assistente.html"
            if not html_file.is_file():
                return self._make_response(HTTPStatus.NOT_FOUND, b"janela_assistente.html nao encontrado", "text/plain")
            html = html_file.read_text(encoding="utf-8")
            shim_tag = '<script src="/bridge/chrome_shim_ws.js"></script>\n  <script src="janela_assistente.js"></script>'
            if '<script src="janela_assistente.js"></script>' in html:
                html = html.replace('<script src="janela_assistente.js"></script>', shim_tag, 1)
            else:
                html = html.replace("</body>", f'  <script src="/bridge/chrome_shim_ws.js"></script>\n</body>', 1)
            return self._make_response(HTTPStatus.OK, html.encode("utf-8"), "text/html; charset=utf-8")

        # Arquivos estáticos da extensão (CSS, JS, ícones, páginas de simulação)
        rel = path[5:] if path.startswith("/ext/") else path.lstrip("/")
        target = self._safe_resolve_ext_file(rel)
        if target is None:
            return self._make_response(HTTPStatus.NOT_FOUND, b"Not Found", "text/plain; charset=utf-8")

        mime, _ = mimetypes.guess_type(str(target))
        if not mime:
            mime = "application/octet-stream"
        if mime.startswith("text/") or mime in ("application/javascript", "application/json"):
            mime = f"{mime}; charset=utf-8"
        return self._make_response(HTTPStatus.OK, target.read_bytes(), mime)
