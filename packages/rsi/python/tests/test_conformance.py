"""Cross-SDK conformance against the frozen vectors (../test/vectors.json).

- Given the frozen vectors, When every digest is recomputed, Then each matches the
  TypeScript reference: JCS forms, SHA-256, domain hashes, the RNG stream, the evaluation
  ID and the proof hash.
- Given the frozen synthetic OPRO trajectory, When replayed, Then the report and tree equal
  the freeze exactly.
"""

import json
import unittest
from pathlib import Path

from rsi_simple import (
    CandidateTree,
    ExperienceBank,
    canonicalize,
    domain_hash,
    evaluation_id,
    mulberry32,
    opro_search,
    proof_sha256,
    sha256_hex,
)

VECTORS = json.loads(
    (Path(__file__).resolve().parents[2] / "test" / "vectors.json").read_text(encoding="utf-8")
)


class TestFrozenDigests(unittest.TestCase):
    def test_canonical_forms(self):
        for case in VECTORS["canonical"]:
            self.assertEqual(canonicalize(case["value"]), case["canonical"])

    def test_sha256(self):
        for case in VECTORS["sha256"]:
            self.assertEqual(sha256_hex(case["input"]), case["hex"])

    def test_domain_hashes(self):
        for case in VECTORS["domain"]:
            self.assertEqual(domain_hash(case["domain"], case["payload"]), case["hex"])

    def test_rng_stream(self):
        rng = mulberry32(VECTORS["rng"]["seed"])
        self.assertEqual([rng() for _ in VECTORS["rng"]["values"]], VECTORS["rng"]["values"])

    def test_evaluation_id(self):
        case = VECTORS["evaluation_id"]
        i = case["input"]
        self.assertEqual(
            evaluation_id(
                i["benchmark_content_sha256"],
                i["bundle_sha256"],
                i["agent_state_version"],
                i["runs_per_case"],
                i["metrics"],
            ),
            case["hex"],
        )

    def test_proof_hash(self):
        self.assertEqual(proof_sha256(VECTORS["proof"]["unsigned"]), VECTORS["proof"]["hex"])


class TestFrozenOproTrajectory(unittest.IsolatedAsyncioTestCase):
    async def test_replay(self):
        t = VECTORS["opro_trajectory"]
        script = t["mutation_script"]
        call = 0

        class Mutation:
            async def propose(self, input):
                nonlocal call
                round_script = script[input["round"] - 1] if input["round"] - 1 < len(script) else []
                content = round_script[call % max(1, len(round_script))] if round_script else ""
                call += 1
                return {"AGENTS.md": content}

        class Rollout:
            async def run(self, input):
                output = input["files"].get("AGENTS.md", "")
                return {
                    "output": output,
                    "cost_usd": 0.001 * len(output),
                    "duration_ms": 10,
                    "tokens": {"input": 100, "output": 20},
                }

        class Evaluator:
            async def judge(self, input):
                good = "RSI-GOOD-A" if input["case_id"] == "CASE-001" else "RSI-GOOD-B"
                score = 100 if good in input["output"] else 50 if "RSI-OK" in input["output"] else 0
                return {"score": score}

        tree = CandidateTree(t["root_files"])
        report = await opro_search(
            tree,
            ExperienceBank(),
            VECTORS["benchmark"],
            Mutation(),
            Rollout(),
            Evaluator(),
            t["runtime"],
            **t["options"],
        )
        self.assertEqual(report, t["expected_report"])
        self.assertEqual(tree.to_json(), t["expected_tree"])


if __name__ == "__main__":
    unittest.main()