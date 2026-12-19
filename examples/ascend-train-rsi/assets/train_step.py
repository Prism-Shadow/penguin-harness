#!/usr/bin/env python3
"""Fixed training step evaluator for the Ascend training RSI loop.

Runs a fixed number of training steps of Qwen3.8 with LoRA adapters over a
deterministic synthetic token stream, and prints one JSON line with the
metrics the RSI agent is allowed to optimise against.

Everything that defines the *mathematics* of the step (loss, optimiser update,
precision, data, seed, shapes) is fixed here and must not be edited.
"""
import argparse
import json
import os
import statistics
import time

import torch
import torch.distributed as dist
from torch.distributed.fsdp import FullyShardedDataParallel as FSDP
from torch.distributed.fsdp import MixedPrecision, ShardingStrategy
from torch.distributed.fsdp.wrap import transformer_auto_wrap_policy


# ---------------------------------------------------------------- LoRA
class LoRALinear(torch.nn.Module):
    """y = base(x) + (alpha/r) * B(A(x)); base is frozen."""

    def __init__(self, base: torch.nn.Linear, r: int, alpha: int):
        super().__init__()
        self.base = base
        for p in self.base.parameters():
            p.requires_grad_(False)
        self.r = r
        self.scale = alpha / r
        self.lora_a = torch.nn.Linear(base.in_features, r, bias=False)
        self.lora_b = torch.nn.Linear(r, base.out_features, bias=False)
        torch.nn.init.kaiming_uniform_(self.lora_a.weight, a=5 ** 0.5)
        torch.nn.init.zeros_(self.lora_b.weight)
        dtype = base.weight.dtype
        self.lora_a = self.lora_a.to(dtype)
        self.lora_b = self.lora_b.to(dtype)

    def forward(self, x):
        return self.base(x) + self.lora_b(self.lora_a(x)) * self.scale


def apply_lora(model, r: int, alpha: int, targets):
    n = 0
    for name, module in list(model.named_modules()):
        for child_name, child in list(module.named_children()):
            if isinstance(child, torch.nn.Linear) and child_name in targets:
                setattr(module, child_name, LoRALinear(child, r, alpha))
                n += 1
    return n


# ---------------------------------------------------------------- config
def load_config(path, layers, vision_layers):
    cfg = json.load(open(path))
    text = cfg.get("text_config", cfg)
    if layers:
        text["num_hidden_layers"] = layers
        text["layer_types"] = text["layer_types"][:layers]
    vision = cfg.get("vision_config")
    if vision and vision_layers:
        vision["depth"] = vision_layers
    if vision:
        cfg["vision_config"] = vision
    if "text_config" in cfg:
        cfg["text_config"] = text
    return cfg


def make_model(cfg_dict, dtype, model_dir=None):
    from transformers import AutoConfig, AutoModelForCausalLM
    try:
        cfg = AutoConfig.for_model(**cfg_dict)
    except Exception:
        cfg = AutoConfig.from_dict(cfg_dict)
    cfg.torch_dtype = dtype
    cfg.use_cache = False
    if hasattr(cfg, "text_config"):
        cfg.text_config.use_cache = False
    if model_dir and os.path.exists(os.path.join(model_dir, "model.safetensors.index.json")):
        model = AutoModelForCausalLM.from_pretrained(
            model_dir, config=cfg, torch_dtype=dtype, low_cpu_mem_usage=True)
    else:
        model = AutoModelForCausalLM.from_config(cfg, torch_dtype=dtype)
    return model


# ---------------------------------------------------------------- comm meter
class CommMeter:
    def __init__(self, enabled):
        self.enabled = enabled
        self.seconds = 0.0
        self.calls = 0
        self._orig = {}

    def __enter__(self):
        if not self.enabled:
            return self
        names = ["all_reduce", "all_gather", "all_gather_into_tensor",
                 "reduce_scatter", "reduce_scatter_tensor", "all_to_all_single", "broadcast"]
        for name in names:
            fn = getattr(dist, name, None)
            if fn is None:
                continue
            self._orig[name] = fn
            setattr(dist, name, self._wrap(fn))
        return self

    def _wrap(self, fn):
        def inner(*a, **kw):
            torch.npu.synchronize()
            t0 = time.perf_counter()
            out = fn(*a, **kw)
            torch.npu.synchronize()
            self.seconds += time.perf_counter() - t0
            self.calls += 1
            return out
        return inner

    def __exit__(self, *exc):
        for name, fn in self._orig.items():
            setattr(dist, name, fn)
        return False


