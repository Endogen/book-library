"""Stream a CSV upload as ``(line, BookRecord | LineIssue)`` pairs for the importer."""

import codecs
import csv
import io
from collections.abc import Iterator
from typing import IO, Any

from pydantic import ValidationError

from booklib.errors import ValidationFailed
from booklib.exporting.format import BookRecord
from booklib.exporting.reader import describe
from booklib.exporting.sources.adapters import Adapter, adapter_for
from booklib.exporting.sources.columns import resolve_columns
from booklib.exporting.sources.convert import Converted, collect_cells, convert_cells
from booklib.schemas.transfer import LineIssue

SNIFF_BYTES = 64 * 1024
_DELIMITERS = (",", ";", "\t")
TEMPLATE_HEADER = (
    "title,authors,isbn,publisher,year,pages,rating,tags,categories,read_status,"
    "date_started,date_read,language,series,series_index,binding,notes"
)
TEMPLATE_ROW = (
    '"The Hobbit","J.R.R. Tolkien",9780261102217,"Allen & Unwin",1937,310,4.5,"fantasy, classic",'
    '"Fiction",read,2020-01-02,2020-02-03,en,"The Lord of the Rings",0,paperback,'
    '"Separate multiple authors with ; and tags with ,"'
)


class InvalidCsv(ValidationFailed):
    code = "invalid_csv"


def template_csv() -> str:
    return f"{TEMPLATE_HEADER}\n{TEMPLATE_ROW}\n"


def _detect_encoding(source: IO[bytes]) -> str:
    """UTF-8 (with or without BOM) when the file decodes as such, Windows-1252 otherwise."""
    sample = source.read(SNIFF_BYTES)
    source.seek(0)
    try:
        codecs.getincrementaldecoder("utf-8")().decode(sample, final=False)
    except UnicodeDecodeError:
        return "cp1252"
    return "utf-8-sig"


def _detect_delimiter(header_line: str) -> str:
    return max(_DELIMITERS, key=header_line.count)


def _text_stream(source: IO[bytes]) -> io.TextIOWrapper:
    return io.TextIOWrapper(source, encoding=_detect_encoding(source), errors="replace", newline="")


def _first_line(stream: io.TextIOWrapper) -> str:
    """The header line: skips leading blank lines and leaves the stream positioned on it."""
    stream.seek(0)
    while True:
        position = stream.tell()
        line = stream.readline()
        if not line:
            raise InvalidCsv("The CSV file is empty")
        if line.strip():
            stream.seek(position)
            return line


class CsvSource:
    """Opens the file and picks the adapter up front (so format problems are a clean 422)."""

    def __init__(
        self,
        source: IO[bytes],
        *,
        flavour: str | None = None,
        mapping: dict[str, str] | None = None,
    ) -> None:
        self.warnings: list[LineIssue] = []
        self._stream = _text_stream(source)
        header_line = _first_line(self._stream)
        self._reader = csv.DictReader(self._stream, delimiter=_detect_delimiter(header_line))
        headers = [h for h in (self._reader.fieldnames or []) if h is not None]
        self.adapter: Adapter = adapter_for(headers, flavour)
        self.columns = resolve_columns(headers, fixed=self.adapter.fixed_columns, explicit=mapping)
        if "title" not in self.columns.values():
            raise InvalidCsv(
                "No title column found; name a column 'title' or send a 'mapping'",
                details={"headers": headers[:50]},
            )

    def _convert(self, row: dict[str, Any]) -> Converted:
        cells = collect_cells(self.adapter.prepare(row), self.columns)
        converted = convert_cells(cells)
        self.adapter.finish(cells, converted)
        return converted

    def _next_row(self) -> dict[str, Any] | LineIssue | None:
        """The next row; a LineIssue when the CSV is broken (e.g. a cell above the csv module's
        128 KiB field limit: reading cannot go on after that); None at the end."""
        try:
            return next(self._reader, None)
        except csv.Error as error:
            line = self._reader.line_num + 1  # the record that failed starts on the next line
            message = f"The CSV cannot be read past this line ({error}); the rest was ignored"
            return LineIssue(line=line, message=message)

    def records(self) -> Iterator[tuple[int, BookRecord | LineIssue]]:
        while (row := self._next_row()) is not None:
            if isinstance(row, LineIssue):
                yield row.line, row
                return
            if not any((value or "").strip() for value in row.values() if isinstance(value, str)):
                continue
            line = self._reader.line_num
            converted = self._convert(row)
            self.warnings += [LineIssue(line=line, message=w) for w in converted.warnings]
            yield line, build_record(line, converted.values)


def build_record(line: int, values: dict[str, Any]) -> BookRecord | LineIssue:
    try:
        return BookRecord.model_validate(values)
    except ValidationError as error:
        return LineIssue(line=line, message=describe(error))
