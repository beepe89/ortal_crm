import { chromium } from 'playwright';
const base='http://localhost:3999';
const b = await chromium.launch();
const errs=[]; let n=0, ko=0;
const ok=(c,m)=>{n++; if(!c) ko++; console.log((c?'OK  ':'FAIL')+' '+m);};
async function newPage(){ const ctx=await b.newContext(); const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message)); p.on('response',r=>{if(r.status()>=500) errs.push(r.status()+' '+r.url())}); return p; }
async function login(p,e,pw){ await p.goto(base+'/login'); await p.fill('#email',e); await p.fill('#password',pw); await p.click('form:has(#email) button'); await p.waitForTimeout(1500); return p.url().replace(base,''); }
const txt=p=>p.textContent('body');
const errBox=async p=>(await p.locator('.error-box, .banner--danger').first().textContent().catch(()=>''))||'';

// ---- Admin : liste
const A=await newPage();
ok((await login(A,'admin@ortal.fr','admin1234'))==='/dashboard','login admin');
ok(await A.locator('nav a',{hasText:'Administration'}).count()===1,'lien Administration visible pour admin');
await A.goto(base+'/admin/users');
ok((await A.locator('tbody tr').count())===5,'liste : 5 comptes actifs');
await A.goto(base+'/admin/users?q=ali'); ok((await A.locator('tbody tr').count())===1,'recherche "ali" -> 1');
await A.goto(base+'/admin/users?role=CONSULTANT&status=all'); ok((await A.locator('tbody tr').count())===3,'filtre rôle consultant -> 3');

// ---- Création
await A.goto(base+'/admin/users/new');
await A.fill('#name','Eva Test'); await A.fill('#email','eva@ortal.fr'); await A.selectOption('#role','CONSULTANT'); await A.fill('#title','Consultante FI');
await A.click('.shell-main form button[type=submit], .login-wrap form button[type=submit]'); await A.waitForSelector('[data-testid=temp-password]',{timeout:8000}).catch(()=>{});
const evaPw1=(await A.locator('[data-testid=temp-password]').textContent().catch(()=>''))?.trim();
ok(evaPw1 && evaPw1.length===14,'compte créé, mot de passe temporaire affiché');
await A.goto(base+'/admin/users/new');
await A.fill('#name','Doublon'); await A.fill('#email','EVA@ortal.fr'); await A.uncheck('input[name=withProfile]'); await A.click('.shell-main form button[type=submit], .login-wrap form button[type=submit]'); await A.waitForTimeout(1200);
ok((await errBox(A)).includes('existe déjà'),'email en double refusé');
await A.goto(base+'/admin/users?q=eva'); await A.click('.shell-main a:has-text("Eva Test")'); await A.waitForTimeout(1500);
const evaUrl=A.url(); ok((await txt(A)).includes('Consultante FI'),'fiche Eva : profil consultant créé');

// ---- Première connexion Eva : changement imposé
const E=await newPage();
ok((await login(E,'eva@ortal.fr',evaPw1))==='/account/password','Eva redirigée vers changement de mot de passe');
await E.goto(base+'/activity'); ok(E.url().endsWith('/account/password'),'impossible de naviguer avant de changer le mot de passe');
await E.fill('#current','mauvais'); await E.fill('#next','NouveauMdp2026'); await E.fill('#confirm','NouveauMdp2026'); await E.click('.shell-main form button[type=submit], .login-wrap form button[type=submit]'); await E.waitForTimeout(1500);
ok((await errBox(E)).includes('actuel est incorrect'),'mauvais mot de passe actuel refusé');
await E.fill('#current',evaPw1); await E.fill('#next','court'); await E.fill('#confirm','court');
await E.evaluate(()=>document.querySelectorAll('input').forEach(i=>i.removeAttribute('minlength'))); await E.click('.shell-main form button[type=submit], .login-wrap form button[type=submit]'); await E.waitForTimeout(1500);
ok((await errBox(E)).includes('au moins 10'),'mot de passe trop court refusé (côté serveur)');
await E.fill('#current',evaPw1); await E.fill('#next','NouveauMdp2026'); await E.fill('#confirm','NouveauMdp2026'); await E.click('.shell-main form button[type=submit], .login-wrap form button[type=submit]'); await E.waitForURL('**/dashboard**',{timeout:8000}).catch(()=>{});
ok(E.url().includes('/dashboard') && (await txt(E)).includes('Mot de passe mis à jour'),'mot de passe changé -> tableau de bord');
await E.goto(base+'/admin/users'); ok(E.url().endsWith('/dashboard'),'consultante : /admin/users interdit');
ok(await E.locator('nav a',{hasText:'Administration'}).count()===0,'pas de lien Administration pour consultant');

// ---- Changement de rôle + audit
await A.goto(evaUrl); await A.selectOption('#role','MANAGER'); await A.locator('form:has(#role) button[type=submit]').click(); await A.waitForTimeout(1500);
await A.reload(); ok((await txt(A)).includes('Consultant → Manager'),'rôle changé et tracé dans l\'historique');

