"""The MCP server: read-only tools on the same Python services as the Shop Assistant."""

import asyncio

import pytest
from sqlalchemy.exc import InternalError

from app import mcp_server
from app.models import Customer


@pytest.fixture(autouse=True)
def local(monkeypatch, local_engine):
    monkeypatch.setattr(mcp_server, "get_engine", lambda: local_engine)


def test_the_tools_answer_from_the_ledger(local_db):
    local_db.add(Customer(name="Ravi", phone="9000000021", total_due=4.5))
    local_db.commit()
    found = mcp_server.search_customer("Ravi")
    assert found["customers"][0]["total_due"]["grams"] == "4.500"
    assert mcp_server.list_orders(overdue_only=True)["total_found"] == 0


def test_every_call_is_read_only(local_db):
    def write(db):
        db.add(Customer(name="Not allowed"))
        db.flush()

    with pytest.raises(InternalError, match="read-only transaction"):
        mcp_server.read_only(write)


def test_only_read_only_tools_are_listed():
    tools = asyncio.run(mcp_server.mcp.list_tools())
    assert {tool.name for tool in tools} == {
        "search_customer", "get_customer_dues", "get_order", "list_orders",
        "get_daily_summary", "get_loss_report",
    }  # fmt: skip
    assert all(tool.annotations.read_only_hint for tool in tools)
