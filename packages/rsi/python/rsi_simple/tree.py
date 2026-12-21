"""The candidate tree: monotonic versions that are never reused (PRFC-0019)."""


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
        self._next_version = 2
        self._current_version = 1

    def commit(self, parent_version: int, files: dict, note: str = "") -> dict:
        self.get(parent_version)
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
        return candidate

    def reject(self, version: int, reason: str) -> None:
        candidate = self.get(version)
        candidate["status"] = "rejected"
        candidate["reject_reason"] = reason
        if self._current_version == version:
            parent = candidate["parent_version"]
            if parent is None:
                raise ValueError("cannot reject the root while it is current")
            self._current_version = parent

    def rollback_to(self, version: int) -> None:
        candidate = self.get(version)
        if candidate["status"] == "rejected":
            raise ValueError("v%d is rejected" % version)
        self._current_version = version

    def get(self, version: int) -> dict:
        if version not in self._candidates:
            raise ValueError("unknown version v%d" % version)
        return self._candidates[version]

    def has(self, version: int) -> bool:
        return version in self._candidates

    def current(self) -> dict:
        return self.get(self._current_version)

    def lineage(self, version: int) -> list:
        chain = []
        node = self.get(version)
        while node is not None:
            chain.append(node)
            parent = node["parent_version"]
            node = None if parent is None else self.get(parent)
        chain.reverse()
        return chain

    def attach_evaluation(self, record: dict) -> None:
        self._version_of(record["agent_state_version"])
        self._evaluations[record["agent_state_version"]] = record

    def evaluation_of(self, version: int):
        return self._evaluations.get("v%d" % version)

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
        return best

    def to_json(self) -> dict:
        return {
            "next_version": self._next_version,
            "current_version": self._current_version,
            "candidates": [self._candidates[v] for v in sorted(self._candidates)],
            "evaluations": dict(self._evaluations),
        }

    @classmethod
    def from_json(cls, json: dict) -> "CandidateTree":
        tree = cls({})
        tree._candidates = {}
        max_version = 0
        for candidate in json["candidates"]:
            copied = dict(candidate)
            copied["files"] = dict(candidate["files"])
            tree._candidates[candidate["version"]] = copied
            max_version = max(max_version, candidate["version"])
        if 1 not in tree._candidates:
            raise ValueError("a tree must carry its root v1")
        tree._next_version = max(json["next_version"], max_version + 1)
        tree._current_version = json["current_version"]
        tree.get(tree._current_version)
        for key, record in json["evaluations"].items():
            tree._version_of(key)
            tree._evaluations[key] = record
        return tree

    def _version_of(self, agent_state_version: str) -> int:
        if not agent_state_version.startswith("v"):
            raise ValueError("not an agent_state_version: %s" % agent_state_version)
        version = int(agent_state_version[1:])
        self.get(version)
        return version