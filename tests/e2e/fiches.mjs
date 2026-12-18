import { chromium } from 'playwright';
const base='http://localhost:3999';
const b=await chromium.launch(); const errs=[]; let n=0, ko=0;
const ok=(c,m)=>{n++; if(!c) ko++; console.log((c?'OK  ':'FAIL')+' '+m);};
async function newPage(){ const p=await (await b.newContext()).newPage(); p.on('pageerror',e=>errs.push(e.message)); p.on('response',r=>{if(r.status()>=500) errs.push(r.status()+' '+r.url())}); return p; }
async function login(p,e,pw){ await p.goto(base+'/login'); await p.fill('#email',e); await p.fill('#password',pw); await p.click('.login-wrap form button'); await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:8000}).catch(()=>{}); }
const C='.shell-main ';
const save=async (p,sel=C+'form button[type=submit]')=>{ await p.locator(sel).last().click(); await p.waitForTimeout(1500); };
const err=async p=>(await p.locator('.error-box, .banner--danger').first().textContent().catch(()=>''))||'';
const body=p=>p.textContent('.shell-main');
const hist=async p=>(await p.locator('.panel',{has:p.locator('h2',{hasText:/^Historique$/})}).textContent()).replace(/[  ]/g,' ');

const A=await newPage(); await login(A,'admin@ortal.fr','admin1234');
// ---- Profil
await A.goto(base+'/profiles'); await A.click(C+'a:has-text("Alice Martin")'); await A.waitForLoadState('networkidle');
const prof=A.url().split('?')[0];
ok((await body(A)).includes('· Senior'),'séniorité affichée avec son libellé');
await A.click('.page-head a.btn:text-is("Modifier"), a.btn:text-is("Modifier")'); await A.waitForURL('**/edit');
ok(A.url().endsWith('/edit') && await A.locator('#title').inputValue()==='Cheffe de projet S/4HANA' && await A.locator('#targetRate').inputValue()==='900','formulaire profil pré-rempli');
await A.fill('#title','Directrice de projet S/4HANA'); await A.selectOption('#seniority','MANAGER'); await A.fill('#location','Lyon'); await A.fill('#targetRate','950');
const sid=async n=>(await A.locator('label',{hasText:n}).first().getAttribute('for'));
await A.uncheck('#'+await sid('SAP Fiori')); const abap=await sid('ABAP'); await A.check('#'+abap); await A.selectOption(`select[name="level-${abap.replace('skill-','')}"]`,'2');
await save(A);
let bd=await body(A);
ok(A.url().includes('saved=1') && bd.includes('Profil enregistré') && bd.includes('Directrice de projet S/4HANA') && bd.includes('950') && bd.includes('Lyon'),'profil enregistré');
ok(bd.includes('ABAP') && !bd.includes('SAP Fiori'),'compétences mises à jour');
let h=await hist(A); ok(h.includes('TJM de référence : 900 € → 950 €') && h.includes('séniorité : Senior → Manager') && h.includes('Compétences modifiées'),'historique : TJM, séniorité, compétences');
await A.goto(prof+'/edit'); await A.evaluate(()=>{const i=document.querySelector('#targetRate'); i.removeAttribute('min'); i.value='-5';}); await save(A);
ok(A.url().includes('/edit') && (await err(A)).includes('TJM'),'TJM négatif refusé');
// certifications
await A.goto(prof); await A.click('summary:has-text("Ajouter une certification")'); await A.fill('#cert-name','SAP Certified Associate – S/4HANA Finance'); await A.fill('#cert-issuer','SAP'); await A.fill('#cert-date','2025-06-15');
await save(A,'form:has(#cert-name) button[type=submit]');
ok((await body(A)).includes('SAP Certified Associate') && (await body(A)).includes('15/06/2025'),'certification ajoutée');
await A.locator('tr',{hasText:'SAP Certified Associate'}).locator('button',{hasText:'Retirer'}).click(); await A.waitForTimeout(1500);
ok(!(await A.locator('.panel',{has:A.locator('h2',{hasText:'Certifications'})}).textContent()).includes('SAP Certified Associate'),'certification retirée');
// expériences
await A.click('summary:has-text("Ajouter une expérience")'); await A.fill('#exp-title','Déploiement FI'); await A.fill('#exp-client','Acme'); await A.fill('#exp-start','2024-05-01'); await A.fill('#exp-end','2024-01-01');
await save(A,'form:has(#exp-title) button[type=submit]'); ok((await err(A)).includes('postérieure'),'expérience : fin avant début refusée');
await A.click('summary:has-text("Ajouter une expérience")'); await A.fill('#exp-title','Déploiement FI'); await A.fill('#exp-client','Acme'); await A.fill('#exp-start','2024-01-01'); await A.fill('#exp-end','2024-06-30');
await save(A,'form:has(#exp-title) button[type=submit]');
ok((await body(A)).includes('Déploiement FI') && (await body(A)).includes('Acme'),'expérience ajoutée');
await A.locator('tr',{hasText:'Déploiement FI'}).locator('button',{hasText:'Retirer'}).click(); await A.waitForTimeout(1500);
h=await hist(A); ok(h.includes('Certification ajoutée') && h.includes('Certification retirée') && h.includes('Expérience ajoutée') && h.includes('Expérience retirée'),'historique : certifications et expériences');

