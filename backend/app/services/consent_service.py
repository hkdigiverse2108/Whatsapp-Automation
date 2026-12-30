"""Consent validation, audit history, and global opt-out suppression service."""

from __future__ import annotations


OPT_IN_TOKENS = {
    "opted_in",
    "opted-in",
    "opted in",
    "yes",
    "true",
    "1",
    "consented",
    "approved",
    "verified",
}
OPT_OUT_TOKENS = {
    "opted_out",
    "opted-out",
    "opted out",
    "no",
    "false",
    "0",
    "unsubscribed",
    "stop",
    "rejected",
}
PENDING_TOKENS = {"pending", "awaiting", "requested"}


def normalize_consent_status(raw: str | None) -> str:
    if not raw:
        return "unknown"
    text = str(raw).strip().lower()
    if text in OPT_IN_TOKENS:
        return "opted_in"
    if text in OPT_OUT_TOKENS:
        return "opted_out"
    if text in PENDING_TOKENS:
        return "pending"
    return "unknown"
