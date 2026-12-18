import { chromium } from 'playwright';
import { execSync } from 'child_process';
const base='http://localhost:3999', FX=process.cwd() + '/tests/fixtures/cv/';
const sql=q=>execSync(`SESSION_SECRET=x POSTGRES_PASSWORD=testpw docker compose -p ortaltest exec -T db psql -U ortal -d ortal_crm -Atc ${JSON.stringify(q)}`).toString().trim();
const b=await chromium.launch(); const errs=[]; let n=0, ko=0;
const ok=(c,m)=>{n++; if(!c) ko++; console.log((c?'OK  ':'FAIL')+' '+m);};
async function newPage(){ const p=await (await b.newContext()).newPage(); p.on('pageerror',e=>errs.push(e.message)); p.on('response',r=>{if(r.status()>=500) errs.push(r.status()+' '+r.url())}); return p; }
async function login(p,e,pw){ await p.goto(base+'/login'); await p.fill('#email',e); await p.fill('#password',pw); await p.click('.login-wrap form button'); await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:8000}).catch(()=>{}); }
const M='main ';
const body=p=>p.textContent('main');
const ids=Object.fromEntries(sql(`select u.email, c.id from "Consultant" c join "User" u on u.id=c."userId"`).split('\n').map(l=>l.split('|')));
const alice=ids['alice@ortal.fr'], bob=ids['bob@ortal.fr'];
const level=(cid,name)=>sql(`select cs.level from "ConsultantSkill" cs join "Skill" s on s.id=cs."skillId" where cs."consultantId"='${cid}' and s.name='${name}'`);

const A=await newPage(); await login(A,'admin@ortal.fr','admin1234');
// ---- profile page and list
await A.goto(`${base}/profiles/${alice}`); let bd=await body(A);
ok(bd.includes('Freelance') && bd.includes('Document à renouveler') && bd.includes('AM CONSEIL') && bd.includes('vérifié à l\'annuaire'),'fiche : contrat, conformité, fournisseur');
ok(bd.includes('Attestation de vigilance URSSAF') && bd.includes('Expire dans 25 j'),'conformité : attestation valide, RC Pro bientôt expirée');
await A.goto(`${base}/profiles?contract=EMPLOYEE`); ok((await A.locator(M+'tbody tr').count())===1 && (await body(A)).includes('Chloé Bernard'),'liste : filtre salariés');
await A.goto(`${base}/profiles`); ok(await A.locator(M+'.status-dot--danger').count()===1 && await A.locator(M+'.status-dot--warning').count()===1,'liste : pastilles de conformité (Bob rouge, Alice orange)');

// ---- seeded import: nothing written before apply, LOWER unticked by default
const before=sql(`select title from "Consultant" where id='${alice}'`);
await A.goto(`${base}/profiles/${alice}`); await A.click('a:has-text("Vérifier les changements")'); await A.waitForURL('**/import/**');
ok(before==='Cheffe de projet S/4HANA' && level(alice,'SAP Fiori / UX')==='2','rien n\'est écrit avant « Appliquer »');
const lowerBox=A.locator('tr',{hasText:'SAP Fiori / UX'}).locator('input[type=checkbox]');
ok(!(await lowerBox.isChecked()) && (await A.locator('tr',{hasText:'SAP Fiori / UX'}).textContent()).includes('Plus bas'),'proposition « Plus bas » décochée par défaut');
ok((await A.locator('tr',{hasText:'S/4HANA SD (ventes)'}).first().textContent()).includes('Nouveau') && (await body(A)).includes('Hors catalogue'),'nouvelle compétence (alias SAP SD) et hors catalogue');
ok(await A.locator('.evidence').count()>=8 && (await body(A)).includes('Mode démonstration'),'chaque ligne cite le document ; mode démonstration affiché');
// untick SAP Analytics Cloud (off catalogue) to keep it out
await A.locator('tr',{hasText:'SAP Analytics Cloud'}).locator('input[type=checkbox]').uncheck();
await A.click('button:has-text("Appliquer à la fiche")'); await A.waitForURL(`**/profiles/${alice}?imported=*`);
ok((await body(A)).includes('Import appliqué'),'import appliqué');
ok(sql(`select title||'|'||location from "Consultant" where id='${alice}'`)==='Consultante SAP FI-CO senior · S/4HANA|Lyon','titre et localisation écrits');
ok(level(alice,'SAP Fiori / UX')==='2','« Plus bas » non coché : niveau actuel conservé');
ok(level(alice,'S/4HANA SD (ventes)')==='2' && level(alice,'Group Reporting')==='2','compétence nouvelle + hors catalogue créée par l\'admin');
ok(sql(`select count(*) from "Skill" where name='SAP Analytics Cloud'`)==='0','compétence décochée non créée');
ok(sql(`select count(*) from "Experience" where "consultantId"='${alice}'`)==='3' && sql(`select count(*) from "Certification" where "consultantId"='${alice}'`)==='1','expériences et certification ajoutées');
ok(sql(`select count(*) from "AuditLog" where action='profile.import_apply'`)==='1' && sql(`select count(*) from "StoredFile" where "deleteAfter" is not null`)==='1','journal d\'audit + fichier programmé pour suppression à 30 jours');

