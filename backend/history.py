"""UTC historical reporting and filtered exports. All connections are read-only."""
import csv
import io
import sqlite3
from contextlib import closing
from datetime import date, datetime, time, timedelta, timezone
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel

from backend.dashboard import CATEGORY_SQL, Overview, overview, read_database, utc_now

router = APIRouter(prefix="/api", tags=["history"])
Range = Literal["today", "7d", "30d", "all", "custom"]
Resource = Literal["sessions", "events"]
Severity = Literal["warning", "critical", "unknown"]
SEVERITY_SQL = f"CASE {CATEGORY_SQL} WHEN 'critical' THEN 'critical' WHEN 'other' THEN 'unknown' ELSE 'warning' END"


def date_bounds(period: Range, start: date | None, end: date | None, now: datetime):
    if period == "custom":
        if start is None or end is None or end < start or end == date.max:
            raise HTTPException(422, "Choose a valid UTC start and end date.")
        lower = datetime.combine(start, time.min, timezone.utc)
        upper = datetime.combine(end + timedelta(days=1), time.min, timezone.utc)
        return lower, min(upper, now)
    midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
    days = {"today": 0, "7d": 6, "30d": 29}
    return None if period == "all" else midnight - timedelta(days=days[period]), now


class HistoryFilter(BaseModel):
    period: Range
    lower: float
    upper: float
    q: str
    event_type: str
    severity: Severity | None
    session: str
    sort: Literal["newest", "oldest", "longest"]


def history_filter(
    period: Annotated[Range, Query(alias="range")] = "all",
    start: date | None = None, end: date | None = None,
    q: Annotated[str, Query(max_length=120)] = "",
    event_type: Annotated[str, Query(max_length=80)] = "",
    severity: Severity | None = None,
    session: Annotated[str, Query(max_length=128)] = "",
    sort: Literal["newest", "oldest", "longest"] = "newest",
) -> HistoryFilter:
    lower, upper = date_bounds(period, start, end, utc_now())
    return HistoryFilter(period=period, lower=lower.timestamp() if lower else 0,
                         upper=upper.timestamp(), q=q.strip(), event_type=event_type,
                         severity=severity, session=session, sort=sort)


class HistorySession(BaseModel):
    id: str
    start_time: float
    end_time: float | None
    duration_seconds: float | None
    safety_score: float | None
    status: str
    event_count: int


class HistoryEvent(BaseModel):
    id: int
    timestamp: float
    session_id: str
    event_type: str
    severity: Severity
    duration_sec: float
    peak_metric: float | None
    description: str | None
    vehicle_speed: float | None


class HistoryPage(BaseModel):
    total: int
    items: list[HistorySession | HistoryEvent]


class Analytics(Overview):
    average_event_seconds: float | None
    longest_event_seconds: float | None
    severity_counts: dict[str, int]


def query_parts(resource: Resource, filters: HistoryFilter):
    events = resource == "events"
    timestamp = "timestamp" if events else "start_time"
    duration = "duration_sec" if events else "duration_seconds"
    fields = (
        f"id, timestamp, session_id, event_type, {SEVERITY_SQL} AS severity, duration_sec, peak_metric, description, vehicle_speed"
        if events else
        """id, start_time, end_time, status,
           CASE WHEN status='COMPLETED' THEN duration_seconds END AS duration_seconds,
           CASE WHEN status='COMPLETED' THEN safety_score END AS safety_score,
           (SELECT COUNT(*) FROM events WHERE session_id = sessions.id) AS event_count"""
    )
    params = [filters.lower, filters.upper]
    clauses = [f"{timestamp} >= ?", f"{timestamp} < ?"]
    if filters.q:
        text = "CAST(id AS TEXT) || ' ' || event_type || ' ' || COALESCE(description, '') || ' ' || session_id" if events else "id || ' ' || status"
        clauses.append(f"instr(lower({text}), lower(?)) > 0")
        params.append(filters.q)
    if filters.session:
        clauses.append("session_id = ?" if events else "id = ?")
        params.append(filters.session)
    if events and filters.event_type:
        clauses.append("event_type = ?")
        params.append(filters.event_type)
    if events and filters.severity:
        clauses.append(f"({SEVERITY_SQL}) = ?")
        params.append(filters.severity)
    order = {
        "newest": f"{timestamp} DESC, id DESC", "oldest": f"{timestamp} ASC, id ASC",
        "longest": f"{duration} DESC, {timestamp} DESC, id DESC",
    }[filters.sort]
    return fields, " AND ".join(clauses), params, order


