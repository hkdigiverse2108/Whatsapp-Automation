"""Generate the standalone sample Excel template in docs/."""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.services.contact_service import generate_sample_excel_bytes  # noqa: E402


def main() -> None:
    out_dir = ROOT / "docs"
    out_dir.mkdir(parents=True, exist_ok=True)
    out_file = out_dir / "hk_connect_sample_contacts.xlsx"
    out_file.write_bytes(generate_sample_excel_bytes())
    print(f"Generated sample Excel template: {out_file}")


if __name__ == "__main__":
    main()
