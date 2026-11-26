Aletheia CI files
=================

1. Convert the existing UTF-16 requirements.txt to UTF-8 (from the backend
   project root):

   iconv -f UTF-16 -t UTF-8 requirements.txt | tr -d '\r' > requirements.txt.utf8
   mv requirements.txt.utf8 requirements.txt

2. Copy requirements-dev.txt to the backend project root.

3. Copy .github/workflows/ci.yml to the backend project root, preserving the
   .github/workflows directory structure.

4. Locally test the same dependency installation and checks:

   uv pip install --python .venv/bin/python -r requirements-dev.txt
   mkdir -p staticfiles
   .venv/bin/python manage.py check
   .venv/bin/python -m pytest --cov=books --cov-report=term-missing

5. Check the frontend build:

   cd frontend
   npm ci
   npm run build

6. Commit and push requirements.txt, requirements-dev.txt and
   .github/workflows/ci.yml. GitHub Actions will run the backend and frontend
   jobs on pushes, pull requests and manual workflow dispatch.

Notes:
- CI uses SQLite through the database fallback in config.settings because
  DATABASE_URL is not set in the workflow.
- DEBUG=True in CI disables the production HTTPS redirect. It does not change
  your production environment.
- The Cloudinary values in the workflow are dummy CI-only placeholders, not
  real credentials. The tests should continue to mock external Cloudinary and
  OpenLibrary operations and use local temporary storage for upload tests.
