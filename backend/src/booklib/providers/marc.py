"""Minimal MARC21-XML (slim) reader for SRU answers, on the standard library only.

The input is a trusted national-library response, but it is still hostile-input-safe: documents
with DTD / entity declarations are refused before parsing (no entity expansion tricks) and the
transport layer already caps the response size.
"""

import re
import xml.etree.ElementTree as ET
from collections.abc import Iterator
from dataclasses import dataclass

from booklib.providers.http import ProviderError

SLIM = "{http://www.loc.gov/MARC21/slim}"
_C1_CONTROLS = re.compile("[\x80-\x9f]")  # e.g. DNB non-sorting markers around leading articles
_TRAILING_ISBD = re.compile(r"[\s/:;,=]+$")


def clean(value: str | None) -> str:
    """Strip C1 control characters and trailing ISBD punctuation (' /', ' :', ',')."""
    return _TRAILING_ISBD.sub("", _C1_CONTROLS.sub("", value or "")).strip()


@dataclass(frozen=True)
class MarcRecord:
    element: ET.Element

    def control(self, tag: str) -> str | None:
        for field in self.element.iterfind(f"{SLIM}controlfield"):
            if field.get("tag") == tag:
                return field.text
        return None

    def _datafields(self, tag: str, ind2: str | None = None) -> Iterator[ET.Element]:
        for field in self.element.iterfind(f"{SLIM}datafield"):
            if field.get("tag") == tag and (ind2 is None or field.get("ind2") == ind2):
                yield field

    def subfields(self, tag: str, code: str, ind2: str | None = None) -> list[str]:
        """All non-empty ``$code`` values of every ``tag`` field, cleaned, in document order."""
        values = (
            clean(sub.text)
            for field in self._datafields(tag, ind2)
            for sub in field.iterfind(f"{SLIM}subfield")
            if sub.get("code") == code
        )
        return [value for value in values if value]

    def fields(self, tag: str) -> list[dict[str, str]]:
        """Every ``tag`` field as ``{code: first cleaned value}``, in document order."""
        found = []
        for field in self._datafields(tag):
            values: dict[str, str] = {}
            for sub in field.iterfind(f"{SLIM}subfield"):
                values.setdefault(sub.get("code") or "", clean(sub.text))
            found.append(values)
        return found

    def first(self, tag: str, code: str, ind2: str | None = None) -> str | None:
        found = self.subfields(tag, code, ind2)
        return found[0] if found else None

    def coded_names(self, tag: str, relator: str) -> list[str]:
        """``$a`` of ``tag`` fields whose relator code ``$4`` equals ``relator`` (e.g. 'aut')."""
        names: list[str] = []
        for field in self._datafields(tag):
            codes = {s.text for s in field.iterfind(f"{SLIM}subfield") if s.get("code") == "4"}
            name = next(
                (clean(s.text) for s in field.iterfind(f"{SLIM}subfield") if s.get("code") == "a"),
                "",
            )
            if relator in codes and name:
                names.append(name)
        return names


def parse_sru_records(xml_text: str) -> list[MarcRecord]:
    """The MARC records of an SRU ``searchRetrieveResponse``; ProviderError on bad XML."""
    if "<!DOCTYPE" in xml_text or "<!ENTITY" in xml_text:
        raise ProviderError("The provider sent unexpected XML (DTD declarations are refused)")
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError as error:
        raise ProviderError("The provider sent unexpected, malformed XML") from error
    return [MarcRecord(element) for element in root.iter(f"{SLIM}record")]
