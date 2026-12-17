#!/bin/sh
# Démarrage : applique les migrations versionnées puis lance l'app.
set -e

state=$(node prisma/baseline.cjs)
if [ "$state" = "baseline" ]; then
  echo "Base existante sans historique de migrations : marquage de 0_init comme appliquée"
  prisma migrate resolve --applied 0_init
fi

prisma migrate deploy
exec node server.js
