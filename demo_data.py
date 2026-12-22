"""
Built-in data that stands in for the Raspberry Pi, Firebase and Google Calendar.

Everything is worked out from the clock, so nothing is stored and the feeder
always has a believable recent history. Each four-hour cycle starts with a
refill, then the three cats come and go in a different order.

What a visitor changes (extra food, damp air, new appointments) lives in their
own browser session, so visitors never see each other's changes.
"""
import math
import random
import time
import uuid
from datetime import datetime, timedelta
from functools import lru_cache

CYCLE = 4 * 3600      # seconds between automatic refills
PORTION = 40          # grams the feeder tops up to
SERVO_TIME = 8        # seconds the servo stays open
EXTRA_PORTION = 5     # grams per press of the button
BOWL_LIMIT = 60       # grams
HUMIDITY_LIMIT = 70   # percent; above this, dispensing is blocked
DAMP_TIME = 60        # seconds a simulated damp spell lasts

# Breed facts use the same fields as the API Ninjas cats endpoint (weights in lb)
CATS = {
    "Milo": {
        "breed": "Bombay",
        "images": ["Milo_20251108_160646.jpg", "Milo_20251108_161349.jpg", "Milo_20251119_200756.jpg"],
        "insights": {"origin": "United States", "min_life_expectancy": 12, "max_life_expectancy": 16,
                     "min_weight": 8, "max_weight": 11, "energy_level": 3, "playfulness": 4, "children_friendly": 4},
    },
    "Luna": {
        "breed": "Birman",
        "images": ["Luna_20251108_160722.jpg", "Luna_20251119_201017.jpg"],
        "insights": {"origin": "Burma", "min_life_expectancy": 12, "max_life_expectancy": 16,
                     "min_weight": 7, "max_weight": 12, "energy_level": 2, "playfulness": 3, "children_friendly": 5},
    },
    "Freja": {
        "breed": "Bengal",
        "images": ["Freja_20251108_161449.jpg"],
        "insights": {"origin": "United States", "min_life_expectancy": 12, "max_life_expectancy": 16,
                     "min_weight": 8, "max_weight": 15, "energy_level": 5, "playfulness": 5, "children_friendly": 3},
    },
}


def _local(epoch):
    return datetime.fromtimestamp(epoch).astimezone()


@lru_cache(maxsize=64)
def _visits(cycle):
    """The visits in one cycle. The same cycle number always gives the same visits."""
    rng = random.Random(cycle)
    start = cycle * CYCLE
    names = list(CATS)
    rng.shuffle(names)
    grams = [rng.uniform(10, 15) for _ in names]
    scale = rng.uniform(36, 38) / sum(grams)

    visits = []
    for name, eaten, minute in zip(names, grams, (14, 72, 131)):
        begin = start + (minute + rng.uniform(0, 28)) * 60
        visits.append({"cat": name, "start": begin, "end": begin + rng.randint(100, 210),
                       "grams": eaten * scale, "behaviour": "Eating"})
    begin = start + (190 + rng.uniform(0, 35)) * 60
    visits.append({"cat": rng.choice(names), "start": begin, "end": begin + rng.randint(15, 60),
                   "grams": 0, "behaviour": rng.choice(["Sitting", "Passing By", "Standing"])})
    for visit in visits:
        visit["image"] = rng.choice(CATS[visit["cat"]]["images"])
    return visits


