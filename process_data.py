"""Build the static agenda from CCFDDL YAML and sourced, edition-specific additions."""
import argparse
import calendar
import json
import re
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import yaml

ROOT = Path(__file__).resolve().parent
FIELDS = {
    "abstract_deadline": "abstract", "deadline": "paper",
    "rebuttal_deadline": "rebuttal", "decision_deadline": "decision",
    "camera_ready_deadline": "camera", "registration_deadline": "registration",
    "revision_deadline": "revision", "rebuttal_start": "responseOpen",
}
MONTHS = {name.lower(): i for names in (calendar.month_name, calendar.month_abbr)
          for i, name in enumerate(names) if name}
MONTHS["sept"] = 9
MONTH = r"[A-Za-z]+\.?"
RANGE = re.compile(
    rf"(?:(?P<m1>{MONTH})\s+)?(?P<d1>\d{{1,2}})(?:,?\s+(?P<y1>\d{{4}}))?"
    rf"(?:\s*-\s*(?:(?P<m2>{MONTH})\s+)?(?P<d2>\d{{1,2}})(?:,?\s+(?P<y2>\d{{4}}))?)?"
)


def meeting_periods(raw):
    """Keep disjoint sessions separate. Month-only and unrecognized dates stay unplaced."""
    cleaned = re.sub(r"\([^)]*\)", "", str(raw)).strip().replace("–", "-").replace("—", "-")
    cleaned = re.sub(r"\s+,", ",", cleaned)
    years = re.findall(r"\b\d{4}\b", cleaned)
    if not years:
        return []
    if len(years) == 1:
        cleaned = re.sub(r",?\s+\d{4}$", "", cleaned)
    pieces = re.split(r"\s+and\s+|\s*;\s*|,\s*(?=[A-Za-z])", cleaned)
    periods = []
    previous_month = None
    try:
        for piece in pieces:
            match = RANGE.fullmatch(piece.strip())
            if not match:
                return []
            m1, d1, y1, m2, d2, y2 = match.groups()
            month = MONTHS[m1.rstrip(".").lower()] if m1 else previous_month
            if not month:
                return []
            end_month = MONTHS[m2.rstrip(".").lower()] if m2 else month
            end_year = int(y2 or y1 or years[-1])
            start_year = int(y1) if y1 else end_year - int(end_month < month)
            if y1 and not y2 and end_month < month:
                end_year = start_year + 1
            start = date(start_year, month, int(d1))
            end = date(end_year, end_month, int(d2 or d1))
            if end < start:
                return []
            periods.append([start.isoformat(), end.isoformat()])
            previous_month = end_month
    except (ValueError, KeyError):
        return []
    return sorted(periods)


def deadline_zone(name):
    if name == "PT":
        return ZoneInfo("America/Los_Angeles")
    if name == "AoE":
        return timezone(timedelta(hours=-12))
    if name == "UTC":
        return timezone.utc
    match = re.fullmatch(r"UTC([+-])(\d{1,2})(?::(\d{2}))?", name)
    if not match:
        return ZoneInfo(name)
    sign, hours, minutes = match.groups()
    offset = timedelta(hours=int(hours), minutes=int(minutes or 0))
    return timezone(offset if sign == "+" else -offset)


def event(kind, value, zone, round_index):
    result = {"kind": kind, "round": round_index}
    raw = str(value).strip()
    if raw.upper() in {"TBD", "TBA", "NONE", ""}:
        return result
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", raw):
        result["date"] = date.fromisoformat(raw).isoformat()
    else:
        local = datetime.fromisoformat(raw)
        if local.tzinfo is None:
            local = local.replace(tzinfo=deadline_zone(zone))
        result["local"] = raw.replace("T", " ")
        result["at"] = local.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
    return result


def build(data_dir, extra):
    conferences = []
    ids = set()
    for path in sorted(data_dir.glob("*/*.yml")):
        entries = yaml.safe_load(path.read_text(encoding="utf-8"))
        for series in entries if isinstance(entries, list) else [entries]:
            for conf in series.get("confs", []):
                cid = conf["id"]
                if cid in ids:
                    raise ValueError(f"Duplicate edition {cid}")
                ids.add(cid)
                rounds = conf.get("timeline", [])
                notes = [str(row.get("comment") or "") for row in rounds]
                events = [event(kind, row[key], conf["timezone"], i)
                          for i, row in enumerate(rounds) for key, kind in FIELDS.items() if key in row]
                for addition in extra.get(cid, []):
                    # Match a named upstream track, or the sole round. Never attach to a guessed round.
                    track = addition.get("track")
                    matches = [i for i, note in enumerate(notes) if note == track] if track else list(range(len(notes)))
                    if len(matches) != 1:
                        raise ValueError(f"Ambiguous supplement track for {cid}: {track}")
                    for key, value in addition["dates"].items():
                        item = event(key, value, conf["timezone"], matches[0])
                        item["source"] = addition["source"]
                        existing = next((e for e in events if (e["kind"], e["round"]) ==
                                         (key, matches[0])), None)
                        if existing is None:
                            events.append(item)
                        elif existing.get("at") or existing.get("date"):
                            if (existing.get("at"), existing.get("date")) != (item.get("at"), item.get("date")):
                                raise ValueError(f"Conflicting {key} in {cid}; verify official dates")
                            existing["source"] = item["source"]
                        else:
                            existing.update(item)
                periods = meeting_periods(conf.get("date"))
                conferences.append({
                    "id": cid, "title": series["title"], "description": series.get("description", ""),
                    "sub": series["sub"], "ccfRank": (series.get("rank") or {}).get("ccf", "N"),
                    "year": conf["year"], "link": conf.get("link"), "place": conf.get("place"),
                    "dateString": conf.get("date"), "periods": periods,
                    "startDate": periods[0][0] if periods else None,
                    "endDate": max(p[1] for p in periods) if periods else None,
                    "timezone": conf["timezone"], "rounds": notes, "events": events,
                    "source": "https://github.com/ccfddl/ccf-deadlines/blob/main/conference/" + path.relative_to(data_dir).as_posix(),
                })
    if not ids or extra.keys() - ids:
        raise ValueError(f"Missing upstream conference data or supplement IDs: {extra.keys() - ids}")
    return conferences


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=ROOT / "ccf-deadlines-data/conference")
    args = parser.parse_args()
    extra = yaml.safe_load((ROOT / "extra_dates.yml").read_text(encoding="utf-8"))
    conferences = build(args.data_dir, extra)
    output = ROOT / "conferences.json"
    # Keep one edition per line so changes to the upstream data remain reviewable.
    output.write_text("[\n" + ",\n".join(json.dumps(c, ensure_ascii=False) for c in conferences) + "\n]\n", encoding="utf-8", newline="\n")
    print(f"{len(conferences)} editions, {sum(len(c['events']) for c in conferences)} milestones.")
