"""The experience bank: append-only lessons deduplicated by content hash."""


from .canonical import experience_id


def _validate_content(content) -> dict:
    if not isinstance(content, dict):
        raise TypeError("experience entry must be an object")
    text = content.get("text")
    agent_state_version = content.get("agent_state_version")
    benchmark_id = content.get("benchmark_id")
    if not isinstance(text, str):
        raise TypeError("experience text must be a string")
    if agent_state_version is not None and not isinstance(agent_state_version, str):
        raise TypeError("experience agent_state_version must be a string or None")
    if benchmark_id is not None and not isinstance(benchmark_id, str):
        raise TypeError("experience benchmark_id must be a string or None")
    if "agent_state_version" not in content or "benchmark_id" not in content:
        raise TypeError("experience entry requires agent_state_version and benchmark_id")
    return {
        "text": text,
        "agent_state_version": agent_state_version,
        "benchmark_id": benchmark_id,
    }


def _copy_entry(entry: dict) -> dict:
    return {
        "id": entry["id"],
        "text": entry["text"],
        "agent_state_version": entry["agent_state_version"],
        "benchmark_id": entry["benchmark_id"],
    }


class ExperienceBank:
    def __init__(self):
        self._entries = []

    async def append(self, content: dict) -> dict:
        normalized = _validate_content(content)
        entry_id = experience_id(normalized)
        for entry in self._entries:
            if entry["id"] == entry_id:
                # Stored entries stay private: callers always receive a fresh copy.
                return _copy_entry(entry)
        entry = {"id": entry_id, **normalized}
        self._entries.append(entry)
        return _copy_entry(entry)

    def list(self) -> list:
        return [_copy_entry(entry) for entry in self._entries]

    def to_json(self) -> dict:
        return {"entries": [_copy_entry(entry) for entry in self._entries]}

    @classmethod
    def from_json(cls, json: dict) -> "ExperienceBank":
        if not isinstance(json, dict) or not isinstance(json.get("entries"), list):
            raise TypeError("invalid experience bank JSON")
        bank = cls()
        seen = set()
        for raw in json["entries"]:
            if not isinstance(raw, dict) or not isinstance(raw.get("id"), str) or not raw["id"]:
                raise TypeError("experience entry id must be a non-empty string")
            fields = _validate_content(raw)
            if raw["id"] in seen:
                continue
            seen.add(raw["id"])
            bank._entries.append({"id": raw["id"], **fields})
        return bank
