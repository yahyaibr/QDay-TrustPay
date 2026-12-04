FROM python:3.14-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app
RUN groupadd --gid 10001 trustpay && useradd --uid 10001 --gid trustpay --no-create-home trustpay
COPY ai-engine/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY --chown=trustpay:trustpay ai-engine/app ./app
COPY --chown=trustpay:trustpay ai-engine/trained_models ./trained_models
USER trustpay
CMD ["python", "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8001"]
