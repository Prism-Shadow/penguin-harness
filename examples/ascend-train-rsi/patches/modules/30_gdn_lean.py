"""R3 candidate: a leaner, numerically equivalent implementation of the chunked
gated-delta-rule reference path (48 of the model's 64 layers).

Call site
---------
`transformers/models/qwen3_5/modeling_qwen3_5.py`:
  * line 286 defines `torch_chunk_gated_delta_rule`;
  * line 632 calls it as a module global from `Qwen3_5GatedDeltaNet.forward`, i.e. the
    name is resolved at call time (the `@use_kernelized_func` decorator is a no-op while
    the `kernels` hub is disabled, which it is here: `kernels` is not installed).
This file rebinds that module global to `gdn_lean` below. No vendor file is edited.

Why (evidence)
--------------
`prof_r2` (the DDP incumbent, step 9): 88 004 compute kernels per step, 1.075 s of device
time. 75 000 of those kernels and 0.59 s come from the 48 gated-delta layers
(measured: `diag/gdn_bench.py` -> 12.31 ms per layer fwd+bwd, i.e. 53 % of the 1.106 s
step), and they are latency/kernel-count bound, not FLOP bound: the profile's median
kernel is ~8 us and only 0.47 s of the step is in real matmuls. An ablation of the
layer (`diag/gdn_ablate.py`) splits its cost as: the two triangular solves 3.3 ms, the
16-step chunk scan 7.1 ms, l2norm 0.5 ms, the pairwise-decay chain 0.1 ms.

What changes (structure only -- same formula, chunk size, dtypes and op kinds)
-----------------------------------------------------------------------------
1. the two `torch.linalg.solve_triangular(ut_system, .)` calls (one for `v_beta`, one for
   `decayed_k_beta`, same matrix) become ONE solve over the concatenated right-hand side,
   split back afterwards: identical columns, half the solver kernels;
2. `F.pad(..., 0)` copies are skipped when the sequence length already divides the chunk
   size (always true here: 1024 / 64), removing 5 pointless copy kernels and their grads;
3. the scan's `key[:, :, i].transpose(-1, -2)` per chunk becomes one transpose hoisted
   out of the loop;
4. the per-chunk output assembly uses one `torch.stack` instead of 16 in-place writes
   into a preallocated tensor (each of which cost a Slice/ViewCopy pair in forward and a
   scatter-into-zeros in backward), and the state update uses `torch.addcmul` instead of
   `mul` + `add`;
5. `cum_decay.exp()` is computed once instead of three times, and the chunk mask is
   cached per (size, device) instead of being rebuilt on every call;
6. the six `x[:, :, i]` slices per chunk are replaced by one `torch.unbind(dim=2)` per
   operand. Each slice is a separate autograd node whose backward scatters its gradient
   into a fresh zeros tensor, which is where the ~150 `ZerosLike` kernels per layer in
   `prof_r2` came from.

Numerical equivalence (evidence)
--------------------------------
Same shapes as production (B=1, S=1024, 16 k-heads / 48 v-heads, head_dim 128, chunk 64),
identical inputs, against the reference on the R1 solver patch:
  changes 1-5 only: forward output identical (max abs diff 0.0, bitwise equal);
  grads: dq 0.0, dv 0.0, dk 1.5e-5 (rel 7.6e-5), dg 3.7e-8, dbeta 3.0e-8;
  with change 6 added: forward bitwise equal and dq/dk/dv/dg/dbeta all exactly 0.0.
The only non-bitwise difference is dk, from the wide solve's different fp32 tiling of the
same arithmetic. Measured cost per layer fwd+bwd (production shapes, 10 iterations):
reference 13.07 ms -> changes 1-5 11.85 ms (-8.2 %) -> with change 6 8.91 ms (-32 %),
i.e. ~146 ms of a ~1058 ms step.

Rollback: delete this file; the reference function is untouched and is used again.
"""
import torch
import torch.nn.functional as F

import transformers.models.qwen3_5.modeling_qwen3_5 as _m
from transformers.models.qwen3_5.modeling_qwen3_5 import l2norm as _l2norm

_orig_chunk_gdn = _m.torch_chunk_gated_delta_rule
_MASKS = {}


def _chunk_mask(size, device):
    key = (size, str(device))
    mask = _MASKS.get(key)
    if mask is None:
        mask = torch.ones(size, size, dtype=torch.bool, device=device).triu(1)
        _MASKS[key] = mask
    return mask