// ---- consultant imports her own CV: off-catalogue stays pending
const Al=await newPage(); await login(Al,'alice@ortal.fr','alice1234');
await Al.goto(`${base}/profiles/${alice}`); ok(await Al.locator('a:has-text("Mettre à jour depuis un CV")').count()===1 && await Al.locator('a:has-text("Modifier")').count()===0,'consultante : import de son CV, pas d\'édition');
await Al.click('a:has-text("Mettre à jour depuis un CV")'); await Al.waitForURL('**/import');
await Al.setInputFiles('#file', FX+'alice-martin-linkedin.pdf'); await Al.click('main button[type=submit]'); await Al.waitForURL('**/import/**',{timeout:20000});
ok((await body(Al)).includes('Vérifier les changements proposés'),'consultante : écran de vérification');
await Al.click('button:has-text("Appliquer à la fiche")'); await Al.waitForURL(/imported=/);
ok(sql(`select count(*) from "SkillProposal" where "consultantId"='${alice}' and status='PENDING'`)==='1' && sql(`select count(*) from "Skill" where name='SAP Analytics Cloud'`)==='0','hors catalogue par une consultante : en attente, pas de compétence créée');
await A.goto(`${base}/profiles/${alice}`); ok((await body(A)).includes('hors catalogue en attente') && (await body(A)).includes('SAP Analytics Cloud'),'admin : proposition listée sur la fiche');
await A.locator('form:has(input[name=proposalId])').locator('button',{hasText:'Créer au catalogue'}).click(); await A.waitForTimeout(1500);
ok(sql(`select count(*) from "Skill" where name='SAP Analytics Cloud'`)==='1' && level(alice,'SAP Analytics Cloud')==='2','admin : compétence créée au catalogue et rattachée');

// ---- consultant cannot see others' import, file, supplier
const bobImport=sql(`insert into "ProfileImport"(id,"consultantId","sourceType","fileName","fileHash",extracted,model,"promptVersion","createdById") select 'imp-bob','${bob}','CV','cv.pdf','h','{"fullName":null,"title":null,"location":null,"summary":null,"experiences":[],"certifications":[],"skills":[]}','fake-llm','cv-extract@1',id from "User" where email='admin@ortal.fr' returning id`);
let r=await Al.goto(`${base}/profiles/${bob}/import/imp-bob`); ok(r.status()===404,'consultante : import d\'un autre consultant → 404');
const bobFile=sql(`select d."fileId" from "ComplianceDocument" d join "SupplierProfile" s on s.id=d."supplierId" where s."consultantId"='${bob}' limit 1`);
r=await Al.request.get(`${base}/files/${bobFile}`); ok(r.status()===404,'consultante : fichier de conformité d\'un autre → 404');
await Al.goto(`${base}/profiles/${bob}`); ok(!(await body(Al)).includes('BD SAP SERVICES') && await Al.locator('#fournisseur').count()===0,'consultante : fiche fournisseur d\'un autre invisible');
await Al.goto(`${base}/profiles/${bob}/supplier`); ok(Al.url().endsWith(`/profiles/${bob}`) || Al.url().endsWith('/dashboard'),'consultante : formulaire fournisseur interdit');
await Al.goto(`${base}/profiles/${bob}/import`); ok(Al.url().endsWith(`/profiles/${bob}`) || Al.url().endsWith('/dashboard'),'consultante : import sur le profil d\'un autre interdit');

