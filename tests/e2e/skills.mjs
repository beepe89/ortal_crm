import { chromium } from 'playwright';
import { execSync } from 'child_process';
const base='http://localhost:3999', FX=process.cwd() + '/tests/fixtures/cv/';
const sql=q=>execSync(`SESSION_SECRET=x POSTGRES_PASSWORD=testpw docker compose -p ortaltest exec -T db psql -U ortal -d ortal_crm -Atc ${JSON.stringify(q)}`).toString().trim();
const b=await chromium.launch(); const errs=[]; let n=0, ko=0;
const ok=(c,m)=>{n++; if(!c) ko++; console.log((c?'OK  ':'FAIL')+' '+m);};
async function newPage(){ const p=await (await b.newContext()).newPage(); p.on('pageerror',e=>errs.push(e.message)); p.on('response',r=>{if(r.status()>=500) errs.push(r.status()+' '+r.url())}); return p; }
async function login(p,e,pw){ await p.goto(base+'/login'); await p.fill('#email',e); await p.fill('#password',pw); await p.click('.login-wrap form button'); await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:8000}).catch(()=>{}); }
const body=p=>p.textContent('main');
const sid=name=>sql(`select id from "Skill" where name='${name}'`);
const row=(p,name)=>p.locator('tr',{has:p.locator('td strong',{hasText:new RegExp('^'+name.replace(/[/()]/g,m=>'\\'+m)+'$')})});
// reload a clean URL first, so each waitForURL(/saved=|error=/) sees the new redirect
const open=async(p,name)=>{ await p.goto(base+'/admin/skills'); await row(p,name).locator('summary').click(); };
const alice=sql(`select c.id from "Consultant" c join "User" u on u.id=c."userId" where u.email='alice@ortal.fr'`);
const lvl=name=>sql(`select cs.level from "ConsultantSkill" cs join "Skill" s on s.id=cs."skillId" where cs."consultantId"='${alice}' and s.name='${name}'`);

const A=await newPage(); await login(A,'admin@ortal.fr','admin1234');
await A.goto(base+'/admin/users'); await A.click('a:has-text("Catalogue des compétences")'); await A.waitForURL('**/admin/skills');
ok((await body(A)).includes('Catalogue des compétences') && await A.locator('section[aria-label="S/4HANA"] tbody tr').count()===4,'page catalogue groupée par catégorie');

// recategorise + rename keeps the old name as alias
await open(A,'ABAP'); await A.fill(`#cat-${sid('ABAP')}`,'Développement'); await A.fill(`#name-${sid('ABAP')}`,'ABAP / RAP'); await row(A,'ABAP').locator('button',{hasText:'Enregistrer'}).click(); await A.waitForURL(/saved=/); await A.locator('.banner--success').waitFor();
ok(sql(`select category from "Skill" where name='ABAP / RAP'`)==='Développement' && await A.locator('section[aria-label="Développement"]').count()===1,'catégorie nouvelle et renommage');
ok(sql(`select count(*) from "SkillAlias" where alias='abap'`)==='1','ancien nom gardé comme synonyme');

// alias
await open(A,'S/4HANA SD (ventes)'); await A.fill(`#alias-${sid('S/4HANA SD (ventes)')}`,'SAP SD-LE'); await row(A,'S/4HANA SD (ventes)').locator('button',{hasText:'Ajouter'}).click(); await A.waitForURL(/saved=/); await A.locator('.banner--success').waitFor();
ok((await row(A,'S/4HANA SD (ventes)').textContent()).includes('sap sd-le'),'synonyme ajouté');
await open(A,'SAP BTP'); await A.fill(`#alias-${sid('SAP BTP')}`,'SAP SD-LE'); await row(A,'SAP BTP').locator('button',{hasText:'Ajouter'}).click(); await A.waitForURL(/error=/); await A.locator('.banner--danger').waitFor();
ok((await body(A)).includes('déjà un synonyme de S/4HANA SD'),'synonyme en double refusé');
await open(A,'SAP BTP'); await A.fill(`#name-${sid('SAP BTP')}`,'SAP-Fiori/UX'); await row(A,'SAP BTP').locator('button',{hasText:'Enregistrer'}).click(); await A.waitForURL(/error=/); await A.locator('.banner--danger').waitFor();
ok((await body(A)).includes('existe déjà'),'renommage vers un nom existant refusé');
// remove alias
await A.goto(base+'/admin/skills'); await row(A,'S/4HANA SD (ventes)').locator('button[aria-label="Retirer le synonyme sap sd-le"]').click(); await A.waitForURL(/saved=/); await A.locator('.banner--success').waitFor();
ok(sql(`select count(*) from "SkillAlias" where alias='sap sd-le'`)==='0','synonyme retiré');

// merge: Alice has Fiori (Confirmé) and not BTP
const before=lvl('SAP Fiori / UX'); const nSkills=sql(`select count(*) from "Skill"`);
await open(A,'SAP Fiori / UX'); await A.selectOption(`#merge-${sid('SAP Fiori / UX')}`,sid('SAP BTP')); await row(A,'SAP Fiori / UX').locator('button',{hasText:'Fusionner'}).click(); await A.waitForURL(/saved=/); await A.locator('.banner--success').waitFor();
ok(sql(`select count(*) from "Skill" where name='SAP Fiori / UX'`)==='0' && Number(sql(`select count(*) from "Skill"`))===Number(nSkills)-1,'compétence fusionnée supprimée');
ok(lvl('SAP BTP')===before && sql(`select count(*) from "SkillAlias" a join "Skill" s on s.id=a."skillId" where s.name='SAP BTP' and a.alias='sap fiori / ux'`)==='1','profil reporté au même niveau, nom gardé en synonyme');
// merge keeps the higher level when both exist
const fi=lvl('S/4HANA Finance (FI)'), pm=lvl('Gestion de projet SAP');
await open(A,'Gestion de projet SAP'); await A.selectOption(`#merge-${sid('Gestion de projet SAP')}`,sid('S/4HANA Finance (FI)')); await row(A,'Gestion de projet SAP').locator('button',{hasText:'Fusionner'}).click(); await A.waitForURL(/saved=/); await A.locator('.banner--success').waitFor();
ok(lvl('S/4HANA Finance (FI)')===String(Math.max(Number(fi),Number(pm))),'fusion : niveau le plus haut gardé');
ok(sql(`select count(*) from "OpportunitySkill" os join "Skill" s on s.id=os."skillId" where s.name='Gestion de projet SAP'`)==='0','besoins des opportunités reportés');

// delete only when unused
ok(await row(A,'S/4HANA Finance (FI)').locator('button',{hasText:'Supprimer'}).count()===0,'pas de suppression pour une compétence utilisée');
const unused=sql(`select s.name from "Skill" s where not exists(select 1 from "ConsultantSkill" where "skillId"=s.id) and not exists(select 1 from "OpportunitySkill" where "skillId"=s.id) limit 1`);
await open(A,unused); await row(A,unused).locator('button',{hasText:'Supprimer'}).click(); await A.waitForURL(/saved=/); await A.locator('.banner--success').waitFor();
ok(sql(`select count(*) from "Skill" where name='${unused}'`)==='0','compétence inutilisée supprimée');
ok(Number(sql(`select count(*) from "AuditLog" where action like 'skill.%'`))>=6,'actions journalisées');

// rights
const C=await newPage(); await login(C,'alice@ortal.fr','alice1234'); await C.goto(base+'/admin/skills');
ok(!C.url().includes('/admin/skills'),'consultante : pas d\'accès au catalogue');
console.log(`\n${n-ko}/${n} OK`); console.log('errors',errs); await b.close();
