import { chromium } from 'playwright';
import { createRequire } from 'module';
import { execSync } from 'child_process';
const require = createRequire(process.cwd() + '/package.json');
const ExcelJS = require('exceljs');
const base='http://localhost:3999', M='2027-01';
const sql=q=>execSync(`SESSION_SECRET=x POSTGRES_PASSWORD=testpw docker compose -p ortaltest exec -T db psql -U ortal -d ortal_crm -Atc ${JSON.stringify(q)}`).toString().trim();
const b = await chromium.launch();
const errs=[]; let n=0, ko=0;
const ok=(c,m)=>{n++; if(!c) ko++; console.log((c?'OK  ':'FAIL')+' '+m);};
async function newPage(){ const ctx=await b.newContext({acceptDownloads:true}); const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message)); p.on('response',r=>{if(r.status()>=500) errs.push(r.status()+' '+r.url())}); return p; }
async function login(p,e,pw){ await p.goto(base+'/login'); await p.fill('#email',e); await p.fill('#password',pw); await p.click('.login-wrap form button'); await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:8000}).catch(()=>{}); }
const C='.shell-main ';
const click=async (p,label)=>{ await p.locator(C+'button',{hasText:label}).first().click(); await p.waitForTimeout(1800); };
const notice=async p=>((await p.locator('.shell-main .banner--success').allTextContents()).join(' ')+' '+(await p.locator('.shell-main .check').allTextContents()).join(' '));
const errBox=async p=>((await p.locator('.shell-main .check--danger, .shell-main .banner--danger, .shell-main .error-box').allTextContents()).join(' '));
const cell=(p,rowText,day)=>p.locator('.ag tbody tr',{hasText:rowText}).first().locator('td').nth(day-1);
const setCell=async (p,rowText,day,v)=>{ const n=v===1?1:v===0.5?2:3; for(let i=0;i<n;i++) await cell(p,rowText,day).locator('button').click(); };
const rowTotal=async (p,rowText)=>(await p.locator('.ag tbody tr',{hasText:rowText}).first().locator('td.ag-total').textContent()).trim();
const status=async p=>(await p.locator('.shell-main header .chip').first().textContent()).trim();

const ids=Object.fromEntries(sql(`select u.email, c.id from "Consultant" c join "User" u on u.id=c."userId"`).split('\n').map(l=>l.split('|')));
const bobStaffing=sql(`select s.id from "Staffing" s join "Consultant" c on c.id=s."consultantId" join "User" u on u.id=c."userId" where u.email='bob@ortal.fr'`);

// ---- CA1 : temps plein sur une mission, deux clics
const Bo=await newPage(); await login(Bo,'bob@ortal.fr','bob1234');
await Bo.goto(`${base}/activity/${M}`);
ok((await status(Bo))==='Pas commencé','janvier 2027 : pas commencé');
await click(Bo,'Remplir mes jours ouvrés');
ok((await notice(Bo)).includes('Jours ouvrés remplis') && (await rowTotal(Bo,'Cadrage'))==='20','clic 1 : 20 jours ouvrés remplis (jour de l\'an exclu)');
ok((await cell(Bo,'Cadrage',1).textContent()).trim()==='' && (await cell(Bo,'Cadrage',4).textContent()).trim()==='1','1er janvier vide, lundi 4 = 1 jour');
await click(Bo,'Soumettre');
ok((await status(Bo))==='Soumis' && await Bo.locator(C+'button',{hasText:'Soumettre'}).count()===0 && (await Bo.textContent('body')).includes("n'est plus modifiable"),'clic 2 : soumis, plus modifiable');

// ---- préparation : 2e staffing pour Alice (mission B, 50 %, à partir du 11/01), manager = commercial passé MANAGER
const A=await newPage(); await login(A,'admin@ortal.fr','admin1234');
await A.goto(base+'/missions/new'); await A.fill('#title','Mission B Run'); await A.selectOption('#accountId',{label:'RetailCo'}); await A.fill('#startDate','2027-01-01');
await A.locator(C+'form button[type=submit]').click(); await A.waitForTimeout(1500);
const missionB=A.url().split('/').pop();
await A.selectOption('#consultantId',{label:/Alice/}).catch(async()=>{ const v=await A.locator('#consultantId option',{hasText:'Alice'}).getAttribute('value'); await A.selectOption('#consultantId',v); });
await A.fill('#role','Support'); await A.fill('#allocation','50'); await A.fill('form:has(#consultantId) #startDate','2027-01-11');
await A.locator('form:has(#consultantId) button[type=submit]').click(); await A.waitForTimeout(1500);
sql(`update "User" set role='MANAGER' where email='commercial@ortal.fr'; update "Mission" set "managerId"=(select id from "User" where email='commercial@ortal.fr') where id='${missionB}'`);

