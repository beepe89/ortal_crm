import { chromium } from 'playwright';
import { execSync } from 'child_process';
import { createRequire } from 'module';
const require = createRequire(process.cwd() + '/package.json');
const ExcelJS = require('exceljs');
const base='http://localhost:3999';
const DC='SESSION_SECRET=testsecret-0123456789abcdef POSTGRES_PASSWORD=testpw APP_PORT=3999 COMPANY_LOOKUP=fake APP_BASE_URL=http://localhost:3999 docker compose -p ortaltest';
const sql=q=>execSync(`${DC} exec -T db psql -U ortal -d ortal_crm -Atc ${JSON.stringify(q)}`).toString().trim();
const b=await chromium.launch(); const errs=[]; let n=0, ko=0;
const ok=(c,m)=>{n++; if(!c) ko++; console.log((c?'OK  ':'FAIL')+' '+m);};
async function newPage(){ const ctx=await b.newContext(); const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message)); p.on('response',r=>{if(r.status()>=500) errs.push(r.status()+' '+r.url())}); return p; }
async function login(p,e,pw){ await p.goto(base+'/login'); await p.fill('#email',e); await p.fill('#password',pw); await p.click('.login-wrap form button'); await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:8000}).catch(()=>{}); }
const main=p=>p.textContent('main');
const now=new Date(); const ym=d=>`${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}`;
const cur=ym(now); const prev=ym(new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-1,1))); const prev2=ym(new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-2,1)));
const ids=Object.fromEntries(sql(`select u.email, c.id from "Consultant" c join "User" u on u.id=c."userId"`).split('\n').map(l=>l.split('|')));
const retail=sql(`select id from "Mission" where title like 'Cadrage%'`), fp=sql(`select id from "Mission" where "billingType"='FIXED_PRICE'`);

// ---- 1. consultant: nothing about sell rate, cost or margin in pages, RSC payloads or action responses
const C=await newPage(); const bodies=[];
C.on('response', async r=>{ try{ if(r.url().startsWith(base) && !/\.(js|css|woff2|png|svg|ico)(\?|$)/.test(r.url())) bodies.push({url:r.url(), method:r.request().method(), body:await r.text()}); }catch{} });
await login(C,'alice@ortal.fr','alice1234');
for (const p of ['/dashboard',`/activity/${cur}`,`/activity/${prev}`,`/activity/${prev2}`,`/profiles/${ids['alice@ortal.fr']}`]) { await C.goto(base+p); await C.waitForLoadState('networkidle'); }
// RSC navigation payloads
for (const p of ['/dashboard',`/activity/${cur}`,`/profiles/${ids['alice@ortal.fr']}`]) { const r=await C.request.get(base+p,{headers:{RSC:'1'}}); bodies.push({url:p+' (RSC)',method:'GET',body:await r.text()}); }
// a server action used by her pages (save the activity grid)
await C.goto(`${base}/activity/${cur}`);
// record server action responses by proxying POSTs through the test
await C.route('**/activity/**', async (route) => {
  if (route.request().method() !== 'POST') return route.continue();
  const r = await route.fetch(); const body = await r.text();
  bodies.push({ url: route.request().url() + ' (action)', method: 'POST', body });
  await route.fulfill({ response: r, body });
});
await C.locator('main button',{hasText:'Enregistrer'}).click(); await C.waitForTimeout(2500);
await C.locator('main button',{hasText:/Remplir mes jours/}).click(); await C.waitForTimeout(2500);
const posts=bodies.filter(x=>x.method==='POST');
const forbidden=[/sellRate/,/dailyCost/,/marginPct/,/"revenue"/,/"costRate"/,/TJM client/,/Coût jour/,/Taux de marge/,/900[\s  ]?€/,/750[\s  ]?€/,/\b380\b/];
const leaks=bodies.flatMap(x=>forbidden.filter(re=>re.test(x.body)).map(re=>`${x.url} ${re}`));
ok(bodies.length>=8 && posts.length>=1,`consultant : ${bodies.length} réponses inspectées dont ${posts.length} réponse(s) d'action`);
ok(leaks.length===0,'consultant : aucun TJM client, coût ni marge dans les pages, payloads RSC et réponses d\'action'+(leaks.length?' — '+leaks.slice(0,3).join(' ; '):''));
await C.goto(`${base}/profiles/${ids['alice@ortal.fr']}`); ok((await main(C)).includes('Taux consultant') && (await main(C)).includes('720'),'consultant : voit son propre taux consultant');
for (const p of [`/missions/${retail}`,'/missions','/finance','/opportunities','/accounts',`/profiles/${ids['bob@ortal.fr']}`,'/profiles']) {
  await C.goto(base+p); ok(!C.url().endsWith(p),`consultant : ${p} inaccessible`);
}
ok((await C.request.get(`${base}/finance/export?period=month&month=${prev}`)).status()===403 && (await C.request.get(`${base}/activity/export?month=${prev}`)).status()===403,'consultant : exports refusés (403)');

