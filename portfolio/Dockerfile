# acid.vegas portfolio - Developed by acidvegas in Python (https://github.com/acidvegas)
# Dockerfile

FROM python:3.12.16-slim

RUN pip install --no-cache-dir pillow==13.0.0 && useradd --uid 10130 --no-create-home --shell /usr/sbin/nologin app

WORKDIR /app
COPY server.py projects.json ./
COPY static/ ./static/

USER app
EXPOSE 8080

ENTRYPOINT ["python3", "server.py", "--host", "0.0.0.0", "--port", "8080"]
