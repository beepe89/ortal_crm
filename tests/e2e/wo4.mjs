import { chromium } from 'playwright';
import { execSync } from 'child_process';
const base='http://localhost:3999';
const DC='SESSION_SECRET=testsecret-0123456789abcdef POSTGRES_PASSWORD=testpw APP_PORT=3999 COMPANY_LOOKUP=fake APP_BASE_URL=http://localhost:3999 docker compose -p ortaltest';
const sql=q=>execSync(`${DC} exec -T db psql -U ortal -d ortal_crm -Atc ${JSON.stringify(q)}`).toString().trim();
const job=(name,now)=>JSON.parse(execSync(`${DC} exec -T -e COMPANY_LOOKUP=fake worker npx tsx worker/run-job.ts ${name}${now?' --now '+now:''}`).toString().trim().split('\n').pop());
const b=await chromium.launch(); const errs=[]; let n=0, ko=0;
const ok=(c,m)=>{n++; if(!c) ko++; console.log((c?'OK  ':'FAIL')+' '+m);};
async function newPage(){ const p=await (await b.newContext()).newPage(); p.on('pageerror',e=>errs.push(e.message)); p.on('response',r=>{if(r.status()>=500) errs.push(r.status()+' '+r.url())}); return p; }
async function login(p,e,pw){ await p.goto(base+'/login'); await p.fill('#email',e); await p.fill('#password',pw); await p.click('.login-wrap form button'); await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:8000}).catch(()=>{}); }
const sig=name=>sql(`select id from "MarketSignal" where "companyName"='${name.replace(/'/g,"''")}'`);
const main=p=>p.textContent('main');