// ---- Reset mot de passe : sessions révoquées
await A.locator('button',{hasText:'Réinitialiser le mot de passe'}).click(); await A.waitForSelector('[data-testid=temp-password]',{timeout:8000}).catch(()=>{});
const evaPw2=(await A.locator('[data-testid=temp-password]').textContent().catch(()=>''))?.trim();
ok(evaPw2 && evaPw2!==evaPw1,'reset : nouveau mot de passe temporaire');
await E.goto(base+'/dashboard'); ok(E.url().endsWith('/login'),'session Eva révoquée après reset');
ok((await login(E,'eva@ortal.fr','NouveauMdp2026')).startsWith('/login?error'),'ancien mot de passe refusé');
ok((await login(E,'eva@ortal.fr',evaPw2))==='/account/password','nouveau temporaire -> changement imposé');

// ---- Désactivation
await A.reload(); await A.locator('button',{hasText:'Désactiver le compte'}).click(); await A.waitForTimeout(1500);
ok((await txt(A)).includes('Réactiver le compte'),'compte désactivé');
await E.goto(base+'/dashboard'); ok(E.url().endsWith('/login'),'session Eva fermée à la désactivation');
await login(E,'eva@ortal.fr',evaPw2); ok((await errBox(E)).includes('désactivé'),'connexion refusée : compte désactivé');
await A.goto(base+'/missions'); const mhref=await A.locator('a[href^="/missions/c"]').first().getAttribute('href'); await A.goto(base+mhref);
ok(!(await A.locator('#consultantId option').allTextContents()).some(t=>t.includes('Eva')),'Eva désactivée absente du staffing');
await A.goto(evaUrl); await A.locator('button',{hasText:'Réactiver le compte'}).click(); await A.waitForTimeout(1500);
ok((await txt(A)).includes('Désactiver le compte'),'compte réactivé');
const hist=await A.locator('table').last().textContent();
ok(['Compte créé','Profil consultant créé','Rôle changé','Mot de passe réinitialisé','Compte désactivé','Compte réactivé'].every(s=>hist.includes(s)),'historique complet');

// ---- Garde-fous sur soi-même
await A.goto(base+'/admin/users?q=admin@'); await A.click('.shell-main a:has-text("Admin Ortal")'); await A.waitForTimeout(1500);
ok((await txt(A)).includes('Tu ne peux pas désactiver ton propre compte'),'pas d\'auto-désactivation');
await A.selectOption('#role','CONSULTANT'); await A.locator('form:has(#role) button[type=submit]').click(); await A.waitForTimeout(1500);
ok((await errBox(A)).includes('propres droits'),'pas d\'auto-rétrogradation');

// ---- Élévation de privilèges via profil consultant (manager)
// Eva est manager et réactivée : changer son mot de passe puis tenter de créer un admin
await login(E,'eva@ortal.fr',evaPw2);
await E.fill('#current',evaPw2); await E.fill('#next','EvaManager2026'); await E.fill('#confirm','EvaManager2026'); await E.click('.shell-main form button[type=submit], .login-wrap form button[type=submit]'); await E.waitForURL('**/dashboard**');
await E.goto(base+'/profiles/new');
ok(await E.locator('select#role').count()===0,'manager : pas de choix de rôle');
const skillCount = await E.locator('input[type=checkbox]').count();
await E.fill('#name','Pirate'); await E.fill('#email','pirate@ortal.fr'); await E.fill('#password','motdepasse123'); await E.fill('#title','X');
await E.evaluate(()=>{const f=document.querySelector('form'); const i=document.createElement('input'); i.type='hidden'; i.name='role'; i.value='ADMIN'; f.appendChild(i);});
await E.locator('.shell-main form button[type=submit], .login-wrap form button[type=submit]').click(); await E.waitForTimeout(1500);
await A.goto(base+'/admin/users?q=pirate&status=all'); const prow=await A.locator('tbody tr').first().textContent();
ok(prow.includes('Pirate') && prow.includes('Consultant') && !prow.includes('Administrateur'),'rôle ADMIN forcé par un manager -> créé en Consultant');

// ---- Validation des formulaires
await A.goto(base+'/missions/new'); await A.fill('#title','M'); await A.selectOption('#accountId',{label:'RetailCo'}); await A.fill('#startDate','2026-12-10'); await A.fill('#endDate','2026-12-01');
await A.locator('.shell-main form button[type=submit], .login-wrap form button[type=submit]').click(); await A.waitForTimeout(1500);
ok((await errBox(A)).includes('postérieure'),'mission : fin avant début refusée proprement');
await A.goto(base+'/opportunities/new'); await A.fill('#title','O'); await A.selectOption('#accountId',{label:'RetailCo (Client)'});
await A.evaluate(()=>{const p=document.querySelector('#probability'); p.removeAttribute('max'); p.removeAttribute('min'); p.value='150';});
await A.locator('.shell-main form button[type=submit], .login-wrap form button[type=submit]').click(); await A.waitForTimeout(1500);
ok((await errBox(A)).includes('probabilité'),'opportunité : probabilité 150 refusée proprement');

// ---- Limitation des tentatives
const R=await newPage(); for(let i=0;i<8;i++) await login(R,'bob@ortal.fr','faux'+i);
await login(R,'bob@ortal.fr','bob1234'); ok((await errBox(R)).includes('Trop de tentatives'),'blocage après 8 échecs (même avec le bon mot de passe)');

console.log(`\n${n-ko}/${n} OK`); console.log('errors',errs); await b.close();
