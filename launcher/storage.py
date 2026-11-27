"""Persistência local compatível com chrome.storage.local em %LOCALAPPDATA%."""

from __future__ import annotations

import copy
import json
import os
from pathlib import Path
from typing import Any

DEFAULT_SETTINGS: dict[str, Any] = {
    "trustedRelatores": [
        "Des. Joséfison Silva Oliveira",
        "José Fison",
        "Jose Fison",
        "Des. Paulo Alberto Nunes Chenaud",
        "Paulo Alberto Nunes Chenaud",
    ],
    "delayVoteMs": 1600,
    "pauseBatchMs": 2000,
    "batchSize": 2,
    "soundAlerts": True,
    "autoScroll": True,
    "highlightRows": True,
    "lotacoes": [
        "2ª Câmara Cível",
        "Seção Cível de Direito Público",
        "Tribunal Pleno",
    ],
    "divergenciaKeywords": ["divergência", "divergencia", "divergente"],
    "vistaKeywords": ["pedido de vista", "vista", "com vista"],
    "destaqueKeywords": ["destaque", "com destaque", "pedido de destaque"],
    "retiradaKeywords": ["retirada de pauta", "retirado de pauta", "retirar de pauta"],
    "emergencyHaltKeywords": [
        "503",
        "service temporarily unavailable",
        "assinatura digital",
        "certificado",
        "digite o pin",
        "senha do token",
        "pjeoffice",
    ],
}


def get_app_data_dir() -> Path:
    """Retorna %LOCALAPPDATA%\\AssistenteSessaoVirtual (ou fallback no home)."""
    base = os.environ.get("LOCALAPPDATA") or os.environ.get("APPDATA") or str(Path.home())
    app_dir = Path(base) / "AssistenteSessaoVirtual"
    app_dir.mkdir(parents=True, exist_ok=True)
    return app_dir


class LocalStorageManager:
    """Gerencia o arquivo storage.json com semântica idêntica ao chrome.storage.local."""

    def __init__(self, storage_path: Path | None = None) -> None:
        self.storage_path = storage_path or (get_app_data_dir() / "storage.json")
        self.storage_path.parent.mkdir(parents=True, exist_ok=True)
        self._data: dict[str, Any] = {}
        self._load_or_init()

    def _load_or_init(self) -> None:
        loaded: dict[str, Any] = {}
        if self.storage_path.exists():
            try:
                raw = self.storage_path.read_text(encoding="utf-8")
                parsed = json.loads(raw)
                if isinstance(parsed, dict):
                    loaded = parsed
            except Exception:
                # Mantém backup corrompido sem quebrar o arranque
                backup = self.storage_path.with_suffix(".corrompido.json")
                try:
                    self.storage_path.replace(backup)
                except OSError:
                    pass

        changed = False
        for key, val in DEFAULT_SETTINGS.items():
            if key not in loaded:
                loaded[key] = copy.deepcopy(val)
                changed = True

        self._data = loaded
        if changed or not self.storage_path.exists():
            self._save_atomic()

    def _save_atomic(self) -> None:
        tmp_path = self.storage_path.with_suffix(".json.tmp")
        payload = json.dumps(self._data, ensure_ascii=False, indent=2)
        tmp_path.write_text(payload, encoding="utf-8")
        os.replace(tmp_path, self.storage_path)

    def get(self, keys: Any = None) -> dict[str, Any]:
        """Emula chrome.storage.local.get(keys)."""
        if keys is None:
            return copy.deepcopy(self._data)
        if isinstance(keys, str):
            return {keys: copy.deepcopy(self._data[keys])} if keys in self._data else {}
        if isinstance(keys, list):
            return {k: copy.deepcopy(self._data[k]) for k in keys if isinstance(k, str) and k in self._data}
        if isinstance(keys, dict):
            result: dict[str, Any] = {}
            for k, default_val in keys.items():
                if k in self._data:
                    result[k] = copy.deepcopy(self._data[k])
                else:
                    result[k] = copy.deepcopy(default_val)
            return result
        return copy.deepcopy(self._data)

    def set(self, items: dict[str, Any]) -> dict[str, dict[str, Any]]:
        """Emula chrome.storage.local.set(items) e retorna dict de changes."""
        if not isinstance(items, dict):
            return {}
        changes: dict[str, dict[str, Any]] = {}
        for key, new_val in items.items():
            had_old = key in self._data
            old_val = self._data.get(key)
            if not had_old or old_val != new_val:
                entry: dict[str, Any] = {"newValue": copy.deepcopy(new_val)}
                if had_old:
                    entry["oldValue"] = copy.deepcopy(old_val)
                changes[key] = entry
                self._data[key] = copy.deepcopy(new_val)
        if changes:
            self._save_atomic()
        return changes

    def get_full_config(self) -> dict[str, Any]:
        merged = copy.deepcopy(DEFAULT_SETTINGS)
        merged.update(copy.deepcopy(self._data))
        return merged

    def save_log_entry(self, entry: Any) -> dict[str, dict[str, Any]]:
        logs = list(self._data.get("sessionLogs") or [])
        logs.insert(0, entry)
        if len(logs) > 500:
            logs = logs[:500]
        return self.set({"sessionLogs": logs})