// ---- Mission avec jours déclarés (compte figé)
await A.goto(base+'/missions'); await A.click(C+'a:has-text("Cadrage migration")'); await A.waitForLoadState('networkidle');
const mis=A.url().split('?')[0];
await A.click('a:has-text("Modifier la mission")'); await A.waitForURL('**/edit');
ok((await body(A)).includes('figés') && await A.locator('#accountId-locked').isDisabled(),'compte figé : jours déjà déclarés');
await A.fill('#title','Cadrage S/4HANA RetailCo — lot 1'); await A.fill('#budget','150000'); await A.fill('#endDate','2027-06-30');
await save(A);
bd=await body(A); ok(A.url().includes('saved=1') && bd.includes('Mission enregistrée') && bd.includes('Cadrage S/4HANA RetailCo — lot 1') && bd.includes('150'),'mission enregistrée');
await A.selectOption('select[name=status]','ON_HOLD'); await A.locator('form:has(select[name=status]) button').click(); await A.waitForTimeout(1500);
h=await hist(A); ok(h.includes('budget : 120 000 € → 150 000 €') && h.includes('fin : — → 30/06/2027') && h.includes('statut : Active → En pause'),'historique mission : budget, fin, statut');
await A.goto(mis+'/edit'); const ener=await (async()=>{ await A.goto(base+'/accounts'); await A.click(C+'a:has-text("Énergies du Sud")'); await A.waitForLoadState('networkidle'); return A.url().split('/').pop(); })();
await A.goto(mis+'/edit'); await A.evaluate(v=>{document.querySelector('input[type=hidden][name=accountId]').value=v; document.querySelector('input[type=hidden][name=opportunityId]').value='';}, ener); await save(A);
ok((await err(A)).includes('ne peuvent plus changer'),'changement de compte forgé refusé (jours déclarés)');
await A.goto(mis+'/edit'); await A.fill('#endDate','2020-01-01'); await save(A); ok((await err(A)).includes('postérieure'),'mission : fin avant début refusée');
// ---- Mission sans jours : changement de compte, contacts retirés
await A.goto(base+'/missions/new'); await A.fill('#title','Run TMA'); await A.selectOption('#accountId',{label:'RetailCo'}); await A.fill('#startDate','2027-01-01'); await save(A);
const m2=A.url().split('?')[0];
await A.selectOption('select[name=contactId]',{index:1}); await A.selectOption('select[name=role]','CLIENT_PM'); await A.locator('form:has(select[name=role]) button[type=submit]').click(); await A.waitForTimeout(1500);
await A.goto(m2+'/edit'); ok((await body(A)).includes('retire les 1 contact'),'avertissement : contacts de l\'ancien compte');
await A.selectOption('#accountId',{label:'Énergies du Sud'}); await save(A);
bd=await body(A); ok(bd.includes('Énergies du Sud') && bd.includes('Aucun contact associé'),'compte changé, contacts retirés');
await A.goto(m2+'/edit'); const opp=await A.locator('#opportunityId option',{hasText:'RetailCo'}).first().getAttribute('value'); await A.selectOption('#opportunityId',opp); await A.selectOption('#accountId',{label:'Énergies du Sud'}); await save(A);
ok((await err(A)).includes('ne correspond pas'),'opportunité d\'un autre compte refusée');

// ---- Droits
const Cs=await newPage(); await login(Cs,'alice@ortal.fr','alice1234');
await Cs.goto(prof); ok(await Cs.locator('.page-head a.btn:text-is("Modifier"), a.btn:text-is("Modifier")').count()===0 && await Cs.locator('summary:has-text("Ajouter une")').count()===0,'consultant : profil en lecture seule');
await Cs.goto(prof+'/edit'); ok(Cs.url().endsWith('/dashboard'),'consultant : édition du profil interdite');
await Cs.goto(mis); ok(await Cs.locator('a:has-text("Modifier la mission")').count()===0,'consultant : pas de bouton Modifier la mission');
await Cs.goto(mis+'/edit'); ok(Cs.url().endsWith('/dashboard'),'consultant : édition de mission interdite');

// ---- Tutoiement
await A.goto(base+'/admin/users?q=admin@'); await A.click(C+'a:has-text("Admin Ortal")'); await A.waitForLoadState('networkidle');
bd=await body(A); ok(bd.includes('Tu ne peux pas désactiver ton propre compte') && bd.includes('Pour ton propre compte'),'tutoiement (console admin)');
ok(!/\b(vous|votre|vos)\b/i.test(bd),'aucun vouvoiement sur la page');
console.log(`\n${n-ko}/${n} OK`); console.log('errors',errs); await b.close();
