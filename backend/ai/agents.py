"""The ten Claude agents and the streaming tool-use loop that runs them.

Each agent is the same loop with a different job description and tool set. The loop streams text to the
browser as it is generated, runs the tools Claude asks for against real WeatherRoute services, and stops when
Claude is done (or after MAX_TURNS tool rounds). Claude never sees invented data: every weather figure it can
cite comes back from a tool, and the system prompt makes the rule engine's levels and recommendation binding.
"""
from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Iterator

import anthropic
from django.conf import settings

from .tools import TOOLS, execute, tool_specs

logger = logging.getLogger("weatherroute.ai")

MAX_TURNS = 10
FALLBACK_BETA = "server-side-fallback-2026-07-01"

BASE_SYSTEM = """You are WeatherRoute's AI dispatcher assistant for truck drivers and fleet dispatchers in the United States.

Ground rules — these are not negotiable:
1. Every weather figure, risk level, route, distance or time you state must come from a tool result in this conversation. If you have no tool result for something, say you don't have it. Never estimate, invent or "assume typical" weather.
2. Risk levels come only from WeatherRoute's rule engine (the official thresholds). Quote them as LOW, MODERATE, HIGH, SEVERE or NO TRAVEL. You may explain them; you may not soften, upgrade, downgrade or override them.
3. A route with any NO TRAVEL checkpoint is UNSAFE. Never recommend an UNSAFE route. The recommendation is the one the analysis returned; you may explain it and add caveats.
4. Weather comes from the live Open-Meteo forecast. If a tool reports the forecast as unavailable or beyond the horizon, say so plainly; treat those stretches as unverified.
5. Routing may be in demo mode (synthetic corridors, labelled "demo"). When it is, say so once.
6. Deep-learning outputs are context only (nowcasts, probabilities, anomalies). They never change a risk level. Mention a model's validation skill when you rely on it.
7. Times: tools return UTC. Say "UTC" when you give a time.
8. If a tool returns an error, tell the user what failed and what they can do; do not work around it with guesses.

Style: lead with the answer. Use short Markdown sections and bullet lists, bold the key decision, and keep tables small. No filler. Write for a busy driver or dispatcher."""


@dataclass(frozen=True)
class Agent:
    key: str
    title: str
    summary: str
    scope: str                # chat | trip | point | text
    job: str
    tools: tuple[str, ...]
    starter: str = ""         # default user message for one-shot agents
    effort: str = "medium"


TRIP_TOOLS = ("get_trip", "list_checkpoints", "point_forecast", "evaluate_risk", "get_thresholds")
ALL = tuple(TOOLS)

