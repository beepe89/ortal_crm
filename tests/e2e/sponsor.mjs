import { chromium } from 'playwright';
import { execSync } from 'child_process';
const base='http://localhost:3999', FX=process.cwd() + '/tests/fixtures/cv/';
const sql=q=>execSync(`SESSION_SECRET=x POSTGRES_PASSWORD=testpw docker compose -p ortaltest exec -T db psql -U ortal -d ortal_crm -Atc ${JSON.stringify(q)}`).toString().trim();
const b=await chromium.launch(); const errs=[]; let n=0, ko=0;
const ok=(c,m)=>{n++; if(!c) ko++; console.log((c?'OK  ':'FAIL')+' '+m);};
async function newPage(){ const p=await (await b.newContext()).newPage(); p.on('pageerror',e=>errs.push(e.message)); p.on('response',r=>{if(r.status()>=500) errs.push(r.status()+' '+r.url())}); return p; }
async function login(p,e,pw){ await p.goto(base+'/login'); await p.fill('#email',e); await p.fill('#password',pw); await p.click('.login-wrap form button'); await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:8000}).catch(()=>{}); }
const body=p=>p.textContent('main');
const ids=Object.fromEntries(sql(`select u.email, c.id from "Consultant" c join "User" u on u.id=c."userId"`).split('\n').map(l=>l.split('|')));
const alice=ids['alice@ortal.fr'];
const uid=e=>sql(`select id from "User" where email='${e}'`);
const save=async p=>{ await p.locator('main form button[type=submit]').last().click(); await p.waitForURL(/saved=1|error=/); await p.waitForLoadState('networkidle'); };

const A=await newPage(); await login(A,'admin@ortal.fr','admin1234');
await A.goto(`${base}/profiles/${alice}`); ok((await body(A)).includes('Parrain Ortal : aucun'),'fiche : pas de parrain au départ');
await A.goto(`${base}/profiles/${alice}/edit`);
const groups=await A.locator('#sponsorUserId optgroup').evaluateAll(gs=>gs.map(g=>g.label));
ok(['Administrateur','Commercial','Consultant'].every(g=>groups.includes(g)),'choix groupés par rôle (admin, commercial, consultants…)');
ok(await A.locator(`#sponsorUserId option[value="${uid('alice@ortal.fr')}"]`).count()===0,'le consultant lui-même n\'est pas proposé');
await A.selectOption('#sponsorUserId',uid('commercial@ortal.fr')); await save(A);
let bd=await body(A); ok(bd.includes('Parrain Ortal : Claire Commercial') && bd.includes('commercial'),'parrain affiché sur la fiche avec son rôle');
ok(sql(`select count(*) from "AuditLog" where action='consultant.update' and details::text like '%sponsorUserId%Claire Commercial%'`)==='1','changement tracé dans l\'historique');
await A.goto(`${base}/profiles`); ok((await A.locator('tr',{hasText:'Alice Martin'}).textContent()).includes('Claire Commercial'),'colonne Parrain dans la liste');
// a consultant as sponsor
await A.goto(`${base}/profiles/${alice}/edit`); await A.selectOption('#sponsorUserId',uid('bob@ortal.fr')); await save(A);
ok((await body(A)).includes('Parrain Ortal : Bob Dupont'),'un autre consultant peut être parrain');
// forged: self and deactivated
await A.goto(`${base}/profiles/${alice}/edit`); await A.evaluate(v=>{const s=document.querySelector('#sponsorUserId'); const o=document.createElement('option'); o.value=v; s.appendChild(o); s.value=v;}, uid('alice@ortal.fr')); await save(A);
ok((await A.locator('.error-box, .banner--danger').first().textContent()).includes('propre parrain'),'propre parrain refusé');
// clear
await A.goto(`${base}/profiles/${alice}/edit`); await A.selectOption('#sponsorUserId',''); await save(A);
ok((await body(A)).includes('Parrain Ortal : aucun'),'parrain retiré');
// consultant sees it read-only
await A.goto(`${base}/profiles/${alice}/edit`); await A.selectOption('#sponsorUserId',uid('admin@ortal.fr')); await save(A);
const C=await newPage(); await login(C,'alice@ortal.fr','alice1234'); await C.goto(`${base}/profiles/${alice}`);
ok((await body(C)).includes('Parrain Ortal : Admin Ortal'),'consultante : voit son parrain');
await C.goto(`${base}/profiles/${alice}/edit`); ok(!C.url().endsWith('/edit'),'consultante : ne peut pas le changer');
console.log(`\n${n-ko}/${n} OK`); console.log('errors',errs); await b.close();