const A=await newPage(); await login(A,'admin@ortal.fr','admin1234');
// ---- inbox
await A.goto(base+'/signals'); let bd=await main(A);
ok(await A.locator('.signal-card').count()===12,'boîte : 12 signaux (fixtures)');
ok(bd.includes('offres lues') && bd.includes('parlent de SAP') && bd.includes('12 nouveaux signaux'),'en-tête : dernière veille et compteurs');
ok((await A.locator('nav .nav-link',{hasText:'Signaux IA'}).locator('.nav-badge').textContent())==='12','barre latérale : badge 12');
const scores=await A.locator('.signal-card .score-ring span').allTextContents(); ok(scores.map(Number).every((v,i,a)=>i===0||a[i-1]>=v),'tri par score décroissant');
await A.goto(base+'/signals?kind=INTERMEDIARY'); ok(await A.locator('.signal-card').count()===6 && (await main(A)).includes('Talentis'),'filtre Intermédiaires (ESN, plateforme, portage, cabinet)');
// ---- detail with evidence, dedup across sources
await A.goto(base+'/signals?id='+sig('Groupe Vernay')); bd=await main(A);
ok(await A.locator('.offer-row').count()===3 && await A.locator('.offer-row',{hasText:'Consultant SAP FI-CO'}).locator('.src-tag').count()===2,'Vernay : 3 offres, la même offre FI-CO publiée sur les deux sources = une entrée');
const rows=A.locator('table tbody tr'); const rc=await rows.count(); let allEv=rc>=4;
for(let i=0;i<rc;i++){ if(await rows.nth(i).locator('.evidence').count()!==1) allEv=false; }
ok(allEv,`« Ce que l'IA a lu » : ${rc} champs, chacun avec sa citation`);
ok(bd.includes('Pourquoi') && await A.locator('.bar').count()>=5 && bd.includes('Adéquation au bench') && bd.includes('Relation existante'),'détail du score');
ok(bd.includes('Consultants compatibles') && bd.includes('Alice Martin'),'consultants compatibles');
ok(bd.includes('mode démonstration') && bd.includes('job-enrich@3') && bd.includes('SIREN trouvé, confiance élevée'),'pied IA (modèle, prompt) et SIREN');
// ---- second run the same day: zero LLM call
let r=job('market_watch');
ok(r.status==='OK' && r.stats.llmCalls===0 && r.stats.providerCalls===0 && r.stats.created===0 && r.stats.signalsCreated===0 && r.stats.fetched===20,'2e veille le même jour : 0 appel au LLM (compteur du faux fournisseur), rien de nouveau');
ok(Number(sql(`select count(*) from "JobPosting"`))===20,'2e veille : pas de doublon de offres');
// ---- convert an unknown company: one PROSPECT account, one LEAD opportunity
const arl=sig('Maison Arlequin'); const accBefore=Number(sql(`select count(*) from "Account"`)); const oppBefore=Number(sql(`select count(*) from "Opportunity"`));
const B=await newPage(); await login(B,'commercial@ortal.fr','commercial1234'); await B.goto(base+'/signals?id='+arl);
await A.goto(base+'/signals?id='+arl); ok((await main(A)).includes('Crée le compte « Maison Arlequin » en prospect') && await A.locator('input[name=useSiren]').isChecked(),'conversion : compte à créer annoncé, SIREN proposé');
await A.locator('button',{hasText:"Créer l'opportunité"}).click(); await A.waitForURL(/\/opportunities\//);
const opp=sql(`select o.stage||'|'||a.status||'|'||coalesce(a.siren,'')||'|'||o.source||'|'||(select count(*) from "OpportunitySkill" s where s."opportunityId"=o.id) from "Opportunity" o join "Account" a on a.id=o."accountId" where a.name='Maison Arlequin'`);
ok(opp==='LEAD|PROSPECT|509876546|Signal IA|1','conversion : opportunité LEAD, compte PROSPECT avec SIREN, compétence MM pré-remplie');
ok(sql(`select description like '%adzuna.fr/details/4917000104%' from "Opportunity" o join "Account" a on a.id=o."accountId" where a.name='Maison Arlequin'`)==='t','conversion : lien de l\'offre source dans la description');
ok((await main(A)).includes('Disponibilité') && await A.locator('table .chip').count()>0,'opportunité : colonne Disponibilité du pré-matching');
// second conversion from a page opened before (commercial)
await B.locator('button',{hasText:"Créer l'opportunité"}).click(); await B.waitForTimeout(2000);
ok((await main(B)).includes('déjà été traité') && Number(sql(`select count(*) from "Account"`))===accBefore+1 && Number(sql(`select count(*) from "Opportunity"`))===oppBefore+1,'2e conversion impossible : un seul compte, une seule opportunité');
// existing client: reused
await A.goto(base+'/signals?id='+sig('RetailCo')); ok((await main(A)).includes('Déjà client') && !(await main(A)).includes('Crée le compte'),'client existant : compte réutilisé annoncé');
await A.locator('button',{hasText:"Créer l'opportunité"}).click(); await A.waitForURL(/\/opportunities\//);
ok(Number(sql(`select count(*) from "Account" where name='RetailCo'`))===1 && Number(sql(`select count(*) from "Account"`))===accBefore+1,'client existant : aucun compte créé');
// ---- dismiss, snooze, watch
await A.goto(base+'/signals?id='+sig('Kéranis Conseil')); await A.click('summary:has-text("Ignorer")'); await A.selectOption('#reason','NOT_SAP'); await A.locator('button',{hasText:'Ignorer ce signal'}).click(); await A.waitForURL(/done=dismissed/);
ok(sql(`select status||'|'||"dismissReason" from "MarketSignal" where "companyName"='Kéranis Conseil'`)==='DISMISSED|NOT_SAP' && (await main(A)).includes('Précision ce mois'),'ignorer avec motif, ligne de précision');
await A.goto(base+'/signals?id='+sig('Talentis Recrutement')); await A.locator('button',{hasText:'Dans 30 jours'}).click(); await A.waitForURL(/done=snoozed/);
ok(!(await main(A)).includes('Talentis') ,'reporté : sort de la boîte');
await A.goto(base+'/signals?view=done'); ok((await main(A)).includes('Talentis') && (await main(A)).includes('Kéranis'),'déjà traités : reporté et ignoré');
await A.goto(base+'/signals?id='+sig("Cooperative Val d'Or")); await A.locator('form button',{hasText:/^Suivre$/}).click(); await A.waitForTimeout(1500);
ok(sql(`select status from "MarketSignal" where "companyName"='Cooperative Val d''Or'`)==='WATCHED' && (await A.locator('.signal-card',{hasText:"Val d'Or"}).textContent()).includes('Suivi'),'suivre : reste dans la boîte avec une puce');
ok((await A.locator('nav .nav-badge').textContent())==='8','badge : signaux restant à traiter (8)');
// ---- rights
const C=await newPage(); await login(C,'alice@ortal.fr','alice1234'); await C.goto(base+'/signals'); ok(!C.url().includes('/signals') && await C.locator('nav a',{hasText:'Signaux IA'}).count()===0,'consultant : pas d\'accès');
await B.goto(base+'/signals/queries'); ok(!B.url().includes('/signals/queries'),'commercial : requêtes de veille réservées à l\'admin');
await B.goto(base+'/signals'); ok(await B.locator('a',{hasText:'Requêtes de veille'}).count()===0 && await B.locator('.signal-card').count()===8,'commercial : boîte sans lien d\'administration');
// ---- watch queries CRUD
await A.goto(base+'/signals/queries'); ok(await A.locator('tbody tr').count()===5,'requêtes : 5 du seed');
await A.fill('#label','Java'); await A.fill('#keywords','Java Spring'); await A.locator('form button',{hasText:'Ajouter la requête'}).click(); await A.waitForTimeout(1500);
ok((await main(A)).includes('doivent contenir SAP'),'requête sans SAP refusée');
await A.goto(base+'/signals/queries'); await A.fill('#label','SAP BTP Lyon'); await A.fill('#keywords','SAP BTP'); await A.fill('#location','Lyon'); await A.check('input[value="CDI"]'); await A.locator('form button',{hasText:'Ajouter la requête'}).click(); await A.waitForURL(/saved=1/); await A.waitForSelector('.banner--success');
ok(await A.locator('tbody tr').count()===6 && (await main(A)).includes('SAP BTP Lyon'),'requête ajoutée');
await A.locator('tbody tr',{hasText:'SAP BTP Lyon'}).locator('a',{hasText:'Modifier'}).click(); await A.waitForURL(/edit=/); await A.uncheck('input[name=active]'); await A.locator('form button',{hasText:'Enregistrer'}).click(); await A.waitForURL(/saved=1/);
ok((await A.locator('tbody tr',{hasText:'SAP BTP Lyon'}).textContent()).includes('En pause'),'requête mise en pause');
await A.locator('tbody tr',{hasText:'SAP BTP Lyon'}).locator('button',{hasText:'Supprimer'}).click(); await A.waitForURL(/deleted=1/);
ok(await A.locator('tbody tr').count()===5 && sql(`select count(*) from "AuditLog" where action like 'watch_query.%'`)==='3','requête supprimée, 3 actions tracées');
// ---- digest and retention
r=job('digest'); const recips=Number(sql(`select count(*) from "User" where active and role in ('ADMIN','COMMERCIAL')`));
ok(r.status==='OK' && r.stats.sent===recips,'synthèse hebdo : un mail par admin et commercial');
r=job('digest'); ok(r.stats.sent===0 && r.stats.duplicates===recips,'synthèse : pas de 2e envoi la même semaine');
const conv=Number(sql(`select count(*) from "JobPosting" p join "MarketSignal" s on s.id=p."signalId" where s.status='CONVERTED'`));
r=job('cleanup',new Date(Date.now()+100*86400000).toISOString());
ok(r.status==='OK' && r.stats.postingsPurged===20-conv && Number(sql(`select count(*) from "JobPosting"`))===conv,`rétention 90 j : offres purgées sauf celles des signaux convertis (${conv})`);
// ---- admin jobs
await A.goto(base+'/admin/jobs'); bd=await main(A); ok(bd.includes('Veille marché SAP') && bd.includes('appels IA') && bd.includes('jetons en entrée') && bd.includes('Synthèse hebdomadaire'),'journal : veille avec compteurs et jetons');
console.log(`${n-ko}/${n} OK`); console.log('errors',JSON.stringify(errs)); await b.close();
