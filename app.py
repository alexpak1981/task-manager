#!/usr/bin/env python3
"""Web interface for the task manager."""

from flask import Flask, render_template, request, redirect, url_for
import json
from pathlib import Path
from datetime import datetime
from typing import List, Dict

app = Flask(__name__)
TASKS_FILE = Path(__file__).parent / "tasks.json"


@app.context_processor
def inject_now():
    return {"now": datetime.now}


def load_tasks() -> List[Dict]:
    if not TASKS_FILE.exists():
        return []
    with open(TASKS_FILE, "r") as f:
        return json.load(f)


def save_tasks(tasks: List[Dict]) -> None:
    with open(TASKS_FILE, "w") as f:
        json.dump(tasks, f, indent=2)


def get_next_id(tasks: List[Dict]) -> int:
    if not tasks:
        return 1
    return max(t["id"] for t in tasks) + 1


@app.route("/")
def index():
    tasks = load_tasks()
    show_all = request.args.get("all", "false") == "true"

    if not show_all:
        display_tasks = [t for t in tasks if not t["done"]]
    else:
        display_tasks = tasks

    # Sort by due date (None values go to the end)
    display_tasks.sort(key=lambda t: (t.get("due") is None, t.get("due") or ""))

    return render_template("index.html", tasks=display_tasks, show_all=show_all)


@app.route("/add", methods=["POST"])
def add_task():
    tasks = load_tasks()
    description = request.form.get("description", "").strip()
    priority = request.form.get("priority", "medium")
    due = request.form.get("due") or None

    if description:
        task = {
            "id": get_next_id(tasks),
            "description": description,
            "done": False,
            "priority": priority,
            "due": due,
            "created": datetime.now().isoformat(),
        }
        tasks.append(task)
        save_tasks(tasks)

    return redirect(url_for("index"))


@app.route("/done/<int:task_id>", methods=["POST"])
def mark_done(task_id):
    tasks = load_tasks()
    for task in tasks:
        if task["id"] == task_id:
            task["done"] = not task["done"]  # Toggle done status
            break
    save_tasks(tasks)
    return redirect(request.referrer or url_for("index"))


@app.route("/delete/<int:task_id>", methods=["POST"])
def delete_task(task_id):
    tasks = load_tasks()
    tasks = [t for t in tasks if t["id"] != task_id]
    save_tasks(tasks)
    return redirect(request.referrer or url_for("index"))


@app.route("/edit/<int:task_id>", methods=["GET", "POST"])
def edit_task(task_id):
    tasks = load_tasks()
    task = next((t for t in tasks if t["id"] == task_id), None)

    if not task:
        return redirect(url_for("index"))

    if request.method == "POST":
        task["description"] = request.form.get("description", task["description"])
        task["priority"] = request.form.get("priority", task["priority"])
        task["due"] = request.form.get("due") or None
        save_tasks(tasks)
        return redirect(url_for("index"))

    return render_template("edit.html", task=task)


if __name__ == "__main__":
    app.run(debug=True, port=5000)
