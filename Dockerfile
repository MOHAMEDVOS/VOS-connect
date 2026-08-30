# Frontend build -- produces the static dashboard the API will serve.
FROM node:22-slim AS frontend
WORKDIR /build
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# Runtime -- FastAPI serves both the API and the built dashboard on one port,
# so Railway needs a single service plus a Postgres plugin.
FROM python:3.12-slim
WORKDIR /app

ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1

COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/ ./
COPY --from=frontend /build/dist ./static

EXPOSE 8000
# Railway injects $PORT; default keeps local `docker run` working unchanged.
CMD ["sh", "-c", "python scripts/migrate.py && uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