// ---- 2. mission cannot go ACTIVE while a freelance lacks a rate
const A=await newPage(); await login(A,'admin@ortal.fr','admin1234');
const bobSt=sql(`select id from "Staffing" where "missionId"='${retail}' and "consultantId"='${ids['bob@ortal.fr']}'`);
sql(`update "Mission" set status='OPEN' where id='${retail}'; update "Staffing" set "consultantRate"=null where id='${bobSt}'`);
await A.goto(`${base}/missions/${retail}`); await A.selectOption('select[name=status]','ACTIVE'); await A.locator('button',{hasText:'Changer le statut'}).click(); await A.waitForTimeout(1500);
ok((await main(A)).includes('ne peut pas passer en Active') && (await main(A)).includes('Bob Dupont : taux consultant manquant') && sql(`select status from "Mission" where id='${retail}'`)==='OPEN','ACTIVE refusé : taux consultant de Bob manquant');
// negative margin needs confirmation, then audit with old and new values
await A.goto(`${base}/missions/${retail}`);
const row=A.locator('table tbody tr',{hasText:'Bob Dupont'}); await row.locator('summary',{hasText:'Taux'}).click();
await row.locator('input[name=consultantRate]').fill('800'); await row.locator('button',{hasText:'Enregistrer les taux'}).click(); await A.waitForTimeout(1500);
ok((await main(A)).includes('Marge négative') && sql(`select "consultantRate" from "Staffing" where id='${bobSt}'`)==='','taux inférieur au coût : confirmation demandée, rien enregistré');
await A.goto(`${base}/missions/${retail}`); const row2=A.locator('table tbody tr',{hasText:'Bob Dupont'}); await row2.locator('summary',{hasText:'Taux'}).click();
await row2.locator('input[name=consultantRate]').fill('610'); await row2.locator('button',{hasText:'Enregistrer les taux'}).click(); await A.waitForURL(/saved=rates/);
const au=sql(`select details->'consultantRate'->>'from', details->'consultantRate'->>'to' from "AuditLog" where action='staffing.rate_change' order by "createdAt" desc limit 1`);
ok(sql(`select "consultantRate" from "Staffing" where id='${bobSt}'`)==='610.00' && au==='|610','taux enregistré, AuditLog staffing.rate_change (ancien → nouveau)');
await A.selectOption('select[name=status]','ACTIVE'); await A.locator('button',{hasText:'Changer le statut'}).click(); await A.waitForTimeout(1500);
ok(sql(`select status from "Mission" where id='${retail}'`)==='ACTIVE','ACTIVE accepté une fois les taux complets');
// staffing form: consultant rate pre-filled from the reference rate
await A.goto(`${base}/missions/${retail}`); const aliceOpt=await A.locator('#consultantId option',{hasText:'Alice Martin'}).getAttribute('value'); await A.selectOption('#consultantId',aliceOpt); ok((await A.inputValue('#consultantRate'))===String(Number(sql(`select "targetRate" from "Consultant" where id='${ids['alice@ortal.fr']}'`))),'staffing : taux consultant pré-rempli avec le TJM de référence');
// ---- 3. fixed price
await A.goto(`${base}/missions/${fp}`); let bd=await main(A);
ok(bd.includes('Forfait') && bd.includes('24 000 €') && await A.locator('#facturation tbody tr').count()===3 && bd.includes('Marge à date'),'forfait : montant, 3 jalons, marge à date');
sql(`update "Mission" set status='OPEN' where id='${fp}'`);
await A.locator('#facturation tbody tr',{hasText:'Recette'}).locator('button',{hasText:'Supprimer'}).click(); await A.waitForTimeout(1200);
await A.selectOption('select[name=status]','ACTIVE'); await A.locator('button',{hasText:'Changer le statut'}).click(); await A.waitForTimeout(1500);
ok((await main(A)).includes('somme des jalons') && sql(`select status from "Mission" where id='${fp}'`)==='OPEN','forfait : ACTIVE refusé quand jalons ≠ montant');
await A.fill('#ms-label','Recette et bascule'); await A.fill('#ms-amount','8000'); await A.fill('#ms-due',`${cur}-21`); await A.locator('button',{hasText:'Ajouter le jalon'}).click(); await A.waitForURL(/saved=milestone/);
await A.selectOption('select[name=status]','ACTIVE'); await A.locator('button',{hasText:'Changer le statut'}).click(); await A.waitForTimeout(1500);
ok(sql(`select status from "Mission" where id='${fp}'`)==='ACTIVE','forfait : ACTIVE accepté, jalons = montant');
// ---- 4. /finance: totals = sum of rows = validated days × rates (+ milestones due)
await A.goto(`${base}/finance?month=${prev}`);
const parse=s=>Number(s.replace(/[^\d,-]/g,'').replace(',','.'))*(s.includes('−')||s.trim().startsWith('-')?-1:1);
const rowsM=await A.locator('table tbody tr').evaluateAll(trs=>trs.map(tr=>[...tr.children].map(td=>td.textContent)));
const sumM=rowsM.reduce((t,r)=>t+parse(r[5]),0), sumD=rowsM.reduce((t,r)=>t+parse(r[2]),0);
const totM=parse(await A.locator('tfoot [data-total=margin]').textContent()), totD=parse(await A.locator('tfoot [data-total=days]').textContent());
ok(Math.abs(sumM-totM)<1 && Math.abs(sumD-totD)<0.01,`/finance : total = somme des lignes (marge ${totM} €, ${totD} j)`);
const [m0,m1]=[`${prev}-01`,`${cur}-01`];
const expected=Number(sql(`select coalesce(sum(case when m."billingType"='TIME_AND_MATERIALS' then e.days*s."sellRate" else 0 end),0) - coalesce(sum(e.days*case when c."contractType"='FREELANCE' then s."consultantRate" else c."dailyCost" end),0) from "ActivityEntry" e join "ActivityReport" r on r.id=e."reportId" join "Staffing" s on s.id=e."staffingId" join "Mission" m on m.id=s."missionId" join "Consultant" c on c.id=s."consultantId" where e.kind='BILLABLE' and r.status='VALIDATED' and e.date>='${m0}' and e.date<'${m1}'`))
  + Number(sql(`select coalesce(sum(amount),0) from "BillingMilestone" where status<>'CANCELLED' and "dueDate">='${m0}' and "dueDate"<'${m1}'`));
