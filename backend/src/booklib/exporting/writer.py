"""Deterministic, streaming ZIP writer that records an integrity entry for everything it writes."""

import hashlib
import zipfile
from types import TracebackType
from typing import IO, Self

from booklib.exporting.format import EntryInfo

_EPOCH = (1980, 1, 1, 0, 0, 0)  # fixed timestamps: same content -> byte-identical archive
_UNIX = 3
_REGULAR_FILE_0644 = 0o100644 << 16


class EntryStream:
    """Writable view of one open ZIP entry (``with writer.stream(...) as out: out.write(...)``)."""

    def __init__(self, writer: "ArchiveWriter", info: zipfile.ZipInfo) -> None:
        self._writer = writer
        self._info = info
        self._digest = hashlib.sha256()
        self._size = 0
        self._handle: IO[bytes] | None = None

    def __enter__(self) -> Self:
        self._handle = self._writer.zip.open(self._info, "w")
        return self

    def write(self, data: bytes) -> None:
        assert self._handle is not None
        self._handle.write(data)
        self._digest.update(data)
        self._size += len(data)

    def __exit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        assert self._handle is not None
        self._handle.close()
        if exc_type is None:
            self._writer.entries[self._info.filename] = EntryInfo(
                sha256=self._digest.hexdigest(), size=self._size
            )


class ArchiveWriter:
    def __init__(self, target: IO[bytes]) -> None:
        self.zip = zipfile.ZipFile(target, "w", allowZip64=True)
        self.entries: dict[str, EntryInfo] = {}

    def stream(self, name: str, *, compress: bool, size_hint: int = 0) -> EntryStream:
        info = zipfile.ZipInfo(name, date_time=_EPOCH)
        info.compress_type = zipfile.ZIP_DEFLATED if compress else zipfile.ZIP_STORED
        info.create_system = _UNIX
        info.external_attr = _REGULAR_FILE_0644
        info.file_size = size_hint  # lets zipfile pick ZIP64 up front for big entries
        return EntryStream(self, info)

    def add_bytes(self, name: str, data: bytes, *, compress: bool = True) -> None:
        with self.stream(name, compress=compress, size_hint=len(data)) as out:
            out.write(data)

    def close(self) -> None:
        self.zip.close()
