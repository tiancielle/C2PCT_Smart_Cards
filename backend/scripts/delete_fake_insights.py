"""
Remove the made-up "long_session" insights the old Observer fallback wrote when no LLM was
configured (they look like real AI findings in dashboards and exports).

Dry run by default:   python scripts/delete_fake_insights.py
Actually delete:      python scripts/delete_fake_insights.py --delete
"""

import argparse

from app.db.database import get_session_local
from app.db.models import CognitiveEvent

FAKE_TEXT = "The session lasted more than 5 minutes, indicating prolonged reflection or a difficulty."


def main(delete: bool) -> None:
    db = get_session_local()()
    try:
        fake = db.query(CognitiveEvent).filter(
            CognitiveEvent.indicator_key == "long_session",
            CognitiveEvent.indicator_value == FAKE_TEXT,
        )
        count = fake.count()
        if not delete:
            print(f"{count} fake insight(s) found. Re-run with --delete to remove them.")
            return
        fake.delete(synchronize_session=False)
        db.commit()
        print(f"Deleted {count} fake insight(s).")
    finally:
        db.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--delete", action="store_true", help="delete instead of just counting")
    main(parser.parse_args().delete)
