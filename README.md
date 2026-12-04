# Aletheia

*Aletheia* (ἀλήθεια) is the ancient Greek concept of truth, often translated as “unconcealedness” — the act of bringing something into the open. Aletheia is a personal library and reading tracker built to bring structure to intellectual exploration: a place to catalogue books, record reading activity, and organise the ideas and texts that shape how we understand the world.

This branch contains the decoupled **React frontend + Django REST API** implementation. The frontend and backend are developed and built separately, communicating through authenticated REST endpoints.

---

## Architecture

```text
┌──────────────────────────────────────┐
│          React + Vite frontend       │
│  React Router · Axios · HTML/CSS     │
└───────────────────┬──────────────────┘
                    │ HTTP / JSON
                    ▼
┌──────────────────────────────────────┐
│       Django + Django REST Framework │
│  JWT authentication · API · business │
│  logic · validation · permissions    │
└───────────┬─────────────────┬────────┘
            │                 │
            ▼                 ▼
┌──────────────────┐  ┌──────────────────┐
│  PostgreSQL /     │  │ Open Library API │
│  SQLite           │  │ Cloudinary       │
└──────────────────┘  └──────────────────┘
```

### Backend
- **Python and Django 6** provide the application and data-model layer.
- **Django REST Framework (DRF)** exposes the application as a REST API, keeping presentation separate from business logic.
- **SimpleJWT** provides access- and refresh-token authentication for the React client.
- **PostgreSQL** is used for the relational database in deployed environments. The Django configuration can fall back to SQLite when `DATABASE_URL` is not set, including in the CI test environment.
- **Cloudinary** is integrated for media storage, including book covers and user-uploaded files.
- **Open Library** supplies catalogue metadata through a backend integration, keeping external API requests out of the browser.

### Frontend
- **React** provides the component-based user interface.
- **Vite** handles local development and production builds.
- **React Router** manages client-side navigation.
- **Axios** handles communication with the backend API.
- Custom CSS provides the application’s layout, styling, and light/dark themes.

### Development and quality checks
- **uv** manages the Python virtual environment and installs backend dependencies from the requirements files.
- **pytest**, **pytest-django**, and **pytest-cov** are used for automated backend tests and coverage reporting.
- **GitHub Actions** runs Django checks, the backend test suite, and the frontend production build on pushes and pull requests.

---

## Features

### Book discovery and catalogue
- Search the Open Library catalogue for book metadata, including titles, authors, publishers, ISBNs, and cover information.
- Add books manually when catalogue information is unavailable or needs to be entered directly.
- Maintain a shared book catalogue while keeping each reader’s activity and personal details in a separate user-book record.

### Personal reading records
- Track books as **Want to Read**, **Reading**, **Finished**, or **Did Not Finish**.
- Record ratings, notes, and reading start and finish dates.
- Override catalogue details for an individual record with a custom title, author, or cover, without changing the shared book entry.
- Attach EPUB and PDF files to personal book records.

### Organisation and discovery within your library
- Create personal tags; tags are scoped to the owning user.
- Filter the library using reading statuses and tags, and combine filters with text search.
- Sort books using supported book and reading-record properties.
- Switch between a cover-grid layout and a list layout.
- Preserve dashboard view and sorting preferences in browser `localStorage`.
- Select and delete multiple records through the bulk-delete workflow.

### Authentication and user separation
- Register and sign in using JWT-based authentication.
- Keep personal reading records and tags scoped to the authenticated user.
- Apply API validation and permission checks to user-specific operations.

---

## Technology stack

| Area | Technologies |
|---|---|
| Backend | Python, Django 6, Django REST Framework |
| Authentication | SimpleJWT |
| Frontend | React, Vite, React Router, Axios, JavaScript, CSS |
| Database | PostgreSQL, SQLite (local/CI fallback) |
| External services | Open Library, Cloudinary |
| Testing | pytest, pytest-django, pytest-cov |
| Tooling and CI | uv, npm, GitHub Actions |

---

## Getting started

### Prerequisites

- Python 3.12 or later (the CI workflow currently runs the backend on Python 3.12)
- [uv](https://docs.astral.sh/uv/)
- Node.js 22 and npm (the CI workflow currently uses Node.js 22)
- Cloudinary credentials for workflows that use Cloudinary-backed media storage
- PostgreSQL for a PostgreSQL-backed local environment; otherwise, the configured SQLite fallback can be used

### 1. Clone the React implementation

```bash
git clone -b react-frontend <repository-url>
cd aletheia
```

Replace `<repository-url>` with the URL of this repository.

### 2. Configure the backend

From the repository root, create a virtual environment and install the runtime dependencies:

```bash
uv venv --python 3.12
uv pip install --python .venv/bin/python -r requirements.txt
```

Configure the environment variables used by Django. At minimum, set a development secret key and enable debug mode for local development:

```bash
export SECRET_KEY='replace-with-a-local-development-secret'
export DEBUG=True
export ALLOWED_HOSTS='localhost,127.0.0.1'
```

To use PostgreSQL, set `DATABASE_URL` to the connection URL for your database. When `DATABASE_URL` is not supplied, the project configuration uses its SQLite fallback. Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` when using Cloudinary-backed media features.

Apply migrations and start Django:

```bash
.venv/bin/python manage.py migrate
.venv/bin/python manage.py runserver
```

The backend development server runs at `http://127.0.0.1:8000/` by default.

### 3. Set up the React frontend

In a separate terminal:

```bash
cd frontend
npm ci
npm run dev
```

Use the local frontend URL printed by Vite. The frontend’s API client must be configured to target the running Django backend.

### 4. Create an administrative account (optional)

From the repository root:

```bash
.venv/bin/python manage.py createsuperuser
```

---

## Running tests and checks

Install the development and test dependencies from the repository root:

```bash
uv pip install --python .venv/bin/python -r requirements-dev.txt
```

Run Django’s system checks and the backend test suite with coverage:

```bash
mkdir -p staticfiles
.venv/bin/python manage.py check
.venv/bin/python -m pytest --cov=books --cov-report=term-missing
```

The tests cover the backend’s models and constraints, serializers and validation, authentication, and API behaviour. The coverage report is printed in the terminal; the current workflow does not enforce a minimum coverage threshold.

Build the frontend production bundle:

```bash
cd frontend
npm ci
npm run build
```

## Continuous integration

The workflow at `.github/workflows/ci.yml` defines two independent jobs:

1. **Backend checks and tests:** sets up Python 3.12 with uv, installs `requirements-dev.txt`, runs `manage.py check`, and executes pytest with coverage.
2. **Frontend production build:** sets up Node.js 22, installs the locked npm dependencies with `npm ci`, and runs `npm run build`.

The workflow is triggered by pushes, pull requests, and manual dispatch (when the workflow is available on the repository’s default branch).

---

## Repository layout

```text
aletheia/
├── books/                  # Django application, models, serializers, views, tests
├── config/                 # Django project configuration and settings
├── frontend/               # React application and Vite configuration
├── .github/workflows/      # GitHub Actions CI workflow
├── requirements.txt        # Backend runtime dependencies
├── requirements-dev.txt   # Backend and test dependencies
├── pytest.ini              # pytest / Django test configuration
└── manage.py               # Django management entry point
```

---

## Project status

Aletheia’s React frontend and Django REST backend are developed as a decoupled application. Backend automated tests and a GitHub Actions workflow are in place; the workflow also verifies that the frontend can produce a production build.