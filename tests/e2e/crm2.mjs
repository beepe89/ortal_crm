import { chromium } from 'playwright';
const base='http://localhost:3999';
const b = await chromium.launch();
const errs=[]; let n=0, ko=0;
const ok=(c,m)=>{n++; if(!c) ko++; console.log((c?'OK  ':'FAIL')+' '+m);};
async function newPage(){ const p=await (await b.newContext()).newPage(); p.on('pageerror',e=>errs.push(e.message)); p.on('response',r=>{if(r.status()>=500) errs.push(r.status()+' '+r.url())}); return p; }
async function login(p,e,pw){ await p.goto(base+'/login'); await p.fill('#email',e); await p.fill('#password',pw); await p.click('.login-wrap form button'); await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:8000}).catch(()=>{}); }
const submit=async (p,sel)=>{ await p.locator(sel).click(); await p.waitForTimeout(1500); };
const errBox=async p=>(await p.locator('.error-box, .banner--danger').first().textContent().catch(()=>''))||'';
const body=p=>p.textContent('body');
const C='.shell-main ';

const A=await newPage(); await login(A,'admin@ortal.fr','admin1234');
// --- Comptes
await A.goto(base+'/accounts'); const rows=await A.locator(C+'tbody tr').allTextContents();
ok(rows.length===3 && rows.some(r=>r.includes('RetailCo')&&r.includes('Client')) && rows.some(r=>r.includes('Énergies du Sud')&&r.includes('Prospect')),'liste des comptes (seed)');
await A.goto(base+'/accounts?status=PROSPECT'); ok((await A.locator(C+'tbody tr').count())===1,'filtre prospects');
await A.goto(base+'/accounts/new'); await A.fill('#name','Atelier Bleu'); await A.fill('#siren','123'); await submit(A,C+'form button[type=submit]');
ok((await errBox(A)).includes('9 chiffres'),'SIREN invalide refusé');
await A.fill('#name','  retailco '); await submit(A,C+'form button[type=submit]');
ok((await errBox(A)).includes('existe déjà'),'doublon de nom (casse/espaces) refusé');
await A.fill('#name','Atelier Bleu'); await A.fill('#siren','732 829 320'); await A.fill('#sector','Industrie'); await submit(A,C+'form button[type=submit]');
const accUrl=A.url(); ok(/\/accounts\/[^/]+$/.test(accUrl) && (await body(A)).includes('Atelier Bleu') && (await body(A)).includes('732829320'),'compte créé (SIREN normalisé)');
const accId=accUrl.split('/').pop();
await A.click('summary:has-text("Ajouter un contact")'); await A.fill('#firstName','Lucie'); await A.fill('#lastName','Durand'); await A.fill('#jobTitle','DAF'); await A.fill('#email','L.Durand@atelier.example');
await submit(A,'form:has(#lastName) button[type=submit]');
ok((await body(A)).includes('Lucie Durand') && (await body(A)).includes('l.durand@atelier.example'),'contact ajouté');
await A.click('summary:has-text("Ajouter un contact")'); await A.fill('#firstName','Paul'); await A.fill('#lastName','Roy'); await submit(A,'form:has(#lastName) button[type=submit]');

