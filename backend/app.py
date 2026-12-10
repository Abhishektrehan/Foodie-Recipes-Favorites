from __future__ import annotations

import json
import os
import re
import sqlite3
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

from flask import Flask, jsonify, request, send_from_directory
from flask_cors import CORS

BACKEND_DIR = Path(__file__).resolve().parent
PROJECT_DIR = BACKEND_DIR.parent
DATABASE = BACKEND_DIR / "foodie.sqlite3"
SEED_FILE = BACKEND_DIR / "recipes.json"

app = Flask(__name__)
CORS(app)

def connect() -> sqlite3.Connection:
    connection = sqlite3.connect(DATABASE)
    connection.row_factory = sqlite3.Row
    return connection


def initialize_database() -> None:
    with connect() as connection:
        connection.execute("CREATE TABLE IF NOT EXISTS recipes (id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL)")
        connection.execute("CREATE TABLE IF NOT EXISTS favorites (recipe_id INTEGER PRIMARY KEY REFERENCES recipes(id) ON DELETE CASCADE)")
        count = connection.execute("SELECT COUNT(*) FROM recipes").fetchone()[0]
        if count == 0 and SEED_FILE.exists():
            seed: Any = json.loads(SEED_FILE.read_text(encoding="utf-8"))
            if isinstance(seed, list):
                for item in seed:
                    if not isinstance(item, dict):
                        continue
                    item = dict(item)
                    item.pop("id", None)
                    connection.execute("INSERT INTO recipes(data) VALUES (?)", (json.dumps(item, ensure_ascii=False),))


def recipe_from_row(row: sqlite3.Row) -> dict[str, Any]:
    recipe = json.loads(row["data"])
    recipe["id"] = row["id"]
    return recipe


@app.get("/")
def home():
    return send_from_directory(PROJECT_DIR, "index.html")


@app.get("/css/<path:filename>")
def css_asset(filename: str):
    return send_from_directory(PROJECT_DIR / "css", filename)


@app.get("/js/<path:filename>")
def js_asset(filename: str):
    return send_from_directory(PROJECT_DIR / "js", filename)


@app.get("/images/<path:filename>")
def image_asset(filename: str):
    return send_from_directory(PROJECT_DIR / "images", filename)


@app.get("/manifest.json")
def manifest_asset():
    return send_from_directory(PROJECT_DIR, "manifest.json")


@app.get("/service-worker.js")
def service_worker_asset():
    response = send_from_directory(PROJECT_DIR, "service-worker.js")
    response.headers["Service-Worker-Allowed"] = "/"
    response.headers["Cache-Control"] = "no-cache"
    return response


