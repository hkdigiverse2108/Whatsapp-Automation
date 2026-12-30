"""Complete missing entries without printing credentials or changing configured values."""

import os, secrets
from pathlib import Path
from getpass import getpass

root = Path(__file__).resolve().parents[1]
path = root / ".env"
text = (path if path.exists() else root / ".env.example").read_text(
    encoding="utf-8-sig"
)
lines = text.splitlines()


def fill(name, prompt="", secret=False, generate=False):
    for i, line in enumerate(lines):
        if line.startswith(name + "="):
            if line.split("=", 1)[1].strip().strip("'").strip('"'):
                return
            break
    else:
        i = len(lines)
        lines.append("")
    if generate:
        value = secrets.token_urlsafe(48)
    else:
        value = (getpass if secret else input)(prompt + " ").strip()
        if not value:
            raise SystemExit(f"{name} cannot be blank.")
    if "'" in value:
        raise SystemExit("Set values containing single quotes manually in .env.")
    lines[i] = name + "='" + value + "'"


fill("MONGODB_URI", "MongoDB URI with database name (hidden)", True)
fill("ADMIN_EMAIL", "Main admin email")
fill(
    "ADMIN_PASSWORD",
    "Initial password (12–72 chars, upper, lower, number and symbol)",
    True,
)
fill("SMTP_HOST", "SMTP server (default port 587, STARTTLS)")
fill("SMTP_USERNAME", "SMTP username")
fill("SMTP_PASSWORD", "SMTP password (hidden)", True)
fill("SMTP_FROM", "Verified sender address")
for name in ["BRIDGE_SECRET", "OTP_SECRET"]:
    fill(name, generate=True)
tmp = path.with_suffix(".env.new")
with os.fdopen(os.open(tmp, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "w") as f:
    f.write("\n".join(lines) + "\n")
os.replace(tmp, path)
print("Saved .env. Review SMTP port and TLS settings before starting.")