@router.get("/history/{resource}", response_model=HistoryPage)
def get_history(resource: Resource, filters: Annotated[HistoryFilter, Depends(history_filter)],
                page: Annotated[int, Query(ge=1, le=100000)] = 1,
                limit: Annotated[int, Query(ge=1, le=50)] = 15):
    fields, where, params, order = query_parts(resource, filters)
    try:
        with closing(read_database()) as conn:
            conn.execute("BEGIN")
            total = conn.execute(f"SELECT COUNT(*) FROM {resource} WHERE {where}", params).fetchone()[0]
            rows = conn.execute(
                f"SELECT {fields} FROM {resource} WHERE {where} ORDER BY {order} LIMIT ? OFFSET ?",
                (*params, limit, (page - 1) * limit),
            )
            return HistoryPage(total=total, items=[HistoryEvent(**dict(row)) if resource == "events" else HistorySession(**dict(row)) for row in rows])
    except sqlite3.Error as error:
        raise HTTPException(503, "History is unavailable.") from error


def csv_value(value):
    if isinstance(value, str) and (value.startswith(("\t", "\r", "\n")) or value.lstrip().startswith(("=", "+", "-", "@"))):
        return "'" + value
    return value


@router.get("/history/{resource}/csv")
def export_history(resource: Resource, filters: Annotated[HistoryFilter, Depends(history_filter)]):
    fields, where, params, order = query_parts(resource, filters)
    try:
        with closing(read_database()) as conn:
            rows = conn.execute(f"SELECT {fields} FROM {resource} WHERE {where} ORDER BY {order} LIMIT 10001", params)
            output = io.StringIO(newline="")
            writer = csv.writer(output)
            columns = [column[0] for column in rows.description]
            writer.writerow([key + "_utc" if key in {"timestamp", "start_time", "end_time"} else key for key in columns])
            for index, row in enumerate(rows):
                if index == 10000:
                    raise HTTPException(413, "Export exceeds 10,000 records. Narrow the filters.")
                writer.writerow([
                    datetime.fromtimestamp(value, timezone.utc).isoformat()
                    if key in {"timestamp", "start_time", "end_time"} and value is not None else csv_value(value)
                    for key, value in zip(columns, row)
                ])
            return Response(output.getvalue(), media_type="text/csv",
                            headers={"Content-Disposition": f'attachment; filename="drivesense-{resource}.csv"'})
    except sqlite3.Error as error:
        raise HTTPException(503, "Export is unavailable.") from error


@router.get("/analytics", response_model=Analytics)
def get_analytics(period: Annotated[Range, Query(alias="range")] = "7d", start: date | None = None, end: date | None = None):
    now = utc_now()
    lower, upper = date_bounds(period, start, end, now)
    try:
        with closing(read_database()) as conn:
            conn.execute("BEGIN")
            report = overview(conn, period, upper, custom_start=lower)
            bounds = (lower.timestamp() if lower else 0, upper.timestamp())
            timing = conn.execute("""SELECT AVG(duration_sec), MAX(duration_sec) FROM events
                WHERE timestamp >= ? AND timestamp < ?""", bounds).fetchone()
            severity = dict(conn.execute(f"""SELECT {SEVERITY_SQL}, COUNT(*) FROM events
                WHERE timestamp >= ? AND timestamp < ? GROUP BY 1""", bounds))
            return Analytics(**report.model_dump(), average_event_seconds=timing[0],
                             longest_event_seconds=timing[1], severity_counts=severity)
    except sqlite3.Error as error:
        raise HTTPException(503, "Analytics are unavailable.") from error
