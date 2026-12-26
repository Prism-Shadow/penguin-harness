"""The candidate tree: monotonic versions that are never reused (PRFC-0019)."""

import math

from .copy import copy_candidate, copy_files, copy_record


MAX_SAFE_INTEGER = 9007199254740991


def _is_integer(value) -> bool:
    # Mirrors JS Number.isInteger: integer-valued floats count, booleans do not.
    if isinstance(value, bool):
        return False
    if isinstance(value, int):
        return True
    return isinstance(value, float) and math.isfinite(value) and value.is_integer()


def _to_version(value):
    if not _is_integer(value) or value < 1 or value > MAX_SAFE_INTEGER:
        return None
    return int(value)


def _finite_number(value) -> bool:
    if type(value) not in (int, float):
        return False
    try:
        return math.isfinite(value)
    except OverflowError:
        return False


def _validate_record_for_attach(record) -> None:
    if not isinstance(record, dict):
        raise TypeError("evaluation record must be an object")
    if not _is_integer(record.get("runs_per_case")):
        raise ValueError("runs_per_case must be an integer")
    if not isinstance(record.get("per_case"), list) or not isinstance(record.get("failed_runs"), list):
        raise TypeError("evaluation record per_case and failed_runs must be arrays")
    metrics = record.get("metrics")
    if metrics is not None and (not isinstance(metrics, dict) or not isinstance(metrics.get("tokens"), dict)):
        raise TypeError("evaluation record metrics must be None or an object with tokens")


