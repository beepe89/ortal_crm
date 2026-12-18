import { chromium } from 'playwright';
import { execSync } from 'child_process';
const base='http://localhost:3999';
const DC='SESSION_SECRET=testsecret-0123456789abcdef POSTGRES_PASSWORD=testpw APP_PORT=3999 COMPANY_LOOKUP=fake APP_BASE_URL=http://localhost:3999 docker compose -p ortaltest';
const sql=q=>execSync(`${DC} exec -T db psql -U ortal -d ortal_crm -Atc ${JSON.stringify(q)}`).toString().trim();
const b=await chromium.launch(); const errs=[]; let n=0, ko=0;
const ok=(c,m)=>{n++; if(!c) ko++; console.log((c?'OK  ':'FAIL')+' '+m);};
async function newPage(){ const p=await (await b.newContext()).newPage(); p.on('pageerror',e=>errs.push(e.message)); p.on('response',r=>{if(r.status()>=500) errs.push(r.status()+' '+r.url())}); return p; }
async function login(p,e,pw){ await p.goto(base+'/login'); await p.fill('#email',e); await p.fill('#password',pw); await p.click('.login-wrap form button'); await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:8000}).catch(()=>{}); }
const main=p=>p.textContent('main');
const kpi=async (p,k)=>(await p.locator(`[data-kpi=${k}] [data-value]`).textContent()).replace(/[\s  ]/g,'');
const ids=Object.fromEntries(sql(`select u.email, c.id from "Consultant" c join "User" u on u.id=c."userId"`).split('\n').map(l=>l.split('|')));
const cur=sql(`select to_char(date_trunc('month', now() at time zone 'Europe/Paris'),'YYYY-MM-DD')`);
// known state: Alice's staffing ends in 20 days (no follow-up)
const aliceSt=sql(`select s.id from "Staffing" s join "Mission" m on m.id=s."missionId" where s."consultantId"='${ids['alice@ortal.fr']}' and m.title like 'Cadrage%'`);
sql(`update "Staffing" set "endDate"=(current_date + 20) where id='${aliceSt}'`);

