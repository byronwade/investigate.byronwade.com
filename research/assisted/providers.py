"""Small, non-streaming REST clients. No redirects, retry, tools or fallback."""
from __future__ import annotations

import hashlib
import http.client
import os
import re
import ssl
from dataclasses import dataclass
from typing import Callable

from publication.records import Invalid, digest, encode, parse, require

OPENAI = "gpt-5.4-mini-2026-03-17"
CLAUDE = "claude-haiku-4-5-20251001"
MENU = {
    OPENAI: ("openai", 750, 75, 4500, 8192),
    "gpt-5.4-2026-03-05": ("openai", 2500, 250, 15000, 8192),
    CLAUDE: ("anthropic", 1000, 100, 5000, 200000),
}
USD = 10**9
LIMIT = 512
MAX_BODY = 128 * 1024


def price(model, limit=LIMIT):
    provider, full, cached, output, ceiling = MENU[model]
    return {
        "provider": provider,
        "model": model,
        "max_input": ceiling,
        "max_output": limit,
        "input_nano": full,
        "cached_nano": cached,
        "output_nano": output,
        "reserved_nano": ceiling * full + output * limit,
    }


def count(n, high=2_000_000, low=0):
    require(type(n) is int and low <= n <= high, "invalid token count")
    return n


def credentials(provider):
    if provider == "openai":
        names = ("OPENAI_API_KEY", "OPENAI_ORG_ID", "OPENAI_PROJECT_ID")
    else:
        require(provider == "anthropic", "unknown provider")
        names = ("ANTHROPIC_API_KEY", "ANTHROPIC_ORG_ID", "ANTHROPIC_WORKSPACE_ID")
    key, org, project = (os.getenv(name, "") for name in names)
    require(
        24 <= len(key) <= 512
        and key.isascii()
        and key.isprintable()
        and not any(c.isspace() for c in key)
        and all(re.fullmatch("[a-zA-Z0-9_-]{4,120}", s) for s in (org, project)),
        "provider key and scope are required in the worker environment",
    )
    require(
        (provider == "openai" and project.startswith("proj_") and not key.startswith("sk-ant-"))
        or (
            provider == "anthropic"
            and project.startswith("wrkspc_")
            and key.startswith("sk-ant-api")
        ),
        "wrong provider or workspace key",
    )
    if provider == "openai":
        require(org.startswith("org-"), "explicit OpenAI organization ID required")
        label = os.getenv("OPENAI_RESPONSE_ORGANIZATION", org)
        require(
            bool(re.fullmatch("[a-zA-Z0-9_-]{1,180}", label))
            and (label == org or not label.startswith(("org-", "org_"))),
            "invalid OpenAI organization pin",
        )
        return key, org, project, label
    return key, org, project


def identity(provider):
    return digest([provider, *credentials(provider)])


def transport(host, endpoint, headers, request_body):
    require(not os.environ.get("SSLKEYLOGFILE"), "disable TLS key logging before provider access")
    connection = http.client.HTTPSConnection(host, timeout=22, context=ssl.create_default_context())
    try:
        connection.request(
            "POST",
            "/v1/" + endpoint,
            encode(request_body).encode(),
            {
                "Content-Type": "application/json",
                "Accept": "application/json",
                "Accept-Encoding": "identity",
                **headers,
            },
        )
        response = connection.getresponse()
        require(response.status == 200, "provider HTTP " + str(response.status))
        require(response.headers.get_content_type() == "application/json", "invalid provider type")
        data = response.read(MAX_BODY + 1)
        require(len(data) <= MAX_BODY, "provider body too large")
        return response.headers, parse(data)
    except Invalid:
        raise
    except Exception:
        raise Invalid("provider unavailable or malformed response") from None
    finally:
        connection.close()


@dataclass(frozen=True)
class Receipt:
    text: str
    input_tokens: int
    cached_tokens: int
    output_tokens: int
    nano: int
    request_sha256: str


def receipt(rate, text, total, cached, output, request_id):
    count(total, rate["max_input"], 1)
    count(cached, total)
    count(output, rate["max_output"], 1)
    require(isinstance(request_id, str) and 1 <= len(request_id) <= 256, "missing provider receipt")
    require(isinstance(text, str) and 0 < len(text.encode()) <= 8192, "invalid provider output")
    nano = (
        (total - cached) * rate["input_nano"]
        + cached * rate["cached_nano"]
        + output * rate["output_nano"]
    )
    require(0 < nano <= rate["reserved_nano"], "usage outside approved bounds")
    return Receipt(
        text,
        total,
        cached,
        output,
        nano,
        hashlib.sha256(request_id.encode()).hexdigest(),
    )


