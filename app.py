"""
NibbleBuddy: a smart cat feeder dashboard.

Runs on built-in demo data by default. Set NB_MODE=live to read the real
feeder through Firebase and Google Calendar (see live_data.py).
"""
import os
import secrets
from datetime import datetime, timedelta

from flask import Flask, abort, jsonify, render_template, request, session

app = Flask(__name__)
# Set SECRET_KEY when hosting, so visitor sessions survive a restart
app.secret_key = os.environ.get("SECRET_KEY") or secrets.token_hex(32)

if os.environ.get("NB_MODE") == "live":
    from live_data import LiveSource
    source = LiveSource()
else:
    from demo_data import DemoSource
    source = DemoSource()

# The Pi's address, used for the camera and its photos in live mode
PI_URL = os.environ.get("PI_URL", "http://192.168.68.103:5001")

CAT_FACTS = [
    "A cat has 32 muscles in each outer ear, and can turn each ear on its own.",
    "Cats can't taste sweetness. They lack a working gene for it.",
    "The pattern on a cat's nose is unique, much like a human fingerprint.",
    "Most cats sleep for 12 to 16 hours a day.",
    "A cat's collarbone floats free of its shoulder, which helps it squeeze through small gaps.",
    "Cats walk by moving both left legs, then both right legs. Camels and giraffes do the same.",
    "A group of cats is called a clowder.",
    "Adult cats rarely meow at each other. They mostly save it for people.",
    "Whiskers grow about as wide as the cat, so they work as a gap gauge.",
    "Cats have a third eyelid that sweeps across the eye to keep it clean.",
]


@app.context_processor
def shared():
    return {"live": source.live, "pi_url": PI_URL}


def as_json(row):
    """Dates become ISO text with a time zone, so every browser reads them the same way."""
    return {k: v.isoformat(timespec="seconds") if isinstance(v, datetime) else v for k, v in row.items()}


def with_grams(visits):
    """
    Add the grams eaten to each visit: the drop in bowl weight while the cat was
    there, padded by 40 seconds because the scale only reports now and then.
    """
    if not visits:
        return []
    pad = timedelta(seconds=40)
    rows = source.feeder_rows(min(v["at"] for v in visits) - pad, session)
    result = []
    for v in visits:
        weights = [r["food_weight"] for r in rows
                   if r["food_weight"] is not None and v["at"] - pad <= r["at"] <= v["ended_at"] + pad]
        result.append({**v, "grams": round(max(weights) - min(weights), 1) if len(weights) > 1 else 0})
    return result


# ---------------- PAGES ----------------
@app.route("/")
def home():
    return render_template("index.html", facts=CAT_FACTS)


@app.route("/feeder")
def feeder_view():
    return render_template("feeder.html")


@app.route("/calendar")
def calendar_view():
    return render_template("calendar.html")


@app.route("/insights")
def insights_page():
    return render_template("insights.html")


# ---------------- FEEDER DATA ----------------
@app.route("/feeder/data")
def feeder_data():
    row = source.latest(session)
    return jsonify(as_json(row) if row else None)


@app.route("/feeder/history")
def feeder_history():
    """The last 24 hours, thinned to about 290 points."""
    rows = source.feeder_rows(datetime.now().astimezone() - timedelta(hours=24), session, step=300)
    every = max(1, len(rows) // 290)
    return jsonify([as_json(r) for r in rows[::-1][::every][::-1]])


@app.route("/feeder/dispense", methods=["POST"])
def feeder_dispense():
    if source.live:
        abort(404)
    problem = source.dispense(session)
    return jsonify({"ok": not problem, "message": problem or "5 g on its way."})


@app.route("/feeder/damp", methods=["POST"])
def feeder_damp():
    if source.live:
        abort(404)
    source.make_damp(session)
    return jsonify({"ok": True, "message": "Damp air on the way. Watch the safety lock."})


# ---------------- CAT DATA ----------------
@app.route("/insights/data")
def insights_data():
    return jsonify([as_json(v) for v in with_grams(source.cat_visits())])


# ---------------- CALENDAR ----------------
@app.route("/events")
def get_events():
    try:
        return jsonify(source.events(session))
    except Exception:
        app.logger.exception("Could not load events")
        return jsonify({"error": "The calendar isn't answering."}), 502


@app.route("/add", methods=["POST"])
def add_event():
    data = request.get_json(silent=True) or {}
    title = str(data.get("summary") or "").strip()
    try:
        start = datetime.fromisoformat(str(data.get("start")))
        end = datetime.fromisoformat(str(data.get("end")))
        in_order = start < end
    except (ValueError, TypeError):
        return jsonify({"error": "Enter a start and an end time."}), 400
    if not title:
        return jsonify({"error": "Give the appointment a name."}), 400
    if not in_order:
        return jsonify({"error": "The end has to be after the start."}), 400

    try:
        source.add_event(title, start.isoformat(), end.isoformat(), session)
    except Exception:
        app.logger.exception("Could not add the event")
        return jsonify({"error": "The calendar isn't answering. Try again."}), 502
    return jsonify({"ok": True})


@app.route("/events/<event_id>", methods=["DELETE"])
def remove_event(event_id):
    if source.live:
        abort(404)
    source.remove_event(event_id, session)
    return jsonify({"ok": True})


if __name__ == "__main__":
    app.run(port=int(os.environ.get("PORT", 5000)))
