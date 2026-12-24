"""R1: block-16 forward substitution instead of the AICPU unitriangular solve."""
import os

try:
    import torch

    _orig_solve_triangular = torch.linalg.solve_triangular
    _BLOCK = 16
    _DUMP_DIR = os.environ.get("RSI_DUMP")
    _dump_state = {"n": 0}

    def _series_lower_unit(A, B):
        """x = (I + tril(A,-1))^-1 B by the finite Neumann series, via doubling."""
        n = A.shape[-1]
        N = -torch.tril(A, -1)
        x = B + torch.matmul(N, B)
        Nk = N
        k = 1
        while (1 << k) < n:
            Nk = torch.matmul(Nk, Nk)
            x = x + torch.matmul(Nk, x)
            k += 1
        return x

    def _blocked_lower_unit(A, B):
        # No in-place writes: the result is assembled by torch.cat, so autograd's
        # version counters stay valid in the backward pass.
        n = A.shape[-1]
        bs = _BLOCK
        blocks = []
        prev = None
        for s in range(0, n, bs):
            e = s + bs
            rhs = B[..., s:e, :]
            if prev is not None:
                rhs = rhs - torch.matmul(A[..., s:e, :s], prev)
            sol = _series_lower_unit(A[..., s:e, s:e], rhs)
            blocks.append(sol)
            prev = sol if len(blocks) == 1 else torch.cat(blocks, dim=-2)
        return prev

    def solve_triangular(A, B, *, upper=False, left=True, unitriangular=False, out=None):
        if (
            (not upper)
            and left
            and unitriangular
            and out is None
            and A.dim() >= 2
            and A.shape[-1] == A.shape[-2]
            and A.dtype == B.dtype == torch.float32
            and B.dim() in (A.dim() - 1, A.dim())
            and 0 < A.shape[-1] <= 128
        ):
            n = A.shape[-1]
            if n <= _BLOCK:
                path = "series"
            elif n % _BLOCK == 0:
                path = "blocked"
            else:
                path = None
            if path is not None:
                if _DUMP_DIR and _dump_state["n"] < 4:
                    idx = _dump_state["n"]
                    _dump_state["n"] += 1
                    torch.save(
                        {"A": A.detach().float().cpu(), "B": B.detach().float().cpu()},
                        os.path.join(_DUMP_DIR, f"solve_{idx}.pt"),
                    )
                squeeze = B.dim() == A.dim() - 1
                if squeeze:
                    B = B.unsqueeze(-1)
                res = _series_lower_unit(A, B) if path == "series" else _blocked_lower_unit(A, B)
                return res.squeeze(-1) if squeeze else res
        return _orig_solve_triangular(
            A, B, upper=upper, left=left, unitriangular=unitriangular, out=out
        )

    solve_triangular._rsi_original = _orig_solve_triangular
    torch.linalg.solve_triangular = solve_triangular
except Exception:  # never break the interpreter if torch/npu is unavailable
    pass
