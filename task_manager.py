#!/usr/bin/env python3
"""Simple CLI task manager with JSON persistence."""

import argparse
import json
from pathlib import Path
from datetime import datetime
from typing import Optional

TASKS_FILE = Path(__file__).parent / "tasks.json"
PRIORITIES = ["low", "medium", "high"]


def load_tasks() -> list[dict]:
    """Load tasks from JSON file."""
    if not TASKS_FILE.exists():
        return []
    with open(TASKS_FILE, "r") as f:
        return json.load(f)


def save_tasks(tasks: list[dict]) -> None:
    """Save tasks to JSON file."""
    with open(TASKS_FILE, "w") as f:
        json.dump(tasks, f, indent=2)


def get_next_id(tasks: list[dict]) -> int:
    """Get the next available task ID."""
    if not tasks:
        return 1
    return max(t["id"] for t in tasks) + 1


def parse_date(date_str: str) -> str:
    """Parse and validate a date string (YYYY-MM-DD)."""
    datetime.strptime(date_str, "%Y-%m-%d")
    return date_str


def add_task(description: str, priority: str = "medium", due: Optional[str] = None) -> None:
    """Add a new task."""
    tasks = load_tasks()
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
    print(f"Added task {task['id']}: {description}")


def list_tasks(show_all: bool = False) -> None:
    """List all tasks sorted by due date."""
    tasks = load_tasks()
    if not tasks:
        print("No tasks found.")
        return

    # Filter out done tasks if not showing all
    if not show_all:
        tasks = [t for t in tasks if not t["done"]]

    if not tasks:
        print("No pending tasks.")
        return

    # Sort by due date (None values go to the end)
    tasks.sort(key=lambda t: (t["due"] is None, t["due"] or ""))

    for task in tasks:
        status = "[x]" if task["done"] else "[ ]"
        priority = f"[{task.get('priority', 'medium').upper()[0]}]"
        due = f" (due: {task['due']})" if task.get("due") else ""
        print(f"{task['id']}. {status} {priority} {task['description']}{due}")


def mark_done(task_id: int) -> None:
    """Mark a task as done."""
    tasks = load_tasks()
    for task in tasks:
        if task["id"] == task_id:
            task["done"] = True
            save_tasks(tasks)
            print(f"Marked task {task_id} as done.")
            return
    print(f"Task {task_id} not found.")


def delete_task(task_id: int) -> None:
    """Delete a task."""
    tasks = load_tasks()
    for i, task in enumerate(tasks):
        if task["id"] == task_id:
            removed = tasks.pop(i)
            save_tasks(tasks)
            print(f"Deleted task {task_id}: {removed['description']}")
            return
    print(f"Task {task_id} not found.")


def edit_task(
    task_id: int,
    description: Optional[str] = None,
    priority: Optional[str] = None,
    due: Optional[str] = None,
) -> None:
    """Edit an existing task."""
    tasks = load_tasks()
    for task in tasks:
        if task["id"] == task_id:
            if description:
                task["description"] = description
            if priority:
                task["priority"] = priority
            if due:
                task["due"] = due if due != "none" else None
            save_tasks(tasks)
            print(f"Updated task {task_id}.")
            return
    print(f"Task {task_id} not found.")


def main():
    parser = argparse.ArgumentParser(description="Simple CLI task manager")
    subparsers = parser.add_subparsers(dest="command", required=True)

    # Add command
    add_parser = subparsers.add_parser("add", help="Add a new task")
    add_parser.add_argument("description", help="Task description")
    add_parser.add_argument(
        "-p", "--priority",
        choices=PRIORITIES,
        default="medium",
        help="Task priority (default: medium)",
    )
    add_parser.add_argument(
        "-d", "--due",
        type=parse_date,
        help="Due date (YYYY-MM-DD)",
    )

    # List command
    list_parser = subparsers.add_parser("list", help="List tasks")
    list_parser.add_argument(
        "-a", "--all",
        action="store_true",
        help="Show all tasks including done",
    )

    # Done command
    done_parser = subparsers.add_parser("done", help="Mark a task as done")
    done_parser.add_argument("id", type=int, help="Task ID to mark as done")

    # Delete command
    delete_parser = subparsers.add_parser("delete", help="Delete a task")
    delete_parser.add_argument("id", type=int, help="Task ID to delete")

    # Edit command
    edit_parser = subparsers.add_parser("edit", help="Edit a task")
    edit_parser.add_argument("id", type=int, help="Task ID to edit")
    edit_parser.add_argument("-t", "--text", help="New description")
    edit_parser.add_argument(
        "-p", "--priority",
        choices=PRIORITIES,
        help="New priority",
    )
    edit_parser.add_argument(
        "-d", "--due",
        help="New due date (YYYY-MM-DD, or 'none' to clear)",
    )

    args = parser.parse_args()

    if args.command == "add":
        add_task(args.description, args.priority, args.due)
    elif args.command == "list":
        list_tasks(show_all=args.all)
    elif args.command == "done":
        mark_done(args.id)
    elif args.command == "delete":
        delete_task(args.id)
    elif args.command == "edit":
        if args.due and args.due != "none":
            parse_date(args.due)
        edit_task(args.id, args.text, args.priority, args.due)


if __name__ == "__main__":
    main()
