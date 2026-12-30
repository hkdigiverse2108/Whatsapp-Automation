"""Phone normalization, validation, and masking utilities."""

from __future__ import annotations

import re


DEFAULT_COUNTRY_CODE = "+91"


def normalize_country_code(
    raw_cc: str | None, default: str = DEFAULT_COUNTRY_CODE
) -> str:
    if not raw_cc:
        return default
    text = str(raw_cc).strip()
    if not text:
        return default
    # Handle float string like '91.0'
    if re.fullmatch(r"\d+\.0+", text):
        text = text.split(".")[0]
    digits = re.sub(r"\D", "", text)
    if not digits or len(digits) > 4:
        return default
    return f"+{digits}"


def normalize_phone(
    raw_phone: str | int | float | None,
    raw_country_code: str | None = None,
    default_country_code: str = DEFAULT_COUNTRY_CODE,
) -> tuple[str | None, str, str | None]:
    """Normalize a phone number to E.164-like string (+<country><digits>).

    Returns: (normalized_phone_or_None, resolved_country_code, error_reason_or_None)
    Always treats phone numbers as strings without losing digits or scientific notation.
    """
    cc = normalize_country_code(raw_country_code, default=default_country_code)
    cc_digits = cc.lstrip("+")

    if raw_phone is None:
        return None, cc, "Missing phone number"

    # Handle numeric values safely without scientific notation
    if isinstance(raw_phone, float):
        if raw_phone != raw_phone:  # NaN
            return None, cc, "Missing phone number"
        raw_str = f"{int(round(raw_phone))}"
    elif isinstance(raw_phone, int):
        raw_str = str(raw_phone)
    else:
        raw_str = str(raw_phone).strip()

    if not raw_str:
        return None, cc, "Missing phone number"

    # Reject scientific notation like '9.19876E+11' if corrupted by Excel
    if re.search(r"[eE][+-]?\d+", raw_str):
        return (
            None,
            cc,
            "Corrupted scientific notation phone value; format Excel column as Text",
        )

    if not re.fullmatch(r"\+?[0-9() .-]+", raw_str):
        return None, cc, "Use digits and an optional country code."
    has_plus = raw_str.startswith("+") or raw_str.startswith("00")
    digits = re.sub(r"\D", "", raw_str)

    if not digits:
        return None, cc, "Phone number contains no digits"

    if raw_str.startswith("00") and len(digits) > 4:
        digits = digits[2:]
        has_plus = True

    if has_plus:
        full_digits = digits
        # Infer country code if explicit
        if raw_country_code:
            resolved_cc = cc
        elif full_digits.startswith("91") and len(full_digits) == 12:
            resolved_cc = "+91"
        elif full_digits.startswith("1") and len(full_digits) == 11:
            resolved_cc = "+1"
        else:
            resolved_cc = f"+{full_digits[:2]}" if len(full_digits) > 10 else cc
    else:
        # Remove single leading trunk zero for local 11-digit Indian-style entries
        if len(digits) == 11 and digits.startswith("0"):
            digits = digits[1:]
        # If already includes country code (e.g. 919876543210)
        if len(digits) == len(cc_digits) + 10 and digits.startswith(cc_digits):
            full_digits = digits
            resolved_cc = cc
        elif len(digits) == 10:
            full_digits = f"{cc_digits}{digits}"
            resolved_cc = cc
        elif 8 <= len(digits) <= 15:
            full_digits = digits if len(digits) > 10 else f"{cc_digits}{digits}"
            resolved_cc = cc
        else:
            return None, cc, f"Invalid phone length ({len(digits)} digits)"

    if full_digits.startswith("0") or (
        full_digits.startswith("91") and len(full_digits) != 12
    ):
        return None, cc, "Invalid country code or Indian mobile length"
    if (
        not has_plus
        and cc == "+91"
        and len(digits) != 10
        and not (len(digits) == 12 and digits.startswith("91"))
    ):
        return None, cc, "Use a 10-digit mobile or include + and the country code."
    # Validate final E.164 length (8 to 15 digits total)
    if len(full_digits) < 8 or len(full_digits) > 15:
        return (
            None,
            resolved_cc,
            f"Phone number must be 8–15 digits (got {len(full_digits)})",
        )

    # Extra validation for +91 numbers: subscriber part must be 10 digits starting with 6-9
    if full_digits.startswith("91") and len(full_digits) == 12:
        local = full_digits[2:]
        if local[0] not in "6789":
            return None, "+91", "Invalid Indian mobile number (must start with 6–9)"

    # Reject repeated identical digits like 0000000000 or 9999999999
    subscriber = full_digits[-10:] if len(full_digits) >= 10 else full_digits
    if len(set(subscriber)) == 1:
        return None, resolved_cc, "Invalid placeholder phone number"

    return f"+{full_digits}", resolved_cc, None


def phone_digits_only(phone: str) -> str:
    return re.sub(r"\D", "", phone or "")


def mask_phone(phone: str | None) -> str:
    """Mask phone number for diagnostic/activity logs."""
    if not phone:
        return "N/A"
    digits = re.sub(r"\D", "", phone)
    if len(digits) <= 4:
        return "****"
    prefix = f"+{digits[:2]}" if len(digits) > 10 else ""
    last4 = digits[-4:]
    return f"{prefix} ••••••{last4}".strip()