// ---- compliance upload by the consultant, verification by admin, file access
await Al.goto(`${base}/profiles/${alice}`); await Al.click('summary:has-text("Ajouter un document")');
await Al.selectOption('#doc-type','URSSAF_VIGILANCE'); await Al.fill('#doc-issued','2026-12-01'); await Al.setInputFiles('#doc-file', FX+'camille-rousseau-cv.pdf');
await Al.click('form:has(#doc-file) button[type=submit]'); await Al.waitForURL(/saved=1/);
const newDoc=sql(`select id||'|'||"expiresAt"||'|'||"fileId" from "ComplianceDocument" where "issuedAt"='2026-12-01'`).split('|');
ok(newDoc[1]==='2027-06-01','attestation déposée par la consultante, échéance +6 mois');
r=await Al.request.get(`${base}/files/${newDoc[2]}`); ok(r.status()===200 && r.headers()['content-type']==='application/pdf','consultante : accès à son document');
await A.goto(`${base}/profiles/${alice}`); await A.locator('.doc-row',{hasText:'Émis le 1 déc.'}).locator('button',{hasText:'Vérifié sur urssaf.fr'}).click(); await A.waitForTimeout(1500);
ok(sql(`select "verifiedById" is not null from "ComplianceDocument" where id='${newDoc[0]}'`)==='t','admin : document marqué vérifié');
ok(await Al.locator('button:has-text("Vérifié sur urssaf.fr")').count()===0,'consultante : pas de bouton de vérification');

// ---- supplier form with SIREN lookup (fake directory)
await A.goto(`${base}/profiles/${bob}/supplier`); await A.fill('#q','912345674'); await A.click('button:has-text("Rechercher")'); await A.waitForTimeout(1200);
await A.click('button:has-text("Utiliser")');
ok(await A.locator('#companyName').inputValue()==='AM CONSEIL' && await A.locator('#legalForm').inputValue()==='SASU' && (await A.locator('#address').inputValue()).includes('LYON'),'SIREN : raison sociale, forme juridique et adresse remplies');
await A.fill('#companyName','BD SAP SERVICES'); await A.fill('#siren','923456781'); await A.fill('#siret','92345678100012');
await A.click('main form:has(#companyName) button[type=submit]'); await A.waitForURL(/saved=1/);
ok((await body(A)).includes('BD SAP SERVICES'),'fiche fournisseur enregistrée');

// ---- new profile from a CV (commercial, DOCX)
const Co=await newPage(); await login(Co,'commercial@ortal.fr','commercial1234');
await Co.goto(`${base}/profiles`); await Co.click('a:has-text("Créer depuis un CV")'); await Co.waitForURL('**/profiles/import');
await Co.setInputFiles('#file', FX+'camille-rousseau-cv.docx'); await Co.click('main button[type=submit]'); await Co.waitForURL('**/profiles/import/**',{timeout:20000});
ok(await Co.locator('#name').inputValue()==='Camille Rousseau' && (await body(Co)).includes('Distribution Océane'),'nouveau profil : nom et expériences lus');
await Co.fill('#email','camille.rousseau@ortal.test'); await Co.click('button:has-text("Appliquer à la fiche")'); await Co.waitForURL(/created=1/);
ok((await body(Co)).includes('Profil créé depuis le CV') && sql(`select "mustChangePassword" from "User" where email='camille.rousseau@ortal.test'`)==='t','nouveau profil créé, mot de passe provisoire');
ok(sql(`select count(*) from "SkillProposal" sp join "Consultant" c on c.id=sp."consultantId" join "User" u on u.id=c."userId" where u.email='camille.rousseau@ortal.test'`)==='0','compétences mappées par alias (SAP SD, SAP MM, SAP Fiori)');

// ---- manager cannot import
const Mg=await newPage(); sql(`update "User" set role='MANAGER' where email='bob@ortal.fr'`); await login(Mg,'bob@ortal.fr','bob1234');
await Mg.goto(`${base}/profiles/${alice}`); ok(await Mg.locator('a:has-text("Mettre à jour depuis un CV")').count()===0,'manager : pas d\'import de CV');
await Mg.goto(`${base}/profiles/${alice}/import`); ok(Mg.url().endsWith(`/profiles/${alice}`),'manager : page d\'import interdite');

// ---- scanned PDF refused
await A.goto(`${base}/profiles/${alice}/import`); await A.setInputFiles('#file',{name:'scan.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Count 0/Kids[]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF')});
await A.click('main button[type=submit]'); await A.waitForTimeout(3000);
ok((await body(A)).includes('scanné') || (await body(A)).includes('texte lisible'),'PDF sans texte refusé avec un message clair');

console.log(`\n${n-ko}/${n} OK`); console.log('errors',errs); await b.close();
