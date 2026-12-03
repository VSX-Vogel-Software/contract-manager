"""Vertragssuche: PO-Praefix, AB- und Angebotsnummer."""
from datetime import date
from unittest.mock import Mock

import pytest

from apps.contracts.models import Contract
from apps.contracts.search import search_terms
from apps.core.context import Context
from apps.customers.models import Customer
from apps.tenants.models import Role, Tenant, User
from config.schema import schema

QUERY = """
query Contracts($search: String, $status: String, $page: Int) {
  contracts(search: $search, status: $status, page: $page) {
    items { id name }
    totalCount
    page
  }
}
"""


@pytest.mark.parametrize(
    "raw, expected",
    [
        (None, []),
        ("", []),
        ("   ", []),
        ("PO 2026008", ["PO 2026008", "2026008"]),
        ("po-2026008", ["po-2026008", "2026008"]),
        ("PO: 2026008", ["PO: 2026008", "2026008"]),
        ("P.O. 2026008", ["P.O. 2026008", "2026008"]),
        ("PO-Nr. 2026008", ["PO-Nr. 2026008", "2026008"]),
        ("PO#2026008", ["PO#2026008", "2026008"]),
        ("  2026008 ", ["2026008"]),
        ("Pompetravaini", ["Pompetravaini"]),
        ("polish", ["polish"]),
        ("PO mail", ["PO mail"]),
    ],
)
def test_search_terms(raw, expected):
    assert search_terms(raw) == expected


def test_search_terms_caps_length():
    assert len(search_terms("x" * 5000)[0]) == 200


@pytest.fixture
def tenant(db):
    return Tenant.objects.create(name="Search Tenant", currency="EUR")


@pytest.fixture
def context(tenant):
    user = User.objects.create_user(email="search@example.com", password="pw123456", tenant=tenant)
    user.roles.add(Role.objects.get(tenant=tenant, name="Admin"))
    return Context(request=Mock(), user=user)


@pytest.fixture
def contracts(tenant):
    customer = Customer.objects.create(tenant=tenant, name="ACME AG", is_active=True)

    def make(name, **fields):
        return Contract.objects.create(
            tenant=tenant,
            customer=customer,
            name=name,
            status=Contract.Status.ACTIVE,
            start_date=date(2026, 1, 1),
            billing_start_date=date(2026, 1, 1),
            **fields,
        )

    return {
        "po": make("Mit PO", po_number="2026008"),
        "ab": make("Mit AB", order_confirmation_number="OC-VSX-26-0039"),
        "offer": make("Mit Angebot", offer_number="20260827-122901468"),
        "other": make("Ohne Nummern"),
    }


def _names(context, search, page=1):
    result = schema.execute_sync(
        QUERY, variable_values={"search": search, "status": "", "page": page}, context_value=context
    )
    assert result.errors is None, result.errors
    return sorted(c["name"] for c in result.data["contracts"]["items"])


@pytest.mark.django_db
@pytest.mark.parametrize("search", ["2026008", "PO 2026008", "po-2026008", "PO: 2026008"])
def test_finds_po_with_and_without_prefix(context, contracts, search):
    assert _names(context, search) == ["Mit PO"]


@pytest.mark.django_db
def test_finds_order_confirmation_number(context, contracts):
    assert _names(context, "OC-VSX-26-0039") == ["Mit AB"]


@pytest.mark.django_db
def test_finds_offer_number(context, contracts):
    assert _names(context, "122901468") == ["Mit Angebot"]


@pytest.mark.django_db
def test_page_below_one_does_not_fail(context, contracts):
    assert len(_names(context, "", page=0)) == 4
    assert len(_names(context, "", page=-3)) == 4
