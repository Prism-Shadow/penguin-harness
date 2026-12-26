"""RFC 8785 JCS and the domain-separated SHA-256 formulas of PRFC-0028.

The TypeScript SDK is the reference; this module reproduces its digests byte-for-byte,
including ECMAScript's number formatting (which differs from Python's repr thresholds)
and UTF-16 code-unit key order (which differs from Python's code-point order).
"""

import hashlib
import math


def _format_number(x: float) -> str:
    """ECMAScript Number::toString: shortest round-trip digits, JS exponent thresholds."""
    if x != x or x in (float("inf"), float("-inf")):
        raise ValueError("JCS numbers must be finite")
    if x == 0:
        return "0"
    sign = "-" if x < 0 else ""
    r = repr(abs(x))
    if "e" in r:
        mant, exp = r.split("e")
        exp = int(exp)
    else:
        mant, exp = r, 0
    ip, _, fp = mant.partition(".")
    combined = ip + fp
    stripped = combined.lstrip("0")
    leading_zeros = len(combined) - len(stripped)
    digits = stripped.rstrip("0") or "0"
    k = len(digits)
    n = len(ip) - leading_zeros + exp
    if k <= n <= 21:
        return sign + digits + "0" * (n - k)
    if 0 < n <= 21:
        return sign + digits[:n] + "." + digits[n:]
    if -6 < n <= 0:
        return sign + "0." + "0" * (-n) + digits
    e = n - 1
    es = "+" if e >= 0 else "-"
    if k == 1:
        return sign + digits + "e" + es + str(abs(e))
    return sign + digits[0] + "." + digits[1:] + "e" + es + str(abs(e))


_ESCAPES = {
    '"': '\\"',
    "\\": "\\\\",
    "\b": "\\b",
    "\f": "\\f",
    "\n": "\\n",
    "\r": "\\r",
    "\t": "\\t",
}


def _dump_string(s: str) -> str:
    out = ['"']
    for ch in s:
        o = ord(ch)
        if ch in _ESCAPES:
            out.append(_ESCAPES[ch])
        elif o < 0x20 or 0xD800 <= o <= 0xDFFF:
            out.append("\\u%04x" % o)
        else:
            out.append(ch)
    out.append('"')
    return "".join(out)


def canonicalize(value) -> str:
    """The JCS canonical JSON of a value: UTF-16 key order, JS numbers, no whitespace."""
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        try:
            as_float = float(value)
        except OverflowError as exc:
            raise ValueError("JCS numbers must be finite") from exc
        return _format_number(as_float)
    if isinstance(value, str):
        return _dump_string(value)
    if isinstance(value, (list, tuple)):
        return "[" + ",".join(canonicalize(item) for item in value) + "]"
    if isinstance(value, dict):
        for key in value.keys():
            if not isinstance(key, str):
                raise ValueError("JCS object keys must be strings")
        keys = sorted(value.keys(), key=lambda k: k.encode("utf-16-be", "surrogatepass"))
        parts = []
        for key in keys:
            parts.append(_dump_string(key) + ":" + canonicalize(value[key]))
        return "{" + ",".join(parts) + "}"
    raise ValueError("JCS cannot serialize %s" % type(value).__name__)


def sha256_hex(data) -> str:
    if isinstance(data, str):
        data = data.encode("utf-8")
    return hashlib.sha256(data).hexdigest()


def domain_hash(domain: str, payload: str) -> str:
    return sha256_hex(domain + "\0" + payload)


def benchmark_content_sha256(benchmark: dict) -> str:
    # A distinct domain from PRFC-0028's rsi-benchmark-v1 (a benchmark file-tree hash):
    # this payload is the JCS of {id, cases}, and one domain must never name two payloads.
    return domain_hash(
        "rsi-benchmark-cases-v1",
        canonicalize({"id": benchmark["id"], "cases": benchmark["cases"]}),
    )


def state_sha256(files: dict) -> str:
    return domain_hash("rsi-state-v1", canonicalize(files))


def experience_id(content: dict) -> str:
    return domain_hash(
        "rsi-experience-v1",
        canonicalize(
            {
                "text": content["text"],
                "agent_state_version": content["agent_state_version"],
                "benchmark_id": content["benchmark_id"],
            }
        ),
    )


def evaluation_id(
    benchmark_content_sha256: str,
    bundle_sha256: str,
    agent_state_version: str,
    runs_per_case: int,
    metrics: dict,
) -> str:
    # Integer-valued run counts normalize to their integer spelling (2.0 -> "2"), matching
    # the TypeScript SDK's String(); a non-integer keeps its own spelling. Validation of
    # bool/non-integer/non-finite runs happens at the evaluate entry and the gate, never here.
    runs = runs_per_case
    if isinstance(runs, float) and math.isfinite(runs) and runs.is_integer():
        runs = int(runs)
    return domain_hash(
        "rsi-eval-v1",
        "\0".join(
            [
                benchmark_content_sha256,
                bundle_sha256,
                agent_state_version,
                str(runs),
                canonicalize(metrics),
            ]
        ),
    )


def proof_sha256(proof_without_sha: dict) -> str:
    return domain_hash("rsi-proof-v1", canonicalize(proof_without_sha))


def verify_proof_integrity(proof: dict) -> bool:
    if not isinstance(proof, dict) or not isinstance(proof.get("proof_sha256"), str):
        return False
    rest = {k: v for k, v in proof.items() if k != "proof_sha256"}
    try:
        return proof_sha256(rest) == proof["proof_sha256"]
    except (ValueError, TypeError):
        return False