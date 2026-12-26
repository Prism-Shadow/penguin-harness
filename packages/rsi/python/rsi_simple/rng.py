"""mulberry32: bit-for-bit the TypeScript SDK's seeded stream (32-bit ops only)."""

import math
from decimal import Decimal


def _validate_seed(seed) -> int:
    if isinstance(seed, bool) or not isinstance(seed, (int, float, Decimal)):
        raise ValueError("seed must be a finite number")
    if isinstance(seed, Decimal):
        if not seed.is_finite():
            raise ValueError("seed must be a finite number")
    elif isinstance(seed, float) and not math.isfinite(seed):
        raise ValueError("seed must be a finite number")
    return int(seed) & 0xFFFFFFFF


def mulberry32(seed):
    # int() truncates toward zero like JS ToUint32, so Decimal and float seeds work too.
    a = _validate_seed(seed)

    def next_float() -> float:
        nonlocal a
        a = (a + 0x6D2B79F5) & 0xFFFFFFFF
        t = a
        t = ((t ^ (t >> 15)) * (t | 1)) & 0xFFFFFFFF
        t = (t ^ ((t + (((t ^ (t >> 7)) * (t | 61)) & 0xFFFFFFFF)) & 0xFFFFFFFF)) & 0xFFFFFFFF
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296

    return next_float


def rand_int(rng, n: int) -> int:
    if isinstance(n, bool) or not isinstance(n, (int, float)):
        raise ValueError("n must be a positive integer")
    try:
        is_fin = math.isfinite(n)
    except OverflowError as exc:
        raise ValueError("n must be a positive integer") from exc
    if not is_fin or int(n) != n or n < 1:
        raise ValueError("n must be a positive integer")
    return int(rng() * int(n))
