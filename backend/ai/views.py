"""Claude agent endpoints.

GET  /api/ai/status/              which agents exist and whether a Claude API key is configured
POST /api/ai/agents/<key>/run/    run an agent; the response is a Server-Sent Events stream of JSON events
"""
import json

from django.http import JsonResponse, StreamingHttpResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_GET, require_POST

from django.core.exceptions import ValidationError as DjangoValidationError

from accounts.auth import user_from_request, visible_trips

from .agents import AGENTS, configured, current_model, provider, run_agent
from .tools import ACTING_USER

MAX_MESSAGES = 30
MAX_CHARS = 8000


def _err(status, code, message):
    return JsonResponse({"error": {"code": code, "message": message, "details": {}}}, status=status)


@require_GET
def status(request):
    return JsonResponse({
        "configured": configured(), "model": current_model(), "provider": provider(),
        "agents": [{"key": a.key, "title": a.title, "summary": a.summary, "scope": a.scope, "starter": a.starter,
                    "tools": list(a.tools)} for a in AGENTS.values()],
    })


@csrf_exempt
@require_POST
def run(request, key: str):
    agent = AGENTS.get(key)
    if agent is None:
        return _err(404, "not_found", f"No agent called {key!r}.")
    if not configured():
        return _err(503, "ai_not_configured",
                    "AI agents need an API key. Set ANTHROPIC_API_KEY or GROQ_API_KEY in backend/.env and restart the server.")
    try:
        body = json.loads(request.body or b"{}")
    except json.JSONDecodeError:
        return _err(400, "validation_error", "Body must be JSON.")
    msgs = body.get("messages")
    if not msgs and agent.starter:
        msgs = [{"role": "user", "content": body.get("message") or agent.starter}]
    if not msgs and body.get("message"):
        msgs = [{"role": "user", "content": body["message"]}]
    if not isinstance(msgs, list) or not msgs or len(msgs) > MAX_MESSAGES:
        return _err(400, "validation_error", f"Send 1-{MAX_MESSAGES} messages.")
    clean = []
    for m in msgs:
        if not isinstance(m, dict) or m.get("role") not in ("user", "assistant") or not isinstance(m.get("content"), str) \
                or not m["content"].strip() or len(m["content"]) > MAX_CHARS:
            return _err(400, "validation_error", f"Each message needs a role and 1-{MAX_CHARS} characters of text.")
        clean.append({"role": m["role"], "content": m["content"]})
    if clean[0]["role"] != "user" or clean[-1]["role"] != "user":
        return _err(400, "validation_error", "The conversation must start and end with a user message.")

    user = user_from_request(request)
    ctx = {}
    if agent.scope == "trip":
        ctx["trip_id"] = str(body.get("trip_id") or "")
        if not ctx["trip_id"]:
            return _err(400, "validation_error", "Choose a trip first.")
    if agent.scope == "point":
        try:
            ctx.update(latitude=float(body["latitude"]), longitude=float(body["longitude"]),
                       load_lbs=int(body.get("load_lbs") or 0), label=str(body.get("label") or "")[:120])
        except (KeyError, TypeError, ValueError):
            return _err(400, "validation_error", "Choose a location first.")
    if agent.scope == "chat" and body.get("trip_id"):
        ctx["trip_id"] = str(body["trip_id"])
    if ctx.get("trip_id"):
        try:
            found = visible_trips(user).filter(pk=ctx["trip_id"]).exists()
        except (DjangoValidationError, ValueError):
            found = False
        if not found:
            return _err(404, "not_found", "That trip does not exist or belongs to another account.")

    def events():
        token = ACTING_USER.set(user)
        try:
            for ev in run_agent(agent, clean, ctx):
                yield f"data: {json.dumps(ev, default=str)}\n\n"
        except Exception:  # noqa: BLE001 — the stream has started; report instead of a broken socket
            import logging
            logging.getLogger("weatherroute.ai").exception("agent_failed agent=%s", key)
            yield "data: " + json.dumps({"type": "error", "message": "The agent failed unexpectedly."}) + "\n\n"
        finally:
            ACTING_USER.reset(token)

    resp = StreamingHttpResponse(events(), content_type="text/event-stream")
    resp["Cache-Control"] = "no-cache"
    resp["X-Accel-Buffering"] = "no"
    return resp
