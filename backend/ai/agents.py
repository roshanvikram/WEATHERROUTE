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


def configured() -> bool:
    return bool(settings.ANTHROPIC_API_KEY or settings.ANTHROPIC_AUTH_TOKEN)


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


def run_agent(agent: Agent, messages: list[dict], ctx: dict, *, client=None) -> Iterator[dict]:
    """Stream one agent run as events: text, tool_call, tool_result, error, done."""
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
