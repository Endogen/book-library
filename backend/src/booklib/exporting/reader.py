"""Safe, streaming reader of ``.codex`` archives.

Everything untrusted is checked before any record is looked at: ZIP structure, entry names
(zip-slip), sizes and compression ratios (zip bombs), manifest + format version, integrity hash
of ``books.jsonl``. Records are then parsed line by line; images / digital copies are read one at
a time on demand and verified against their hashes.
"""

import hashlib
import json
import re
import zipfile
import zlib
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from typing import IO, Any

from pydantic import BaseModel, ValidationError

from booklib.config import Settings
from booklib.errors import ValidationFailed
from booklib.exporting import format as fmt
from booklib.schemas.transfer import LineIssue

_MIB = 1024 * 1024
_WINDOWS_DRIVE = re.compile(r"^[A-Za-z]:")
_ZIP_FAILURES = (zipfile.BadZipFile, zlib.error, EOFError, OSError, NotImplementedError)


class InvalidArchive(ValidationFailed):
    code = "invalid_archive"


class UnsupportedFormatVersion(ValidationFailed):
    code = "unsupported_format_version"


class ArchiveIntegrityError(ValidationFailed):
    code = "archive_integrity_error"


class AssetUnavailable(Exception):
    """An image or digital copy cannot be used (missing, corrupt, wrong hash)."""


@dataclass(frozen=True)
class ArchiveLimits:
    max_entry_bytes: int
    max_total_bytes: int
    max_entries: int = 200_000
    max_ratio: int = 200  # uncompressed : compressed, for entries above ``ratio_floor``
    ratio_floor: int = _MIB
    max_line_bytes: int = 4 * _MIB
    max_document_bytes: int = 16 * _MIB

    @classmethod
    def from_settings(cls, settings: Settings) -> "ArchiveLimits":
        cap = settings.max_upload_bytes
        return cls(max_entry_bytes=cap, max_total_bytes=cap * 8)


def unsafe_name(name: str) -> bool:
    """Names a well-behaved exporter never produces: absolute, drive, backslash, ``..``, NUL."""
    if not name or len(name) > 1024 or "\\" in name or "\x00" in name:
        return True
    if name.startswith("/") or _WINDOWS_DRIVE.match(name):
        return True
    return any(part in {"", ".", ".."} for part in name.rstrip("/").split("/"))


def _reject(entry: zipfile.ZipInfo, reason: str) -> InvalidArchive:
    return InvalidArchive(
        f"Rejected archive entry {entry.filename!r}: {reason}",
        details={"entry": entry.filename[:200], "reason": reason},
    )


def _check_entry(entry: zipfile.ZipInfo, limits: ArchiveLimits) -> None:
    if unsafe_name(entry.filename):
        raise _reject(entry, "unsafe path")
    if entry.flag_bits & 0x1:
        raise _reject(entry, "encrypted entries are not supported")
    if entry.file_size > limits.max_entry_bytes:
        raise _reject(entry, "entry is larger than the upload limit")
    compressed = max(entry.compress_size, 1)
    if entry.file_size > limits.ratio_floor and entry.file_size / compressed > limits.max_ratio:
        raise _reject(entry, "suspicious compression ratio (possible zip bomb)")


def check_archive(archive: zipfile.ZipFile, limits: ArchiveLimits) -> None:
    entries = archive.infolist()
    if len(entries) > limits.max_entries:
        raise InvalidArchive(f"Archive has more than {limits.max_entries} entries")
    names = [entry.filename for entry in entries]
    if len(set(names)) != len(names):
        raise InvalidArchive("Archive contains duplicate entry names")
    for entry in entries:
        _check_entry(entry, limits)
    if sum(entry.file_size for entry in entries) > limits.max_total_bytes:
        raise InvalidArchive("Archive expands to more than the allowed total size")


def _major(version: Any) -> int | None:
    if isinstance(version, bool):
        return None
    if isinstance(version, int):
        return version
    match = re.fullmatch(r"(\d+)(\.\d+)*", version) if isinstance(version, str) else None
    return int(match.group(1)) if match else None


def check_version(document: dict[str, Any]) -> None:
    if document.get("format") != fmt.FORMAT_NAME:
        raise InvalidArchive(f"Not a Codex library archive (format must be '{fmt.FORMAT_NAME}')")
    if _major(document.get("version")) not in fmt.SUPPORTED_VERSIONS:
        raise UnsupportedFormatVersion(
            f"Archive format version {document.get('version')!r} is not supported",
            details={"supported_versions": sorted(fmt.SUPPORTED_VERSIONS)},
        )


def numbered_lines(stream: IO[bytes], max_len: int) -> Iterator[tuple[int, bytes | None]]:
    """(line number, bytes) of a binary stream; over-long lines yield None and are skipped."""
    number = 0
    while line := stream.readline(max_len + 1):
        number += 1
        if len(line) > max_len and not line.endswith(b"\n"):
            while (rest := stream.readline(max_len)) and not rest.endswith(b"\n"):
                pass
            yield number, None
        else:
            yield number, line


def describe(error: ValidationError) -> str:
    parts = []
    for item in error.errors(include_url=False)[:4]:
        where = ".".join(str(p) for p in item["loc"])
        parts.append(f"{where}: {item['msg']}" if where else item["msg"])
    return "; ".join(parts)