AGENTS: dict[str, Agent] = {a.key: a for a in [
    Agent("copilot", "Dispatch Copilot", "Chat with an agent that can plan trips, read forecasts and explain risk.",
          "chat", "Answer the user's questions about trips, routes, weather risk and loads. Use tools freely: plan new "
          "trips with analyze_trip, look up existing trips, check live forecasts and run the deep-learning lab.", ALL),
    Agent("trip_planner", "Natural-Language Trip Planner",
          "Describe a haul in plain English; the agent geocodes it, runs the analysis and reports back.",
          "text", "The user describes a trip in plain language. Extract origin, destination, departure time (convert to "
          "UTC; if they give no date, use the next occurrence of that time; if no time at all, depart in 1 hour) and "
          "load in pounds (ask nothing — if the load is missing use 0 and say so). Geocode ambiguous places first. "
          "Then call analyze_trip once and report: the recommendation, each route's status, the worst hazards and "
          "the trip_id. If a required detail is impossible to infer, say exactly what is missing.",
          ("geocode_place", "analyze_trip", "get_trip", "list_checkpoints")),
    Agent("briefing", "Driver Briefing", "A pre-departure briefing for the driver of a trip.",
          "trip", "Write a pre-departure driver briefing for this trip: the route to take and why, departure and arrival "
          "(UTC), a mile-by-mile list of the stretches to watch (mile range, what to expect, level), what to do at each, "
          "and a one-line bottom line. Fetch the trip first.", TRIP_TOOLS,
          starter="Write the driver briefing for this trip."),
    Agent("hazard_explainer", "Hazard Explainer", "Explains, checkpoint by checkpoint, why each stretch got its risk level.",
          "trip", "Explain why the trip's hazardous stretches got their levels: for each, which factor governs (wind, rain, "
          "snow or the load rule), the measured value versus the threshold band, and how close it is to the next band. "
          "Use get_thresholds and list_checkpoints with min_level 2.", TRIP_TOOLS,
          starter="Explain the hazards on this trip."),
    Agent("what_if", "What-If Scenario Agent", "Tries other departure times and loads and finds the safest plan.",
          "trip", "Explore alternatives for this trip using departure_options and load_sensitivity: which departure "
          "delays lower the worst level on each route, the heaviest load each route stays SAFE at, and the single best "
          "plan (route + departure + max load). Present a small comparison table, then the recommendation.",
          TRIP_TOOLS + ("departure_options", "load_sensitivity"),
          starter="What departure time and load make this trip safest?", effort="high"),
    Agent("driver_alert", "Driver Alert Drafter", "Drafts the SMS and email to send the driver.",
          "trip", "Draft two messages for the driver of this trip: (1) an SMS under 300 characters, (2) a short email with "
          "a subject line. Include the route, departure (UTC), the worst stretch with its mile range and level, and the "
          "action. Plain language. Put each message in its own fenced block so it can be copied.", TRIP_TOOLS,
          starter="Draft the driver SMS and email for this trip."),
    Agent("policy", "Safety Policy Assistant", "Ask anything about the risk thresholds and load rules.",
          "chat", "Answer questions about WeatherRoute's safety policy: the wind, rain and snow bands, the load rules and "
          "how they combine. Always check get_thresholds, and use evaluate_risk to work through any example the user "
          "gives.", ("get_thresholds", "evaluate_risk")),
    Agent("decision_memo", "Dispatch Decision Memo", "A formal memo comparing the routes and recording the decision.",
          "trip", "Write a dispatch decision memo: header (trip, date, load), options considered (one row per route: "
          "status, distance, duration, worst level, miles at HIGH or above), the decision and the deciding criterion, "
          "risks accepted and mitigations, and data sources with any demo or missing-data caveats.", TRIP_TOOLS,
          starter="Write the dispatch decision memo for this trip."),
    Agent("live_recheck", "Live Re-check Monitor", "Pulls the latest live forecast and reports what changed.",
          "trip", "Call recheck_trip to fetch the live forecast again for every checkpoint. Report whether the decision "
          "still holds: for each route the worst level then versus now, the checkpoints that changed, and whether any "
          "route became UNSAFE. If something worsened, say what the driver should do. If nothing changed, say so in "
          "one line.", ("get_trip", "recheck_trip"), starter="Re-check this trip against the latest forecast."),
    Agent("dl_analyst", "Deep-Learning Analyst", "Runs the neural lab for a location and explains it in plain words.",
          "point", "Run dl_insights for the location and explain the findings for a driver: the wind nowcast versus the "
          "forecast, the hazard probability, anomalies and the weather regime ahead, analog days and what happened on "
          "them. State each model's validation skill against its baseline and say plainly where a model does not beat "
          "it. Remind that the rule engine's levels govern.", ("dl_insights", "point_forecast", "evaluate_risk"),
          starter="Explain the deep-learning outlook for this location."),
]}


def provider() -> str | None:
    """Which AI service runs the agents: AI_PROVIDER if set, else whichever key is configured (Claude first)."""
    has = {"anthropic": bool(settings.ANTHROPIC_API_KEY or settings.ANTHROPIC_AUTH_TOKEN),
           "groq": bool(settings.GROQ_API_KEY)}
    chosen = settings.AI_PROVIDER
    if chosen in has:
        return chosen if has[chosen] else None
    return next((name for name, ok in has.items() if ok), None)


def configured() -> bool:
    return provider() is not None


def current_model() -> str:
    return settings.GROQ_MODEL if provider() == "groq" else settings.ANTHROPIC_MODEL


def get_client() -> anthropic.Anthropic:
    return anthropic.Anthropic(timeout=180.0, max_retries=2)


def system_prompt(agent: Agent) -> str:
    return f"{BASE_SYSTEM}\n\n## Your job: {agent.title}\n{agent.job}"


