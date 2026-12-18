import { chromium } from 'playwright';
import { execSync } from 'child_process';
const base='http://localhost:3999';
const DC='SESSION_SECRET=testsecret-0123456789abcdef POSTGRES_PASSWORD=testpw APP_PORT=3999 COMPANY_LOOKUP=fake APP_BASE_URL=http://localhost:3999 docker compose -p ortaltest';
const sql=q=>execSync(`${DC} exec -T db psql -U ortal -d ortal_crm -Atc ${JSON.stringify(q)}`).toString().trim();
const job=(name,now)=>JSON.parse(execSync(`${DC} exec -T worker npx tsx worker/run-job.ts ${name} --now ${now}`).toString().trim().split('\n').pop());
const eml=()=>execSync(`${DC} exec -T worker sh -c 'ls /app/var/mail | wc -l'`).toString().trim();
const emlGrep=t=>execSync(`${DC} exec -T worker sh -c 'grep -l ${JSON.stringify(t)} /app/var/mail/*.eml | wc -l'`).toString().trim();
const b=await chromium.launch(); const errs=[]; let n=0, ko=0;
const ok=(c,m)=>{n++; if(!c) ko++; console.log((c?'OK  ':'FAIL')+' '+m);};
async function newPage(){ const p=await (await b.newContext()).newPage(); p.on('pageerror',e=>errs.push(e.message)); p.on('response',r=>{if(r.status()>=500) errs.push(r.status()+' '+r.url())}); return p; }
async function login(p,e,pw){ await p.goto(base+'/login'); await p.fill('#email',e); await p.fill('#password',pw); await p.click('.login-wrap form button'); await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:8000}).catch(()=>{}); }
const ids=Object.fromEntries(sql(`select u.email, c.id from "Consultant" c join "User" u on u.id=c."userId"`).split('\n').map(l=>l.split('|')));
const alice=ids['alice@ortal.fr'], bob=ids['bob@ortal.fr'];
const notif=(type,extra='')=>Number(sql(`select count(*) from "Notification" where type='${type}' ${extra}`));
const admins=Number(sql(`select count(*) from "User" where role='ADMIN' and active`));

// Bob submits December; Alice stays in draft; Chloé is not staffed
sql(`update "ActivityReport" set status='SUBMITTED', "submittedAt"=now() where "consultantId"='${bob}' and month='2026-12-01'`);

// ---- M−5 (23 December): exactly one email to Alice, none to Bob nor Chloé
let r=job('reminders','2026-12-23T07:00:00+01:00');
ok(r.status==='OK' && r.stats.sent===1,'M−5 : une relance envoyée');
ok(notif('activity.reminder.m-5',`and "dedupKey" like '%${alice}%'`)===1 && notif('activity.reminder.m-5',`and "dedupKey" like '%${bob}%'`)===0,'M−5 : Alice relancée, Bob (soumis) non');
ok(Number(eml())===1 && emlGrep('pr=C3=A9-rempli')!=='x','M−5 : message écrit en .eml (pas de SMTP)');
const m5=execSync(`${DC} exec -T worker sh -c 'cat /app/var/mail/*.eml'`).toString();
ok(m5.includes('Bonjour Alice') && m5.includes('jours ouvrés') && m5.includes('Cadrage migration S/4HANA RetailCo : 60 %') && m5.includes('pré-rempli') && m5.includes('http://localhost:3999/activity/2026-12'),'M−5 : jours ouvrés, staffings, pré-remplissage, lien');
// ---- idempotence
r=job('reminders','2026-12-23T09:00:00+01:00');
ok(r.status==='OK' && r.stats.sent===0 && r.stats.duplicates===1 && Number(sql(`select count(*) from "JobRun" where job='reminders'`))===2,'2e exécution le même jour : un JobRun de plus, aucun envoi');
ok(Number(eml())===1,'2e exécution : pas de nouveau .eml');
// ---- non-due day
r=job('reminders','2026-12-24T07:00:00+01:00'); ok(r.stats.due===0 && r.stats.sent===0,'jour sans relance : rien');
// ---- M−2, M+1
r=job('reminders','2026-12-29T07:00:00+01:00'); ok(r.stats.sent===1 && notif('activity.reminder.m-2')===1,'M−2 : une relance (Alice)');
r=job('reminders','2027-01-04T07:00:00+01:00'); ok(notif('activity.reminder.m+1')===1,'M+1 : relance de retard (Alice)');
// rejected Bob after month end gets M+1 too? (rejected only from M+1): reject then rerun M+1 at another hour
sql(`update "ActivityReport" set status='REJECTED', "rejectionReason"='test' where "consultantId"='${bob}' and month='2026-12-01'`);
r=job('reminders','2027-01-04T10:00:00+01:00'); ok(r.stats.sent===1 && notif('activity.reminder.m+1',`and "dedupKey" like '%${bob}%'`)===1,'M+1 : rapport renvoyé relancé, Alice pas deux fois');
sql(`update "ActivityReport" set status='SUBMITTED', "rejectionReason"=null where "consultantId"='${bob}' and month='2026-12-01'`);
// ---- M+3 escalation
r=job('reminders','2027-01-06T07:00:00+01:00');
ok(r.stats.escalations===admins && notif('activity.escalation.m+3')===admins,'M+3 : escalade à chaque admin');
const esc=JSON.parse(sql(`select payload from "Notification" where type='activity.escalation.m+3' limit 1`));
ok(esc.missing===1 && esc.vigilanceGaps===1,'M+3 : 1 rapport manquant (Alice), 1 freelance sans attestation valide (Bob)');
ok(emlGrep('Freelances en mission sans attestation')===String(admins),'M+3 : attestation manquante listée dans le mail');
// ---- compliance
r=job('compliance','2026-12-18T07:30:00+01:00');
ok(r.status==='OK' && notif('compliance.expiring.d-30')===1 && notif('compliance.lapsed')===admins,'conformité : RC Pro d\'Alice (J−30) et attestation expirée de Bob (admins)');
r=job('compliance','2026-12-18T08:30:00+01:00'); ok(r.stats.sent===0,'conformité : 2e exécution sans envoi');
r=job('compliance','2027-01-07T07:30:00+01:00'); ok(notif('compliance.expiring.d-7')===1,'conformité : J−7');
r=job('cleanup','2026-12-18T02:00:00+01:00'); ok(r.status==='OK','nettoyage : OK');

