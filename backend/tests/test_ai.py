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


# ---------------------------------------------------------------- Groq provider
class FakeGroqResponse:
    def __init__(self, status, chunks=(), body=None, headers=None):
        self.status_code, self.chunks, self.body, self.headers = status, list(chunks), body, headers or {}

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def json(self):
        return self.body

    def iter_lines(self):
        for c in self.chunks:  # raw UTF-8 bytes, as requests yields them
            yield ("data: " + json.dumps(c, ensure_ascii=False)).encode("utf-8")
            yield b""
        yield b"data: [DONE]"


class FakeGroq:
    """A scripted stand-in for requests.Session against Groq's streaming chat completions."""

    def __init__(self, responses_):
        self.responses, self.requests = list(responses_), []

    def post(self, url, json=None, **kw):
        self.requests.append({"url": url, "json": {**json, "messages": list(json["messages"])}, **kw})
        return self.responses.pop(0)


def g_text(*parts):
    return FakeGroqResponse(200, [{"choices": [{"delta": {"content": p}}]} for p in parts]
                            + [{"choices": [{"delta": {}, "finish_reason": "stop"}],
                                "x_groq": {"usage": {"prompt_tokens": 50, "completion_tokens": 7}}}])


def g_tool(name, args, id_="call_1"):
    raw = json.dumps(args)
    return FakeGroqResponse(200, [
        {"choices": [{"delta": {"reasoning": "thinking about it"}}]},
        {"choices": [{"delta": {"tool_calls": [{"index": 0, "id": id_, "function": {"name": name, "arguments": raw[:5]}}]}}]},
        {"choices": [{"delta": {"tool_calls": [{"index": 0, "function": {"arguments": raw[5:]}}]}}]},
        {"choices": [{"delta": {}, "finish_reason": "tool_calls"}]}])


@pytest.fixture
def groq(settings):
    settings.GROQ_API_KEY = "gsk-test"
    settings.ANTHROPIC_API_KEY = settings.ANTHROPIC_AUTH_TOKEN = ""
    settings.GROQ_MODEL = "openai/gpt-oss-120b"
    settings.GROQ_FALLBACK_MODEL = "openai/gpt-oss-20b"
    return settings


def test_provider_selection(settings):
    settings.ANTHROPIC_API_KEY, settings.GROQ_API_KEY, settings.AI_PROVIDER = "sk", "gsk", ""
    assert agents_mod.provider() == "anthropic"
    settings.AI_PROVIDER = "groq"
    assert agents_mod.provider() == "groq" and agents_mod.current_model() == settings.GROQ_MODEL
    settings.GROQ_API_KEY = ""
    assert agents_mod.provider() is None and not agents_mod.configured()
    settings.AI_PROVIDER = ""
    assert agents_mod.provider() == "anthropic"


def test_groq_loop_streams_text_runs_tools_and_answers(groq):
    http = FakeGroq([g_tool("get_thresholds", {}), g_text("Wind over ", "45 mph is **NO TRAVEL**.")])
    events = list(run_agent(AGENTS["policy"], [{"role": "user", "content": "rules?"}], {}, http=http))
    kinds = [e["type"] for e in events]
    assert kinds[:3] == ["thinking", "tool_call", "tool_result"] and kinds[-1] == "done"
    assert events[2]["ok"] is True
    assert "".join(e["text"] for e in events if e["type"] == "text") == "Wind over 45 mph is **NO TRAVEL**."
    assert events[-1]["usage"]["input_tokens"] == 50
    first, second = http.requests
    assert first["json"]["model"] == "openai/gpt-oss-120b" and first["json"]["reasoning_effort"] == "medium"
    assert first["headers"]["Authorization"] == "Bearer gsk-test"
    assert first["json"]["messages"][0]["role"] == "system" and "NO TRAVEL" in first["json"]["messages"][0]["content"]
    assert {t["function"]["name"] for t in first["json"]["tools"]} == set(AGENTS["policy"].tools)
    assistant, tool_msg = second["json"]["messages"][-2:]
    assert assistant["tool_calls"][0]["function"] == {"name": "get_thresholds", "arguments": "{}"}
    assert tool_msg["role"] == "tool" and tool_msg["tool_call_id"] == "call_1" and "wind" in tool_msg["content"].lower()


