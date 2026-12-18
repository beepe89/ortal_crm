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
const guess=(company,client)=>sql(`select g.status from "EndClientGuess" g join "JobPosting" p on p.id=g."postingId" where p."companyRaw"='${company}' and g."companyName"='${client}'`);
const block=p=>p.locator('section[aria-label="Client final probable"]');
const card=(p,name)=>p.locator('.signal-card',{hasText:name});

const A=await newPage(); await login(A,'admin@ortal.fr','admin1234');
// ---- list chips and filter
await A.goto(base+'/signals');
ok((await card(A,'Altimea Conseil').textContent()).includes('Client : Énergies du Sud'),'liste : client confirmé affiché (Altimea)');
ok((await card(A,'Freelance.com').textContent()).includes('Client : Énergies du Sud'),'liste : confirmation reportée sur la même mission (Freelance.com)');
ok((await card(A,'Nexalis Consulting').textContent()).includes('Client probable : Groupe Vernay · 95'),'liste : client probable avec son score (Nexalis)');
ok(!(await card(A,'Hexa Portage').textContent()).includes('Client'),'liste : rien pour une offre vague (Hexa Portage)');
await A.click('a:has-text("Client final identifié")'); await A.waitForURL(/client=1/);
const names=await A.locator('.signal-card').allTextContents();
ok(names.length===4 && ['Altimea','Freelance.com','Nexalis','Kéranis'].every(n=>names.some(t=>t.includes(n))),'filtre « Client final identifié » : 4 signaux d\'intermédiaires');

// ---- detail: evidence, no clue case
await A.goto(base+`/signals?id=${sig('Nexalis Consulting')}`);
let bl=await block(A).textContent();
ok(bl.includes('Groupe Vernay') && bl.includes('Même mission ailleurs') && bl.includes('Annuaire') && bl.toLowerCase().includes('même mission publiée en direct par groupe vernay'),'Nexalis : Groupe Vernay avec méthode et preuves (offre directe, annuaire)');
await A.goto(base+`/signals?id=${sig('Hexa Portage')}`);
bl=await block(A).textContent();
ok(bl.includes("Pas assez d'indices") && bl.includes('taille GE'),'Hexa Portage : « Pas assez d\'indices » avec les indices trouvés');
await A.goto(base+`/signals?id=${sig('Groupe Vernay')}`); ok(await block(A).count()===0,'pas de bloc sur un signal de client final');

// ---- reject, then the pipeline does not bring it back
await A.goto(base+`/signals?id=${sig('Nexalis Consulting')}`);
await block(A).locator('button',{hasText:'Pas lui'}).click(); await A.waitForLoadState('networkidle');
ok(guess('Nexalis Consulting','Groupe Vernay')==='REJECTED' && (await block(A).textContent()).includes('1 proposition écartée'),'« Pas lui » : proposition écartée');
// ---- confirm on Kéranis (one mission)
await A.goto(base+`/signals?id=${sig('Kéranis Conseil')}`);
const before=Number(sql(`select count(*) from "EndClientGuess" where status='CONFIRMED'`));
await block(A).locator('button',{hasText:"C'est lui"}).first().click(); await A.waitForURL(/done=end_client_confirmed/);
ok(Number(sql(`select count(*) from "EndClientGuess" where status='CONFIRMED'`))===before+1 && (await block(A).textContent()).includes('Confirmé par Admin Ortal'),'« C\'est lui » : client confirmé');
ok(sql(`select count(*) from "AuditLog" where action='signal.end_client_confirm'`)==='2' && sql(`select count(*) from "AuditLog" where action='signal.end_client_reject'`)==='1','décisions tracées dans le journal (dont la confirmation du seed)');

let r=job('market_watch');
ok(r.status==='OK' && r.stats.webCalls===0 && guess('Nexalis Consulting','Groupe Vernay')==='REJECTED' && guess('Altimea Conseil','Énergies du Sud')==='CONFIRMED' && guess('Freelance.com','Énergies du Sud')==='CONFIRMED','nouvelle veille : aucune décision inversée, aucun appel web (désactivé)');

// ---- create the opportunity at the end client, once
const opps=Number(sql(`select count(*) from "Opportunity"`)), accs=Number(sql(`select count(*) from "Account"`));
await A.goto(base+`/signals?id=${sig('Altimea Conseil')}`);
await block(A).locator('button',{hasText:"Créer l'opportunité chez Énergies du Sud"}).click(); await A.waitForURL(/\/opportunities\/.+fromSignal=1/);
const desc=sql(`select description from "Opportunity" order by "createdAt" desc limit 1`);
ok(Number(sql(`select count(*) from "Opportunity"`))===opps+1 && Number(sql(`select count(*) from "Account"`))===accs && (await main(A)).includes('Énergies du Sud'),'opportunité créée chez le client (compte existant réutilisé)');
ok(desc.includes('Besoin publié par : Altimea Conseil, Freelance.com') && desc.includes('adzuna.fr/details/4917000110'),'description : intermédiaires et liens des offres');
await A.goto(base+`/signals?id=${sig('Freelance.com')}`);
ok(await block(A).locator('a',{hasText:"Voir l'opportunité"}).count()===1 && await block(A).locator('button',{hasText:"Créer l'opportunité"}).count()===0,'même mission ailleurs : plus de bouton de création, lien vers l\'opportunité');
ok(sql(`select status from "MarketSignal" where "companyName"='Altimea Conseil'`)==='OPEN','le signal de l\'intermédiaire garde son propre statut');

// ---- precision line, rights
await A.goto(base+'/signals'); const pl=await A.locator('[aria-label="Précision client final"]').textContent();
ok(pl.includes("Nommé dans l'offre 2 confirmés / 0 rejeté") && pl.includes('Même mission ailleurs 0 confirmé / 1 rejeté'),'ligne de précision par méthode (décisions à la main seulement)');
const B=await newPage(); await login(B,'commercial@ortal.fr','commercial1234'); await B.goto(base+`/signals?id=${sig('Nexalis Consulting')}`);
ok(await block(B).count()===1,'commercial : voit et décide');
console.log(`\n${n-ko}/${n} OK`); console.log('errors',errs); await b.close();