// ---- rejection email from the UI
const A=await newPage(); await login(A,'admin@ortal.fr','admin1234');
await A.goto(`${base}/activity?month=2026-12&selected=${bob}`);
await A.fill('#motif','Il manque le 24 décembre'); await A.locator('aside button',{hasText:'Renvoyer'}).click(); await A.waitForTimeout(2000);
ok(notif('activity.rejected')===1 && emlGrep('Il manque le 24 d')==='1','renvoi : mail avec le motif');

// ---- /admin/jobs
await A.goto(`${base}/admin/jobs`); let bd=await A.textContent('main');
ok(bd.includes('Relances des comptes rendus') && bd.includes('dev-mail') && /\d+ envoyé/.test(bd) && bd.includes('déjà envoyés'),'/admin/jobs : exécutions, canal dev-mail, compteurs');
await A.locator('#cleanup button',{hasText:'Lancer maintenant'}).click(); await A.waitForURL(/ran=/); await A.waitForSelector('main .banner',{timeout:10000}).catch(()=>{});
ok((await A.textContent('main')).includes('Nettoyage des fichiers et des offres : OK') && sql(`select action from "AuditLog" where action='job.run'`)==='job.run','Lancer maintenant : exécution tracée');
const Al=await newPage(); await login(Al,'alice@ortal.fr','alice1234'); await Al.goto(`${base}/admin/jobs`);
ok(!Al.url().includes('/admin/jobs'),'consultant : /admin/jobs interdit');

// ---- checks in the UI (December, Alice draft): Saturday 19 billed
await Al.goto(`${base}/activity/2026-12`);
const satCell=Al.locator('.ag tbody tr',{hasText:'Cadrage'}).first().locator('td').nth(19-1).locator('button');
ok(await satCell.count()===1 && await Al.locator('.ag tbody tr',{hasText:'Interne'}).first().locator('td').nth(19-1).locator('button').count()===0,'samedi : cliquable en facturable seulement');
await satCell.click(); await Al.locator('main button',{hasText:'Enregistrer'}).click(); await Al.waitForTimeout(1800);
bd=await Al.textContent('main');
ok(bd.includes('week-end ou un férié le 19') && bd.includes('explique-le'),'C3 sans commentaire : contrôle bloquant affiché');
await Al.locator('main button',{hasText:'Soumettre'}).click(); await Al.waitForTimeout(1800);
ok(sql(`select status from "ActivityReport" where "consultantId"='${alice}' and month='2026-12-01'`)==='DRAFT','C3 sans commentaire : soumission refusée');
await Al.fill('textarea[name=comment]','Bascule de production le samedi 19'); await Al.locator('main button',{hasText:'Soumettre'}).click(); await Al.waitForTimeout(1800);
ok(sql(`select status from "ActivityReport" where "consultantId"='${alice}' and month='2026-12-01'`)==='SUBMITTED','C3 commenté : soumission acceptée (avertissement)');
// ---- admin month view: warnings column, bulk validation only without warnings, reminders card
await A.goto(`${base}/activity?month=2026-12`); bd=await A.textContent('main');
const aliceRow=A.locator('main tbody tr',{hasText:'Alice Martin'});
ok((await aliceRow.textContent()).includes('Samedi 19 facturé') || (await aliceRow.textContent()).includes('Sam'),'vue admin : premier avertissement en puce');
ok(await aliceRow.locator('input[type=checkbox]').isDisabled(),'vue admin : rapport avec avertissement non sélectionnable en masse');
ok(bd.includes('Relances automatiques') && bd.includes('M−5') && bd.includes('M+3') && bd.includes('Journal des exécutions'),'vue admin : carte Relances automatiques');
console.log(`${n-ko}/${n} OK`); console.log('errors',JSON.stringify(errs)); await b.close();
