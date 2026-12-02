"""Byte-bounded in-memory LRU for generated image thumbnails."""

from collections import OrderedDict


class ThumbnailCache:
    def __init__(self, max_bytes: int) -> None:
        self._max_bytes = max_bytes
        self._size = 0
        self._items: OrderedDict[tuple[str, int], tuple[bytes, str]] = OrderedDict()

    def get(self, key: tuple[str, int]) -> tuple[bytes, str] | None:
        item = self._items.get(key)
        if item is not None:
            self._items.move_to_end(key)
        return item

    def put(self, key: tuple[str, int], data: bytes, mime: str) -> None:
        if len(data) > self._max_bytes:
            return
        previous = self._items.pop(key, None)
        if previous is not None:
            self._size -= len(previous[0])
        self._items[key] = (data, mime)
        self._size += len(data)
        while self._size > self._max_bytes:
            _, (evicted, _) = self._items.popitem(last=False)
            self._size -= len(evicted)

    def __len__(self) -> int:
        return len(self._items)