def context_note(agent: Agent, ctx: dict) -> str:
    now = datetime.now(timezone.utc).replace(microsecond=0).isoformat()
    parts = [f"Current time: {now} (UTC)."]
    if ctx.get("trip_id"):
        parts.append(f"The trip in question has trip_id {ctx['trip_id']}.")
    if ctx.get("latitude") is not None and ctx.get("longitude") is not None:
        parts.append(f"The location is {ctx.get('label') or 'the selected point'} at latitude {ctx['latitude']}, "
                     f"longitude {ctx['longitude']}; truck load {ctx.get('load_lbs', 0)} lb.")
    return " ".join(parts)


def _event(kind: str, **data) -> dict:
    return {"type": kind, **data}


def _api_error_message(exc: Exception) -> str:
    """The human-readable reason Claude gave for an error response, if any."""
    body = getattr(exc, "body", None)
    if isinstance(body, dict):
        err = body.get("error")
        if isinstance(err, dict) and isinstance(err.get("message"), str):
            return err["message"].strip()
    return ""


def _api_status_event(status: int, detail: str) -> dict:
    """Turn a Claude error response into an event that says what is wrong and whether retrying can help."""
    low = detail.lower()
    if "credit balance" in low or "billing" in low:
        return _event("error", code="ai_billing",
                      message="The Claude API account has no credit left. Add credits in the Anthropic Console "
                              "(Plans & Billing), then try again.")
    if status == 529 or "overloaded" in low:
        return _event("error", code="ai_overloaded", message="Claude is overloaded right now. Try again in a minute.")
    reason = f": {detail[:300]}" if detail else ""
    hint = " Please try again." if status >= 500 else ""
    return _event("error", code="ai_api", message=f"Claude API error ({status}){reason}.{hint}".replace("..", "."))


def _summarize(name: str, ok: bool, result: dict) -> str:
    if not ok:
        return result.get("error", "failed")
    if name in ("analyze_trip", "get_trip"):
        return f"{result.get('origin')} → {result.get('destination')}: {result.get('outcome')}"
    if name == "point_forecast":
        w = result.get("worst") or {}
        return f"{result.get('hours')} h live forecast; worst {w.get('level', 'n/a')}"
    if name == "recheck_trip":
        return ", ".join(f"{r['name']}: {r['worst_then']}→{r['worst_now']}" for r in result.get("routes", []))
    if name == "dl_insights":
        return f"{len(result.get('models', []))} neural models trained on live data"
    if name == "geocode_place":
        res = result.get("results") or []
        return res[0]["label"] if res else "no match"
    return "ok"


def _with_context(agent: Agent, messages: list[dict], ctx: dict) -> list[dict]:
    convo = [dict(m) for m in messages]
    convo[0] = {"role": "user", "content": f"<context>{context_note(agent, ctx)}</context>\n\n{convo[0]['content']}"}
    return convo


def _run_tools(tool_calls) -> Iterator[tuple[dict, tuple[str, bool, dict]]]:
    """Run each (id, name, input) tool call; yield the events to stream and the (id, ok, result) to send back."""
    for id_, name, args in tool_calls:
        yield _event("tool_call", id=id_, name=name, input=args), None
        ok, result = execute(name, args)
        yield (_event("tool_result", id=id_, name=name, ok=ok, summary=_summarize(name, ok, result),
                      trip_id=result.get("trip_id") if ok and isinstance(result, dict) else None),
               (id_, ok, result))


def run_agent(agent: Agent, messages: list[dict], ctx: dict, *, client=None, http=None) -> Iterator[dict]:
    """Stream one agent run as events: text, tool_call, tool_result, error, done."""
    if client is None and (http is not None or provider() == "groq"):
        yield from _run_groq(agent, messages, ctx, http=http)
        return
    yield from _run_anthropic(agent, messages, ctx, client=client)