def parse_record[R: BaseModel](
    number: int, line: bytes | None, model: type[R], what: str = "a book record"
) -> R | LineIssue:
    if line is None:
        return LineIssue(line=number, message=f"line is too long to be {what}")
    try:
        return model.model_validate_json(line, strict=True)
    except ValidationError as error:
        return LineIssue(line=number, message=describe(error))


def _image_ref_of(name: str) -> str | None:
    """``images/<sha>.<ext>`` -> ``images/<sha>`` when that is a well-formed image entry."""
    stem = name.rsplit(".", 1)[0] if name.startswith(f"{fmt.IMAGE_DIR}/") else ""
    return stem if fmt.image_sha(stem) else None


class ArchiveReader:
    def __init__(self, source: IO[bytes], limits: ArchiveLimits) -> None:
        self.limits = limits
        self.zip = self._open(source)
        check_archive(self.zip, limits)
        self.names = {entry.filename for entry in self.zip.infolist()}
        self.manifest = self._load_manifest()
        refs = {name: _image_ref_of(name) for name in self.names}
        self._images = {ref: name for name, ref in refs.items() if ref}

    @staticmethod
    def _open(source: IO[bytes]) -> zipfile.ZipFile:
        try:
            return zipfile.ZipFile(source)
        except _ZIP_FAILURES as error:
            raise InvalidArchive(
                "The file is not a valid ZIP archive (corrupt or truncated)"
            ) from error

    def close(self) -> None:
        self.zip.close()

    @contextmanager
    def _entry(self, name: str) -> Iterator[IO[bytes]]:
        """Open an entry, turning ZIP-level damage (bad CRC, truncation) into InvalidArchive."""
        try:
            with self.zip.open(name) as stream:
                yield stream
        except _ZIP_FAILURES as error:
            raise InvalidArchive(f"Archive entry {name!r} is corrupt: {error}") from error

    def _read(self, name: str) -> bytes:
        with self._entry(name) as stream:
            return stream.read()

    def _read_document(self, name: str) -> Any:
        if name not in self.names:
            raise InvalidArchive(f"Archive has no {name}")
        if self.zip.getinfo(name).file_size > self.limits.max_document_bytes:
            raise InvalidArchive(f"{name} is too large")
        try:
            return json.loads(self._read(name))
        except ValueError as error:
            raise InvalidArchive(f"{name} is not valid JSON: {error}") from error

    def _load_manifest(self) -> fmt.Manifest:
        document = self._read_document(fmt.MANIFEST)
        if not isinstance(document, dict):
            raise InvalidArchive("manifest.json must be a JSON object")
        check_version(document)
        try:
            manifest = fmt.Manifest.model_validate(document)
        except ValidationError as error:
            raise InvalidArchive(f"Invalid manifest.json: {describe(error)}") from error
        if fmt.BOOKS not in self.names:
            raise InvalidArchive(f"Archive has no {fmt.BOOKS}")
        return manifest

    # --- integrity ---

    def verify_records(self) -> None:
        """Hash ``books.jsonl`` (and ``wishlist.jsonl``) against the manifest before trusting a
        single record."""
        for name in (fmt.BOOKS, fmt.WISHLIST):
            if name in self.names:
                self._verify(name)

    def _verify(self, name: str) -> None:
        expected = self.manifest.entries.get(name)
        digest, size = hashlib.sha256(), 0
        with self._entry(name) as stream:
            while chunk := stream.read(_MIB):
                digest.update(chunk)
                size += len(chunk)
        if expected and (expected.sha256 != digest.hexdigest() or expected.size != size):
            raise ArchiveIntegrityError(f"{name} does not match the manifest hash")

    # --- records ---

    def _lines[R: BaseModel](
        self, name: str, model: type[R], what: str
    ) -> Iterator[tuple[int, R | LineIssue]]:
        with self._entry(name) as stream:
            for number, line in numbered_lines(stream, self.limits.max_line_bytes):
                if line is None or line.strip():
                    yield number, parse_record(number, line, model, what)

    def records(self) -> Iterator[tuple[int, fmt.BookRecord | LineIssue]]:
        return self._lines(fmt.BOOKS, fmt.BookRecord, "a book record")

    def wishes(self) -> Iterator[tuple[int, fmt.WishRecord | LineIssue]] | None:
        """The wishlist records, or None when the archive carries no wishlist (a selection, or
        an archive written before wishlists existed)."""
        if fmt.WISHLIST not in self.names:
            return None
        return self._lines(fmt.WISHLIST, fmt.WishRecord, "a wishlist record")

    # --- assets (called from worker threads, one at a time) ---

    def read_image(self, ref: str) -> bytes:
        name = self._images.get(ref)
        if name is None:
            raise AssetUnavailable("it is missing from the archive")
        return self._verified(name, fmt.image_sha(ref))

    def read_file(self, path: str, sha256: str) -> bytes:
        if path not in self.names or not path.startswith(f"{fmt.FILE_DIR}/"):
            raise AssetUnavailable("it is missing from the archive")
        return self._verified(path, sha256)

    def _verified(self, name: str, sha256: str | None) -> bytes:
        try:
            data = self._read(name)
        except InvalidArchive as error:
            raise AssetUnavailable(error.message) from error
        if hashlib.sha256(data).hexdigest() != sha256:
            raise AssetUnavailable("its content does not match its hash")
        return data

    def document(self, name: str) -> Any | None:
        """A JSON side document (settings...), or None when the archive does not carry it."""
        return self._read_document(name) if name in self.names else None
