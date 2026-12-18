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
const tsx=(code)=>execSync(`${DC} exec -T -e COMPANY_LOOKUP=fake -e RADAR_DEMO=true worker npx tsx -e ${JSON.stringify(code)}`).toString().trim();
const A=await newPage(); await login(A,'admin@ortal.fr','admin1234');
const ener=sql(`select id from "Account" where name='Énergies du Sud'`);
const waitDone=async(p)=>{ for(let i=0;i<40;i++){ const t=await main(p); if(/Terminé|Incomplet|Échec/.test(t) && !t.includes("L'agent travaille")) return; await p.waitForTimeout(1500); await p.reload(); } };

// ---- run from the account radar tab
await A.goto(base+`/accounts/${ener}?tab=radar`);
await A.locator('button',{hasText:'Préparer le dossier'}).click(); await A.waitForURL(/\/leads\//);
const fileId=A.url().split('/leads/')[1].split(/[?#]/)[0];
await waitDone(A); let bd=await main(A);
ok(bd.includes('Terminé') && await A.locator('section[aria-label] h2').count()>=9,'dossier préparé : neuf sections');
const sections=JSON.parse(sql(`select sections from "LeadFile" where id='${fileId}'`));
ok(Object.keys(sections).length===9 && Object.values(sections).every(s=>s.issues.length===0),'chaque phrase factuelle sourcée ou marquée « hypothèse » (validateur)');
ok(Object.values(sections).some(s=>s.sources.length>0) && await A.locator('[aria-label="Sources du dossier"] a[href]').count()>=2,'sources citées, ouvrables dans le panneau');
await A.locator('summary',{hasText:"Comment l'agent a travaillé"}).click();
const steps=await A.locator('details ol li').allTextContents();
ok(steps.some(s=>s.includes('Lit une page') && s.includes('Domaine non autorisé')) && steps.filter(s=>s.includes('Rédige une section')).length===9,'read_url refusé hors liste autorisée, et le travail continue');
ok(bd.includes('coût estimé') || (await main(A)).includes('coût estimé'),'coût affiché sur le dossier');
ok(sections.drafts.content.includes('STOP') && /\[#/.test(sections.drafts.content),'brouillons : un élément réel cité, phrase d\'opposition');

// ---- review: edit, validate, convert once
ok(await A.locator('button',{hasText:'Convertir en opportunité'}).isDisabled(),'conversion bloquée tant que tout n\'est pas validé');
const sum=A.locator('section#s-summary');
await sum.locator('summary',{hasText:'Modifier'}).click(); await sum.locator('textarea').fill('Le groupe prépare un grand programme SAP pour toutes ses filiales européennes.'); await sum.locator('button',{hasText:'Enregistrer'}).click(); await A.waitForURL(/warn=/);
await A.locator('section#s-summary button',{hasText:'Valider la section'}).click(); await A.waitForURL(/error=/); await A.locator('.banner--danger').waitFor();
ok((await main(A)).includes('à corriger avant validation'),'section modifiée sans source : validation refusée');
await A.goto(base+`/leads/${fileId}`); await A.locator('section#s-summary summary',{hasText:'Modifier'}).click(); await A.locator('section#s-summary textarea').fill('Le groupe prépare un grand programme SAP pour toutes ses filiales européennes [hypothèse].'); await A.locator('section#s-summary button',{hasText:'Enregistrer'}).click(); await A.waitForURL(/saved=1/);
for(const k of ['summary','picture','need','angle','contacts','competition','questions','plan','drafts']){ await A.goto(base+`/leads/${fileId}`); const b=A.locator(`section#s-${k} button`,{hasText:'Valider la section'}); if(!(await b.count())) continue; await b.click(); await A.locator(`section#s-${k} .chip--success`,{hasText:'Validée'}).waitFor(); }
await A.goto(base+`/leads/${fileId}`);
const opps=n_(`select count(*) from "Opportunity"`);
await A.locator('button',{hasText:'Convertir en opportunité'}).click(); await A.waitForURL(/\/opportunities\/.+fromLead=1/);
ok(n_(`select count(*) from "Opportunity"`)===opps+1 && sql(`select source from "Opportunity" order by "createdAt" desc limit 1`)==='Radar SAP' && sql(`select status from "LeadFile" where id='${fileId}'`)==='CONVERTED','conversion : une opportunité « Radar SAP »');
let r=tsx(`import('./lib/agent/lead.ts').then(m=>m.convertLeadFile('${fileId}', '${sql(`select id from "User" where email='admin@ortal.fr'`)}')).then(()=>console.log('converted')).catch(e=>console.log('refused: '+e.message))`);
ok(r.includes('refused') && n_(`select count(*) from "Opportunity"`)===opps+1,'2e conversion impossible');

// ---- tool-call limit
const before=n_(`select count(*) from "LeadFile"`);
tsx(`import('./lib/agent/lead.ts').then(m=>m.startLeadFile('${ener}', null, { script: 'limit', wait: true })).then(()=>console.log('ok'))`);
const lim=sql(`select r.status||'|'||r."stopReason"||'|'||(select count(*) from "AgentStep" s where s."runId"=r.id) from "AgentRun" r order by "startedAt" desc limit 1`);
const limFile=sql(`select id from "LeadFile" order by "createdAt" desc limit 1`);
ok(n_(`select count(*) from "LeadFile"`)===before+1 && lim.startsWith('INCOMPLETE|limite de 25') && lim.endsWith('|25'),`limite d'appels : arrêt propre (${lim})`);
await A.goto(base+`/leads/${limFile}`); bd=await main(A);
ok(bd.includes('Incomplet') && bd.includes('Résumé') && Object.keys(JSON.parse(sql(`select sections from "LeadFile" where id='${limFile}'`))).length===2,'dossier incomplet : sections rédigées gardées et affichées');

// ---- do-not-contact
await A.goto(base+'/admin/do-not-contact'); await A.fill('#dnc-siren','538214790'); await A.fill('#dnc-reason','Opposition reçue le 18/12'); await A.locator('form:has(#dnc-siren) button').click(); await A.waitForURL(/saved=1/);
tsx(`import('./lib/agent/lead.ts').then(m=>m.startLeadFile('${ener}', null, { wait: true })).then(()=>console.log('ok'))`);
const dnc=JSON.parse(sql(`select sections from "LeadFile" order by "createdAt" desc limit 1`));
ok(dnc.drafts.content.startsWith('Aucun brouillon') && !dnc.drafts.content.includes('Bonjour'),'liste d\'opposition : aucun brouillon');

// ---- automatic files, list, admin cost, rights
r=job('lead_auto'); ok(r.status==='OK' && r.stats.files>=1 && r.stats.sent>=1,`dossiers automatiques (chaleur ≥ 75) et courriel (${JSON.stringify(r.stats)})`);
await A.goto(base+'/leads'); ok(await A.locator('tbody tr').count()===4 && (await main(A)).includes('automatique'),'liste des dossiers');
await A.goto(base+'/admin/jobs'); ok((await A.locator('[aria-label="Coût de l\'agent"]').textContent()).includes('Agent de prospection ce mois : 4 dossiers'),'coût de l\'agent sur /admin/jobs');
const C=await newPage(); await login(C,'alice@ortal.fr','alice1234'); await C.goto(base+'/leads'); ok(!C.url().includes('/leads'),'consultante : pas d\'accès aux dossiers');
console.log(`\n${n-ko}/${n} OK`); console.log('errors',errs); await b.close();
