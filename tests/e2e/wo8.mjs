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

// ---- seed run: evidence from all six sources, with licences, resolved or pending
const bySource=sql(`select string_agg(source||':'||c, ',' order by source) from (select source, count(*) c from "Evidence" group by source) x`);
ok(['JOB_POSTING','BOAMP','TED','DECP','BODACC','PRESS'].every(s=>bySource.includes(s+':')),`éléments des six sources (${bySource})`);
ok(n_(`select count(*) from "Evidence" where licence is null or licence=''`)===0,'chaque élément porte sa licence');
ok(n_(`select count(*) from "Fact" f join "Evidence" e on e.id=f."evidenceId" where position(lower(left(f.quote,20)) in lower(e.title||' '||e."rawText"))=0`)===0,'chaque fait cite le texte de son élément');
ok(n_(`select count(*) from "Evidence" e join "Account" a on a.id=e."accountId" where a.name='Énergies du Sud' and e.source in ('TED','PRESS','JOB_POSTING','BODACC')`)>=4,'Énergies du Sud : appel d\'offres TED, presse, offres et BODACC sur un même compte');
ok(sql(`select string_agg(distinct e."candidateSiren", ',') from "Evidence" e where e.resolution='PENDING' and e.source in ('BOAMP','DECP')`)==='246900999','acheteur public en attente avec son SIREN candidat');
ok(n_(`select count(*) from "Account" where name ilike '%valrh%'`)===0,'aucun compte créé automatiquement');

// ---- second run: no duplicate, no LLM call
const before=n_(`select count(*) from "Evidence"`);
let r=job('radar_collect');
ok(r.status==='OK' && r.stats.new===0 && r.stats.llmCalls===0 && r.stats.providerCalls===0 && n_(`select count(*) from "Evidence"`)===before,'2e collecte : aucun doublon, aucun appel IA');

// ---- sources page
await A.goto(base+'/radar/sources'); let bd=await main(A);
ok(bd.includes('Sources du radar') && await A.locator('tbody tr').count()===15 && bd.includes('Mode démonstration'),'page des sources : 15 sources (6 types, 9 flux de presse, GDELT)');
const boampRow=A.locator('tr',{hasText:'BOAMP — marchés publics'});
await boampRow.locator('button',{hasText:'Tester'}).click(); await A.waitForURL(/tested=/); await A.locator('.banner--violet').waitFor();
ok((await main(A)).includes('Test sur 7 jours : 1 élément') && n_(`select count(*) from "Evidence"`)===before,'« Tester » : compte sans rien enregistrer');
await A.fill('#new-label','Presse démo'); await A.fill('#new-url','https://presse-demo.example/feed'); await A.locator('form:has(#new-url) button[type=submit]').click(); await A.waitForURL(/saved=1/);
ok(n_(`select count(*) from "RadarSource" where kind='PRESS'`)===11,'flux de presse ajouté');
await A.locator('tr',{hasText:'Presse démo'}).locator('button',{hasText:'Retirer'}).click(); await A.waitForURL(/saved=1/);
ok(n_(`select count(*) from "RadarSource" where kind='PRESS'`)===10,'flux retiré');

// ---- document upload on an account
await A.goto(base+'/radar/sources');
await A.setInputFiles('#doc-file', process.cwd()+'/tests/fixtures/cv/alice-martin-linkedin.pdf');
await A.selectOption('#doc-account',{label:'RetailCo'}); await A.locator('form:has(#doc-file) button[type=submit]').click(); await A.waitForURL(/added=|error=/); await A.locator('.banner').first().waitFor();
ok((await main(A)).includes('Document ajouté au radar') && n_(`select count(*) from "Evidence" e join "Account" a on a.id=e."accountId" where e.source='UPLOAD' and a.name='RetailCo'`)===1,'document ajouté et rattaché au compte choisi');
await A.setInputFiles('#doc-file', process.cwd()+'/tests/fixtures/cv/alice-martin-linkedin.pdf'); await A.locator('form:has(#doc-file) button[type=submit]').click(); await A.waitForURL(/error=/); await A.locator('.banner--danger').waitFor();
ok((await main(A)).includes('déjà dans le radar'),'même document refusé une 2e fois');

// ---- resolution queue
await A.goto(base+'/radar/resolve'); bd=await main(A);
ok(bd.includes('Entreprises à rattacher') && bd.includes('Metropole de Valrhone') || bd.includes('Métropole de Valrhône'),'file d\'attente : acheteur public');
const val=A.locator('section',{hasText:/Valrh/}).first();
ok((await val.textContent()).includes('SIREN 246 900 999') && (await val.textContent()).includes('BOAMP') && (await val.textContent()).includes('Marché attribué (DECP)'),'carte : SIREN candidat et éléments des deux sources');
await val.locator('button',{hasText:'Créer le compte'}).click(); await A.waitForURL(/linked=/);
ok((await main(A)).includes('3 éléments reliés') && n_(`select count(*) from "Account" where siren='246900999' and status='PROSPECT'`)===1,'confirmer : compte PROSPECT créé, 3 éléments reliés');
ok(n_(`select count(*) from "Fact" f join "Account" a on a.id=f."accountId" where a.siren='246900999'`)>=5,'les faits suivent le compte');
const ver=A.locator('section',{hasText:/Groupe Vernay/i}).first();
await ver.locator('select[name=accountId]').selectOption({label:'RetailCo'}); await ver.locator('button',{hasText:'Rattacher'}).click(); await A.waitForURL(/linked=/);
ok(n_(`select count(*) from "Evidence" e join "Account" a on a.id=e."accountId" where a.name='RetailCo' and e."companyName" ilike '%vernay%'`)>=4,'rattacher à un compte existant : toutes les offres et l\'article de l\'entreprise');
const arl=A.locator('section',{hasText:/Arlequin/i}).first();
await arl.locator('button',{hasText:'Ignorer'}).click(); await A.waitForURL(/ignored=1/);
ok(sql(`select resolution from "Evidence" where "companyName" ilike '%arlequin%' limit 1`)==='IGNORED' && n_(`select count(*) from "AuditLog" where action like 'radar.%'`)>=5,'ignorer, et décisions tracées');

// ---- rights
const B=await newPage(); await login(B,'commercial@ortal.fr','commercial1234');
await B.goto(base+'/radar/resolve'); ok(B.url().includes('/radar/resolve'),'commercial : file d\'attente accessible');
await B.goto(base+'/radar/sources'); ok(!B.url().includes('/radar/sources'),'commercial : sources réservées à l\'admin');
const C=await newPage(); await login(C,'alice@ortal.fr','alice1234'); await C.goto(base+'/radar/resolve'); ok(!C.url().includes('/radar'),'consultante : pas d\'accès');
console.log(`\n${n-ko}/${n} OK`); console.log('errors',errs); await b.close();
