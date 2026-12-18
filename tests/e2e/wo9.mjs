import { chromium } from 'playwright';
import { execSync } from 'child_process';
const base='http://localhost:3999';
const DC="SESSION_SECRET=testsecret-0123456789abcdef POSTGRES_PASSWORD=testpw APP_PORT=3999 COMPANY_LOOKUP=fake RADAR_DEMO=true APP_BASE_URL=http://localhost:3999 docker compose -p ortaltest";
const sql=q=>execSync(`${DC} exec -T db psql -U ortal -d ortal_crm -Atc ${JSON.stringify(q)}`).toString().trim();
const job=(name,now)=>JSON.parse(execSync(`${DC} exec -T -e COMPANY_LOOKUP=fake worker npx tsx worker/run-job.ts ${name}${now?' --now '+now:''}`).toString().trim().split('\n').pop());
const b=await chromium.launch(); const errs=[]; let n=0, ko=0;
const ok=(c,m)=>{n++; if(!c) ko++; console.log((c?'OK  ':'FAIL')+' '+m);};
async function newPage(){ const p=await (await b.newContext()).newPage(); p.on('pageerror',e=>errs.push(e.message)); p.on('response',r=>{if(r.status()>=500) errs.push(r.status()+' '+r.url())}); return p; }
async function login(p,e,pw){ await p.goto(base+'/login'); await p.fill('#email',e); await p.fill('#password',pw); await p.click('.login-wrap form button'); await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:8000}).catch(()=>{}); }
const sig=name=>sql(`select id from "MarketSignal" where "companyName"='${name.replace(/'/g,"''")}'`);
const main=p=>p.textContent('main');
const n_=q=>Number(sql(q));
const A=await newPage(); await login(A,'admin@ortal.fr','admin1234');

// ---- sidebar and list
await A.goto(base+'/dashboard');
ok(await A.locator('nav a',{hasText:/^Radar/}).count()===1 && await A.locator('nav a',{hasText:'Signaux IA'}).count()===0,'barre latérale : « Radar » remplace « Signaux IA »');
await A.goto(base+'/radar'); let bd=await main(A);
const rows=A.locator('tbody tr');
ok(bd.includes('Radar SAP') && await rows.count()===2 && ['Énergies du Sud','RetailCo'].every(x=>bd.includes(x)),'radar : les comptes avec un fait SAP');
const heats=(await A.locator('tbody .heat').allTextContents()).map(Number); ok(heats.every((v,i,a)=>i===0||a[i-1]>=v),'tri par chaleur décroissante');
ok(await A.locator('a',{hasText:/^Offres d'emploi/}).count()===1,'offres d\'emploi toujours accessibles depuis le radar');

// ---- one account, three sources, one picture whose lines link to evidence
await A.locator('tbody a',{hasText:'Énergies du Sud'}).first().click(); await A.waitForURL(/tab=radar/);
bd=await main(A);
const srcs=await A.locator('[aria-label="Chronologie"] .chip').allTextContents();
ok(['TED','Presse','Offre d\'emploi','BODACC'].every(s=>srcs.some(t=>t.includes(s))),'onglet Radar : appel d\'offres, article, offres et BODACC dans la chronologie');
const lines=A.locator('[aria-label="Portrait SAP"] tbody tr'); const lc=await lines.count(); let linked=lc>=3;
for(let i=0;i<lc;i++){ if(await lines.nth(i).locator('a[href^="#ev-"]').count()===0) linked=false; }
ok(linked,`portrait : ${lc} lignes, chacune reliée à ses éléments`);
ok(bd.includes('SuccessFactors') && bd.includes('Kéranis Conseil') && bd.includes('Fusion') && bd.includes('Chaleur du compte') && await A.locator('[aria-label="Chaleur"] .bar').count()===5,'portrait (produit, intégrateur, événement) et détail de la chaleur');
ok(await A.locator('button',{hasText:'Préparer le dossier'}).isDisabled(),'« Préparer le dossier » en attente de WO-010');

// ---- resolve the public buyer: it enters the radar with its renewal
await A.goto(base+'/radar/resolve'); await A.locator('section',{hasText:/Valrh/}).first().locator('button',{hasText:'Créer le compte'}).click(); await A.waitForURL(/linked=/);
await A.goto(base+'/radar?product=ECC'); bd=await main(A);
ok((await rows.count())===1 && /Valrh/.test(bd) && bd.includes('Renouvellement') && bd.includes('S/4HANA (prévu)'),'filtre produit ECC : acheteur public avec repère « Renouvellement » et S/4HANA prévu');
await A.goto(base+'/radar?status=CLIENT'); ok((await rows.count())===1 && (await main(A)).includes('RetailCo'),'filtre relation : clients');

// ---- renewals
await A.goto(base+'/radar/renewals'); bd=await main(A);
const ren=A.locator('tbody tr');
ok((await ren.count())===1 && bd.includes('TMA SAP ECC6') && /KERANIS CONSEIL/i.test(bd) && bd.includes('1 sept. 2027') && !bd.includes('BusinessObjects'),'renouvellements : contrat DECP sous 18 mois avec son titulaire, l\'échu exclu');

// ---- watch and alert
const ener=sql(`select id from "Account" where name='Énergies du Sud'`);
await A.goto(base+`/accounts/${ener}?tab=radar`); await A.locator('button',{hasText:/^Suivre$/}).click(); await A.waitForURL(/tab=radar/);
ok(n_(`select count(*) from "AccountWatch" where "accountId"='${ener}'`)===1 && await A.locator('button',{hasText:'Ne plus suivre'}).count()===1,'suivre un compte');
await A.goto(base+'/radar?watched=1'); ok((await rows.count())===1,'filtre « Suivis »');
let r=job('radar_watch'); ok(r.status==='OK' && r.stats.sent===0,'alerte : rien de nouveau, rien d\'envoyé');
await A.goto(base+'/radar/sources'); await A.setInputFiles('#doc-file', process.cwd()+'/tests/fixtures/radar/documents/rapport-annuel-energies-du-sud.docx'); await A.selectOption('#doc-account',{label:'Énergies du Sud'}); await A.locator('form:has(#doc-file) button[type=submit]').click(); await A.waitForURL(/added=|error=/);
r=job('radar_watch');
ok(r.status==='OK' && r.stats.sent===1 && r.stats.llmCalls===1 && n_(`select count(*) from "Notification" where type='radar.watch'`)===1,'alerte : un courriel avec « ce qui a changé » après un nouvel élément');
r=job('radar_watch'); ok(r.stats.sent===0,'pas de 2e alerte pour le même élément');

// ---- rights
const C=await newPage(); await login(C,'alice@ortal.fr','alice1234'); await C.goto(base+'/radar'); ok(!C.url().includes('/radar'),'consultante : pas d\'accès au radar');
console.log(`\n${n-ko}/${n} OK`); console.log('errors',errs); await b.close();
