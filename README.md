# Ortal CRM

Application interne de gestion pour un cabinet de conseil spécialisé SAP.

## Modules

- **Opportunités** : suivi du pipeline commercial (prospect → gagné/perdu), compétences requises par opportunité
- **Pré-matching** : sur chaque opportunité, classement des profils consultants selon les compétences requises (niveau 1–5, effectif demandé)
- **Missions & staffing** : création de missions, staffing des consultants (rôle, allocation %, TJM, période), changement de statut
- **Activité (CRA)** : compte rendu mensuel par consultant, en jours et demi-jours ; chaque jour facturable est rattaché à un staffing. Pré-remplissage d'après les staffings (« Remplir mes jours ouvrés »), soumission, validation / refus motivé / réouverture par un administrateur, saisie pour le compte d'un consultant, export XLSX du mois. Les managers consultent en lecture seule les jours déclarés sur leurs missions. Jours fériés français calculés (`lib/calendar.ts`).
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
npx prisma migrate deploy  # applique les migrations versionnées (prisma/migrations)
npm run db:seed        # données de démo (admin@ortal.fr / admin1234, etc.)
npm run dev
```

## Déploiement sur VPS (OVH)

```bash
cp .env.example .env   # renseigner SESSION_SECRET et POSTGRES_PASSWORD
./deploy.sh <branche>  # ou : docker compose up -d --build
# au démarrage, le conteneur applique les migrations (prisma migrate deploy) puis lance l'app

# Première installation uniquement : données de démo
docker compose --profile seed run --rm seed
```

L'application écoute sur `127.0.0.1:3000` (paramétrable via `APP_PORT`), derrière un reverse proxy (Nginx/Caddy) qui assure le HTTPS. Pour l'exposer directement sans proxy : `APP_BIND=0.0.0.0`.
Tant que l'app est servie en HTTP simple (ex. `http://<ip>:3000`), mettre `COOKIE_SECURE=false` dans `.env`, sinon le navigateur refuse le cookie de session et la connexion échoue.

## Faire évoluer le schéma

Ne jamais modifier la base à la main ni utiliser `prisma db push` : toute évolution passe par une migration versionnée.

**Nommage des migrations** : Prisma les applique dans l'ordre alphabétique des dossiers. Les trois premières s'appellent `0_init`, `1_solidify`, `2_comptes_contacts_incentives` ; toutes les suivantes prennent le préfixe `3_` suivi de la date : `3_AAAAMMJJ_nom_court` (ex. `3_20261218_activity_report`). Ne pas utiliser le préfixe horodaté par défaut de `migrate dev` (« 2026… » se classerait avant « 2_… »), ni une numérotation 4_, 5_… (« 10_ » se classerait avant « 2_ »).

```bash
# modifier prisma/schema.prisma, puis (base de dev locale) :
npm run db:migrate -- --create-only --name nom_court           # crée prisma/migrations/<horodatage>_nom_court
mv prisma/migrations/<horodatage>_nom_court prisma/migrations/3_AAAAMMJJ_nom_court
# relire le SQL généré, ajouter les CHECK à la main, puis l'appliquer en dev :
npm run db:migrate
# commiter ; la prod l'appliquera au prochain déploiement
```

Les contraintes `CHECK` (bornes de valeurs) sont écrites à la main dans le SQL des migrations, Prisma ne sachant pas les exprimer.

## Tests

```bash
npm test   # vitest : calendrier (jours fériés) et règles des comptes rendus d'activité
```

## Administration

Les administrateurs gèrent les comptes dans **Administration** (`/admin/users`) : création (avec mot de passe temporaire à changer à la première connexion), changement de rôle, réinitialisation de mot de passe, désactivation. Un compte n'est jamais supprimé : le désactiver coupe l'accès et ferme ses sessions en conservant tout l'historique. Chaque action est tracée dans le journal du compte.

## Comptes de démo (seed)

| Email | Mot de passe | Rôle |
|---|---|---|
| admin@ortal.fr | admin1234 | ADMIN |
| commercial@ortal.fr | commercial1234 | COMMERCIAL |
| alice@ortal.fr | alice1234 | CONSULTANT (cheffe de projet S/4HANA) |
| bob@ortal.fr | bob1234 | CONSULTANT (expert MM) |
| chloe@ortal.fr | chloe1234 | CONSULTANT (SuccessFactors) |
