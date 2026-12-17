"""The Morning Shop Workflow: three steps, the owner's approval, then the reminders."""

from datetime import date, timedelta

import pytest
from langchain_core.messages import AIMessage
from pydantic import SecretStr
from sqlalchemy import text

from app.ai import agent, morning, shop
from app.config import get_settings
from app.models import ActivityLog, Customer
from app.models.base import utcnow
from app.services import notify

DAY = date(2026, 12, 17)
SECRET = "s" * 40


class Writer:
    """A model that answers each task with its text. The three steps run in any order."""

    TASKS = {"summary": "3 short lines", "loss": "lost more gold", "reminders": "Tanglish"}

    def __init__(self, summary="", loss="", reminders=""):
        self.answers = {"summary": summary, "loss": loss, "reminders": reminders}

    def invoke(self, messages):
        task = next(k for k, words in self.TASKS.items() if words in messages[-1].content)
        return AIMessage(self.answers[task])


@pytest.fixture(autouse=True)
def setup(monkeypatch, local_engine):
    monkeypatch.setattr(shop, "today", lambda: DAY)
    monkeypatch.setattr("app.routers.morning.today", lambda: DAY)
    url = local_engine.url.set(drivername="postgresql").render_as_string(hide_password=False)
    monkeypatch.setattr(morning, "checkpointer_url", lambda: url)
    yield
    with local_engine.begin() as conn:
        conn.execute(text("TRUNCATE checkpoints, checkpoint_blobs, checkpoint_writes"))


@pytest.fixture
def owing(local_db):
    rows = [
        Customer(name="Ravi", phone="9000000011", total_due=5.25),
        Customer(name="Meena", phone="9000000012", total_due=2.5),
        # Reminded two days ago: left out.
        Customer(
            name="Kumar",
            phone="9000000013",
            total_due=9.0,
            last_whatsapp_alert_at=utcnow() - timedelta(days=2),
        ),
        Customer(name="No Phone", total_due=3.0),
        Customer(name="Settled", phone="9000000014", total_due=0),
    ]
    local_db.add_all(rows)
    local_db.commit()
    return {row.name: row.id for row in rows}


@pytest.fixture
def sent(monkeypatch):
    messages = []

    def fake(db, customer, text):
        messages.append((customer.name, text))
        return "sent"

    monkeypatch.setattr(notify, "due_alert", fake)
    return messages


def test_only_numbers_from_the_facts_pass():
    facts = '{"bills": 3, "grams": "12.500"}'
    assert morning.only_given_numbers("3 bills, 12.500 g", facts)
    assert morning.only_given_numbers("12.5 g", facts)
    assert not morning.only_given_numbers("4 bills", facts)


def run(local_db, writer):
    with morning.saved_runs() as saved:
        workflow = morning.build(local_db, [writer], saved)
        return morning.start(workflow, morning.thread_id(DAY), DAY, demo=False)


def test_the_three_steps_wait_for_the_owner(local_db, owing):
    writer = Writer(
        summary="Yesterday was quiet: 0 bills.",
        reminders="Ravi, vanakkam! Kadaikku vandhu due settle pannunga.\n"
        "Meena, vanakkam! Konjam vaanga.",
    )
    result = run(local_db, writer)
    assert result["status"] == "waiting"
    assert result["summary"]["customers_who_owe"] == 4
    assert result["summary_text"] == "Yesterday was quiet: 0 bills."
    assert [r["name"] for r in result["reminders"]] == ["Ravi", "Meena"]
    ravi = result["reminders"][0]
    assert ravi["due_grams"] == "5.250"
    assert ravi["text"].startswith("Ravi, vanakkam!")
    # The numbers come from Python's own reminder message.
    assert "5.250g" in ravi["text"]
    # A second start the same day does not run again.
    assert run(local_db, Writer())["summary_text"] == result["summary_text"]


def test_a_text_with_a_made_up_number_is_replaced(local_db, owing):
    result = run(
        local_db, Writer(summary="Yesterday 7 bills came in.", reminders="Ravi 50 g\nMeena")
    )
    assert "7 bills" not in result["summary_text"]
    assert result["summary_text"].startswith("Yesterday: 0 bills received")
    assert "0 bills are late" in result["summary_text"]
    # A greeting with a number is dropped: only Python's message goes out.
    assert result["reminders"][0]["text"].startswith("வணக்கம் Ravi")


def test_without_a_model_the_report_is_still_made(local_db, owing):
    with morning.saved_runs() as saved:
        workflow = morning.build(local_db, [], saved)
        result = morning.start(workflow, "t-1", DAY, demo=False)
    assert result["status"] == "waiting"
    assert result["summary_text"].startswith("Yesterday:")


def test_only_approved_reminders_go_out_with_the_owners_text(local_db, owing, sent):
    run(local_db, Writer())
    with morning.saved_runs() as saved:
        workflow = morning.build(local_db, [], saved)
        result = morning.decide(
            workflow, morning.thread_id(DAY), [owing["Meena"]], {owing["Meena"]: "Hello Meena"}
        )
    assert result["status"] == "done"
    assert sent == [("Meena", "Hello Meena")]
    assert result["sent"] == [{"customer_id": owing["Meena"], "name": "Meena", "result": "sent"}]


def test_the_screen_runs_and_approves(admin, local_db, owing, sent, monkeypatch):
    monkeypatch.setattr(agent, "chat_models", lambda: (Writer(),))
    assert admin.get("/morning").json()["status"] == "none"
    made = admin.post("/morning/run").json()
    assert made["status"] == "waiting"
    assert admin.get("/morning").json()["status"] == "waiting"
    done = admin.post("/morning/decide", json={"send": [owing["Ravi"]]})
    assert done.json()["status"] == "done"
    assert [name for name, _ in sent] == ["Ravi"]
    assert admin.post("/morning/decide", json={"send": []}).status_code == 409
    actions = [log.action for log in local_db.query(ActivityLog).order_by(ActivityLog.id)]
    assert sorted(actions) == ["morning_approved", "morning_run"]


def test_a_demo_visit_has_its_own_run_and_sends_nothing(api, local_db, owing, sent, monkeypatch):
    monkeypatch.setattr("app.services.demo.is_demo_database", lambda url: True)
    monkeypatch.setattr(agent, "chat_models", lambda: ())
    token = api.post("/auth/demo").json()["token"]
    api.headers.update({"Authorization": f"Bearer {token}"})
    made = api.post("/morning/run").json()
    assert made["thread"].startswith(f"morning-{DAY}-demo-")
    done = api.post("/morning/decide", json={"send": [owing["Ravi"]]}).json()
    assert done["sent"][0]["result"] == "demo"
    assert sent == []


def test_the_morning_job_makes_the_owners_report(api, local_db, owing, monkeypatch):
    monkeypatch.setattr(get_settings(), "cron_secret", SecretStr(SECRET))
    monkeypatch.setattr(agent, "chat_models", lambda: ())
    assert api.post("/jobs/morning-run").status_code == 401
    answer = api.post("/jobs/morning-run", headers={"X-Cron-Secret": SECRET})
    assert answer.json() == {"status": "waiting", "reminders": 2}


def test_the_morning_screen_needs_a_login(api):
    assert api.get("/morning").status_code == 401


def test_a_reply_in_blocks_is_read_as_text(local_db, owing):
    class Blocks(Writer):
        def invoke(self, messages):
            reply = super().invoke(messages)
            return AIMessage([{"type": "text", "text": reply.content}])

    result = run(local_db, Blocks(summary="Yesterday was quiet: 0 bills."))
    assert result["summary_text"] == "Yesterday was quiet: 0 bills."