@app.post("/contact")
def send_contact_message():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "Expected a JSON message"}), 400

    name = str(payload.get("name", "")).strip()
    sender_email = str(payload.get("email", "")).strip()
    message = str(payload.get("message", "")).strip()
    if not name or len(name) > 80:
        return jsonify({"error": "Enter a name of at most 80 characters"}), 400
    if len(sender_email) > 120 or not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", sender_email):
        return jsonify({"error": "Enter a valid email address"}), 400
    if len(message) < 10 or len(message) > 1000:
        return jsonify({"error": "Message must be between 10 and 1000 characters"}), 400

    api_key = os.environ.get("RESEND_API_KEY", "").strip()
    from_email = os.environ.get("CONTACT_FROM_EMAIL", "").strip()
    to_email = os.environ.get("CONTACT_TO_EMAIL", "").strip()
    if not api_key or not from_email or not to_email:
        return jsonify({"error": "Contact email is not configured on the server"}), 503

    email_payload = {
        "from": from_email,
        "to": [to_email],
        "reply_to": sender_email,
        "subject": f"Foodie contact message from {name}",
        "text": f"Name: {name}\nEmail: {sender_email}\n\n{message}",
    }
    api_request = urllib.request.Request(
        "https://api.resend.com/emails",
        data=json.dumps(email_payload).encode("utf-8"),
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(api_request, timeout=20) as response:
            if not 200 <= response.status < 300:
                return jsonify({"error": "Could not send your message right now"}), 502
    except (urllib.error.URLError, TimeoutError):
        return jsonify({"error": "Email service is temporarily unavailable. Please try again."}), 502
    return jsonify({"message": "Your message has been sent"}), 200


@app.get("/api/recipes")
def list_recipes():
    query = request.args.get("q", "").strip().casefold()
    category = request.args.get("category", "").strip().casefold()
    with connect() as connection:
        rows = connection.execute("SELECT id, data FROM recipes ORDER BY id").fetchall()
    output = []
    for row in rows:
        recipe = recipe_from_row(row)
        if query and query not in recipe.get("name", "").casefold() and query not in " ".join(recipe.get("ingredients", [])).casefold():
            continue
        if category and category != "all" and recipe.get("category", "").casefold() != category:
            continue
        output.append(recipe)
    return jsonify(output)


@app.get("/api/recipes/<int:recipe_id>")
def get_recipe(recipe_id: int):
    with connect() as connection:
        row = connection.execute("SELECT id, data FROM recipes WHERE id = ?", (recipe_id,)).fetchone()
    if row is None:
        return jsonify({"error": "Recipe not found"}), 404
    return jsonify(recipe_from_row(row))


@app.post("/api/recipes")
def add_recipe():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "Expected a JSON recipe object"}), 400
    name = str(payload.get("name", "")).strip()
    category = str(payload.get("category", "")).strip()
    ingredients = payload.get("ingredients")
    instructions = payload.get("instructions")
    if not name or len(name) > 100:
        return jsonify({"error": "Name is required and must be at most 100 characters"}), 400
    if not category or len(category) > 60:
        return jsonify({"error": "Category is required and must be at most 60 characters"}), 400
    if not isinstance(ingredients, list) or not ingredients or len(ingredients) > 100 or not all(isinstance(item, str) and item.strip() for item in ingredients):
        return jsonify({"error": "Ingredients must be a non-empty list of text"}), 400
    if not isinstance(instructions, list) or not instructions or len(instructions) > 100 or not all(isinstance(item, str) and item.strip() for item in instructions):
        return jsonify({"error": "Instructions must be a non-empty list of text"}), 400
    recipe = dict(payload)
    recipe.update({"name": name, "category": category, "ingredients": [item.strip() for item in ingredients], "instructions": [item.strip() for item in instructions]})
    recipe.pop("id", None)
    with connect() as connection:
        cursor = connection.execute("INSERT INTO recipes(data) VALUES (?)", (json.dumps(recipe, ensure_ascii=False),))
        recipe_id = cursor.lastrowid
    recipe["id"] = recipe_id
    return jsonify(recipe), 201


@app.get("/api/favorites")
def list_favorites():
    with connect() as connection:
        rows = connection.execute("SELECT recipe_id FROM favorites ORDER BY recipe_id").fetchall()
    return jsonify([row["recipe_id"] for row in rows])


@app.post("/api/favorites/<int:recipe_id>")
def toggle_favorite(recipe_id: int):
    with connect() as connection:
        exists = connection.execute("SELECT 1 FROM recipes WHERE id = ?", (recipe_id,)).fetchone()
        if exists is None:
            return jsonify({"error": "Recipe not found"}), 404
        favorite = connection.execute("SELECT 1 FROM favorites WHERE recipe_id = ?", (recipe_id,)).fetchone()
        if favorite:
            connection.execute("DELETE FROM favorites WHERE recipe_id = ?", (recipe_id,))
        else:
            connection.execute("INSERT INTO favorites(recipe_id) VALUES (?)", (recipe_id,))
        rows = connection.execute("SELECT recipe_id FROM favorites ORDER BY recipe_id").fetchall()
    return jsonify([row["recipe_id"] for row in rows])


initialize_database()

if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=False)
