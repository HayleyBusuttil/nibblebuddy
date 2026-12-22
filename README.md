# NibbleBuddy

A smart cat feeder. A Raspberry Pi weighs the bowl, checks the humidity, opens the hatch and recognises each cat. This Flask app is its dashboard.

## Run the demo

```
py -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python app.py
```

Open http://localhost:5000. No Pi, database or keys needed: `demo_data.py` simulates the sensors, the visits and the calendar.

## Files

- `app.py`: pages and JSON routes
- `demo_data.py`: simulated feeder, used by default
- `live_data.py`: the real Firebase and Google Calendar connection
- `static/common.js`, `feeder.js`, `insights.js`, `calendar.js`: page scripts
- `static/tw.css`: styles. Run `npm install` and `npm run build:css` after changing it

## Run it with a real feeder

Install `requirements-live.txt`, then set `NB_MODE=live`, `NB_ENC_KEY`, `FIREBASE_DB_URL`, `FIREBASE_KEY_PATH`, `CALENDAR_TOKEN_PATH` and `PI_URL`.

## Publishing

`python build_static.py` writes a browser-only version to `site/`, where `static/demo.js` replaces the Flask routes. Pushing to `main` publishes it to GitHub Pages (`.github/workflows/pages.yml`). In the repository settings, set Pages > Source to "GitHub Actions" once.

To host the Flask app itself, set `SECRET_KEY` to a long random value. Never upload `firebase_key.json` or the calendar token.