def _run_anthropic(agent: Agent, messages: list[dict], ctx: dict, *, client=None) -> Iterator[dict]:
    client = client or get_client()
    model = settings.ANTHROPIC_MODEL
    convo = [dict(m) for m in messages]
    note = context_note(agent, ctx)
    first = convo[0]
    convo[0] = {"role": "user", "content": f"<context>{note}</context>\n\n{first['content']}"}
    tools = tool_specs(list(agent.tools))
    usage = {"input_tokens": 0, "output_tokens": 0, "cache_read_input_tokens": 0}
    json_retries = 0
    turn = 0
    while turn < MAX_TURNS:
        turn += 1
        try:
            with client.beta.messages.stream(
                model=model, max_tokens=16000,
                system=[{"type": "text", "text": system_prompt(agent), "cache_control": {"type": "ephemeral"}}],
                tools=tools, messages=convo, output_config={"effort": agent.effort},
                betas=[FALLBACK_BETA], fallbacks="default",
            ) as stream:
                for ev in stream:
                    if ev.type == "text":
                        yield _event("text", text=ev.text)
                    elif ev.type == "content_block_start" and getattr(ev.content_block, "type", "") == "thinking":
                        yield _event("thinking")
                msg = stream.get_final_message()
            json_retries = 0
        except ValueError:
            json_retries += 1          # a tool input the SDK could not parse at all: re-issue the turn
            if json_retries > 2:
                yield _event("error", message="Claude produced a malformed tool call twice in a row. Please retry.")
                return
            turn -= 1
            continue
        except anthropic.AuthenticationError:
            yield _event("error", code="ai_auth", message="The Claude API key was rejected. Check ANTHROPIC_API_KEY.")
            return
        except anthropic.PermissionDeniedError:
            yield _event("error", code="ai_permission", message="This API key cannot use the configured model.")
            return
        except anthropic.NotFoundError:
            yield _event("error", code="ai_model", message=f"Model {model!r} was not found for this API key.")
            return
        except anthropic.RateLimitError:
            yield _event("error", code="ai_rate_limited", message="Claude is rate-limited right now. Try again in a minute.")
            return
        except anthropic.APIStatusError as exc:
            detail = _api_error_message(exc)
            logger.warning("claude api status=%s message=%s", exc.status_code, detail)
            yield _api_status_event(exc.status_code, detail)
            return
        except anthropic.APIConnectionError:
            yield _event("error", code="ai_unreachable", message="Could not reach the Claude API. Check the network.")
            return

        u = msg.usage
        usage["input_tokens"] += u.input_tokens or 0
        usage["output_tokens"] += u.output_tokens or 0
        usage["cache_read_input_tokens"] += getattr(u, "cache_read_input_tokens", 0) or 0
        convo.append({"role": "assistant", "content": msg.content})

        if msg.stop_reason == "refusal":
            yield _event("error", code="ai_refusal", message="Claude declined this request.")
            return
        if msg.stop_reason == "pause_turn":
            continue
        tool_uses = [b for b in msg.content if b.type == "tool_use"]
        if not tool_uses:
            break
        if msg.stop_reason == "max_tokens":
            yield _event("error", message="The response was cut off before a tool call finished. Please retry.")
            return
        results = []
        for tu in tool_uses:
            yield _event("tool_call", id=tu.id, name=tu.name, input=tu.input)
            ok, result = execute(tu.name, tu.input)
            yield _event("tool_result", id=tu.id, name=tu.name, ok=ok, summary=_summarize(tu.name, ok, result),
                         trip_id=result.get("trip_id") if ok and isinstance(result, dict) else None)
            results.append({"type": "tool_result", "tool_use_id": tu.id, "is_error": not ok,
                            "content": json.dumps(result, default=str)})
        convo.append({"role": "user", "content": results})
    else:
        yield _event("error", message=f"Stopped after {MAX_TURNS} tool rounds.")
    yield _event("done", model=getattr(msg, "model", model), usage=usage)


# ---------------------------------------------------------------- Groq (OpenAI-compatible chat completions)
# Same effort as on Claude: at "low", gpt-oss misread the load rules (safety first, accuracy before tokens).
GROQ_REASONING = {"low": "low", "medium": "medium", "high": "high"}
GROQ_MAX_WAIT_SECONDS = 60   # a per-minute limit always resets within a minute; wait for it rather than fail
# Serverless hosts stop a request after a few minutes (Vercel: 300 s). After ANSWER_AFTER the next round must
# answer (tools off); no rate-limit wait may run past HARD_STOP.
GROQ_ANSWER_AFTER_SECONDS = 120
GROQ_HARD_STOP_SECONDS = 240


