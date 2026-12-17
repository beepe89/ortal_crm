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

# Port réellement publié (APP_PORT de .env, sinon 3000) pour le contrôle de santé
APP_PORT=$(grep -E '^APP_PORT=' .env | tail -1 | cut -d= -f2 | tr -d '"' || true)
APP_PORT=${APP_PORT:-3000}

echo "==> Sauvegarde de la base avant mise à jour"
mkdir -p "$HOME/ortal_backups" && chmod 700 "$HOME/ortal_backups"
if docker compose ps --status running db 2>/dev/null | grep -q db; then
  BACKUP="$HOME/ortal_backups/ortal_crm_$(date -u +%Y%m%d_%H%M%S)_${BRANCH//\//-}.sql.gz"
  docker compose exec -T db pg_dump -U ortal -d ortal_crm | gzip > "$BACKUP" && chmod 600 "$BACKUP"
  echo "    $BACKUP"
else
  echo "    (base non démarrée : pas de sauvegarde, premier déploiement ?)"
fi

echo "==> Build et démarrage des conteneurs"
docker compose up -d --build

echo "==> Attente du démarrage de l'application (max 90s)"
for i in $(seq 1 45); do
  if curl -fsS -o /dev/null http://localhost:${APP_PORT}/login 2>/dev/null; then
    echo "==> OK : Ortal CRM est en ligne sur http://localhost:${APP_PORT} (${BRANCH})"
    exit 0
  fi
  sleep 2
done

echo "ERREUR : l'application ne répond pas. Voir les logs : docker compose logs -f app"
docker compose logs --tail=30 app || true
exit 1