# ---------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True, help="model dir with config.json")
    ap.add_argument("--steps", type=int, default=8)
    ap.add_argument("--warmup", type=int, default=2)
    ap.add_argument("--seq-len", type=int, default=2048)
    ap.add_argument("--micro-batch", type=int, default=1)
    ap.add_argument("--grad-accum", type=int, default=1)
    ap.add_argument("--lora-r", type=int, default=16)
    ap.add_argument("--lora-alpha", type=int, default=32)
    ap.add_argument("--layers", type=int, default=0, help="override text layer count (smoke)")
    ap.add_argument("--vision-layers", type=int, default=0)
    ap.add_argument("--seed", type=int, default=1234)
    ap.add_argument("--mode", choices=["perf", "comm"], default="perf")
    ap.add_argument("--peak-tflops", type=float, default=245.0,
                    help="dense bf16 TFLOP/s per device used for the MFU estimate")
    ap.add_argument("--profile", default="", help="if set, export an Ascend profile into this dir")
    ap.add_argument("--no-fsdp", action="store_true")
    args = ap.parse_args()

    rank = int(os.environ.get("RANK", "0"))
    world = int(os.environ.get("WORLD_SIZE", "1"))
    local_rank = int(os.environ.get("LOCAL_RANK", "0"))
    dist.init_process_group(backend="hccl")
    torch.npu.set_device(local_rank)

    dtype = torch.bfloat16
    cfg_dict = load_config(os.path.join(args.model, "config.json"),
                           args.layers or None, args.vision_layers or None)
    pretrained_dir = args.model if not args.layers else None
    model = make_model(cfg_dict, dtype, pretrained_dir)

    # freeze everything, then add LoRA on the language-model block linears
    for p in model.parameters():
        p.requires_grad_(False)
    targets = {"q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"}
    n_lora = apply_lora(model, args.lora_r, args.lora_alpha, targets)
    use_fsdp = (not args.no_fsdp) and world > 1
    if not use_fsdp:
        model = model.to("npu")

    blocks = None
    for _, sub in model.named_modules():
        layers = getattr(sub, "layers", None)
        if isinstance(layers, torch.nn.ModuleList) and len(layers) > 0:
            blocks = type(layers[0])
            break
    if blocks is None:
        raise RuntimeError("could not locate decoder block class for FSDP wrapping")
    if rank == 0:
        n_wrap = sum(1 for m in model.modules() if isinstance(m, blocks))
        print(f"[rsi] fsdp block class={blocks.__name__} count={n_wrap}", flush=True)

    if use_fsdp:
        import functools
        mp = MixedPrecision(param_dtype=dtype, reduce_dtype=dtype, buffer_dtype=dtype)
        model = FSDP(
            model,
            sharding_strategy=ShardingStrategy.FULL_SHARD,
            mixed_precision=mp,
            device_id=torch.npu.current_device(),
            sync_module_states=False,
            auto_wrap_policy=functools.partial(
                transformer_auto_wrap_policy, transformer_layer_cls={blocks}),
            use_orig_params=True,
        )

    params = [p for p in model.parameters() if p.requires_grad]
    opt = torch.optim.AdamW(params, lr=1e-4, betas=(0.9, 0.95), eps=1e-8, weight_decay=0.0)

    vocab = cfg_dict.get("text_config", cfg_dict)["vocab_size"]
    gen = torch.Generator(device="cpu").manual_seed(args.seed)

    def batch():
        ids = torch.randint(0, vocab, (args.micro_batch, args.seq_len), generator=gen)
        return ids.to("npu")

    total_params = sum(p.numel() for p in model.parameters())
    peak = 0.0
    times = []
    losses = []
    comm_measured = 0.0
    comm = CommMeter(args.mode == "comm")

    prof = None
    if args.profile:
        import torch_npu.profiler as nprof
        acts = [nprof.ProfilerActivity.CPU, nprof.ProfilerActivity.NPU]
        kwargs = dict(activities=acts, on_trace_ready=nprof.tensorboard_trace_handler(args.profile))
        try:
            kwargs["experimental_config"] = nprof._ExperimentalConfig()
        except Exception:
            pass
        try:
            kwargs["schedule"] = nprof.schedule(wait=0, warmup=args.warmup, active=args.steps, repeat=1)
        except Exception:
            pass
        prof = nprof.profile(**kwargs)
        prof.start()

    with comm:
        for step in range(args.warmup + args.steps):
            c0 = comm.seconds
            t0 = time.perf_counter()
            opt.zero_grad(set_to_none=True)
            step_loss = 0.0
            for _ in range(args.grad_accum):
                ids = batch()
                out = model(input_ids=ids, labels=ids)
                loss = out.loss / args.grad_accum
                loss.backward()
                step_loss += loss.item()
            opt.step()
            torch.npu.synchronize()
            dt = time.perf_counter() - t0
            peak = max(peak, torch.npu.max_memory_allocated() / 2 ** 30)
            if step >= args.warmup:
                times.append(dt * 1000)
                losses.append(step_loss)
                comm_measured += comm.seconds - c0
            if prof is not None:
                prof.step()

    if prof is not None:
        prof.stop()

    step_ms = statistics.median(times)
    tokens = args.micro_batch * args.seq_len * args.grad_accum * world
    tok_s = tokens / (step_ms / 1000)
    # 6 * N * T for fwd+bwd; LoRA trains a small fraction, so report both.
    flops = 6 * total_params * tokens / (step_ms / 1000)
    mfu = flops / (args.peak_tflops * 1e12 * world)
    out = {
        "status": "ok",
        "step_time_ms": round(step_ms, 3),
        "tokens_per_s": round(tok_s, 1),
        "mfu": round(mfu, 4),
        "peak_hbm_gb": round(peak, 2),
        "comm_stall_pct": round(100 * comm_measured / (sum(times) / 1000), 2) if args.mode == "comm" else None,
        "loss_first": round(losses[0], 6),
        "loss_last": round(losses[-1], 6),
        "lora_modules": n_lora,
        "params_b": round(total_params / 1e9, 3),
    }
    if rank == 0:
        print(json.dumps(out))
    dist.destroy_process_group()


if __name__ == "__main__":
    main()