// --- Opportunité via commercial
const Co=await newPage(); await login(Co,'commercial@ortal.fr','commercial1234');
await Co.goto(base+`/accounts/${accId}`); await Co.click('a:has-text("Nouvelle opportunité")'); await Co.waitForLoadState('networkidle');
ok((await Co.locator('#accountId').inputValue())===accId,'nouvelle opportunité : compte présélectionné');
await Co.fill('#title','Roll-out FI Atelier Bleu'); await submit(Co,C+'form button[type=submit]');
const oppUrl=Co.url(); ok(/\/opportunities\/c/.test(oppUrl),'opportunité créée sur le compte');
await Co.goto(base+`/accounts/${accId}`); ok((await body(Co)).includes('Prospect'),'compte encore prospect (opportunité en cours)');
await Co.goto(oppUrl);
await Co.selectOption('select[name=contactId]',{label:'Lucie Durand (DAF)'}); await Co.selectOption('select[name=role]','DECISION_MAKER'); await submit(Co,'form:has(select[name=role]) button[type=submit]');
ok((await Co.locator('tr',{hasText:'Lucie Durand'}).textContent()).includes('Décideur'),'contact associé à l\'opportunité avec rôle');
// contact d'un autre compte (forgé)
const retailContact = await (async()=>{ await A.goto(base+'/accounts'); await A.click(C+'a:has-text("RetailCo")'); await A.waitForLoadState('networkidle'); return (await A.locator(C+'a[href^="/contacts/"]').first().getAttribute('href')).split('/').pop(); })();
await Co.goto(oppUrl);
await Co.evaluate(id=>{const s=document.querySelector('select[name=contactId]'); const o=document.createElement('option'); o.value=id; o.text='x'; s.appendChild(o); s.value=id;}, retailContact);
await Co.selectOption('select[name=role]','BUYER'); await submit(Co,'form:has(select[name=role]) button[type=submit]');
ok((await errBox(Co)).includes('contact actif de ce compte'),'contact d\'un autre compte refusé');
await Co.goto(oppUrl); await Co.selectOption('select[name=stage]','WON'); await submit(Co,'form:has(select[name=stage]) button[type=submit]');
ok((await body(Co)).includes('Gagnée'),'étape changée en Gagnée');
await Co.goto(base+`/accounts/${accId}`); ok((await Co.locator('h1 + .badge, .badge').first().textContent())==='Client','opportunité gagnée -> compte devenu client');

// --- Mission
const oppId=oppUrl.split('/').pop();
await A.goto(base+'/missions/new'); await A.fill('#title','Roll-out FI'); await A.selectOption('#opportunityId',oppId);
const retailId=(await A.locator('#accountId option',{hasText:'RetailCo'}).getAttribute('value')); await A.selectOption('#accountId',retailId);
await A.fill('#startDate','2026-12-01'); await submit(A,C+'form button[type=submit]');
ok((await errBox(A)).includes('ne correspond pas'),'mission : compte incohérent avec l\'opportunité refusé');
await A.fill('#title','Roll-out FI'); await A.selectOption('#opportunityId',oppId); await A.fill('#startDate','2026-12-01'); await submit(A,C+'form button[type=submit]');
const misUrl=A.url(); ok(/\/missions\/c/.test(misUrl) && (await body(A)).includes('Atelier Bleu'),'mission créée, compte hérité de l\'opportunité');
await A.selectOption('select[name=contactId]',{label:'Paul Roy'}); await A.selectOption('select[name=role]','CLIENT_PM'); await submit(A,'form:has(select[name=role]) button[type=submit]');
ok((await A.locator('tr',{hasText:'Paul Roy'}).textContent()).includes('Chef de projet client'),'contact associé à la mission');
await A.goto(base+'/missions/new'); await A.fill('#title','Sans compte'); await A.fill('#startDate','2026-12-01'); await submit(A,C+'form button[type=submit]');
ok((await errBox(A)).includes('Choisis un compte'),'mission sans compte ni opportunité refusée');

// --- Contact : implication et départ
await A.goto(base+`/accounts/${accId}`); await A.click(C+'a:has-text("Lucie Durand")'); await A.waitForLoadState('networkidle');
ok((await body(A)).includes('Roll-out FI Atelier Bleu') && (await body(A)).includes('Décideur'),'fiche contact : implication listée');
await A.uncheck('input[name=active]'); await submit(A,C+'form button[type=submit]');
ok((await body(A)).includes('Contact enregistré'),'contact marqué parti');
await A.goto(misUrl); ok(!(await A.locator('select[name=contactId] option').allTextContents()).some(t=>t.includes('Lucie')),'contact parti non proposé');

// --- Création de compte depuis le formulaire d'opportunité
await Co.goto(base+'/opportunities/new'); await Co.click(C+'a:has-text("Nouveau compte")'); await Co.waitForLoadState('networkidle');
await Co.fill('#name','Nordic Foods'); await submit(Co,C+'form button[type=submit]');
ok(Co.url().includes('/opportunities/new?account=') && (await Co.locator('#accountId option:checked').textContent()).includes('Nordic Foods'),'nouveau compte -> retour au formulaire, présélectionné');

