FROM python:3.12-slim AS builder

ENV PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

COPY requirements-worker.txt .
RUN python -m pip install --prefix=/install -r requirements-worker.txt

# The editable install points at /app/src so signalo.paths.REPO_ROOT stays /app.
COPY pyproject.toml .
COPY src ./src
RUN python -m pip install --no-cache-dir "setuptools>=61" wheel \
    && python -m pip install --prefix=/install --no-deps --no-build-isolation -e .


FROM python:3.12-slim AS runtime

RUN apt-get update \
    && apt-get install -y --no-install-recommends libgomp1 ca-certificates \
    && rm -rf /var/lib/apt/lists/*

RUN groupadd --system app \
    && useradd --system --gid app --home-dir /app app

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    HOME=/tmp \
    TMPDIR=/tmp

WORKDIR /app

COPY --from=builder /install /usr/local
COPY --from=builder /app/src /app/src
COPY pyproject.toml .
# Env-only smoke test for the advisory LLM (safe in production: read-only,
# never prints the API key).
COPY scripts/llm_smoke.py /app/scripts/llm_smoke.py
# Strategy catalog is required for the optional strategy execution path.
COPY config/strategy_catalog.json /app/config/strategy_catalog.json
# Optional read-only leverage dataset for parity with local results. The
# worker still runs with a warning if this file is absent.
COPY data/leverage_dataset.csv /app/data/leverage_dataset.csv

USER app

STOPSIGNAL SIGTERM

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD ["python", "-m", "signalo.saas.healthcheck"]

CMD ["python", "-m", "signalo.saas.worker"]
