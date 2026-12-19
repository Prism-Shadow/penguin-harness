#!/usr/bin/env bash
# Fixed evaluator for the Ascend training RSI loop.
# Usage: train_eval.sh <tag> [extra train_step.py args...]
# Prints one JSON line on stdout. Everything below is fixed; only the
# candidate's own source/config changes may alter what is measured.
set -uo pipefail

TAG=${1:?usage: train_eval.sh <tag>}
shift || true
ROOT=/opt/ascend-train-rsi
MODEL=/opt/models/Qwen3.8-27B-bf16
LOG="$ROOT/logs/$TAG.log"
mkdir -p "$ROOT/logs"

PY=/opt/miniconda3/envs/ascend/bin/python
TORCHRUN=/opt/miniconda3/envs/ascend/bin/torchrun

pkill -f "train_step.py" 2>/dev/null || true
sleep 2

source /usr/local/Ascend/cann/set_env.sh
export ASCEND_RT_VISIBLE_DEVICES=0,1
export HCCL_CONNECT_TIMEOUT=600
export PYTHONPATH="$ROOT:${PYTHONPATH:-}"

timeout 1200 "$TORCHRUN" --nproc_per_node=2 --master_port=29511 \
  "$ROOT/train_step.py" \
  --model "$MODEL" \
  --steps 8 --warmup 2 --seq-len 1024 --micro-batch 1 --grad-accum 1 \
  --lora-r 16 --lora-alpha 32 "$@" \
  > "$LOG" 2>&1
rc=$?

if [ $rc -ne 0 ]; then
  echo "{\"status\":\"crash\",\"tag\":\"$TAG\",\"rc\":$rc}"
  exit 0
fi

grep -o '{"status".*}' "$LOG" | tail -1 || echo "{\"status\":\"crash\",\"tag\":\"$TAG\",\"reason\":\"no json\"}"