const A=await newPage(); await login(A,'admin@ortal.fr','admin1234'); await A.goto(base+'/dashboard');
// ---- KPI values = queries
const owed=Number(sql(`select count(distinct c.id) from "Consultant" c join "User" u on u.id=c."userId" join "Staffing" s on s."consultantId"=c.id where c.active and u.active and s."startDate" < ('${cur}'::date + interval '1 month') and (s."endDate" is null or s."endDate" >= '${cur}')`));
const submitted=Number(sql(`select count(*) from "ActivityReport" where month='${cur}' and status in ('SUBMITTED','VALIDATED')`));
const reportsTxt=(await A.locator('[data-kpi=reports]').textContent()).replace(/[\s  ]/g,'');
ok(reportsTxt.includes(`${submitted}/${owed}`) && reportsTxt.includes('Relanceautomatique'),`KPI CRA soumis : ${submitted} / ${owed} et prochaine relance`);
ok(await kpi(A,'validate')===sql(`select count(*) from "ActivityReport" where status='SUBMITTED'`),'KPI rapports à valider = requête');
ok(await kpi(A,'signals')===sql(`select count(*) from "MarketSignal" where status in ('OPEN','WATCHED') or (status='SNOOZED' and "snoozedUntil"<=now())`) && (await A.locator('[data-kpi=signals]').textContent()).includes(`dont ${sql(`select count(*) from "MarketSignal" where status in ('OPEN','WATCHED') and score>=80`)} avec`),'KPI signaux (ouverts, score ≥ 80) = requêtes');
ok(/€/.test(await kpi(A,'margin')),'KPI marge prévue en euros pour l\'admin');
// ---- À traiter
const todo=async k=>A.locator(`[data-todo=${k}]`).allTextContents();
const missingN=Number(sql(`select count(*) from "Consultant" c join "Staffing" s on s."consultantId"=c.id left join "ActivityReport" r on r."consultantId"=c.id and r.month='${cur}' where c.active and s."startDate" < ('${cur}'::date + interval '1 month') and (s."endDate" is null or s."endDate" >= '${cur}') and (r.id is null or r.status='DRAFT')`));
ok((await todo('reports'))[0]?.includes(`${missingN} consultants n'ont pas soumis`),`À traiter : ${missingN} CRA non soumis`);
const comp=await todo('compliance'); ok(comp.length===2 && comp.some(t=>t.includes('Bob Dupont') && t.includes('a expiré')) && comp.some(t=>t.includes('Alice Martin') && t.includes('expire le')),'À traiter : attestation expirée (Bob) et RC Pro à renouveler (Alice)');
const end=await todo('ending'); ok(end.length===1 && end[0].includes('Alice Martin termine sa mission RetailCo') && /signa(l|ux) IA/.test(end[0]),'À traiter : fin de staffing d\'Alice sans suite, avec les signaux qui lui correspondent');
ok((await todo('rates')).length===0,'À traiter : aucun staffing aux taux incomplets (seed)');
ok(await A.locator('[data-todo]').count()<=6 && (await A.locator('[data-todo]').first().getAttribute('data-todo'))==='compliance','À traiter : 6 au plus, le plus urgent d\'abord (document expiré)');
// ---- Relancer maintenant: nothing to someone already reminded today
await A.locator('[data-todo=reports] button',{hasText:'Relancer maintenant'}).click(); await A.waitForURL(/reminded=/);
ok(A.url().includes(`reminded=${missingN}`) && Number(sql(`select count(*) from "Notification" where type='activity.reminder.manual'`))===missingN,`Relancer maintenant : ${missingN} relances`);
await A.locator('[data-todo=reports] button',{hasText:'Relancer maintenant'}).click(); await A.waitForURL(/reminded=0/);
ok(A.url().includes(`skipped=${missingN}`) && Number(sql(`select count(*) from "Notification" where type like 'activity.reminder%'`))===missingN,'Relancer maintenant (2e fois) : rien à qui a déjà été relancé aujourd\'hui');
// ---- pipeline and availability
const stages=Object.fromEntries(sql(`select stage, count(*) from "Opportunity" group by stage`).split('\n').filter(Boolean).map(l=>l.split('|')));
let pipeOk=true; for (const s of ['LEAD','QUALIFIED','PROPOSAL','NEGOTIATION']) { const t=await A.locator(`[data-stage=${s}] .num`).first().textContent(); if (t!==(stages[s]??'0')) pipeOk=false; }
ok(pipeOk,'pipeline : nombre par étape = requête');
ok(await A.locator('section[aria-label="Disponibilités à venir"] tbody tr').count()===Number(sql(`select count(*) from "Consultant" c join "User" u on u.id=c."userId" where c.active and u.active`)),'disponibilités : une ligne par consultant actif');
ok(await A.locator('section[aria-label="Meilleurs signaux IA"] .signal-card').count()===3,'3 meilleurs signaux');
// ---- search
await A.fill('.search-box input','retail'); await A.waitForSelector('.search-results li a'); const res=await A.locator('.search-results').textContent();
ok(res.includes('RetailCo') && res.includes('Compte') && res.includes('Mission'),'recherche globale : compte et mission');
await A.keyboard.press('Enter'); await A.waitForURL(/\/(accounts|opportunities|missions)\//); ok(true,'recherche : Entrée ouvre le premier résultat');
// ---- commercial: no cost or margin amount
const Co=await newPage(); await login(Co,'commercial@ortal.fr','commercial1234'); await Co.goto(base+'/dashboard'); let bd=await main(Co);
ok(/%/.test(await kpi(Co,'margin')) && !/€/.test(await Co.locator('[data-kpi=margin]').textContent()) && !bd.includes('Coût') && !bd.includes('Relancer maintenant'),'commercial : marge en % seulement, aucun montant de coût ou de marge');
ok(await Co.locator('[data-todo=reports],[data-todo=compliance],[data-todo=rates]').count()===0 && await Co.locator('[data-todo=ending]').count()===1,'commercial : À traiter limité aux fins de staffing');
// ---- consultant dashboard
const Al=await newPage(); await login(Al,'alice@ortal.fr','alice1234'); await Al.goto(base+'/dashboard'); bd=await main(Al);
const declared=sql(`select coalesce(sum(e.days),0)::float from "ActivityEntry" e join "ActivityReport" r on r.id=e."reportId" where r."consultantId"='${ids['alice@ortal.fr']}' and r.month='${cur}'`);
ok(bd.includes('Brouillon') && (await kpi(Al,'days'))===String(Number(declared)).replace('.',',') && bd.includes('Prochaine relance') && bd.includes('Ma mission') && bd.includes('Mes documents') && bd.includes('À renouveler'),'consultant : statut, jours déclarés, relance, mission, documents');
ok(!bd.includes('Pipeline') && !bd.includes('Signaux') && (await Al.request.get(base+'/api/search?q=retail')).status()===403,'consultant : ni pipeline, ni signaux, ni recherche');
// ---- opportunity page
const opp=sql(`select id from "Opportunity" limit 1`);
await A.goto(`${base}/opportunities/${opp}`); bd=await main(A);
ok(await A.locator('.stepper .step--current').count()===1 && bd.includes('Pré-matching des profils') && bd.includes('Disponibilité') && bd.includes('Besoins') && bd.includes('Historique'),'opportunité : étapes, pré-matching, besoins, historique');
const before=sql(`select stage from "Opportunity" where id='${opp}'`);
await A.locator('header button',{hasText:/^Passer en/}).click(); await A.waitForTimeout(1500);
ok(sql(`select stage from "Opportunity" where id='${opp}'`)!==before && (await main(A)).includes('→'),'bouton « Passer en … » : étape suivante, tracée');
const prop=await A.locator('a',{hasText:'Proposer'}).first().getAttribute('href'); await A.goto(base+prop);
ok(/\/missions\/.+consultant=|\/missions\/new\?opportunityId=/.test(prop) && (A.url().includes('/missions/')),'Proposer : formulaire de staffing ou de mission pré-rempli');
if (prop.includes('consultant=')) { const cid=new URL(base+prop).searchParams.get('consultant'); ok((await A.inputValue('#consultantId'))===cid,'Proposer : consultant présélectionné'); }
// AI origin chip after converting a signal
const sid=sql(`select id from "MarketSignal" where "companyName"='Maison Arlequin'`); await A.goto(`${base}/signals?id=${sid}`); await A.locator('button',{hasText:"Créer l'opportunité"}).click(); await A.waitForURL(/\/opportunities\//);
ok((await main(A)).includes('Créée depuis un signal IA · score') && (await main(A)).includes("offre d'emploi"),'opportunité issue d\'un signal : puce IA et origine des besoins');
console.log(`${n-ko}/${n} OK`); console.log('errors',JSON.stringify(errs)); await b.close();
