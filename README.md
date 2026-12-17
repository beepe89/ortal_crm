# Ortal CRM

Application interne de gestion pour un cabinet de conseil spécialisé SAP.

## Modules

- **Opportunités** : suivi du pipeline commercial (prospect → gagné/perdu), compétences requises par opportunité
- **Pré-matching** : sur chaque opportunité, classement des profils consultants selon les compétences requises (niveau 1–5, effectif demandé)
- **Missions & staffing** : création de missions, staffing des consultants (rôle, allocation %, TJM, période), changement de statut
- **Timesheets** : saisie hebdomadaire des temps par les consultants (par jour et par mission), soumission, validation/refus par les managers
- **Bibliothèque de profils** : poste, seniority, compétences, certifications, expériences, historique de staffing

## Stack

- Next.js 15 (App Router, server actions) + TypeScript
- PostgreSQL + Prisma
- Auth par cookie de session signé (HMAC), rôles : ADMIN, COMMERCIAL, MANAGER, CONSULTANT
- Docker / docker compose pour le déploiement sur VPS

## Démarrage en local

```bash
cp .env.example .env   # renseigner DATABASE_URL et SESSION_SECRET
npm install
npx prisma db push
npm run db:seed        # données de démo (admin@ortal.fr / admin1234, etc.)
npm run dev
```

## Déploiement sur VPS (OVH)

```bash
cp .env.example .env   # renseigner SESSION_SECRET et POSTGRES_PASSWORD
./deploy.sh <branche>  # ou : docker compose up -d --build
# l'app pousse le schéma Prisma au démarrage (prisma db push) puis démarre

# Première installation uniquement : données de démo
docker compose --profile seed run --rm seed
```

L'application écoute sur `127.0.0.1:3000` (paramétrable via `APP_PORT`), derrière un reverse proxy (Nginx/Caddy) qui assure le HTTPS. Pour l'exposer directement sans proxy : `APP_BIND=0.0.0.0`.
Tant que l'app est servie en HTTP simple (ex. `http://<ip>:3000`), mettre `COOKIE_SECURE=false` dans `.env`, sinon le navigateur refuse le cookie de session et la connexion échoue.

## Comptes de démo (seed)

| Email | Mot de passe | Rôle |
|---|---|---|
| admin@ortal.fr | admin1234 | ADMIN |
| commercial@ortal.fr | commercial1234 | COMMERCIAL |
| alice@ortal.fr | alice1234 | CONSULTANT (cheffe de projet S/4HANA) |
| bob@ortal.fr | bob1234 | CONSULTANT (expert MM) |
| chloe@ortal.fr | chloe1234 | CONSULTANT (SuccessFactors) |
