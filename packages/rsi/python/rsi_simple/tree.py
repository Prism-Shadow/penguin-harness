"""The candidate tree: monotonic versions that are never reused (PRFC-0019)."""

import math

from .copy import copy_candidate, copy_record


def _is_integer(value) -> bool:
    # Mirrors JS Number.isInteger: integer-valued floats count, booleans do not.
    if isinstance(value, bool):
        return False
    if isinstance(value, int):
        return True
    return isinstance(value, float) and math.isfinite(value) and value.is_integer()


class CandidateTree:
    def __init__(self, root_files: dict, note: str = "root"):
        self._candidates = {
            1: {
                "version": 1,
                "parent_version": None,
                "agent_state_version": "v1",
                "files": dict(root_files),
                "status": "committed",
                "note": note,
                "reject_reason": None,
            }
        }
        self._evaluations = {}
        self._effective = {1}
        self._next_version = 2
        self._current_version = 1

    def commit(self, parent_version: int, files: dict, note: str = "") -> dict:
        self._live(parent_version)
        version = self._next_version
        self._next_version += 1
        candidate = {
            "version": version,
            "parent_version": parent_version,
            "agent_state_version": "v%d" % version,
            "files": dict(files),
            "status": "committed",
            "note": note,
            "reject_reason": None,
        }
        self._candidates[version] = candidate
        return copy_candidate(candidate)

    def reject(self, version: int, reason: str) -> None:
        candidate = self._live(version)
        # The root is the fallback every retreat depends on, so it is never rejected —
        # whether or not it is still current.
        if version == 1:
            raise ValueError(
                "cannot reject the root while it is current"
                if self._current_version == 1
                else "cannot reject the root"
            )
        # Validate the retreat before mutating: a refusal must never leave the tree
        # without a current version.
        fallback = None
        if self._current_version == version:
            parent = candidate["parent_version"]
            while parent is not None and (
                parent not in self._effective
                or self._live(parent)["status"] == "rejected"
            ):
                parent = self._live(parent)["parent_version"]
            if parent is None:
                raise ValueError("cannot reject v%d: no fallback" % version)
            fallback = parent
        candidate["status"] = "rejected"
        candidate["reject_reason"] = reason
        if fallback is not None:
            self._current_version = fallback

    def _promote(self, version: int) -> None:
        # Internal to the gate: update() calls this after a verified approval. No public
        # method advances the current pointer.
        candidate = self._live(version)
        if candidate["status"] == "rejected":
            raise ValueError("v%d is rejected" % version)
        self._current_version = version
        self._effective.add(version)

    def rollback_to(self, version: int) -> None:
        # Retreats to the root or a version the gate previously approved; a complete
        # evaluation alone is not enough.
        candidate = self._live(version)
        if candidate["status"] == "rejected":
            raise ValueError("v%d is rejected" % version)
        if version not in self._effective:
            raise ValueError("v%d was never approved" % version)
        self._current_version = version

    def _live(self, version: int) -> dict:
        # The internal live candidate, for mutation and traversal only — never returned publicly.
        if version not in self._candidates:
            raise ValueError("unknown version v%d" % version)
        return self._candidates[version]

    def get(self, version: int) -> dict:
        return copy_candidate(self._live(version))

    def has(self, version: int) -> bool:
        return version in self._candidates

    def current(self) -> dict:
        return self.get(self._current_version)

    def lineage(self, version: int) -> list:
        chain = []
        node = self._live(version)
        while node is not None:
            chain.append(copy_candidate(node))
            parent = node["parent_version"]
            node = None if parent is None else self._live(parent)
        chain.reverse()
        return chain

    def attach_evaluation(self, record: dict) -> None:
        self._version_of(record["agent_state_version"])
        if not _is_integer(record["runs_per_case"]):
            raise ValueError("runs_per_case must be an integer")
        self._evaluations[record["agent_state_version"]] = copy_record(record)

    def evaluation_of(self, version: int):
        record = self._evaluations.get("v%d" % version)
        return copy_record(record) if record is not None else None

    def best(self):
        best = None
        best_score = float("-inf")
        for version in sorted(self._candidates):
            candidate = self._candidates[version]
            if candidate["status"] != "committed":
                continue
            record = self._evaluations.get(candidate["agent_state_version"])
            metrics = record["metrics"] if record else None
            if not metrics:
                continue
            if metrics["score"] > best_score:
                best = candidate
                best_score = metrics["score"]
        return copy_candidate(best) if best is not None else None

    def to_json(self) -> dict:
        return {
            "next_version": self._next_version,
            "current_version": self._current_version,
            "effective_versions": sorted(self._effective),
            "candidates": [copy_candidate(self._candidates[v]) for v in sorted(self._candidates)],
            "evaluations": {key: copy_record(record) for key, record in self._evaluations.items()},
        }

    @classmethod
    def from_json(cls, json: dict) -> "CandidateTree":
        tree = cls({})
        tree._candidates = {}
        max_version = 0
        for candidate in json["candidates"]:
            version = candidate["version"]
            if not _is_integer(version) or version < 1:
                raise ValueError("not a candidate version: %s" % version)
            version = int(version)
            if candidate["agent_state_version"] != "v%d" % version:
                raise ValueError(
                    "v%d names %s" % (version, candidate["agent_state_version"])
                )
            copied = dict(candidate)
            copied["files"] = dict(candidate["files"])
            tree._candidates[version] = copied
            max_version = max(max_version, version)
        if 1 not in tree._candidates:
            raise ValueError("a tree must carry its root v1")
        for candidate in tree._candidates.values():
            if candidate["version"] == 1:
                if candidate["parent_version"] is not None:
                    raise ValueError("the root has no parent")
            elif (
                candidate["parent_version"] is None
                or candidate["parent_version"] not in tree._candidates
            ):
                raise ValueError("v%d has no parent in the tree" % candidate["version"])
        tree._next_version = max(json["next_version"], max_version + 1)
        tree._effective = set()
        for version in json["effective_versions"]:
            if version not in tree._candidates:
                raise ValueError("approved version v%d is not in the tree" % version)
            tree._effective.add(version)
        if 1 not in tree._effective:
            raise ValueError("the root is always approved")
        tree._current_version = json["current_version"]
        if tree.get(tree._current_version)["status"] == "rejected":
            raise ValueError("the current version is rejected")
        if tree._current_version not in tree._effective:
            raise ValueError("the current version was never approved")
        for key, record in json["evaluations"].items():
            tree._version_of(key)
            if not _is_integer(record["runs_per_case"]):
                raise ValueError("runs_per_case must be an integer")
            tree._evaluations[key] = copy_record(record)
        return tree

    def _version_of(self, agent_state_version: str) -> int:
        if not isinstance(agent_state_version, str) or not agent_state_version.startswith("v"):
            raise ValueError("not an agent_state_version: %s" % agent_state_version)
        digits = agent_state_version[1:]
        if not digits or not digits.isascii() or not digits.isdigit():
            raise ValueError("not an agent_state_version: %s" % agent_state_version)
        version = int(digits)
        self._live(version)
        return version