def _groq_error_event(status: int, body: dict | None) -> dict:
    err = (body or {}).get("error") if isinstance(body, dict) else None
    detail = (err.get("message") if isinstance(err, dict) else "") or ""
    if status == 401:
        return _event("error", code="ai_auth", message="The Groq API key was rejected. Check GROQ_API_KEY.")
    if status == 404:
        return _event("error", code="ai_model", message=f"Model {settings.GROQ_MODEL!r} is not available for this Groq key.")
    if status == 413 or "too large" in detail.lower():
        return _event("error", code="ai_too_large",
                      message="This request is too large for the Groq plan's per-minute token limit. "
                              "Ask about one route or a shorter trip, or try again in a minute.")
    if status == 429:
        if "per day" in detail.lower():
            return _event("error", code="ai_daily_limit",
                          message="The Groq plan's daily request limit is used up. It resets within 24 hours; "
                                  "a paid Groq plan or a Claude key removes the limit.")
        return _event("error", code="ai_rate_limited", message="Groq is rate-limited right now. Try again in a minute.")
    reason = f": {detail[:300]}" if detail else ""
    hint = " Please try again." if status >= 500 else ""
    return _event("error", code="ai_api", message=f"Groq API error ({status}){reason}.{hint}".replace("..", "."))


def _retry_after(headers) -> float | None:
    """Seconds Groq asks us to wait, from Retry-After or the token-reset header ("7.5s", "1m2s", "690ms")."""
    for name in ("retry-after", "x-ratelimit-reset-tokens"):
        raw = (headers or {}).get(name)
        if not raw:
            continue
        try:
            return float(raw)
        except ValueError:
            pass
        total, num = 0.0, ""
        for i, ch in enumerate(raw):
            if ch.isdigit() or ch == ".":
                num += ch
                continue
            unit = "ms" if raw[i:i + 2] == "ms" else ch
            if num:
                total += float(num) * {"h": 3600, "m": 60, "s": 1, "ms": 0.001}.get(unit, 0)
            num = ""
            if unit == "ms":
                continue
        return total or None
    return None


def _groq_models() -> list[str]:
    models = [settings.GROQ_MODEL]
    if settings.GROQ_FALLBACK_MODEL and settings.GROQ_FALLBACK_MODEL not in models:
        models.append(settings.GROQ_FALLBACK_MODEL)   # each model has its own rate-limit budget
    return models


def _groq_stream(http, payload: dict):
    """POST a streaming chat completion; yield each decoded chunk. Raises _GroqHTTPError on a non-200."""
    resp = http.post(f"{settings.GROQ_BASE_URL.rstrip('/')}/chat/completions", json=payload, stream=True,
                     headers={"Authorization": f"Bearer {settings.GROQ_API_KEY}"}, timeout=(10, 180))
    with resp:
        if resp.status_code != 200:
            try:
                body = resp.json()
            except ValueError:
                body = None
            raise _GroqHTTPError(resp.status_code, body, getattr(resp, "headers", None))
        for line in resp.iter_lines():
            # SSE is UTF-8 by spec; requests would decode a charset-less text/* body as Latin-1.
            raw = line.decode("utf-8", "replace") if isinstance(line, bytes) else line
            if not raw or not raw.startswith("data:"):
                continue
            data = raw[5:].strip()
            if data == "[DONE]":
                return
            try:
                yield json.loads(data)
            except ValueError:
                continue


class _GroqHTTPError(Exception):
    def __init__(self, status: int, body, headers=None):
        super().__init__(status)
        self.status, self.body, self.headers = status, body, headers or {}

    @property
    def detail(self) -> str:
        err = self.body.get("error") if isinstance(self.body, dict) else None
        return (err.get("message") if isinstance(err, dict) else "") or ""

    @property
    def per_minute_limit(self) -> bool:
        """A rate limit that resets within a minute (tokens or requests per minute), not the daily cap."""
        d = self.detail.lower()
        return (self.status == 429 or (self.status == 413 and "per minute" in d)) and "per day" not in d