ok(Math.abs(expected-totM)<1,`/finance : total = jours validés × taux + jalons, recalculé en SQL (${expected} €)`);
bd=await main(A); ok(bd.includes("Chiffre d'affaires") && bd.includes('Intercontrat salariés') && await A.locator('.margin-chart .col').count()===8 && await A.locator('.bar-v--forecast').count()===4,'/finance : 4 KPI, 8 barres dont 4 de prévision');
await A.goto(`${base}/finance?period=quarter&month=${prev}`); ok((await main(A)).includes('T'),'/finance : vue trimestre');
await A.goto(`${base}/finance?month=${cur}`); ok((await main(A)).includes('Chloé Bernard') && !(await main(A)).includes('aucun jour sans mission'),'/finance : intercontrat de la salariée sans mission ce mois-ci');
// exports
const x1=await A.request.get(`${base}/finance/export?period=month&month=${prev}`); const wb=new ExcelJS.Workbook(); await wb.xlsx.load(await x1.body());
ok(x1.status()===200 && wb.worksheets[0].getRow(1).values.includes('Marge'),'export XLSX de /finance');
const x2=await A.request.get(`${base}/activity/export?month=${prev}`); const wb2=new ExcelJS.Workbook(); await wb2.xlsx.load(await x2.body()); const hdr=wb2.worksheets[0].getRow(1).values;
ok(['TJM vente','Coût jour',"Chiffre d'affaires",'Marge'].every(h=>hdr.includes(h)),'export F1 (admin) : colonnes taux, CA, coût, marge');
// ---- 5. roles on the mission page
const Co=await newPage(); await login(Co,'commercial@ortal.fr','commercial1234'); await Co.goto(`${base}/missions/${retail}`); bd=await main(Co);
ok(bd.includes('TJM client') && bd.includes('Taux de marge') && !bd.includes('Taux consultant') && !bd.includes('Coût ') && !/Marge\s*\d/.test(bd) && !bd.includes('720'),'commercial : TJM client et taux de marge, ni coût ni montant de marge');
sql(`update "User" set role='MANAGER' where email='commercial@ortal.fr'`);
await Co.goto(`${base}/missions/${retail}`); bd=await main(Co);
ok(!bd.includes('TJM client') && !bd.includes('Marge') && !bd.includes('900'),'manager d\'une autre mission : aucun taux ni marge');
sql(`update "Mission" set "managerId"=(select id from "User" where email='commercial@ortal.fr') where id='${retail}'`);
await Co.goto(`${base}/missions/${retail}`); bd=await main(Co); ok(bd.includes('TJM client') && !bd.includes('Taux consultant') && !bd.includes('Marge à date'),'manager de la mission : TJM client seulement');
sql(`update "User" set role='COMMERCIAL' where email='commercial@ortal.fr'; update "Mission" set "managerId"=(select id from "User" where email='admin@ortal.fr') where id='${retail}'`);
await Co.goto(`${base}/finance`); ok(!Co.url().includes('/finance'),'commercial : /finance réservé à l\'admin');
// ---- 6. C7 for ADMIN only
sql(`update "Staffing" set "sellRate"=null where id='${bobSt}'`);
await A.goto(`${base}/activity/${cur}?consultant=${ids['bob@ortal.fr']}`); ok((await main(A)).includes('Taux incomplets'),'C7 : visible par l\'admin');
const Bo=await newPage(); await login(Bo,'bob@ortal.fr','bob1234'); await Bo.goto(`${base}/activity/${cur}`); ok(!(await main(Bo)).includes('Taux incomplets'),'C7 : invisible pour le consultant');
await A.goto(`${base}/activity?month=${cur}`); ok((await A.locator('main tbody tr',{hasText:'Bob Dupont'}).textContent()).match(/Taux incomplets|jours vides/),'C7 : dans la colonne contrôles de la vue admin');
// ---- 7. employee daily cost on the profile (ADMIN only)
await A.goto(`${base}/profiles/${ids['chloe@ortal.fr']}/edit`); ok(await A.locator('#dailyCost').count()===1 && (await A.inputValue('#dailyCost'))==='380','profil salarié : coût journalier (admin)');
await A.goto(`${base}/profiles/${ids['alice@ortal.fr']}/edit`); ok(await A.locator('#dailyCost').count()===0 && await A.locator('#targetRate').count()===1,'profil freelance : TJM de référence, pas de coût journalier');
console.log(`${n-ko}/${n} OK`); console.log('errors',JSON.stringify(errs)); await b.close();