class OpenAI:
    provider = "openai"

    def generate(self, rate, prompt, pin, gate: Callable, send=transport):
        key, org, project, label = credentials(self.provider)
        require(pin == digest([self.provider, key, org, project, label]), "OpenAI identity drift")
        headers = {
            "Authorization": "Bearer " + key,
            "OpenAI-Organization": org,
            "OpenAI-Project": project,
        }
        body = {"model": rate["model"], "input": prompt}
        gate("count")
        meta, counted = send("api.openai.com", "responses/input_tokens", headers, body.copy())
        require(
            meta.get("openai-project") == project and meta.get("openai-organization") == label,
            "OpenAI billing scope mismatch",
        )
        estimate = count(counted["input_tokens"], rate["max_input"], 1)
        body.update(
            max_output_tokens=rate["max_output"],
            store=False,
            service_tier="default",
            reasoning={"effort": "none"},
        )
        gate("dispatch")
        meta, data = send("api.openai.com", "responses", headers, body)
        require(
            meta.get("openai-project") == project and meta.get("openai-organization") == label,
            "OpenAI billing scope mismatch",
        )
        require(
            data.get("model") == rate["model"]
            and data.get("status") == "completed"
            and data.get("service_tier") == "default"
            and not data.get("error"),
            "unexpected OpenAI response",
        )
        blocks = data["output"]
        require(
            isinstance(blocks, list)
            and all(x.get("type") in ("reasoning", "message") for x in blocks),
            "unsupported tool result",
        )
        messages = [x for x in blocks if x["type"] == "message"]
        require(
            len(messages) == 1
            and messages[0]["role"] == "assistant"
            and len(messages[0]["content"]) == 1
            and messages[0]["content"][0]["type"] == "output_text",
            "invalid OpenAI message",
        )
        usage = data["usage"]
        require(
            usage["input_tokens"] == estimate
            and count(usage["total_tokens"]) == estimate + count(usage["output_tokens"]),
            "inconsistent OpenAI usage",
        )
        return receipt(
            rate,
            messages[0]["content"][0]["text"],
            usage["input_tokens"],
            usage["input_tokens_details"]["cached_tokens"],
            usage["output_tokens"],
            meta.get("x-request-id"),
        )


class Claude:
    provider = "anthropic"

    def generate(self, rate, prompt, pin, gate: Callable, send=transport):
        key, org, workspace = credentials(self.provider)
        require(pin == digest([self.provider, key, org, workspace]), "Claude identity drift")
        body = {
            "model": rate["model"],
            "max_tokens": rate["max_output"],
            "messages": [{"role": "user", "content": prompt}],
            "service_tier": "standard_only",
        }
        gate("dispatch")
        meta, data = send(
            "api.anthropic.com",
            "messages",
            {"x-api-key": key, "anthropic-version": "2023-06-01"},
            body,
        )
        require(
            meta.get("anthropic-workspace-id") == workspace
            and meta.get("anthropic-organization-id") == org,
            "Claude billing scope mismatch",
        )
        require(
            data.get("model") == rate["model"]
            and data.get("type") == "message"
            and data.get("role") == "assistant"
            and data.get("stop_reason") == "end_turn"
            and len(data["content"]) == 1
            and data["content"][0]["type"] == "text",
            "unexpected Claude response",
        )
        usage = data["usage"]
        require(
            usage.get("service_tier") == "standard"
            and count(usage.get("cache_creation_input_tokens", 0)) == 0
            and not usage.get("server_tool_use"),
            "unexpected Claude billing class",
        )
        cached = count(usage.get("cache_read_input_tokens", 0))
        return receipt(
            rate,
            data["content"][0]["text"],
            count(usage["input_tokens"]) + cached,
            cached,
            usage["output_tokens"],
            meta.get("request-id"),
        )


ADAPTERS = {"openai": OpenAI(), "anthropic": Claude()}


def request(rate, prompt, pin, gate):
    require(
        rate == price(rate["model"], count(rate["max_output"], LIMIT, 32)),
        "unsigned rate change",
    )
    require(len(prompt.encode()) <= 12288, "prompt too large")
    try:
        return ADAPTERS[rate["provider"]].generate(rate, prompt, pin, gate, transport)
    except Invalid:
        raise
    except Exception:
        raise Invalid("provider receipt could not be verified") from None
