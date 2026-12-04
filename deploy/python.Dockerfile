FROM python:3.14-slim
ARG SERVICE
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app
RUN groupadd --gid 10001 trustpay && useradd --uid 10001 --gid trustpay --no-create-home trustpay
COPY ${SERVICE}/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY --chown=trustpay:trustpay ${SERVICE}/app ./app
USER trustpay
