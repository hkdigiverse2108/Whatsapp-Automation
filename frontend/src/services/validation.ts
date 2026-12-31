const EMAIL_RE =
  /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}$/;

export function validateEmail(
  raw: string,
  required = false,
): { valid: boolean; value: string; error?: string } {
  const value = (raw || "").trim().toLowerCase();
  if (!value) {
    return required
      ? { valid: false, value: "", error: "Enter a valid email address." }
      : { valid: true, value: "" };
  }
  if (value.includes("..") || !EMAIL_RE.test(value)) {
    return { valid: false, value, error: "Enter a valid email address." };
  }
  return { valid: true, value };
}

export function validateCountryCode(raw: string): {
  valid: boolean;
  value: string;
  error?: string;
} {
  const text = (raw || "").trim();
  if (!text) return { valid: true, value: "+91" };
  const digits = text.replace(/\D/g, "");
  if (!/^\+?\d{1,4}$/.test(text) || !digits || digits.length > 4) {
    return {
      valid: false,
      value: text,
      error: "Enter a valid country code (e.g. +91).",
    };
  }
  return { valid: true, value: `+${digits}` };
}

export function validatePhone(
  rawPhone: string,
  rawCountryCode = "+91",
): { valid: boolean; value: string; error?: string } {
  const raw = (rawPhone || "").trim();
  if (!raw) {
    return { valid: false, value: "", error: "Enter a mobile number." };
  }
  if (!/^\+?[0-9() .-]+$/.test(raw)) {
    return {
      valid: false,
      value: raw,
      error: "Use digits and an optional + country code.",
    };
  }
  const ccRes = validateCountryCode(rawCountryCode);
  if (!ccRes.valid) {
    return { valid: false, value: raw, error: ccRes.error };
  }
  const ccDigits = ccRes.value.slice(1);
  let hasPlus = raw.startsWith("+") || raw.startsWith("00");
  let digits = raw.replace(/\D/g, "");
  if (!digits) {
    return { valid: false, value: raw, error: "Enter a mobile number." };
  }
  if (raw.startsWith("00") && digits.length > 4) {
    digits = digits.slice(2);
    hasPlus = true;
  }

  let fullDigits = "";
  if (hasPlus) {
    fullDigits = digits;
  } else {
    if (digits.length === 11 && digits.startsWith("0")) {
      digits = digits.slice(1);
    }
    if (
      digits.length === ccDigits.length + 10 &&
      digits.startsWith(ccDigits)
    ) {
      fullDigits = digits;
    } else if (digits.length === 10) {
      fullDigits = `${ccDigits}${digits}`;
    } else if (digits.length >= 8 && digits.length <= 15) {
      fullDigits = digits.length > 10 ? digits : `${ccDigits}${digits}`;
    } else {
      return {
        valid: false,
        value: raw,
        error:
          ccRes.value === "+91"
            ? "Enter a valid 10-digit mobile number."
            : "Phone number must be 8–15 digits.",
      };
    }
  }

  if (
    fullDigits.startsWith("0") ||
    (fullDigits.startsWith("91") && fullDigits.length !== 12)
  ) {
    return {
      valid: false,
      value: raw,
      error: "Invalid country code or Indian mobile number length.",
    };
  }
  if (fullDigits.length < 8 || fullDigits.length > 15) {
    return {
      valid: false,
      value: raw,
      error: `Phone number must be 8–15 digits (got ${fullDigits.length}).`,
    };
  }
  if (fullDigits.startsWith("91") && fullDigits.length === 12) {
    const local = fullDigits.slice(2);
    if (!/^[6-9]/.test(local)) {
      return {
        valid: false,
        value: raw,
        error: "Invalid Indian mobile number (must start with 6–9).",
      };
    }
  }
  const subscriber =
    fullDigits.length >= 10 ? fullDigits.slice(-10) : fullDigits;
  if (new Set(subscriber).size === 1) {
    return {
      valid: false,
      value: raw,
      error: "Enter a valid mobile number (cannot be all identical digits).",
    };
  }
  return { valid: true, value: `+${fullDigits}` };
}
