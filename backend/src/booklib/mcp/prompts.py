"""MCP prompts: reusable workflows that tell an agent how to use the tools well."""

from mcp.server.mcpserver import MCPServer

CATALOGUE = """\
You are cataloguing books into the owner's Codex library. Source of the books: {source}.

Workflow:
1. Call collection_overview once to see what is already owned.
2. Collect the ISBN / EAN codes (digits; hyphens are fine). Do not invent codes: if a code cannot
   be read, ask the user.
3. Call batch_add_books_by_barcode with ALL codes (max 50 per call). Add tags / read_status /
   location in the same call when the user told you (e.g. tags=["to-read"], location="Shelf 3").
4. Read the per-code results:
   - added: done. duplicate: already owned, mention it and do not add again.
   - ambiguous: show the candidates (title, author, publisher, year) and ask which one is right,
     then call add_book_from_candidate with that candidate object.
   - not_found: for codes with a title in hand use lookup_text then add_book_from_candidate;
     otherwise add_book with what the user knows.
   - invalid / error: report the message; retry errors once later.
5. Finish with a short report: how many added, duplicates, and what still needs the user.

Rules: never guess a book from a title alone; never delete or overwrite without the user's
go-ahead; lookups spend provider quota, so do not loop over the same code."""

RECOMMENDATIONS = """\
Recommend {count} books for the owner to read next from the collection they already own.
{mood}
Workflow:
1. Call collection_overview, then get_insights for taste signals (favourite authors/categories).
2. Call search_books with read_status="unread" (add query/category filters for the mood) and
   find authors the owner rates highly: analytics_query with measures ["avg_rating","books"],
   dimensions ["author"], book_filters {{"rating_min": 4}}.
3. Pick {count} unread books. For each give: title, author, why it fits (cite the evidence, such
   as "you rated 4 of 5 Pratchett books above 4.0"), page count, and series position.
4. Prefer starting an unread series at volume 1 and avoid abandoned authors.
Do not recommend books that are not in the collection unless the user asks for purchases; if asked,
say clearly that they are suggestions to buy."""

AUDIT = """\
Audit the Codex catalogue and fix data-quality problems with the owner's consent.

Workflow:
1. get_data_quality_report: note the score and the checks with findings.
2. For each check, in severity order (critical, warning, info): list the affected books with
   search_books(filter=<check filter>) (find_duplicates for duplicates, barcode clashes and
   author spellings) and show a short sample.
3. Propose concrete fixes and ASK before applying a batch:
   - missing barcode/cover/pages/summary: lookup_text then update_book (cover_url, page_count ...)
   - categories: list_facets(kinds=["categories"]) to reuse existing names, then set_categories
   - author spellings: update_book on the odd ones to the dominant spelling
   - duplicates: keep the richer record; delete_book(confirm=false) shows what would go; only use
     confirm=true after the user agrees
4. Re-run get_data_quality_report and report the score before and after.
Never delete without an explicit yes; export_collection first if the user wants a backup."""

VALUATION = """\
Produce a valuation report of the collection{currency}.

Workflow:
1. collection_overview for the headline numbers (money_spent, live_value, value_change).
2. analytics_query: measures ["books","spent","live_value","value_delta"], dimensions
   ["category"] (then ["author"] limited to 10) sorted by live_value descending.
3. Rare or signed books: analytics_query with filter
   {{"op":"or","children":[{{"field":"rarity","op":"in","value":["rare","very_rare","legendary"]}},
   {{"field":"signed","op":"eq","value":true}}]}}.
4. Coverage: books without a live price (get_data_quality_report, check missing_price is about the
   purchase price; use analytics_query measure "books" with filter live_price is_null). Offer
   refresh_live_price for the most valuable books lacking fresh quotes (needs a barcode and an
   enabled price provider: list_providers).
5. Report: total spent, current live value, gain/loss and percentage, top 5 value books, the
   categories driving the change, and caveats (live prices come from retailers in their own
   currency, are not appraisals, and cover only books with a barcode)."""


REVIEW = """Draft the owner's review of {book}, in their own voice, from what they already recorded.
A review is public (visitors see it next to the rating), so it is the owner's opinion, never
yours.

Workflow:
1. Find the book: search_books(query=...) and, if several match, ask which one. Then get_book.
2. Gather the owner's own material from the record: rating, the existing review, readings (dates,
   outcome, the note on each read), quotes (and their notes), notes, tags.
3. Too little to go on (no rating, no notes, no reading notes, no quotes)? Do not invent an
   opinion: ask the owner two or three short questions (what stayed with them, what did not work,
   who they would give it to) and draft from the answers.
4. Draft 80-150 words, first person, plain and specific, grounded only in that material: no
   claims the owner did not make, no plot spoilers beyond what their notes already say. Quote at
   most one of their kept quotes. Keep private details out (prices, who borrowed it, where it
   stands): notes are private, the review is public.
5. Show the draft and ask before saving. If there is already a review, show both and ask whether
   to replace it. Only after a yes: update_book(book_id=..., review="..."). Offer to adjust the
   tone or length first."""

SUMMARIES = """Fill in missing summaries for up to {count} books in the Codex library.

Workflow:
1. Find them: search_books(filter={{"op": "and", "children": [{{"field": "summary", "op":
   "is_null"}}]}}, limit={count}).
2. For each book, prefer the metadata providers: lookup_barcode(barcode=...) when it has a
   barcode, else lookup_text(title=..., author=...). Use a candidate's summary only when the
   candidate is clearly the same book (title and first author match). Lookups spend provider
   quota: one per book, no retries in a loop.
3. No provider summary? Write one yourself only if you are confident you know this exact book:
   two or three neutral, spoiler-free sentences about what it is, not whether it is good. If you
   are not sure, skip it and say so; never guess from the title alone.
4. Show the batch as a list (title, source: provider name or "written by the assistant", the
   summary) and ASK before saving anything. Then update_book(book_id=..., summary="...") for each
   book the owner approved.
5. Report how many were filled, from where, and which were skipped; offer the next batch."""


def register(server: MCPServer) -> None:
    @server.prompt(
        name="catalogue_new_books",
        title="Catalogue new books",
        description="Scan or list ISBNs and add them to the library without guessing",
    )
    def catalogue_new_books(source: str = "a pile of physical books") -> str:
        return CATALOGUE.format(source=source)

    @server.prompt(
        name="reading_recommendations",
        title="Reading recommendations",
        description="Recommend unread books from the collection with evidence",
    )
    def reading_recommendations(count: int = 5, mood: str = "") -> str:
        extra = f"The owner is in the mood for: {mood}.\n" if mood else ""
        return RECOMMENDATIONS.format(count=count, mood=extra)

    @server.prompt(
        name="collection_audit",
        title="Collection audit",
        description="Walk through the data-quality report and fix problems with consent",
    )
    def collection_audit() -> str:
        return AUDIT

    @server.prompt(
        name="valuation_report",
        title="Valuation report",
        description="What the collection cost and is worth now, with the drivers",
    )
    def valuation_report(currency: str = "") -> str:
        return VALUATION.format(currency=f" (in {currency})" if currency else "")

    @server.prompt(
        name="draft_review",
        title="Draft a review",
        description="Draft the owner's review from their own rating, reads, notes and quotes",
    )
    def draft_review(book: str) -> str:
        return REVIEW.format(book=book)

    @server.prompt(
        name="fill_missing_summaries",
        title="Fill missing summaries",
        description="Fill in missing summaries from the providers, saved with consent",
    )
    def fill_missing_summaries(count: int = 20) -> str:
        return SUMMARIES.format(count=count)
