"""R2 candidate: full replication (DDP) of the frozen base instead of FSDP FULL_SHARD.

Call site
---------
`train_step.py`:
    from torch.distributed.fsdp import FullyShardedDataParallel as FSDP      # line 19
    ...
    model = FSDP(model,                                        # line 187
                 sharding_strategy=ShardingStrategy.FULL_SHARD,
                 mixed_precision=mp, device_id=torch.npu.current_device(),
                 sync_module_states=False,
                 auto_wrap_policy=functools.partial(...),
                 use_orig_params=True)

sitecustomize.py runs at interpreter start, i.e. before train_step.py is imported, so
rebinding the class in torch.distributed.fsdp intercepts exactly that one call. Nothing
else in the harness is touched; the optimizer is still built over
`[p for p in model.parameters() if p.requires_grad]` and the step loop is unchanged.

Why (evidence, all from the R1 incumbent)
-----------------------------------------
`prof_r1` (3 profiled steps, device 0, step 4 = 2.474 s of device-busy time):
  * HCCL 2.178 s = 88 % of the step, compute 1.62 s, fully overlapped (a 20 ms-bucket
    timeline shows comm+compute together in 2.44 s of 2.47 s and only 0.04 s of the
    step with no collective in flight) -> the step is communication-bound.
  * 129 all-gathers = 1.375 s, ~10.2 ms each. The frozen base is 55 GB / 2 ranks =
    27.5 GB per rank, i.e. 422 MB per wrapped unit; at the 40 GB/s/rank HCCL roofline
    measured in round 1 that is 10.5 ms -- the all-gathers are exactly bandwidth-bound
    and they carry weights that never change (the base is frozen).
  * 64 reduce-scatters = 0.802 s, 12.5 ms each. A unit's LoRA gradient is 84 MB/64 =
    1.3 MB, which is 0.03 ms at that roofline, so 12.5 ms can only be the *whole*
    422 MB flat gradient: FSDP1 flattens every parameter of a unit into one buffer and
    reduce-scatters it without noticing that the base parameters are frozen and their
    gradients are exactly zero. 0.80 s of the step is spent reducing zeros.
Replicating the base on both ranks removes the all-gathers (weights are already local)
and turns gradient sync into a DDP all-reduce of the 84 MB of LoRA gradients only.

Cost / risk
-----------
+27.5 GB HBM per rank (the base is resident instead of sharded): predicted peak
90.49 + 27.5 = ~118 GB of 131.1 GB. If it does not fit, this is an OOM crash and the
candidate is rejected (as ZeRO-2 was in round 1).

Mathematics (unchanged)
-----------------------
Both ranks already consume the same token batch in this harness (the batch generator is
CPU-seeded once per rank with the same seed and called in the same order), so DDP's
averaged gradient is numerically the same gradient FSDP produced (FSDP reduces with a
world-size divisor as well). Loss, optimizer, dtype policy (bf16 params, the same
fp32 AdamW states), seed, micro-batch/accumulation shape and step count are untouched.
Only the harness's *derived* `params_b` / `mfu` columns change, because they multiply by
the un-sharded parameter count (13.488 B sharded -> 27.0 B replicated); step_time_ms and
tokens_per_s are unaffected by that.

Disable: delete this file (or rename it with a leading underscore); the loader in
sitecustomize.py skips it and the real FSDP is used again.
"""
import torch
import torch.distributed as dist
from torch.distributed.fsdp import FullyShardedDataParallel as _FSDP

try:
    from torch.distributed.fsdp import ShardingStrategy as _SS
except Exception:  # pragma: no cover
    _SS = None


def _replicated_or_fsdp(module, *args, **kwargs):
    world = dist.get_world_size() if (dist.is_available() and dist.is_initialized()) else 1
    strategy = kwargs.get("sharding_strategy", None)
    full_shard = (_SS is None) or (strategy is None) or (strategy == _SS.FULL_SHARD)
    if args or world <= 1 or not full_shard:
        return _FSDP(module, *args, **kwargs)

    device_id = kwargs.pop("device_id", None)
    kwargs.pop("sharding_strategy", None)
    kwargs.pop("mixed_precision", None)      # params are already bf16; nothing to cast
    kwargs.pop("sync_module_states", None)   # both ranks load the same checkpoint
    kwargs.pop("use_orig_params", None)      # no flat-param sharding to reconcile
    kwargs.pop("auto_wrap_policy", None)     # DDP needs no per-layer wrapping
    if kwargs:
        print(f"[rsi] ddp_replicate: unexpected FSDP kwargs {sorted(kwargs)}", flush=True)
        return _FSDP(module, **kwargs)

    if device_id is None:
        device_id = torch.npu.current_device()
    device = torch.device("npu", device_id)
    module = module.to(device)
    print(f"[rsi] ddp_replicate: world={world} device={device} "
          f"trainable={sum(p.numel() for p in module.parameters() if p.requires_grad)/1e6:.1f}M "
          f"replicated={sum(p.numel() for p in module.parameters())/1e9:.3f}B", flush=True)
    # broadcast_buffers=False: every rank built the same model from the same checkpoint,
    # so buffers (rotary caches, ...) are already identical; FSDP with
    # sync_module_states=False does not broadcast them either.
    return torch.nn.parallel.DistributedDataParallel(
        module, device_ids=[device_id], broadcast_buffers=False)


_replicated_or_fsdp._rsi_original = _FSDP
torch.distributed.fsdp.FullyShardedDataParallel = _replicated_or_fsdp
