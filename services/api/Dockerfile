FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

COPY services/api/pyproject.toml ./pyproject.toml
COPY services/api/signalcrawler ./signalcrawler
COPY migrations /migrations

RUN pip install --no-cache-dir .

RUN useradd --create-home --uid 10001 signalcrawler \
    && mkdir -p /data/snapshots \
    && chown -R signalcrawler:signalcrawler /data

USER signalcrawler

CMD ["uvicorn", "signalcrawler.main:app", "--host", "0.0.0.0", "--port", "8000"]