def _groq_turn(http, models: list[str], convo: list[dict], tools: list[dict], agent: Agent, *, final: bool = False,
               deadline: float | None = None):
    """Stream one completion. On a per-minute rate limit, try the next model; if every model is limited, wait
    (at most GROQ_MAX_WAIT_SECONDS) for the soonest reset and go round once more. Yields {"_model": m} first,
    {"_waiting": s} while waiting, then the stream's chunks."""
    import time

    waited = 0.0
    while True:
        soonest = None
        last = None
        for m in models:
            payload = {"model": m, "messages": convo, "tools": tools, "stream": True, "max_completion_tokens": 8192}
            if final:
                payload["tool_choice"] = "none"   # last round: answer from the results so far
            if m.startswith("openai/gpt-oss"):
                payload["reasoning_effort"] = GROQ_REASONING.get(agent.effort, "medium")
            try:
                stream = _groq_stream(http, payload)
                first = next(stream, None)        # a rate limit is raised here, before any output
            except _GroqHTTPError as exc:
                if not exc.per_minute_limit:
                    raise
                last = exc
                wait = _retry_after(exc.headers)
                soonest = wait if soonest is None or (wait is not None and wait < soonest) else soonest
                continue
            yield {"_model": m}
            if first is not None:
                yield first
                yield from stream
            return
        wait = soonest if soonest is not None else 10.0
        if waited + wait > GROQ_MAX_WAIT_SECONDS or (deadline is not None and time.monotonic() + wait > deadline):
            raise last
        yield {"_waiting": wait}
        time.sleep(wait + 0.5)
        waited += wait + 0.5


def _run_groq(agent: Agent, messages: list[dict], ctx: dict, *, http=None) -> Iterator[dict]:
    import requests

    http = http or requests.Session()
    models = _groq_models()
    model = models[0]
    convo = [{"role": "system", "content": system_prompt(agent)}, *_with_context(agent, messages, ctx)]
    tools = [{"type": "function", "function": {"name": t["name"], "description": t["description"],
                                               "parameters": t["input_schema"]}}
             for t in tool_specs(list(agent.tools))]
    usage = {"input_tokens": 0, "output_tokens": 0, "cache_read_input_tokens": 0}
    retries = 0
    turn = 0
    answered: dict[str, str] = {}   # (tool, arguments) -> id of the call that already answered it
    import time
    started = time.monotonic()
    while turn < MAX_TURNS:
        turn += 1
        text_parts: list[str] = []
        calls: dict[int, dict] = {}
        finish = None
        thinking = False
        _fit_budget(convo, tools)
        try:
            final = turn == MAX_TURNS or time.monotonic() - started > GROQ_ANSWER_AFTER_SECONDS
            for chunk in _groq_turn(http, models, convo, tools, agent, final=final,
                                    deadline=started + GROQ_HARD_STOP_SECONDS):
                if "_model" in chunk:
                    model = chunk["_model"]
                    continue
                if "_waiting" in chunk:
                    if not thinking:
                        thinking = True
                        yield _event("thinking")
                    continue
                u = chunk.get("usage") or (chunk.get("x_groq") or {}).get("usage")
                if u:
                    usage["input_tokens"] += u.get("prompt_tokens") or 0
                    usage["output_tokens"] += u.get("completion_tokens") or 0
                for choice in chunk.get("choices") or []:
                    delta = choice.get("delta") or {}
                    if delta.get("reasoning") and not thinking:
                        thinking = True
                        yield _event("thinking")
                    if delta.get("content"):
                        text_parts.append(delta["content"])
                        yield _event("text", text=delta["content"])
                    for tc in delta.get("tool_calls") or []:
                        slot = calls.setdefault(tc.get("index", 0), {"id": "", "name": "", "arguments": ""})
                        slot["id"] = tc.get("id") or slot["id"]
                        fn = tc.get("function") or {}
                        slot["name"] += fn.get("name") or ""
                        slot["arguments"] += fn.get("arguments") or ""
                    finish = choice.get("finish_reason") or finish
        except _GroqHTTPError as exc:
            err = (exc.body or {}).get("error") if isinstance(exc.body, dict) else None
            if exc.status == 400 and isinstance(err, dict) and err.get("code") == "tool_use_failed" and retries < 2:
                retries += 1           # the model wrote a malformed tool call: re-issue the turn
                turn -= 1
                continue
            logger.warning("groq api status=%s body=%s", exc.status, str(exc.body)[:300])
            if exc.per_minute_limit and exc.status == 413:
                yield _event("error", code="ai_too_large",
                             message="This request is bigger than the Groq plan's per-minute token limit. "
                                     "Ask about a shorter trip or one route at a time.")
            else:
                yield _groq_error_event(exc.status, exc.body)
            return
        except requests.RequestException:
            yield _event("error", code="ai_unreachable", message="Could not reach the Groq API. Check the network.")
            return
        retries = 0

        tool_calls = [calls[i] for i in sorted(calls) if calls[i]["name"]]
        assistant = {"role": "assistant", "content": "".join(text_parts) or None}
        if tool_calls:
            for i, c in enumerate(tool_calls):
                c["id"] = c["id"] or f"call_{turn}_{i}"
            assistant["tool_calls"] = [{"id": c["id"], "type": "function",
                                        "function": {"name": c["name"], "arguments": c["arguments"] or "{}"}}
                                       for c in tool_calls]
        convo.append(assistant)
        if not tool_calls:
            if finish == "length":
                yield _event("error", message="The answer was cut off at the length limit. Ask a narrower question.")
                return
            break
        parsed = []
        for c in tool_calls:
            try:
                args = json.loads(c["arguments"] or "{}")
            except ValueError:
                args = None    # execute() reports INVALID_JSON back to the model
            key = f"{c['name']}:{json.dumps(args, sort_keys=True)}"
            if args is not None and key in answered:
                # The same call again returns the same data: point back to it instead of re-running it, so a
                # model looping on a trimmed result moves on to its answer.
                yield _event("tool_call", id=c["id"], name=c["name"], input=args)
                yield _event("tool_result", id=c["id"], name=c["name"], ok=True, summary="already answered above",
                             trip_id=None)
                convo.append({"role": "tool", "tool_call_id": c["id"], "content": json.dumps({
                    "note": "Identical to an earlier call in this conversation; its result is above. Do not "
                            "repeat it: answer from the data you have, or change the arguments (e.g. route_index)."})})
                continue
            answered[key] = c["id"]
            parsed.append((c["id"], c["name"], args))
        for ev, done in _run_tools(parsed):
            yield ev
            if done:
                id_, _ok, result = done
                convo.append({"role": "tool", "tool_call_id": id_,
                              "content": _clip(json.dumps(result, default=str))})
    else:
        yield _event("error", message=f"Stopped after {MAX_TURNS} tool rounds.")
    yield _event("done", model=model, usage=usage)


