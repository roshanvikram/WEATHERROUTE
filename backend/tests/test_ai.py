import json
from types import SimpleNamespace as NS

import pytest
import responses
from rest_framework.test import APIClient

from ai import agents as agents_mod
from ai.agents import AGENTS, run_agent
from ai.tools import TOOLS, execute, tool_specs

from .test_api import mock_open_meteo, payload

pytestmark = pytest.mark.django_db


# ---------------------------------------------------------------- a scripted stand-in for the Claude client
class FakeStream:
    def __init__(self, turn):
        self.turn = turn

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def __iter__(self):
        for block in self.turn["content"]:
            if block.type == "text":
                yield NS(type="text", text=block.text)

    def get_final_message(self):
        return NS(content=self.turn["content"], stop_reason=self.turn["stop"], model="claude-opus-5-5",
                  usage=NS(input_tokens=10, output_tokens=5, cache_read_input_tokens=0))


class FakeClient:
    def __init__(self, turns):
        self.turns, self.requests = list(turns), []
        self.beta = NS(messages=NS(stream=self._stream))

    def _stream(self, **kwargs):
        self.requests.append({**kwargs, "messages": list(kwargs["messages"])})  # snapshot: the loop appends
        return FakeStream(self.turns.pop(0))


def text(t):
    return NS(type="text", text=t)


def tool_use(name, args, id_="tu_1"):
    return NS(type="tool_use", id=id_, name=name, input=args)


def analysed_trip(**over):
    return APIClient().post("/api/trips/analyze/", payload(**over), format="json").json()


# ---------------------------------------------------------------- tools
def test_every_agent_uses_known_tools_and_specs_are_valid():
    assert len(AGENTS) == 10
    for a in AGENTS.values():
        assert set(a.tools) <= set(TOOLS)
        for spec in tool_specs(list(a.tools)):
            assert spec["input_schema"]["type"] == "object" and spec["eager_input_streaming"] is True


def test_tool_errors_are_results_not_exceptions():
    ok, res = execute("get_trip", {"trip_id": "not-a-uuid"})
    assert not ok and "No trip" in res["error"]
    ok, res = execute("get_trip", "garbage")
    assert not ok and "INVALID_JSON" in res["error"]
    ok, res = execute("nope", {})
    assert not ok
    ok, res = execute("evaluate_risk", {"wind_mph": 50, "load_lbs": 35000})
    assert ok and res["overall"] == "NO TRAVEL"
    ok, res = execute("evaluate_risk", {"wind_mph": -5, "load_lbs": 1})
    assert not ok


@responses.activate
def test_trip_tools_read_real_analysis():
    mock_open_meteo(wind_kmh=47 * 1.609344)
    trip = analysed_trip(load_lbs=10000)
    ok, s = execute("get_trip", {"trip_id": trip["id"]})
    assert ok and s["outcome"] == trip["outcome"] and len(s["routes"]) == 3
    assert s["routes"][0]["worst_checkpoints"][0]["level"] == "SEVERE"
    ok, ls = execute("load_sensitivity", {"trip_id": trip["id"], "loads": [30000, 30001]})
    rows = {r["load_lbs"]: r for r in ls["routes"][0]["rows"]}
    assert rows[30000]["status"] == "SAFE" and rows[30001]["status"] == "UNSAFE"
    ok, dep = execute("departure_options", {"trip_id": trip["id"]})
    assert ok and dep["routes"][0]["options"][0]["delay_h"] == 0
    assert dep["routes"][0]["options"][0]["worst_level"] == "SEVERE"


@responses.activate
def test_recheck_detects_live_change():
    mock_open_meteo(wind_kmh=10)
    trip = analysed_trip(load_lbs=35000)
    responses.reset()
    mock_open_meteo(wind_kmh=60 * 1.609344)   # the live forecast has since worsened to 60 mph
    ok, r = execute("recheck_trip", {"trip_id": trip["id"]})
    assert ok
    assert all(x["worst_then"] == "LOW" and x["worst_now"] == "NO TRAVEL" and x["now_unsafe"] for x in r["routes"])


@responses.activate
def test_analyze_trip_tool_geocodes_and_persists():
    mock_open_meteo()
    ok, r = execute("analyze_trip", {"origin": {"query": "Chicago"}, "destination": {"query": "Indianapolis"},
                                     "departure_utc": payload()["departure_at"], "load_lbs": 20000})
    assert ok, r
    assert r["trip_id"] and r["routing_source"] == "demo"
    ok, r = execute("analyze_trip", {"origin": {"query": "Chicago"}, "destination": {"query": "Indianapolis"},
                                     "departure_utc": "2001-01-01T00:00:00+00:00", "load_lbs": 1})
    assert not ok and "past" in r["error"]


