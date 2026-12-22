"""
Writes a browser-only copy of the dashboard to site/, for GitHub Pages.

The pages come from the same templates as the Flask app. static/demo.js answers
the data requests in the browser, so no server is needed.
"""
import os
import shutil

os.environ.pop("NB_MODE", None)  # always build from demo mode

from flask import render_template

from app import CAT_FACTS, app

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(BASE_DIR, "site")
PAGES = {
    "home": ("index.html", "index.html"),
    "feeder_view": ("feeder.html", "feeder.html"),
    "calendar_view": ("calendar.html", "calendar.html"),
    "insights_page": ("insights.html", "insights.html"),
}


def relative_url(endpoint, filename=None, **_):
    """Relative links work at any address, whatever the repository is called."""
    if endpoint == "static":
        return f"static/{filename}"
    return "./" if endpoint == "home" else PAGES[endpoint][1]


shutil.rmtree(OUT, ignore_errors=True)
shutil.copytree(os.path.join(BASE_DIR, "static"), os.path.join(OUT, "static"), ignore=shutil.ignore_patterns("tw.css"))
for endpoint, (template, target) in PAGES.items():
    path = next(r.rule for r in app.url_map.iter_rules() if r.endpoint == endpoint)
    with app.test_request_context(path):
        page = render_template(template, facts=CAT_FACTS, static_site=True, url_for=relative_url)
    with open(os.path.join(OUT, target), "w", encoding="utf-8") as f:
        f.write(page)
print("Wrote", OUT)
