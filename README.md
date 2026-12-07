# Exam Hall & Timetable Conflict Checker

A web app that warns when two exams collide: a student booked into two exams at once, or one hall given to two exams. Built for a Data Structures & Algorithms course project.

## What it shows

| Page | Data structure or algorithm |
|---|---|
| Exams | Array |
| Room changes | Singly and circular linked lists |
| Student schedule | Doubly linked list |
| Search & sort | Linear and binary search, bubble and insertion sort |
| BST | Binary search tree |
| Conflict graph | Graph with breadth-first and depth-first search |
| Complexity | Big-O table with live operation counts |

All of them are written by hand, with no built-in sort and no data-structure library.

## Accounts

- **Students** view the timetable and their own schedule, and message a teacher about a clash.
- **Teachers** change exam records, log room changes and reply to messages.
- **Admins** confirm records or mark them wrong, and see an activity log.

## Run on your computer

Needs Python 3.9 or newer. Nothing else to install.

```bash
cp server/seed_users.example.json server/seed_users.json   # then set your own passwords
python server/server.py
```

Open http://127.0.0.1:8000. Opening `index.html` directly gives a demo without sign-in.

## Tests

```bash
node --test tests/structures.test.js
python -m unittest discover -s server
python -m unittest discover -s python
```

## Layout

```
src/       web page (JavaScript data structures and screens)
python/    the same data structures in Python, with a text menu
server/    web server, permissions and database
api/       entry point for Vercel
```

## Hosting on Vercel

Add a Postgres database to the project so that `DATABASE_URL` is set, create the tables once with `python server/setup_database.py`, then deploy.
