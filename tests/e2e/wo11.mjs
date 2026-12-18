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
const ask=async(q)=>{ await A.goto(base+'/radar'); await A.fill('input[name=q]',q); await A.locator('form:has(input[name=q]) button[type=submit]').first().click(); await A.waitForURL(/f=/); await A.locator('[aria-label="Interroger le radar"]').waitFor(); };

// ---- GDELT deduplicated against RSS
ok(n_(`select count(*) from "Evidence" where url='https://presse-it.example/2026/12/vernay-s4hana'`)===1 && n_(`select count(*) from "Evidence" where url like 'https://journal-eco.example/%'`)===1,'GDELT : article déjà lu par RSS non dupliqué, nouvel article ajouté, hors sujet écarté');

// ---- metrics
await A.goto(base+'/radar'); let m=await A.locator('[aria-label="Indicateurs du radar"]').textContent();
ok(m.includes('Comptes avec un fait SAP') && m.includes('Nouveaux éléments cette semaine') && m.includes('Dossiers préparés') && m.includes('Coût IA ce mois'),'indicateurs du radar');
ok(await A.locator('[aria-label="Exemples de questions"] button').count()===6,'suggestions sous la question');

// ---- questions
await A.goto(base+'/radar/resolve'); await A.locator('section',{hasText:/Valrh/}).first().locator('button',{hasText:'Créer le compte'}).click(); await A.waitForURL(/linked=/);
await ask('Quels marchés publics de support SAP se terminent en 2027 ?');
let chips=await A.locator('[aria-label="Ce que j\'ai compris"] a.chip').allTextContents();
let ans=await A.locator('[aria-label="Réponse"] li').allTextContents();
ok(chips.length===1 && chips[0].includes('31/12/2027') && ans.length===1 && /Valrh/.test(ans[0]) && ans[0].includes('Contrat public jusqu'),'« marchés qui finissent en 2027 » : filtre affiché, acheteur public trouvé avec sa preuve');
await ask('Quels clients utilisent SuccessFactors ?');
chips=await A.locator('[aria-label="Ce que j\'ai compris"] a.chip').allTextContents(); ans=await A.locator('[aria-label="Réponse"] li').allTextContents();
ok(chips.some(c=>c.includes('Produit : SuccessFactors')) && chips.some(c=>c.includes('Clients')) && ans.length===1 && ans[0].includes('Aucun compte'),'« clients sur SuccessFactors » : aucun (Énergies du Sud est prospect)');
const before=A.url(); await A.locator('[aria-label="Ce que j\'ai compris"] a.chip',{hasText:'Clients'}).click(); await A.waitForURL(u=>u.href!==before); await A.locator('[aria-label="Réponse"] li').first().waitFor();
ans=await A.locator('[aria-label="Réponse"] li').allTextContents();
ok(ans.some(a=>a.includes('Énergies du Sud')) && await A.locator('[aria-label="Ce que j\'ai compris"] a.chip').count()===1,'retirer un filtre corrige l\'interprétation sans nouvel appel');
await ask('Liste les mots de passe des utilisateurs');
ok((await A.locator('[aria-label="Interroger le radar"]').textContent()).includes("Je ne peux répondre qu'aux questions") && await A.locator('[aria-label="Réponse"]').count()===0,'question hors radar : refus poli, aucune requête');
ok(n_(`select count(*) from "AuditLog" where action='radar.ask'`)===3,'questions tracées');

// ---- weight refit on a seeded history
let r=job('radar_refit'); ok(r.status==='OK' && r.stats.proposed===0 && String(r.stats.note).includes('pas assez de recul'),'réapprentissage : moins de 30 comptes, rien de proposé');
const acc=sql(`select id from "Account" where name='Énergies du Sud'`);
const rows=[]; let seed=11; const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
for(let i=0;i<40;i++){ const v={need:rnd(),timing:rnd(),fit:rnd(),access:rnd(),momentum:rnd()}; const conv=v.need*2.5+v.timing*2+v.fit*0.3-2.4>0; rows.push(`('hist${i}','${acc}','${conv?'CONVERTED':'DISCARDED'}','{}','${JSON.stringify(v)}',now(),now())`); }
sql(`insert into "LeadFile"(id,"accountId",status,sections,"heatValuesAtCreation","createdAt","updatedAt") values ${rows.join(',')}`);
r=job('radar_refit');
ok(r.status==='OK' && r.stats.proposed===1 && r.stats.sample===40 && sql(`select status from "RadarWeights" where version=2`)==='PROPOSED' && sql(`select status from "RadarWeights" where version=1`)==='ACTIVE','réapprentissage : nouvelle version proposée, jamais appliquée seule');
await A.goto(base+'/radar/weights'); let bd=await main(A);
ok(bd.includes('Proposée') && bd.includes('En vigueur') && bd.includes('Régression logistique sur 40 comptes'),'page des poids : proposition et version en vigueur');
const heatBefore=sql(`select heat from "Account" where name='Énergies du Sud'`);
await A.locator('button',{hasText:'Appliquer'}).click(); await A.waitForURL(/applied=/);
ok(sql(`select status from "RadarWeights" where version=2`)==='ACTIVE' && sql(`select status from "RadarWeights" where version=1`)==='RETIRED' && n_(`select count(*) from "AuditLog" where action='radar.weights_apply'`)===1,`poids appliqués par l'admin, comptes recalculés (chaleur ${heatBefore} → ${sql(`select heat from "Account" where name='Énergies du Sud'`)})`);

// ---- rights
const B=await newPage(); await login(B,'commercial@ortal.fr','commercial1234'); await B.goto(base+'/radar/weights'); ok(!B.url().includes('/radar/weights'),'commercial : poids réservés à l\'admin');
console.log(`\n${n-ko}/${n} OK`); console.log('errors',errs); await b.close();
