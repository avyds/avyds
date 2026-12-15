from __future__ import annotations

import argparse
import json
from pathlib import Path

try:
    from .cycle_runner import load_profiles, run_cycle, run_forever
except ImportError:  # direct script execution (python scheduler.py)
    from cycle_runner import load_profiles, run_cycle, run_forever


def main() -> int:
    parser = argparse.ArgumentParser(description="Run existing strategy profiles on a repeating cycle.")
    parser.add_argument("--config", default=str(Path(__file__).with_name("profiles.json")))
    parser.add_argument("--once", action="store_true", help="Run enabled profiles once and exit")
    args = parser.parse_args()
    profiles = load_profiles(args.config)
    if args.once:
        for profile in profiles:
            if profile.enabled:
                result = run_cycle(profile)
                print(json.dumps({"profile": profile.name, "accepted_count": result["accepted_count"]}, ensure_ascii=False))
        return 0
    try:
        run_forever(profiles)
    except KeyboardInterrupt:
        print("\nCycle scheduler stopped.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