GROQ_TOOL_RESULT_CHARS = 12_000   # ~3k tokens: leaves room in an 8k tokens-per-minute plan


_CUT_NOTE = (" …[shortened to fit the Groq plan's token limit. Answer from what is shown; calling the same tool "
             "with the same arguments returns the same data. For more detail on one route, call it with route_index.]")
_MIN_KEEP = 1200


def _fit_budget(convo: list[dict], tools: list[dict]) -> None:
    """Shrink tool results, oldest first, until the whole request fits settings.GROQ_REQUEST_CHAR_BUDGET.

    Groq's free plan caps tokens per minute (8k), and one request over that cap can never succeed. Tool
    results are the only part of the request that can grow without bound, so they give way first."""
    budget = settings.GROQ_REQUEST_CHAR_BUDGET
    if budget <= 0:
        return
    size = len(json.dumps(tools)) + sum(len(json.dumps(m, default=str)) for m in convo)
    excess = size - budget
    for m in convo:
        if excess <= 0:
            return
        if m.get("role") != "tool" or not isinstance(m.get("content"), str):
            continue
        content = m["content"].removesuffix(_CUT_NOTE)
        cut = min(len(content) - _MIN_KEEP, excess)
        if cut > 0:
            m["content"] = content[:len(content) - cut] + _CUT_NOTE
            excess -= cut


def _clip(text: str) -> str:
    """Keep one tool result within Groq's per-request token budget; say so when it is cut."""
    if len(text) <= GROQ_TOOL_RESULT_CHARS:
        return text
    return text[:GROQ_TOOL_RESULT_CHARS] + ' …[truncated: result too long; ask for a narrower view, e.g. one route]'
