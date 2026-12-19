"""Live Tracking: buyurtma bosqichlari, taxminiy joylashuv va qolgan vaqt."""
from __future__ import annotations

import json

from ..constants import STATUS_FLOW, STATUS_HINTS, STATUS_LABELS
from ..utils import iso, parse_dt, utcnow


def progress_percent(order: dict, fraction: float | None = None) -> int:
    status = order["status"]
    if status == "cancelled":
        return 0
    if status == "delivered":
        return 100
    if status == "in_transit":
        if fraction is None:
            fraction = transit_fraction(order)
        return int(round(50 + 45 * (fraction or 0)))
    return {"new": 8, "packing": 25, "customs": 42}.get(status, 0)


def transit_fraction(order: dict) -> float | None:
    if order["status"] == "delivered":
        return 1.0
    if order["status"] != "in_transit" or not order.get("departed_at"):
        return None
    elapsed_h = (utcnow() - parse_dt(order["departed_at"])).total_seconds() / 3600
    return min(0.98, max(0.02, elapsed_h / max(int(order["transit_hours"]), 1)))


def route_for(order: dict, country: dict) -> list[str]:
    if order["mode"] == "air":
        return ["Toshkent (TAS)", f"{country['hub']} aeroporti"]
    try:
        route = json.loads(country["route_json"] or "[]")
    except ValueError:
        route = []
    return route if len(route) >= 2 else ["Toshkent", country["hub"]]


def build_tracking(order: dict, events: list[dict], country: dict) -> dict:
    status = order["status"]
    first_event: dict[str, dict] = {}
    for ev in events:
        first_event.setdefault(ev["status"], ev)

    current_index = STATUS_FLOW.index(status) if status in STATUS_FLOW else -1
    steps = []
    for index, key in enumerate(STATUS_FLOW):
        ev = first_event.get(key)
        if status == "cancelled":
            state = "done" if ev else "pending"
        elif status == "delivered" or index < current_index:
            state = "done"
        elif index == current_index:
            state = "active"
        else:
            state = "pending"
        steps.append(
            {
                "key": key,
                "label": STATUS_LABELS[key],
                "hint": STATUS_HINTS[key],
                "state": state,
                "at": iso(ev["created_at"]) if ev else None,
                "note": ev["note"] if ev else "",
            }
        )

    fraction = transit_fraction(order)
    route_names = route_for(order, country)
    count = len(route_names)
    waypoints = [{"name": name, "at": round(i / (count - 1), 4)} for i, name in enumerate(route_names)]

    position = None
    if fraction is not None:
        spot = fraction * (count - 1)
        idx = min(int(spot), count - 1)
        nxt = min(idx + 1, count - 1)
        distance = country["road_km"] if order["mode"] == "truck" else country["air_km"]
        position = {
            "fraction": round(fraction, 4),
            "current": route_names[idx] if status == "in_transit" else route_names[-1],
            "next": route_names[nxt],
            "remaining_km": int(round(distance * (1 - fraction))),
            "estimated": True,
        }

    last_manual = next((e for e in reversed(events) if e.get("location")), None)

    eta = {"from": order.get("eta_from"), "to": order.get("eta_to"), "days_left": None}
    if order.get("eta_from") and status not in ("delivered", "cancelled"):
        today = utcnow().date()
        eta["days_left"] = (parse_dt(order["eta_from"] + " 00:00:00").date() - today).days

    return {
        "status": status,
        "status_label": STATUS_LABELS.get(status, status),
        "progress": progress_percent(order, fraction),
        "steps": steps,
        "waypoints": waypoints,
        "position": position,
        "last_reported_location": (
            {"location": last_manual["location"], "at": iso(last_manual["created_at"]), "note": last_manual["note"]}
            if last_manual
            else None
        ),
        "eta": eta,
        "departed_at": iso(order.get("departed_at")),
        "delivered_at": iso(order.get("delivered_at")),
        "mode": order["mode"],
        "cancelled": status == "cancelled",
    }
