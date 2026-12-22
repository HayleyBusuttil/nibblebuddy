"""
The real thing: reads what the Raspberry Pi writes to Firebase (sensor values are
Fernet-encrypted) and uses Google Calendar for appointments.

Used only when NB_MODE=live. Needs requirements-live.txt, NB_ENC_KEY, a Firebase
service key and a Google Calendar token.
"""
import os
import pickle
from datetime import datetime, timedelta, timezone

import firebase_admin
from cryptography.fernet import Fernet, InvalidToken
from firebase_admin import credentials, db
from googleapiclient.discovery import build

BASE_DIR = os.path.dirname(os.path.abspath(__file__))


def _number(value):
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


class LiveSource:
    live = True

    def __init__(self):
        key = os.environ.get("NB_ENC_KEY")
        if not key:
            raise RuntimeError("NB_ENC_KEY is not set, so the sensor data can't be decrypted.")
        self.fernet = Fernet(key.encode())

        key_path = os.environ.get("FIREBASE_KEY_PATH", os.path.join(BASE_DIR, "firebase_key.json"))
        firebase_admin.initialize_app(credentials.Certificate(key_path), {"databaseURL": os.environ["FIREBASE_DB_URL"]})

        token_path = os.environ.get("CALENDAR_TOKEN_PATH", os.path.join(BASE_DIR, "token_calendar_v3.pickle"))
        with open(token_path, "rb") as f:
            self.calendar = build("calendar", "v3", credentials=pickle.load(f))

    def _dec(self, value):
        """Decrypt a value if it is encrypted, otherwise return it as it is."""
        if not isinstance(value, str):
            return value
        try:
            return self.fernet.decrypt(value.encode()).decode()
        except InvalidToken:
            return value

    def _time(self, value):
        value = self._dec(value)
        if not isinstance(value, str):
            return None
        try:
            return datetime.fromisoformat(value.strip()).astimezone()
        except ValueError:
            return None

    # ---------- sensors ----------
    def _all_rows(self):
        data = db.reference("feeder_data").get() or {}
        rows = []
        for r in data.values() if isinstance(data, dict) else []:
            at = self._time(r.get("timestamp")) if isinstance(r, dict) else None
            if not at:
                continue
            rows.append({
                "at": at,
                "temperature": _number(self._dec(r.get("temperature"))),
                "humidity": _number(self._dec(r.get("humidity"))),
                "food_weight": _number(self._dec(r.get("food_weight"))),
                "bowl_state": self._dec(r.get("bowl_state")) or "Unknown",
                "servo_state": self._dec(r.get("servo_state")) or "Unknown",
                "food_spoiled": bool(r.get("food_spoiled", False)),
            })
        return sorted(rows, key=lambda r: r["at"])

    def latest(self, state):
        rows = self._all_rows()
        return rows[-1] if rows else None

    def feeder_rows(self, since, state, step=20):
        return [r for r in self._all_rows() if r["at"] >= since]

    # ---------- detections ----------
    def cat_visits(self):
        data = db.reference("cat_data").get() or {}
        visits = []
        for v in data.values() if isinstance(data, dict) else []:
            if not isinstance(v, dict):
                continue
            insights = v.get("insights") if isinstance(v.get("insights"), dict) else {}
            behaviour = v.get("behaviour") if isinstance(v.get("behaviour"), dict) else {"type": v.get("behaviour")}
            at = self._time(v.get("timestamp") or insights.get("timestamp"))
            if not at:
                continue
            visits.append({
                "cat_name": v.get("cat_name") or v.get("breed") or "Unknown",
                "breed": v.get("breed") or "Unknown breed", "image_path": v.get("image_path"),
                "at": at, "ended_at": self._time(behaviour.get("ended_at")) or at + timedelta(seconds=5),
                "behaviour": behaviour.get("type") or "Unknown", "insights": insights,
            })
        return sorted(visits, key=lambda v: v["at"], reverse=True)

    # ---------- calendar ----------
    def events(self, state):
        now = datetime.now(timezone.utc)
        result = self.calendar.events().list(
            calendarId="primary", timeMin=(now - timedelta(days=30)).isoformat(),
            timeMax=(now + timedelta(days=180)).isoformat(), singleEvents=True, orderBy="startTime",
        ).execute(num_retries=2)
        return [{
            "id": e.get("id"), "title": e.get("summary", "(No title)"),
            "start": e["start"].get("dateTime", e["start"].get("date")),
            "end": e["end"].get("dateTime", e["end"].get("date")),
        } for e in result.get("items", [])]

    def add_event(self, title, start, end, state):
        zone = "Europe/Malta"
        self.calendar.events().insert(calendarId="primary", body={
            "summary": title, "start": {"dateTime": start, "timeZone": zone}, "end": {"dateTime": end, "timeZone": zone},
        }).execute(num_retries=1)
