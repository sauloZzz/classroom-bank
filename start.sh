#!/usr/bin/env bash
# Classroom Bank - start on Linux / macOS
cd "$(dirname "$(readlink -f "$0")")" || exit 1

if [ -x ".venv/bin/python" ]; then
    PY=".venv/bin/python"
else
    PY="python3"
fi

if command -v systemctl >/dev/null 2>&1 && ! systemctl is-active --quiet pcscd.socket && ! systemctl is-active --quiet pcscd.service; then
    echo "Warning: the pcscd service is not running. Start it with:"
    echo "  sudo systemctl enable --now pcscd.socket"
fi

exec "$PY" server.py
