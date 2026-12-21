#!/bin/sh
# acid.vegas portfolio - Developed by acidvegas in Python (https://github.com/acidvegas)
# setup.sh - build & deploy the container

set -e

cd "$(dirname "$0")"

# Settings live in .env (mode 600): GITHUB_TOKEN, a read-only token for public repositories, and PORT, the local port nginx proxies to
[ -f .env ] || { echo 'missing .env (copy .env.example)'; exit 1; }
. ./.env

mkdir -p cache
chown -R 10130:10130 cache

docker build -t portfolio .
docker rm -f portfolio 2>/dev/null || true

# Bound to localhost; nginx serves it at /portfolio/
docker run -d --name portfolio --restart unless-stopped \
	--cap-drop ALL --security-opt no-new-privileges --read-only --tmpfs /tmp \
	--memory 256m --pids-limit 64 \
	--env-file .env \
	-v "$PWD/cache:/app/cache" \
	-p "127.0.0.1:${PORT:-8080}:8080" \
	portfolio --pypi apv --pypi meshtastic-mqtt-json --pypi pylcg