def test_groq_bad_tool_arguments_go_back_to_the_model(groq):
    bad = FakeGroqResponse(200, [{"choices": [{"delta": {"tool_calls": [
        {"index": 0, "id": "c1", "function": {"name": "evaluate_risk", "arguments": "{not json"}}]}}]}])
    http = FakeGroq([bad, g_text("Sorry.")])
    events = list(run_agent(AGENTS["policy"], [{"role": "user", "content": "x"}], {}, http=http))
    assert next(e for e in events if e["type"] == "tool_result")["ok"] is False
    assert "INVALID_JSON" in http.requests[1]["json"]["messages"][-1]["content"]


def test_groq_retries_a_failed_tool_call_then_reports_errors(groq, monkeypatch):
    groq.GROQ_FALLBACK_MODEL = ""
    monkeypatch.setattr(agents_mod, "GROQ_MAX_WAIT_SECONDS", 0)
    failed = FakeGroqResponse(400, body={"error": {"code": "tool_use_failed", "message": "Failed to call a function"}})
    http = FakeGroq([failed, g_text("ok")])
    events = list(run_agent(AGENTS["policy"], [{"role": "user", "content": "x"}], {}, http=http))
    assert events[-1]["type"] == "done" and len(http.requests) == 2

    for status, body, code in [(401, {"error": {"message": "Invalid API Key"}}, "ai_auth"),
                               (429, {"error": {"message": "Rate limit reached"}}, "ai_rate_limited"),
                               (429, {"error": {"message": "Rate limit reached on requests per day (RPD)"}},
                                "ai_daily_limit"),
                               (413, {"error": {"message": "Request too large"}}, "ai_too_large"),
                               (500, None, "ai_api")]:
        events = list(run_agent(AGENTS["policy"], [{"role": "user", "content": "x"}], {},
                                http=FakeGroq([FakeGroqResponse(status, body=body)])))
        assert events[-1]["type"] == "error" and events[-1]["code"] == code


def test_groq_status_and_sse_endpoint(groq, monkeypatch):
    s = APIClient().get("/api/ai/status/").json()
    assert s["configured"] is True and s["provider"] == "groq" and s["model"] == "openai/gpt-oss-120b"
    import requests
    monkeypatch.setattr(requests, "Session", lambda: FakeGroq([g_text("Hello from Groq.")]))
    r = APIClient().post("/api/ai/agents/policy/run/", {"message": "hi"}, format="json")
    events = [json.loads(x[6:]) for x in b"".join(r.streaming_content).decode().split("\n\n") if x]
    assert events[0] == {"type": "text", "text": "Hello from Groq."} and events[-1]["type"] == "done"


def test_groq_decodes_utf8_text(groq):
    events = list(run_agent(AGENTS["policy"], [{"role": "user", "content": "x"}], {},
                            http=FakeGroq([g_text("40\u202f000 lb — 32 °F")])))
    assert events[0]["text"] == "40\u202f000 lb — 32 °F"


def test_groq_falls_back_to_second_model_when_first_is_rate_limited(groq):
    limited = FakeGroqResponse(429, body={"error": {"message": "Rate limit reached on tokens per minute (TPM)"}},
                               headers={"retry-after": "40"})
    http = FakeGroq([limited, g_text("From the fallback.")])
    events = list(run_agent(AGENTS["policy"], [{"role": "user", "content": "x"}], {}, http=http))
    assert [r["json"]["model"] for r in http.requests] == ["openai/gpt-oss-120b", "openai/gpt-oss-20b"]
    assert events[-1] == {**events[-1], "type": "done", "model": "openai/gpt-oss-20b"}


def test_groq_waits_for_a_short_per_minute_reset(groq, monkeypatch):
    slept = []
    monkeypatch.setattr("time.sleep", slept.append)
    limited = lambda: FakeGroqResponse(429, body={"error": {"message": "tokens per minute"}},  # noqa: E731
                                       headers={"retry-after": "3"})
    http = FakeGroq([limited(), limited(), g_text("After the wait.")])
    events = list(run_agent(AGENTS["policy"], [{"role": "user", "content": "x"}], {}, http=http))
    assert slept == [3.5] and events[0]["type"] == "thinking" and events[-1]["type"] == "done"

    # a long reset is not waited for
    long_ = lambda: FakeGroqResponse(429, body={"error": {"message": "tokens per minute"}},  # noqa: E731
                                     headers={"retry-after": "90"})
    events = list(run_agent(AGENTS["policy"], [{"role": "user", "content": "x"}], {},
                            http=FakeGroq([long_(), long_()])))
    assert events[-1]["code"] == "ai_rate_limited" and slept == [3.5]


