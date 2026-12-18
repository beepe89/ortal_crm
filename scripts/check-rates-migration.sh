#!/usr/bin/env bash
# WO-005 acceptance: applies every migration before 3_20261218_rates_margin to a throw-away Postgres,
# inserts rows with the old dailyRate columns, applies the rates migration and checks the values moved
# to sellRate / targetRate (0 becomes NULL, as documented in the migration). Needs Docker; no network.
set -euo pipefail
cd "$(dirname "$0")/.."
NAME=ortal-mig-check-$$
TMP=$(mktemp -d)
trap 'docker rm -f "$NAME" >/dev/null 2>&1 || true; rm -rf "$TMP"' EXIT
docker run -d --rm --name "$NAME" -e POSTGRES_PASSWORD=pw -e POSTGRES_USER=ortal -e POSTGRES_DB=ortal_crm -p 127.0.0.1:55439:5432 postgres:16-alpine >/dev/null
until docker exec "$NAME" pg_isready -U ortal -d ortal_crm >/dev/null 2>&1; do sleep 1; done
sleep 1
mkdir -p "$TMP/prisma"
cp prisma/schema.prisma "$TMP/prisma/"
cp -r prisma/migrations "$TMP/prisma/"
mv "$TMP/prisma/migrations/3_20261218_rates_margin" "$TMP/"
export DATABASE_URL=postgresql://ortal:pw@127.0.0.1:55439/ortal_crm
Q() { docker exec -i "$NAME" psql -q -U ortal -d ortal_crm -Atc "$1"; }
npx prisma migrate deploy --schema "$TMP/prisma/schema.prisma" >/dev/null
Q "insert into \"User\"(id,email,name,\"passwordHash\",role,\"updatedAt\") values ('u1','x@y.fr','X','h','CONSULTANT',now()),('u2','m@y.fr','M','h','ADMIN',now()),('u3','z@y.fr','Z','h','CONSULTANT',now());
insert into \"Consultant\"(id,\"userId\",title,\"dailyRate\") values ('c1','u1','T',812.50),('c3','u3','T',0);
insert into \"Account\"(id,name,\"updatedAt\") values ('a1','A',now());
insert into \"Mission\"(id,title,\"accountId\",\"startDate\",\"managerId\") values ('m1','M','a1',now(),'u2');
insert into \"Staffing\"(id,\"missionId\",\"consultantId\",role,allocation,\"startDate\",\"dailyRate\") values ('s1','m1','c1','r',100,now(),940);"
mv "$TMP/3_20261218_rates_margin" "$TMP/prisma/migrations/"
npx prisma migrate deploy --schema "$TMP/prisma/schema.prisma" >/dev/null
fail=0
[ "$(Q "select \"sellRate\" from \"Staffing\" where id='s1'")" = "940.00" ] || { echo "FAIL sellRate"; fail=1; }
[ "$(Q "select \"targetRate\" from \"Consultant\" where id='c1'")" = "812.50" ] || { echo "FAIL targetRate"; fail=1; }
[ -z "$(Q "select \"targetRate\" from \"Consultant\" where id='c3'")" ] || { echo "FAIL zero rate not nulled"; fail=1; }
if Q "update \"Staffing\" set \"consultantRate\"=0 where id='s1'" >/dev/null 2>&1; then echo "FAIL CHECK > 0 missing"; fail=1; fi
[ $fail = 0 ] && echo "OK rates migration: dailyRate values found in sellRate and targetRate"
exit $fail