// ---- pré-remplissage avec 60 % + 50 % : jours laissés vides
const Al=await newPage(); await login(Al,'alice@ortal.fr','alice1234');
await Al.goto(`${base}/activity/${M}`); await click(Al,'Remplir mes jours ouvrés');
const n1=await notice(Al);
const manual=(n1.match(/à saisir à la main — ([0-9, ]+) janvier/)||[,''])[1].split(',').map(x=>Number(x.trim())).filter(Boolean);
ok(n1.includes('Plusieurs missions ce jour-là : à saisir à la main') && manual[0]===11 && !manual.includes(8),'60 % + 50 % : jours à partir du 11 laissés à la main, message affiché');
ok((await rowTotal(Al,'Cadrage'))==='2,5' && (await rowTotal(Al,'Mission B'))==='0','avant le 11 : ½ jour (60 %) pré-rempli sur les 5 jours ouvrés du 4 au 8');
ok(await cell(Al,'Mission B',5).locator('button').count()===0,'case hors période du staffing non saisissable');

// ---- CA2 : ½ A + ½ B accepté ; 1 + ½ refusé
await setCell(Al,'Cadrage',11,0.5);
await setCell(Al,'Mission B',11,0.5);
await click(Al,'Enregistrer');
ok((await notice(Al)).includes('enregistré'),'½ mission A + ½ mission B le même jour : accepté');
await setCell(Al,'Cadrage',12,1);
await setCell(Al,'Mission B',12,0.5);
ok(await Al.locator('.ag .ag-cell.is-over').count()===2 && (await errBox(Al)).includes('Plus d’une journée déclarée le 12 janvier') && await Al.locator(C+'button',{hasText:'Soumettre à Ortal'}).isDisabled(),'1 + ½ : jour en rouge, contrôle bloquant, soumission désactivée');
await click(Al,'Enregistrer');
ok((await errBox(Al)).includes('1,5 jour déclaré, une journée ne peut pas dépasser 1 jour'),'1 + ½ le même jour : refusé par le serveur avec un message clair');
await cell(Al,'Mission B',12).locator('button').click(); // ½ → vide
await click(Al,'Enregistrer');
ok(await Al.locator(C+'.ag button.ag-cell').first().count()===1 && (await cell(Al,'Interne',2).locator('button').count())===0 && (await cell(Al,'Interne',1).locator('button').count())===0,'week-end et 1er janvier férié : non cliquables');

// ---- CA3 : hors période / staffing d'un autre consultant (valeurs forgées)
const forge=async (p,entries)=>{ await p.evaluate(v=>{document.querySelector('input[name=entries]').value=v;}, JSON.stringify(entries)); await p.locator(C+'button',{hasText:'Enregistrer'}).click(); await p.waitForTimeout(1800); };
const bId=sql(`select id from "Staffing" where "missionId"='${missionB}'`);
await forge(Al,[{date:'2027-01-05',kind:'BILLABLE',staffingId:bId,days:1}]);
ok((await errBox(Al)).includes('en dehors de la période du staffing'),'jour facturable hors période du staffing : refusé');
await Al.goto(`${base}/activity/${M}`);
await forge(Al,[{date:'2027-01-05',kind:'BILLABLE',staffingId:bobStaffing,days:1}]);
ok((await errBox(Al)).includes("n'est pas un staffing de ce consultant"),'jour sur le staffing d\'un autre consultant : refusé');