@pytest.mark.parametrize("raw,secs", [("7", 7.0), ("7.5s", 7.5), ("1m2s", 62.0), ("690ms", 0.69), ("1h", 3600.0)])
def test_retry_after_parsing(raw, secs):
    assert agents_mod._retry_after({"retry-after": raw}) == pytest.approx(secs)


def test_groq_requests_are_trimmed_to_the_budget(groq):
    groq.GROQ_REQUEST_CHAR_BUDGET = 9000
    convo = [{"role": "system", "content": "s" * 500}, {"role": "user", "content": "q"},
             {"role": "assistant", "content": None, "tool_calls": []},
             {"role": "tool", "tool_call_id": "a", "content": "A" * 6000},
             {"role": "tool", "tool_call_id": "b", "content": "B" * 6000}]
    agents_mod._fit_budget(convo, [])
    size = sum(len(json.dumps(m)) for m in convo)
    assert size <= 9000 + len(agents_mod._CUT_NOTE) * 2
    assert convo[3]["content"].endswith(agents_mod._CUT_NOTE) and len(convo[3]["content"]) < 6000   # oldest cut first
    assert convo[1]["content"] == "q" and convo[0]["content"] == "s" * 500                       # prompts never cut
    groq.GROQ_REQUEST_CHAR_BUDGET = 0
    untouched = [{"role": "tool", "content": "C" * 50000}]
    agents_mod._fit_budget(untouched, [])
    assert untouched[0]["content"] == "C" * 50000


def test_groq_repeated_identical_call_is_not_rerun(groq, monkeypatch):
    runs = []
    real = agents_mod.execute
    monkeypatch.setattr(agents_mod, "execute", lambda n, a: (runs.append(n), real(n, a))[1])
    http = FakeGroq([g_tool("get_thresholds", {}, "c1"), g_tool("get_thresholds", {}, "c2"), g_text("Done.")])
    events = list(run_agent(AGENTS["policy"], [{"role": "user", "content": "x"}], {}, http=http))
    assert runs == ["get_thresholds"]
    second = [e for e in events if e["type"] == "tool_result"][1]
    assert second["summary"] == "already answered above"
    assert "Do not repeat it" in http.requests[2]["json"]["messages"][-1]["content"]
    assert events[-1]["type"] == "done"


def test_groq_last_round_turns_tools_off(groq, monkeypatch):
    monkeypatch.setattr(agents_mod, "MAX_TURNS", 3)
    http = FakeGroq([g_tool("evaluate_risk", {"wind_mph": 10, "load_lbs": 0}, "a"),
                     g_tool("evaluate_risk", {"wind_mph": 50, "load_lbs": 0}, "b"), g_text("Answer.")])
    events = list(run_agent(AGENTS["policy"], [{"role": "user", "content": "x"}], {}, http=http))
    assert [r["json"].get("tool_choice") for r in http.requests] == [None, None, "none"]
    assert events[-1]["type"] == "done" and not any(e["type"] == "error" for e in events)


def test_groq_answers_once_the_time_budget_is_spent(groq, monkeypatch):
    clock = iter([0.0, 0.0, 130.0, 130.0, 130.0, 130.0])
    monkeypatch.setattr("time.monotonic", lambda: next(clock, 130.0))
    http = FakeGroq([g_tool("get_thresholds", {}, "a"), g_text("Best plan: leave now.")])
    events = list(run_agent(AGENTS["policy"], [{"role": "user", "content": "x"}], {}, http=http))
    assert [r["json"].get("tool_choice") for r in http.requests] == [None, "none"]
    assert events[-1]["type"] == "done"


def test_groq_rate_limit_wait_never_passes_the_hard_stop(groq, monkeypatch):
    groq.GROQ_FALLBACK_MODEL = ""
    monkeypatch.setattr("time.monotonic", lambda: 230.0)   # 10 s before the deadline below
    slept = []
    monkeypatch.setattr("time.sleep", slept.append)
    limited = FakeGroqResponse(429, body={"error": {"message": "tokens per minute"}}, headers={"retry-after": "20"})
    with pytest.raises(agents_mod._GroqHTTPError):
        list(agents_mod._groq_turn(FakeGroq([limited]), ["m"], [], [], AGENTS["policy"], deadline=240.0))
    assert slept == []