# ---------------------------------------------------------------- the loop
@responses.activate
def test_agent_loop_runs_tools_then_answers():
    mock_open_meteo()
    trip = analysed_trip()
    fake = FakeClient([
        {"content": [text("Checking the trip. "), tool_use("get_trip", {"trip_id": trip["id"]})], "stop": "tool_use"},
        {"content": [text("**Take Demo corridor A.**")], "stop": "end_turn"},
    ])
    events = list(run_agent(AGENTS["briefing"], [{"role": "user", "content": "Brief me"}], {"trip_id": trip["id"]},
                            client=fake))
    kinds = [e["type"] for e in events]
    assert kinds == ["text", "tool_call", "tool_result", "text", "done"]
    assert events[2]["ok"] and events[2]["trip_id"] == trip["id"]
    # the second request carries the tool result back, paired with its tool_use id
    second = fake.requests[1]["messages"]
    assert second[-1]["content"][0]["tool_use_id"] == "tu_1"
    assert json.loads(second[-1]["content"][0]["content"])["trip_id"] == trip["id"]
    # trip context and grounding rules go to the model
    assert trip["id"] in fake.requests[0]["messages"][0]["content"]
    assert "Never recommend an UNSAFE route" in fake.requests[0]["system"][0]["text"]
    assert fake.requests[0]["fallbacks"] == "default" and fake.requests[0]["model"] == "claude-opus-5-5"


def test_agent_loop_reports_refusal_and_caps_rounds(monkeypatch):
    fake = FakeClient([{"content": [], "stop": "refusal"}])
    events = list(run_agent(AGENTS["policy"], [{"role": "user", "content": "hi"}], {}, client=fake))
    assert events[-1]["type"] == "error" and events[-1]["code"] == "ai_refusal"
    monkeypatch.setattr(agents_mod, "MAX_TURNS", 2)
    loop = [{"content": [tool_use("get_thresholds", {})], "stop": "tool_use"}] * 2
    events = list(run_agent(AGENTS["policy"], [{"role": "user", "content": "hi"}], {}, client=FakeClient(loop)))
    assert any(e["type"] == "error" and "2 tool rounds" in e["message"] for e in events)


class ErrorClient:
    """Raises the given Claude API status error on the first call."""

    def __init__(self, status, message):
        import anthropic
        body = {"type": "error", "error": {"type": "invalid_request_error", "message": message}}
        self.exc = anthropic.APIStatusError.__new__(anthropic.APIStatusError)
        Exception.__init__(self.exc, message)
        self.exc.status_code, self.exc.body, self.exc.message = status, body, message
        self.beta = NS(messages=NS(stream=self._stream))

    def _stream(self, **kwargs):
        raise self.exc


@pytest.mark.parametrize("status,message,code,expect", [
    (400, "Your credit balance is too low to access the Anthropic API.", "ai_billing", "no credit left"),
    (529, "Overloaded", "ai_overloaded", "overloaded"),
    (400, "max_tokens: too large", "ai_api", "Claude API error (400): max_tokens: too large."),
    (500, "Internal server error", "ai_api", "Please try again."),
])
def test_agent_loop_explains_api_errors(status, message, code, expect):
    events = list(run_agent(AGENTS["policy"], [{"role": "user", "content": "hi"}], {}, client=ErrorClient(status, message)))
    assert events[-1]["type"] == "error" and events[-1]["code"] == code
    assert expect in events[-1]["message"]


# ---------------------------------------------------------------- HTTP
def test_status_and_not_configured(settings):
    settings.ANTHROPIC_API_KEY = ""
    settings.ANTHROPIC_AUTH_TOKEN = ""
    s = APIClient().get("/api/ai/status/").json()
    assert s["configured"] is False and len(s["agents"]) == 10
    r = APIClient().post("/api/ai/agents/policy/run/", {"message": "hi"}, format="json")
    assert r.status_code == 503 and r.json()["error"]["code"] == "ai_not_configured"


def test_run_validation(settings):
    settings.ANTHROPIC_API_KEY = "sk-test"
    c = APIClient()
    assert c.post("/api/ai/agents/nope/run/", {}, format="json").status_code == 404
    assert c.post("/api/ai/agents/policy/run/", {}, format="json").status_code == 400
    assert c.post("/api/ai/agents/briefing/run/", {}, format="json").status_code == 400   # needs a trip
    assert c.post("/api/ai/agents/dl_analyst/run/", {}, format="json").status_code == 400  # needs a point
    bad = {"messages": [{"role": "assistant", "content": "x"}]}
    assert c.post("/api/ai/agents/policy/run/", bad, format="json").status_code == 400


def test_run_streams_sse(settings, monkeypatch):
    settings.ANTHROPIC_API_KEY = "sk-test"
    fake = FakeClient([{"content": [tool_use("evaluate_risk", {"wind_mph": 40, "load_lbs": 45000})], "stop": "tool_use"},
                       {"content": [text("That is **SEVERE**.")], "stop": "end_turn"}])
    monkeypatch.setattr(agents_mod, "get_client", lambda: fake)
    r = APIClient().post("/api/ai/agents/policy/run/", {"message": "40 mph at 45k?"}, format="json")
    assert r.status_code == 200 and r["Content-Type"] == "text/event-stream"
    events = [json.loads(line[6:]) for line in b"".join(r.streaming_content).decode().split("\n\n") if line]
    assert [e["type"] for e in events] == ["tool_call", "tool_result", "text", "done"]
    assert events[1]["ok"] is True