// ---- ?consultant= réservé à l'ADMIN (page et actions)
await Al.goto(`${base}/activity/${M}?consultant=${ids['bob@ortal.fr']}`);
ok(Al.url().endsWith(`/activity/${M}`) && !(await Al.locator('h1').textContent()).includes('Bob'),'consultant : ?consultant= ignoré, renvoyé vers son rapport');
await Al.goto(`${base}/activity/${M}`);
await Al.evaluate(id=>{const f=document.querySelector('#activity-form'); const i=document.createElement('input'); i.type='hidden'; i.name='consultantId'; i.value=id; f.appendChild(i);}, ids['bob@ortal.fr']);
await Al.locator(C+'button',{hasText:'Enregistrer'}).click(); await Al.waitForTimeout(1800);
ok((await errBox(Al)).includes('Tu ne peux pas modifier ce compte rendu'),'consultant : consultantId forgé dans l\'action refusé');
ok(sql(`select status from "ActivityReport" where "consultantId"='${ids['bob@ortal.fr']}' and month='2027-01-01'`)==='SUBMITTED','rapport de Bob intact');

// ---- Manager : lecture seule, seulement ses missions
const Mg=await newPage(); await login(Mg,'commercial@ortal.fr','commercial1234');
await Mg.goto(`${base}/activity?month=${M}`); const mg=await Mg.textContent('body');
ok(mg.includes('Alice Martin') && mg.includes('Mission B Run') && !mg.includes('Bob Dupont') && !mg.includes('Cadrage migration'),'manager : uniquement les jours sur ses missions');
ok(await Mg.locator(C+'button',{hasText:/Valider|Renvoyer|Rouvrir/}).count()===0,'manager : aucune action de validation');
await Mg.goto(`${base}/activity/${M}?consultant=${ids['alice@ortal.fr']}`); ok(Mg.url().endsWith(`/activity/${M}`),'manager : ?consultant= refusé');
const r403=await Mg.request.get(`${base}/activity/export?month=${M}`); ok(r403.status()===403,'manager : export interdit (403)');
const Co=await newPage(); sql(`update "User" set role='COMMERCIAL' where email='commercial@ortal.fr'`); await login(Co,'commercial@ortal.fr','commercial1234');
await Co.goto(`${base}/activity`); ok((await Co.textContent('body')).includes("pas de profil consultant"),'commercial : pas de compte rendu');

// ---- Refus motivé, correction, resoumission
await A.goto(`${base}/activity?month=${M}&selected=${ids['bob@ortal.fr']}`);
ok((await A.locator('aside').textContent()).includes('Bob Dupont') && (await A.locator('aside .chip').textContent()).startsWith('Soumis le'),'carte de détail : consultant sélectionné');
await A.fill('#motif','Il manque le 4 janvier en interne'); await A.locator('aside button',{hasText:'Renvoyer'}).click(); await A.waitForTimeout(1500);
await Bo.goto(`${base}/activity/${M}`);
ok((await status(Bo))==='Refusé' && (await errBox(Bo)).includes('Il manque le 4 janvier') && await Bo.locator(C+'button',{hasText:'Soumettre'}).count()===1,'renvoi : motif visible, rapport de nouveau modifiable');
await click(Bo,'Soumettre'); ok((await status(Bo))==='Soumis','resoumis');

// ---- Saisie pour le compte de Chloé (ADMIN)
await A.goto(`${base}/activity/${M}?consultant=${ids['chloe@ortal.fr']}`);
ok((await A.textContent('body')).includes('Saisie pour le compte de Chloé Bernard'),'admin : saisie pour le compte d\'un consultant');
await setCell(A,'Absence',4,1);
await setCell(A,'Interne',5,0.5);
await click(A,'Soumettre');
ok((await notice(A)).includes('soumis pour Chloé Bernard'),'soumis au nom de l\'admin');
ok(sql(`select u.email from "ActivityReport" r join "User" u on u.id=r."submittedById" where r."consultantId"='${ids['chloe@ortal.fr']}' and r.month='2027-01-01'`)==='admin@ortal.fr','submittedById = admin');

