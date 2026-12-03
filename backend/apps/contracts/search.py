"""Freitextsuche der Vertragsliste."""
import re

from django.db.models import Q

# Felder, die die Suche der Vertragsliste durchsucht (icontains)
CONTRACT_SEARCH_FIELDS = (
    "customer__name",
    "name",
    "netsuite_sales_order_number",
    "netsuite_contract_number",
    "po_number",
    "order_confirmation_number",
    "offer_number",
)

# Fuehrendes "PO" vor einer Nummer: "PO 2026008", "PO-2026008", "PO: 2026008",
# "P.O. 2026008", "PO-Nr. 2026008", "PO#2026008". Nur wenn danach eine Ziffer
# folgt - "Pompetravaini" oder "polish" bleiben unangetastet.
_PO_PREFIX = re.compile(
    r"^\s*p\.?\s*o\.?\s*[-:#]?\s*(?:nr\.?|no\.?|nummer|number)?\s*[-:#]?\s*(?=\d)",
    re.IGNORECASE,
)

MAX_SEARCH_LENGTH = 200


def search_terms(search: str | None) -> list[str]:
    """Suchbegriffe: der Text selbst und, falls er mit "PO" beginnt, die Nummer ohne Praefix."""
    if not search:
        return []
    term = search.strip()[:MAX_SEARCH_LENGTH]
    if not term:
        return []
    terms = [term]
    stripped = _PO_PREFIX.sub("", term, count=1).strip()
    if stripped and stripped != term:
        terms.append(stripped)
    return terms


def contract_search_q(search: str | None) -> Q | None:
    """Q-Filter fuer die Vertragssuche, None ohne Suchbegriff."""
    terms = search_terms(search)
    if not terms:
        return None
    q = Q()
    for term in terms:
        for field in CONTRACT_SEARCH_FIELDS:
            q |= Q(**{f"{field}__icontains": term})
    return q
