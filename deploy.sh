#!/usr/bin/env bash
# Déploiement one-shot d'Ortal CRM sur un VPS (Docker + docker compose requis).
# Usage : ./deploy.sh [branche]   (défaut : main)
set -euo pipefail

cd "$(dirname "$0")"
BRANCH="${1:-main}"

echo "==> Mise à jour du code (branche ${BRANCH})"
git fetch origin "${BRANCH}"
git checkout "${BRANCH}"
git reset --hard "origin/${BRANCH}"

echo "==> Vérification de .env"
if [ ! -f .env ]; then
  echo "ERREUR : créez un fichier .env à partir de .env.example avec SESSION_SECRET et POSTGRES_PASSWORD renseignés."
  exit 1
fi
if ! grep -q '^SESSION_SECRET=.\{16,\}' .env; then
  echo "ERREUR : SESSION_SECRET manquant ou trop court (16+ caractères) dans .env"
  exit 1
fi
if ! grep -q '^POSTGRES_PASSWORD=.\+' .env; then
  echo "ERREUR : POSTGRES_PASSWORD manquant dans .env"
  exit 1
fi

echo "==> Build et démarrage des conteneurs"
docker compose up -d --build

echo "==> Attente du démarrage de l'application (max 90s)"
for i in $(seq 1 45); do
  if curl -fsS -o /dev/null http://localhost:${APP_PORT:-3000}/login 2>/dev/null; then
    echo "==> OK : Ortal CRM est en ligne sur http://localhost:${APP_PORT:-3000} (${BRANCH})"
    exit 0
  fi
  sleep 2
done

echo "ERREUR : l'application ne répond pas. Voir les logs : docker compose logs -f app"
docker compose logs --tail=30 app || true
exit 1
