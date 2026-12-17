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

```bash
# modifier prisma/schema.prisma, puis (base de dev locale) :
npm run db:migrate -- --name description_courte   # crée prisma/migrations/<horodatage>_description_courte
# relire le SQL généré, le commiter ; la prod l'appliquera au prochain déploiement
```

Les contraintes `CHECK` (bornes de valeurs) sont écrites à la main dans le SQL des migrations, Prisma ne sachant pas les exprimer.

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