class DemoSource:
    live = False

    # ---------- sensors ----------
    def _weight(self, t, state):
        cycle = int(t // CYCLE)
        start = cycle * CYCLE
        left_over = max(0, PORTION - sum(v["grams"] for v in _visits(cycle - 1)))
        filled = min(1, (t - start) / SERVO_TIME)
        weight = left_over + (PORTION - left_over) * filled
        for visit in _visits(cycle):
            done = (t - visit["start"]) / (visit["end"] - visit["start"])
            weight -= visit["grams"] * min(1, max(0, done))
        weight += sum(g for at, g in state.get("extra", []) if start <= at <= t)
        return round(max(0, weight), 1)

    def _humidity(self, t, state):
        base = 53 + 5 * math.sin(t / 86400 * 2 * math.pi) + 1.6 * math.sin(t / 1900) + 0.5 * math.sin(t / 37)
        age = t - state.get("damp", -1e9)
        if 0 <= age < DAMP_TIME:
            base += (84 - base) * min(1, age / 4, (DAMP_TIME - age) / 8)
        return round(base, 1)

    def _row(self, t, state):
        weight = self._weight(t, state)
        humidity = self._humidity(t, state)
        dispensing = t % CYCLE < SERVO_TIME or any(0 <= t - at < 4 for at, _ in state.get("extra", []))
        return {
            "at": _local(t),
            "temperature": round(21.4 + 1.3 * math.sin(t / 86400 * 2 * math.pi - 1) + 0.2 * math.sin(t / 700), 1),
            "humidity": humidity,
            "food_weight": weight,
            "bowl_state": "Empty" if weight < 5 else "Full" if weight > 30 else "Partial",
            "servo_state": "Open" if dispensing else "Closed",
            "food_spoiled": humidity > HUMIDITY_LIMIT,
        }

    def latest(self, state):
        return self._row(time.time(), state)

    def feeder_rows(self, since, state, step=20):
        now = time.time()
        start = since.timestamp()
        return [self._row(start + i * step, state) for i in range(int((now - start) // step) + 1)]

    # ---------- detections ----------
    def cat_visits(self, hours=48):
        now = time.time()
        this_cycle = int(now // CYCLE)
        found = []
        for cycle in range(this_cycle - math.ceil(hours * 3600 / CYCLE), this_cycle + 1):
            for v in _visits(cycle):
                if now - hours * 3600 <= v["start"] and v["end"] <= now:
                    cat = CATS[v["cat"]]
                    found.append({
                        "cat_name": v["cat"], "breed": cat["breed"], "image_path": v["image"],
                        "at": _local(v["start"]), "ended_at": _local(v["end"]),
                        "behaviour": v["behaviour"], "insights": cat["insights"],
                    })
        return sorted(found, key=lambda v: v["at"], reverse=True)

    # ---------- controls (demo only) ----------
    def dispense(self, state):
        now = self.latest(state)
        if now["food_spoiled"]:
            return "The air is too damp, so the feeder is keeping the food sealed."
        if now["food_weight"] + EXTRA_PORTION > BOWL_LIMIT:
            return "The bowl is full. Let someone eat first."
        t = time.time()
        recent = [e for e in state.get("extra", []) if e[0] >= t // CYCLE * CYCLE]
        state["extra"] = recent + [[t, EXTRA_PORTION]]
        return None

    def make_damp(self, state):
        state["damp"] = time.time()

    # ---------- calendar ----------
    def events(self, state):
        today = datetime.now().replace(hour=0, minute=0, second=0, microsecond=0)
        plan = [
            (-9, 10, 30, "Freja: nail trim"), (-4, 16, 0, "Clean the feeder"),
            (1, 9, 30, "Milo: yearly check-up"), (3, 18, 0, "Food delivery"),
            (6, 11, 0, "Luna: grooming"), (10, 16, 0, "Clean the feeder"),
            (13, 15, 15, "Freja: booster vaccine"), (20, 9, 0, "Flea treatment, all cats"),
            (24, 16, 0, "Clean the feeder"), (34, 10, 0, "Luna: dental check"),
        ]
        built_in = []
        for days, hour, minute, title in plan:
            start = today + timedelta(days=days, hours=hour, minutes=minute)
            built_in.append({"id": f"demo-{days}", "title": title, "start": start.isoformat(),
                             "end": (start + timedelta(minutes=45)).isoformat()})
        return built_in + [{**e, "removable": True} for e in state.get("events", [])]

    def add_event(self, title, start, end, state):
        mine = state.get("events", [])
        # The session is a cookie of about 4 KB, so keep the newest few
        state["events"] = (mine + [{"id": uuid.uuid4().hex[:8], "title": title[:60], "start": start, "end": end}])[-12:]

    def remove_event(self, event_id, state):
        state["events"] = [e for e in state.get("events", []) if e["id"] != event_id]
