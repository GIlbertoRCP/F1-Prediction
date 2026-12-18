"""Sync heavy generated datasets from the `data` branch into the local working tree.

Large generated files (data/results/races.csv, qualifying.csv, sprints.csv,
data/predictions/backtest.jsonl, data/telemetry/practice_features.csv, and
site/data/races/*.json) live on the orphan `data` branch to keep `main` fast and small.

Usage:
    python3 scripts/sync_data.py
"""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PATHS = [
    "data/predictions/backtest.jsonl",
    "data/results/races.csv",
    "data/results/qualifying.csv",
    "data/results/sprints.csv",
    "data/telemetry/practice_features.csv",
    "site/data/races",
]


def main() -> int:
    subprocess.run(["git", "fetch", "origin", "data"], cwd=ROOT, check=True)
    subprocess.run(["git", "checkout", "origin/data", "--", *PATHS], cwd=ROOT, check=True)
    # Keep them unstaged so main stays clean (.gitignore ignores them)
    subprocess.run(["git", "reset", "HEAD", "--", *PATHS], cwd=ROOT, check=False, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    print("Synced generated data from origin/data.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