def gdn_lean(query, key, value, g, beta, chunk_size=64, initial_state=None,
             output_final_state=False, use_qk_l2norm_in_kernel=False, **kwargs):
    if kwargs.get("cu_seqlens") is not None:      # packed sequences: keep the reference
        return _orig_chunk_gdn(query, key, value, g=g, beta=beta, chunk_size=chunk_size,
                               initial_state=initial_state,
                               output_final_state=output_final_state,
                               use_qk_l2norm_in_kernel=use_qk_l2norm_in_kernel, **kwargs)

    initial_dtype = query.dtype
    batch_size, sequence_length, num_k_heads, k_head_dim = key.shape
    num_v_heads, v_head_dim = value.shape[-2:]
    recurrent_state_shape = (batch_size, num_v_heads, k_head_dim, v_head_dim)
    decay = g

    if num_k_heads != num_v_heads:               # grouped value attention
        query = query.repeat_interleave(num_v_heads // num_k_heads, dim=2)
        key = key.repeat_interleave(num_v_heads // num_k_heads, dim=2)

    query, key, value, beta, decay = [
        x.transpose(1, 2).to(torch.float32, memory_format=torch.contiguous_format)
        for x in (query, key, value, beta, decay)
    ]
    if use_qk_l2norm_in_kernel:
        query = _l2norm(query, dim=-1, eps=1e-6)
        key = _l2norm(key, dim=-1, eps=1e-6)
    query = query * (query.shape[-1] ** -0.5)

    pad_size = (chunk_size - sequence_length % chunk_size) % chunk_size
    if pad_size:                                  # (2) a zero pad is still a full copy
        query, key, value = (F.pad(x, (0, 0, 0, pad_size)) for x in (query, key, value))
        beta, decay = (F.pad(x, (0, pad_size)) for x in (beta, decay))
    num_chunks = (sequence_length + pad_size) // chunk_size

    v_beta = value * beta.unsqueeze(-1)
    k_beta = key * beta.unsqueeze(-1)

    query, key, k_beta, v_beta = [
        x.reshape(x.shape[0], x.shape[1], -1, chunk_size, x.shape[-1])
        for x in (query, key, k_beta, v_beta)
    ]
    decay = decay.reshape(decay.shape[0], decay.shape[1], -1, chunk_size)

    cum_decay = decay.cumsum(dim=3)
    cum_decay_exp = cum_decay.exp()               # (5) one exp, reused three times
    pairwise_decay = (cum_decay.unsqueeze(4) - cum_decay.unsqueeze(3)).masked_fill(
        _chunk_mask(chunk_size, query.device), float("-inf")).exp()

    key_t = key.transpose(-1, -2)
    ut_system = (k_beta @ key_t) * pairwise_decay
    intra_chunk_attn = (query @ key_t) * pairwise_decay
    decayed_k_beta = k_beta * cum_decay_exp.unsqueeze(-1)

    # (1) both right-hand sides solved at once
    solved = torch.linalg.solve_triangular(
        ut_system, torch.cat((v_beta, decayed_k_beta), dim=-1),
        upper=False, unitriangular=True)
    new_values, k_cumdecay = solved.split([v_head_dim, k_head_dim], dim=-1)

    if initial_state is None:
        last_recurrent_state = torch.zeros(recurrent_state_shape, dtype=new_values.dtype,
                                           device=new_values.device)
    else:
        last_recurrent_state = initial_state.to(new_values)

    query = query * cum_decay_exp.unsqueeze(-1)
    key = key * (cum_decay[..., -1:] - cum_decay).exp().unsqueeze(-1)
    key_t = key.transpose(-1, -2)                 # (3) hoisted out of the scan
    chunk_decay = cum_decay_exp[..., -1][..., None, None]

    # (6) one unbind per loop operand instead of six `x[:, :, i]` slices per chunk: each
    # slice is its own autograd node and its backward scatters into a fresh zeros tensor,
    # which is where the ~150 ZerosLike kernels per layer came from.
    nv_u = new_values.unbind(dim=2)
    kc_u = k_cumdecay.unbind(dim=2)
    q_u = query.unbind(dim=2)
    intra_u = intra_chunk_attn.unbind(dim=2)
    kt_u = key_t.unbind(dim=2)
    cd_u = chunk_decay.unbind(dim=2)

    outs = []                                     # (4) stack instead of in-place writes
    state = last_recurrent_state
    for i in range(num_chunks):
        v_new = nv_u[i] - kc_u[i] @ state
        outs.append(q_u[i] @ state + intra_u[i] @ v_new)
        state = torch.addcmul(kt_u[i] @ v_new, state, cd_u[i])
    last_recurrent_state = state
    core_attn_out = torch.stack(outs, dim=2)

    last_recurrent_state = None if not output_final_state else last_recurrent_state
    core_attn_out = core_attn_out.reshape(batch_size, num_v_heads, -1, v_head_dim)
    core_attn_out = core_attn_out[:, :, :sequence_length]
    core_attn_out = core_attn_out.transpose(1, 2).to(initial_dtype,
                                                     memory_format=torch.contiguous_format)
    return core_attn_out, last_recurrent_state


gdn_lean._rsi_original = _orig_chunk_gdn
_m.torch_chunk_gated_delta_rule = gdn_lean
print("[rsi] gdn_lean active: chunked gated delta rule -> wide solve, hoisted scan "
      "transpose, stack-append output", flush=True)
