"""Enumerations shared by ORM models and API schemas."""

from enum import StrEnum


class Binding(StrEnum):
    hardcover = "hardcover"
    paperback = "paperback"
    ebook = "ebook"
    audiobook = "audiobook"
    other = "other"


class Rarity(StrEnum):
    common = "common"
    uncommon = "uncommon"
    rare = "rare"
    very_rare = "very_rare"
    legendary = "legendary"


class Condition(StrEnum):
    mint = "mint"
    near_mint = "near_mint"
    very_good = "very_good"
    good = "good"
    fair = "fair"
    poor = "poor"


class ReadStatus(StrEnum):
    unread = "unread"
    reading = "reading"
    read = "read"
    abandoned = "abandoned"


class ReadingOutcome(StrEnum):
    """How one read of a book went; a book's ``read_status`` mirrors its latest read."""

    reading = "reading"
    read = "read"
    abandoned = "abandoned"


class Availability(StrEnum):
    in_stock = "in_stock"
    out_of_stock = "out_of_stock"
    unknown = "unknown"
    preorder = "preorder"
    used_only = "used_only"


class FileKind(StrEnum):
    epub = "epub"
    pdf = "pdf"
    txt = "txt"
    md = "md"
    html = "html"
    cbz = "cbz"
    other = "other"


class WishPriority(StrEnum):
    """Declared most wanted first: the database enum sorts in this order."""

    high = "high"
    medium = "medium"
    low = "low"