// --- Incentives
await A.goto(base+'/profiles'); await A.click(C+'a:has-text("Chloé Bernard")'); await A.waitForLoadState('networkidle');
const chloeUrl=A.url(); const chloeId=chloeUrl.split('/').pop().split('#')[0];
ok((await A.locator('#incentives tbody').textContent()).includes('Alice Martin'),'Chloé : lien mentor (Alice) affiché');
const addLink=async (type,sponsor,share,start)=>{ await A.goto(chloeUrl); await A.click('summary:has-text("Ajouter un lien")'); await A.selectOption('#type',type); await A.selectOption('#sponsorId',{label:sponsor}); if(start) await A.fill('#sp-start',start); if(share) await A.fill('#sharePercent',String(share)); await submit(A,'form:has(#sponsorId) button[type=submit]'); };
await addLink('MENTOR','Bob Dupont — Expert fonctionnel MM',96);
ok((await errBox(A)).includes('dépasseraient 100'),'parts cumulées > 100 % refusées');
await addLink('MENTOR','Alice Martin — Cheffe de projet S/4HANA',10);
ok((await errBox(A)).includes('déjà un lien'),'doublon référent/type/période refusé');
await addLink('MENTOR','Bob Dupont — Expert fonctionnel MM',50);
ok((await errBox(A))==='' && (await A.locator('#incentives tbody tr').count())===2,'lien mentor Bob 50 % ajouté');
await A.goto(chloeUrl); await A.waitForLoadState('networkidle'); await A.click('summary:has-text("Ajouter un lien")'); await A.selectOption('#type','AUTRE');
await A.evaluate(id=>{const s=document.querySelector('#sponsorId'); const o=document.createElement('option'); o.value=id; o.text='moi'; s.appendChild(o); s.value=id;}, chloeId);
await submit(A,'form:has(#sponsorId) button[type=submit]');
ok((await errBox(A)).includes('propre référent'),'auto-référence refusée');
await A.goto(chloeUrl); const bobRow=A.locator('#incentives tbody tr',{hasText:'Bob Dupont'});
await bobRow.locator('input[name=endDate]').fill('2026-12-31'); await bobRow.locator('button',{hasText:'Clore'}).click(); await A.waitForTimeout(1500);
ok((await A.locator('#incentives tbody tr',{hasText:'Bob Dupont'}).textContent()).includes('31/12/2026'),'lien clos à une date');

await A.goto(base+'/incentives'); const inc=await body(A);
ok(inc.includes('Alice Martin') && inc.includes('Bob Dupont') && inc.includes('Chloé Bernard'),'vue incentives : liens en vigueur aujourd\'hui');
await A.goto(base+'/incentives?date=2027-01-15'); const aliceGroup=await A.locator('.panel',{has:A.locator('h2 a',{hasText:'Alice Martin'})}).textContent();
ok(aliceGroup.includes('Chloé') && !aliceGroup.includes('Bob Dupont'),'vue au 15/01/2027 : lien apporteur expiré exclu');
await A.goto(base+'/incentives?date=2027-01-15&type=APPORTEUR'); ok((await body(A)).includes('Aucun lien'),'filtre par type');

// --- Visibilité
const Bo=await newPage(); await login(Bo,'bob@ortal.fr','bob1234');
await Bo.goto(chloeUrl); ok(await Bo.locator('#incentives').count()===0,'un consultant ne voit pas les incentives des autres');
await Bo.goto(base+'/profiles'); await Bo.waitForURL(/\/profiles\/c/); await Bo.waitForLoadState('networkidle');
ok((await Bo.locator('#incentives').textContent()).includes('Apporteur') && await Bo.locator('#incentives summary').count()===0,'il voit les siens, sans pouvoir les modifier');
await Bo.goto(base+'/incentives'); ok(Bo.url().endsWith('/dashboard'),'/incentives interdit aux consultants');
ok(await Bo.locator('nav a',{hasText:'Incentives'}).count()===0 && await Bo.locator('nav a',{hasText:'Comptes'}).count()===0 && await Bo.locator('nav a',{hasText:'Mon activité'}).count()===1,'navigation consultant');
await Bo.goto(base+`/accounts/${accId}`); ok(await Bo.locator('summary').count()===0,'consultant : comptes en lecture seule');

// --- Suppression (admin) et audit
await A.goto(chloeUrl); await A.locator('#incentives tbody tr',{hasText:'Bob Dupont'}).locator('button',{hasText:'Supprimer'}).click(); await A.waitForTimeout(1500);
ok(!(await A.locator('#incentives tbody').textContent()).includes('Bob Dupont'),'lien supprimé (admin)');

console.log(`\n${n-ko}/${n} OK`); console.log('errors',errs); await b.close();
