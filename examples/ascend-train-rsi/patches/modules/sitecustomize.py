"""RSI patch loader.

Every module in /opt/ascend-train-rsi/rsi_patches/ named NN_*.py is imported in name
order at interpreter start, so a candidate change lives in exactly one file and is
enabled by its presence, disabled by deleting it (or renamed with a leading '_').
/opt/ascend-train-rsi is on PYTHONPATH because train_eval.sh puts it there.
"""
import importlib
import os
import sys

_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "rsi_patches")

if os.path.isdir(_DIR) and _DIR not in sys.path:
    sys.path.insert(0, _DIR)

for _name in sorted(os.listdir(_DIR)) if os.path.isdir(_DIR) else []:
    if _name.startswith("_") or not _name.endswith(".py"):
        continue
    try:
        importlib.import_module(_name[:-3])
    except Exception as _exc:  # a broken patch must not take the interpreter down
        print(f"[rsi] patch {_name} failed: {_exc!r}", file=sys.stderr)