// ---- Validation en masse, verrouillage, réouverture auditée (CA4)
await A.goto(`${base}/activity?month=${M}`);
ok((await A.locator(C+'button',{hasText:'Valider la sélection'}).textContent()).includes('(2)'),'sélection par défaut : les 2 rapports soumis');
await A.locator(C+'button',{hasText:'Valider la sélection'}).click(); await A.waitForTimeout(1500);
ok(await A.locator('tr',{hasText:'Bob Dupont'}).locator('.chip',{hasText:'Validé'}).count()===1 && await A.locator('tr',{hasText:'Chloé Bernard'}).locator('.chip',{hasText:'Validé'}).count()===1,'validation de la sélection');
await Bo.goto(`${base}/activity/${M}`);
ok(await Bo.locator(C+'.ag button').count()===0 && await Bo.locator(C+'button',{hasText:/Enregistrer|Soumettre/}).count()===0,'validé : verrouillé pour le consultant');
await A.goto(`${base}/activity/${M}?consultant=${ids['bob@ortal.fr']}`);
ok(await A.locator(C+'.ag button').count()===0,'validé : verrouillé aussi pour l\'admin');
await A.goto(`${base}/activity?month=${M}&selected=${ids['bob@ortal.fr']}`);
await A.locator('aside button',{hasText:'Rouvrir'}).click(); await A.waitForTimeout(800);
ok(await A.locator('#motif-reopen').evaluate(e=>!e.checkValidity()),'réouverture sans motif bloquée par le formulaire');
await A.fill('#motif-reopen','Erreur sur le 15 janvier'); await A.locator('aside button',{hasText:'Rouvrir'}).click(); await A.waitForTimeout(1500);
const audit=sql(`select action, details->>'reason' from "AuditLog" where action='activity.reopen'`);
ok(audit==='activity.reopen|Erreur sur le 15 janvier','réouverture tracée dans le journal d\'audit avec son motif');
await Bo.goto(`${base}/activity/${M}`); ok((await status(Bo))==='Brouillon' && await Bo.locator(C+'button',{hasText:'Soumettre'}).count()===1,'rouvert : de nouveau modifiable');
await click(Bo,'Soumettre'); await A.goto(`${base}/activity?month=${M}&selected=${ids['bob@ortal.fr']}`); await A.locator('aside button',{hasText:'Valider'}).click(); await A.waitForTimeout(1500);

// ---- CA5 : export = vue mensuelle
await A.goto(`${base}/activity?month=${M}`);
const viewTotal=Number((await A.locator('[data-testid=total-billable]').textContent()).replace(',','.'));
const [dl]=await Promise.all([A.waitForEvent('download'), A.click('a:has-text("Exporter en XLSX")')]);
const wb=new ExcelJS.Workbook(); await wb.xlsx.readFile(await dl.path()); const ws=wb.worksheets[0];
let xlsxSum=0, total=null; ws.eachRow((row,i)=>{ if(i===1) return; const c=row.getCell(1).value, d=Number(row.getCell(6).value); if(c==='Total') total=d; else xlsxSum+=d; });
ok(dl.suggestedFilename()===`ortal-activite-${M}.xlsx`,'export : fichier XLSX');
ok(viewTotal>0 && xlsxSum===viewTotal && total===viewTotal,`export (${xlsxSum} j) = vue mensuelle (${viewTotal} j)`);
const headers=ws.getRow(1).values.slice(1); ok(['Consultant','Client','Mission'].every(h=>headers.includes(h)),'colonnes consultant / client / mission / jours');

// ---- Tableau de bord, menu, staffing protégé
await A.goto(base+'/dashboard'); ok((await A.textContent('body')).includes('Rapports à valider'),'tableau de bord admin : rapports à valider');
await Al.goto(base+'/dashboard'); ok((await Al.textContent('body')).match(/Mon compte rendu de (janvier|décembre)/),'tableau de bord consultant : mon rapport du mois');
ok(await Al.locator('nav a',{hasText:'Activité'}).count()===1 && await Al.locator('nav a',{hasText:'Timesheets'}).count()===0,'menu : Activité remplace Timesheets');
ok((await Al.request.get(base+'/timesheets')).status()===404,'/timesheets supprimé');
await A.goto(base+`/missions/${missionB}`); await A.locator('tr',{hasText:'Alice'}).locator('button',{hasText:'Retirer'}).click(); await A.waitForTimeout(1500);
ok((await errBox(A)).includes('jour(s) déclaré(s)'),'staffing avec des jours déclarés : non retirable');

console.log(`\n${n-ko}/${n} OK`); console.log('errors',errs); await b.close();
