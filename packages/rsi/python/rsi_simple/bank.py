"""The experience bank: append-only lessons deduplicated by content hash."""


from .canonical import experience_id


class ExperienceBank:
    def __init__(self):
        self._entries = []

    async def append(self, content: dict) -> dict:
        normalized = {
            "text": content["text"],
            "agent_state_version": content["agent_state_version"],
            "benchmark_id": content["benchmark_id"],
        }
        entry_id = experience_id(normalized)
        for entry in self._entries:
            if entry["id"] == entry_id:
                # Stored entries stay private: callers always receive a fresh copy.
                return dict(entry)
        entry = {"id": entry_id, **normalized}
        self._entries.append(entry)
        return dict(entry)

    def list(self) -> list:
        return [dict(entry) for entry in self._entries]

    def to_json(self) -> dict:
        return {"entries": [dict(entry) for entry in self._entries]}

    @classmethod
    def from_json(cls, json: dict) -> "ExperienceBank":
        bank = cls()
        seen = set()
        for entry in json["entries"]:
            if entry["id"] in seen:
                continue
            seen.add(entry["id"])
            bank._entries.append(dict(entry))
        return bank
