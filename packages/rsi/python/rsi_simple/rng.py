"""mulberry32: bit-for-bit the TypeScript SDK's seeded stream (32-bit ops only)."""


def mulberry32(seed):
    # int() truncates toward zero like JS ToUint32, so Decimal and float seeds work too.
    a = int(seed) & 0xFFFFFFFF

    def next_float() -> float:
        nonlocal a
        a = (a + 0x6D2B79F5) & 0xFFFFFFFF
        t = a
        t = ((t ^ (t >> 15)) * (t | 1)) & 0xFFFFFFFF
        t = (t ^ ((t + (((t ^ (t >> 7)) * (t | 61)) & 0xFFFFFFFF)) & 0xFFFFFFFF)) & 0xFFFFFFFF
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296

    return next_float


def rand_int(rng, n: int) -> int:
    return int(rng() * n)