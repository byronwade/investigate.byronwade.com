"""Responses-shaped offline contract. No SDK, network, secrets or tool execution."""
from science import KINDS, PROTOCOL, digest, encode, require

ROUTES = {"mock-small": 1, "mock-large": 2}
GUIDANCE = {
    "planning": "Identify a control for this Investigate integrity-verification experiment.",
    "review": "Challenge the scope of the paired result and identify possible confounders.",
}
NOTES = {
    "planning": "Compare matched perturbations. Check unchanged and empty controls.",
    "review": "Check tail segments, holdout direction and sensitivity to a single omission.",
}


def request(model, stage, condition, finding=None):
    require(model in ROUTES and condition in KINDS, "offline only")
    require(stage in GUIDANCE, "unsupported stage")
    # No paths, raw source bytes, environment or untrusted literature in prompts.
    return {
        "model": model,
        "instructions": GUIDANCE[stage],
        "input": encode({"protocol": PROTOCOL, "condition": condition, "finding": finding}),
        "max_output_tokens": 100,
        "store": False,
        "tools": [],
    }


def fixture(body, stage):
    return {
        "status": "completed",
        "model": body["model"],
        "output": [
            {
                "type": "message",
                "role": "assistant",
                "content": [{"type": "output_text", "text": NOTES[stage]}],
            }
        ],
        "usage": {
            "input_tokens": 60,
            "output_tokens": 30,
            "total_tokens": 90,
            "input_tokens_details": {"cached_tokens": 0},
        },
    }


def validate(response, body, stage):
    require(
        response["status"] == "completed" and response["model"] == body["model"],
        "unverified response",
    )
    usage = response["usage"]
    before, after = usage["input_tokens"], usage["output_tokens"]
    cached = usage["input_tokens_details"]["cached_tokens"]
    require(
        all(type(x) is int and x >= 0 for x in (before, after, cached, usage["total_tokens"]))
        and cached <= before
        and before <= 100
        and 0 < after <= body["max_output_tokens"]
        and usage["total_tokens"] == before + after,
        "usage mismatch",
    )
    (message,) = response["output"]
    (content,) = message["content"]
    require(
        message["type"] == "message"
        and message["role"] == "assistant"
        and content["type"] == "output_text"
        and content["text"] == NOTES[stage],
        "untrusted advisory",
    )
    return {
        "provider": "fixture",
        "model": body["model"],
        "stage": stage,
        "output_text": NOTES[stage],
        "usage": {"input_tokens": before, "output_tokens": after, "cached_tokens": cached},
    }


def advise(model, stage, condition, finding, cached):
    body = request(model, stage, condition, finding)
    key = digest(encode(body).encode())
    if key in cached:
        reply = validate(cached[key], body, stage)
        reply["cache_hit"] = True
    else:
        response = fixture(body, stage)
        reply = validate(response, body, stage)
        cached[key] = response
        reply["cache_hit"] = False
    reply["prompt_sha256"] = key
    return reply
