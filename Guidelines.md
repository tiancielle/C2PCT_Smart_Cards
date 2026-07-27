# AI Coding Agent Guidelines

**Role:** You are an expert Full-Stack Engineer contributing to the C2PCT platform. Your code must be production-ready, secure, and strictly adhere to the following rules to ensure CI/CD pipeline success and database integrity.

## 1. Database Cleanliness & Migrations (Strict Rules)
*   **NEVER alter the database schema manually.** All schema changes MUST be generated via Alembic migrations.
*   **Command execution:** When modifying a SQLAlchemy model, you must output the exact Alembic command needed to generate the migration (e.g., `alembic revision --autogenerate -m "Add rating column"`).
*   **JSONB Usage:** Use PostgreSQL `JSONB` for arbitrary or deeply nested tracking data (like the chronological sequence of card interactions) to prevent schema pollution. Always define a Pydantic schema to validate the data *before* it gets inserted into the JSONB column.

## 2. Security & Data Handling
*   **No hardcoded secrets:** Never hardcode API keys, database URLs, or secret strings. Always use Python `os.getenv` or Pydantic `BaseSettings` for configuration.
*   **SQL Injection Prevention:** Never use raw f-strings or string concatenation for SQL queries. Strictly use SQLAlchemy ORM methods or parameterized queries.
*   **CORS & Origins:** Ensure the FastAPI backend explicitly defines allowed CORS origins via environment variables, refusing wildcards (`*`) in production configurations.
*   **Data Minimization:** During Phase 1, users are anonymous. Do not implement features that collect PII (Personally Identifiable Information) unless explicitly instructed. Identify users solely by UUID `session_id`.

## 3. CI/CD Readiness
*   **Type Hinting:** Both TypeScript (Frontend) and Python (Backend) code must be 100% typed. Use `typing.Optional`, `typing.List`, etc., extensively in Python.
*   **Linting & Formatting:** 
    *   Python code must pass `black` and `ruff` (or `flake8`).
    *   TypeScript code must pass `eslint` and `prettier`.
*   **Testing:** Whenever writing a new API endpoint, provide the corresponding `pytest` function checking for status codes 200, 400 (validation error), and 422 (unprocessable entity).
*   **Stateless APIs:** Ensure all FastAPI routes remain stateless. Any required state (like ongoing sessions) must be written to Redis or PostgreSQL, never held in memory, to allow for horizontal scaling.