class CandidateTree:
    def __init__(self, root_files: dict, note: str = "root"):
        if not isinstance(note, str):
            raise TypeError("note must be a string")
        files = copy_files(root_files)
        self._candidates = {
            1: {
                "version": 1,
                "parent_version": None,
                "agent_state_version": "v1",
                "files": files,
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
        if not isinstance(note, str):
            raise TypeError("note must be a string")
        copied_files = copy_files(files)
        parent = self._live(parent_version)
        if self._next_version > MAX_SAFE_INTEGER:
            raise ValueError("candidate version limit exceeded")
        version = self._next_version
        self._next_version += 1
        candidate = {
            "version": version,
            "parent_version": parent["version"],
            "agent_state_version": "v%d" % version,
            "files": copied_files,
            "status": "committed",
            "note": note,
            "reject_reason": None,
        }
        self._candidates[version] = candidate
        return copy_candidate(candidate)

    def reject(self, version: int, reason: str) -> None:
        if not isinstance(reason, str):
            raise TypeError("reason must be a string")
        candidate = self._live(version)
        ver = candidate["version"]
        # The root is the fallback every retreat depends on, so it is never rejected —
        # whether or not it is still current.
        if ver == 1:
            raise ValueError(
                "cannot reject the root while it is current"
                if self._current_version == 1
                else "cannot reject the root"
            )
        # Validate the retreat before mutating: a refusal must never leave the tree
        # without a current version.
        fallback = None
        if self._current_version == ver:
            parent = candidate["parent_version"]
            while parent is not None and (
                parent not in self._effective
                or self._live(parent)["status"] == "rejected"
            ):
                parent = self._live(parent)["parent_version"]
            if parent is None:
                raise ValueError("cannot reject v%d: no fallback" % ver)
            fallback = parent
        candidate["status"] = "rejected"
        candidate["reject_reason"] = reason
        if fallback is not None:
            self._current_version = fallback

    def _promote(self, version: int) -> None:
        # Internal to the gate: update() calls this after a verified approval. No public
        # method advances the current pointer.
        candidate = self._live(version)
        ver = candidate["version"]
        if candidate["status"] == "rejected":
            raise ValueError("v%d is rejected" % ver)
        self._current_version = ver
        self._effective.add(ver)

    def rollback_to(self, version: int) -> None:
        # Retreats to the root or a version the gate previously approved; a complete
        # evaluation alone is not enough.
        candidate = self._live(version)
        ver = candidate["version"]
        if candidate["status"] == "rejected":
            raise ValueError("v%d is rejected" % ver)
        if ver not in self._effective:
            raise ValueError("v%d was never approved" % ver)
        self._current_version = ver

    def _live(self, version: int) -> dict:
        # The internal live candidate, for mutation and traversal only — never returned publicly.
        ver = _to_version(version)
        if ver is None or ver not in self._candidates:
            raise ValueError("unknown version v%s" % version)
        return self._candidates[ver]

    def get(self, version: int) -> dict:
        return copy_candidate(self._live(version))

    def has(self, version: int) -> bool:
        ver = _to_version(version)
        return ver is not None and ver in self._candidates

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
        _validate_record_for_attach(record)
        self._version_of(record.get("agent_state_version"))
        self._evaluations[record["agent_state_version"]] = copy_record(record)

    def evaluation_of(self, version: int):
        ver = _to_version(version)
        if ver is None:
            return None
        record = self._evaluations.get("v%d" % ver)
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
            if (
                not record
                or record.get("failure_code") is not None
                or record.get("evaluation_id") is None
                or not isinstance(metrics, dict)
                or not _finite_number(metrics.get("score"))
            ):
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
        if (
            not isinstance(json, dict)
            or not isinstance(json.get("candidates"), list)
            or not isinstance(json.get("effective_versions"), list)
            or not isinstance(json.get("evaluations"), dict)
        ):
            raise TypeError("invalid candidate tree JSON")
        tree = cls({})
        tree._candidates = {}
        max_version = 0
        for candidate in json["candidates"]:
            if not isinstance(candidate, dict):
                raise TypeError("candidate must be an object")
            version = _to_version(candidate.get("version"))
            if version is None:
                raise ValueError("not a candidate version: %s" % candidate.get("version"))
            if version in tree._candidates:
                raise ValueError("duplicate candidate version v%d" % version)
            if candidate.get("agent_state_version") != "v%d" % version:
                raise ValueError(
                    "v%d names %s" % (version, candidate.get("agent_state_version"))
                )
            status = candidate.get("status")
            if status not in ("committed", "rejected"):
                raise ValueError("invalid status for v%d: %s" % (version, status))
            note = candidate.get("note")
            if not isinstance(note, str):
                raise TypeError("note for v%d must be a string" % version)
            reject_reason = candidate.get("reject_reason")
            if reject_reason is not None and not isinstance(reject_reason, str):
                raise TypeError("reject_reason for v%d must be a string or None" % version)
            files = copy_files(candidate.get("files"))
            parent_raw = candidate.get("parent_version")
            parent_version = None if parent_raw is None else _to_version(parent_raw)
            if parent_raw is not None and parent_version is None:
                raise ValueError("v%d has no parent in the tree" % version)
            tree._candidates[version] = {
                "version": version,
                "parent_version": parent_version,
                "agent_state_version": "v%d" % version,
                "files": files,
                "status": status,
                "note": note,
                "reject_reason": reject_reason,
            }
            max_version = max(max_version, version)
        if 1 not in tree._candidates:
            raise ValueError("a tree must carry its root v1")
        if tree._candidates[1]["status"] == "rejected":
            raise ValueError("the root cannot be rejected")
        for candidate in tree._candidates.values():
            if candidate["version"] == 1:
                if candidate["parent_version"] is not None:
                    raise ValueError("the root has no parent")
            elif (
                candidate["parent_version"] is None
                or candidate["parent_version"] not in tree._candidates
            ):
                raise ValueError("v%d has no parent in the tree" % candidate["version"])
        # Verify parent links form a rooted tree (no self-loops or cycles).
        for candidate in tree._candidates.values():
            seen = {candidate["version"]}
            parent = candidate["parent_version"]
            while parent is not None:
                if parent in seen:
                    raise ValueError("cycle detected in candidate lineage at v%d" % parent)
                seen.add(parent)
                parent = tree._candidates[parent]["parent_version"]
        next_version = json.get("next_version")
        if not _is_integer(next_version) or abs(next_version) > MAX_SAFE_INTEGER:
            raise ValueError("next_version must be a safe integer")
        tree._next_version = max(int(next_version), max_version + 1)
        tree._effective = set()
        for raw_ver in json["effective_versions"]:
            ver = _to_version(raw_ver)
            if ver is None or ver not in tree._candidates:
                raise ValueError("approved version v%s is not in the tree" % raw_ver)
            tree._effective.add(ver)
        if 1 not in tree._effective:
            raise ValueError("the root is always approved")
        current_ver = _to_version(json.get("current_version"))
        if current_ver is None:
            raise ValueError("unknown version v%s" % json.get("current_version"))
        tree._current_version = current_ver
        if tree.get(tree._current_version)["status"] == "rejected":
            raise ValueError("the current version is rejected")
        if tree._current_version not in tree._effective:
            raise ValueError("the current version was never approved")
        for key, record in json["evaluations"].items():
            tree._version_of(key)
            _validate_record_for_attach(record)
            if record.get("agent_state_version") != key:
                raise ValueError("evaluation key %s does not match %s" % (key, record.get("agent_state_version")))
            tree._evaluations[key] = copy_record(record)
        return tree

    def _version_of(self, agent_state_version: str) -> int:
        if not isinstance(agent_state_version, str) or not agent_state_version.startswith("v"):
            raise ValueError("not an agent_state_version: %s" % agent_state_version)
        digits = agent_state_version[1:]
        if not digits or digits.startswith("0") or not digits.isascii() or not digits.isdigit():
            raise ValueError("not an agent_state_version: %s" % agent_state_version)
        version = int(digits)
        self._live(version)
        return version
