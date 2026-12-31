from datetime import datetime, timezone, timedelta
from app.core.scheduler import backup_overdue


def test_backup_due():
    run = datetime(2026, 12, 1, 5, tzinfo=timezone.utc)
    later = run + timedelta(days=3)
    assert not backup_overdue(None, None, later)
    assert backup_overdue("0 5 * * *", None, later)
    assert backup_overdue("0 5 * * *", run, later)
    assert not backup_overdue("0 5 1 * *", run, later)
    assert not backup_overdue("0 5 * * tue", run, later)
    assert backup_overdue("0 5 * * tue", run, later, 26)
    assert not backup_overdue("0 5 * * *", run, run + timedelta(hours=26))
    assert backup_overdue("0 5 * * *", run, run + timedelta(hours=27))
    assert backup_overdue("invalid", run, later)
