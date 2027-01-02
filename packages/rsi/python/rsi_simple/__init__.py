"""RSI Simple APIs — the Python SDK, wire-compatible with @prismshadow/rsi.

Pure standard library. The TypeScript SDK is the reference; the frozen vectors in
../test/vectors.json pin the shared behavior (canonical hashes, the seeded RNG stream,
and one full OPRO trajectory).
"""

from .algorithms import opro_search, reflexion_loop
from .bank import ExperienceBank
from .canonical import (
    benchmark_content_sha256,
    canonicalize,
    domain_hash,
    evaluation_id,
    experience_id,
    proof_sha256,
    sha256_hex,
    state_sha256,
    verify_proof_integrity,
)
from .primitives import DEFAULT_CONCURRENCY, MAX_CONCURRENCY, evaluate, run_pool, sample, update
from .rng import mulberry32, rand_int
from .tree import CandidateTree

__all__ = [
    "CandidateTree",
    "ExperienceBank",
    "DEFAULT_CONCURRENCY",
    "MAX_CONCURRENCY",
    "benchmark_content_sha256",
    "canonicalize",
    "domain_hash",
    "evaluate",
    "evaluation_id",
    "experience_id",
    "mulberry32",
    "opro_search",
    "proof_sha256",
    "rand_int",
    "reflexion_loop",
    "run_pool",
    "sample",
    "sha256_hex",
    "state_sha256",
    "update",
    "verify_proof_integrity",
]