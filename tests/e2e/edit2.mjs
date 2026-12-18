import { chromium } from 'playwright';
const base='http://localhost:3999';
const b = await chromium.launch();
const errs=[]; let n=0, ko=0;
const ok=(c,m)=>{n++; if(!c) ko++; console.log((c?'OK  ':'FAIL')+' '+m);};
async function newPage(){ const p=await (await b.newContext()).newPage(); p.on('pageerror',e=>errs.push(e.message)); p.on('response',r=>{if(r.status()>=500) errs.push(r.status()+' '+r.url())}); return p; }
async function login(p,e,pw){ await p.goto(base+'/login'); await p.fill('#email',e); await p.fill('#password',pw); await p.click('.login-wrap form button'); await p.waitForURL(u=>!u.pathname.startsWith('/login'),{timeout:8000}).catch(()=>{}); }
const submit=async (p,sel)=>{ await p.locator(sel).click(); await p.waitForTimeout(1500); };
const errBox=async p=>(await p.locator('.error-box, .banner--danger').first().textContent().catch(()=>''))||'';
const C='.shell-main ';

const M=await newPage(); await login(M,'bob@ortal.fr','bob1234'); // bob = manager pour ce test
await M.goto(base+'/opportunities'); await M.click(C+'td a:has-text("Migration S/4HANA")'); await M.waitForLoadState('networkidle');
const oppUrl=M.url().split('?')[0];
ok(await M.locator('header a.btn',{hasText:/^Modifier$/}).count()===1,'bouton Modifier visible (manager)');
await M.locator('header a.btn',{hasText:/^Modifier$/}).click(); await M.waitForURL(/\/edit/); await M.waitForLoadState('networkidle');
ok(await M.locator('#title').inputValue()==='Migration S/4HANA — Grand compte retail' && await M.locator('#estimatedAmount').inputValue()==='850000' && await M.locator('#probability').inputValue()==='60','formulaire pré-rempli');
ok(await M.locator('#accountId').isDisabled(),'compte figé (mission rattachée)');
const sid=n=>M.locator('label',{hasText:n}).getAttribute('for');
ok(await M.locator('#'+await sid('S/4HANA Finance (FI)')).isChecked(),'compétences pré-cochées');
await M.fill('#title','Migration S/4HANA RetailCo — phase 1'); await M.fill('#estimatedAmount','920000'); await M.fill('#probability','75');
await M.fill('#expectedStart','2027-02-01'); await M.selectOption('#ownerId',{label:'Bob Dupont'});
await M.uncheck('#'+await sid('S/4HANA MM (achats)')); await M.check('#'+await sid('ABAP'));
const abap=(await sid('ABAP')).replace('skill-','');
await M.selectOption(`select[name="level-${abap}"]`,'2');
await submit(M,C+'form button[type=submit]');
const body=await M.textContent('body');
ok(M.url().includes('saved=1') && body.includes('Opportunité enregistrée'),'enregistrement OK');
ok(body.includes('Migration S/4HANA RetailCo — phase 1') && body.includes('920') && body.includes('75 %'),'nouvelles valeurs affichées');
const skillsTxt=await M.locator('section[aria-label="Compétences requises"]').textContent();
ok(skillsTxt.includes('ABAP') && !skillsTxt.includes('S/4HANA MM'),'compétences requises mises à jour');
const hist=(await M.locator('section[aria-label="Historique"]').textContent()).replace(/[\u202f\u00a0]/g,' '); console.log('HIST',hist);
ok(hist.includes('Opportunité modifiée') && hist.includes('montant : 850 000 € → 920 000 €') && hist.includes('responsable : Claire Commercial → Bob Dupont') && hist.includes('début prévu : — → 01/02/2027') && hist.includes('Bob Dupont'),'historique détaillé (noms résolus)');
const match=await M.locator('section[aria-label="Pré-matching des profils"]').textContent(); ok(match.includes('ABAP'),'pré-matching recalculé');
// étape tracée
await M.selectOption('select[name=stage]','NEGOTIATION'); await submit(M,'form:has(select[name=stage]) button[type=submit]');
ok((await M.locator('section[aria-label="Historique"]').textContent()).includes('Proposition → Négociation'),'changement d\'étape tracé');
// validation
await M.goto(oppUrl+'/edit'); await M.evaluate(()=>{const p=document.querySelector('#probability'); p.removeAttribute('max'); p.value='140';});
await submit(M,C+'form button[type=submit]'); ok(M.url().includes('/edit') && (await errBox(M)).includes('probabilité'),'probabilité invalide refusée sur l\'édition');
// compte figé : valeur forgée
await M.goto(oppUrl+'/edit'); const other=await M.locator('#accountId option',{hasText:'Énergies du Sud'}).getAttribute('value');
await M.evaluate(v=>{document.querySelector('input[type=hidden][name=accountId]').value=v;}, other);
await submit(M,C+'form button[type=submit]'); ok((await errBox(M)).includes('a des missions'),'changement de compte forgé refusé (missions)');
// opp sans mission : changement de compte retire les contacts
await M.goto(base+'/opportunities/new'); await M.fill('#title','Opp déplaçable'); await M.selectOption('#accountId',{label:'Énergies du Sud (Prospect)'}); await submit(M,C+'form button[type=submit]');
const opp2=M.url().split('?')[0];
await M.selectOption('select[name=contactId]',{index:1}); await M.selectOption('select[name=role]','DECISION_MAKER'); await submit(M,'form:has(select[name=role]) button[type=submit]');
await M.goto(opp2+'/edit'); ok((await M.textContent('body')).includes('retire les 1 contact'),'avertissement contacts');
await M.selectOption('#accountId',{label:'RetailCo (Client)'}); await submit(M,C+'form button[type=submit]');
const b2=await M.textContent('body'); ok(b2.includes('RetailCo') && b2.includes('Aucun contact associé'),'compte changé, contacts de l\'ancien compte retirés');
// consultant
const Cs=await newPage(); await login(Cs,'alice@ortal.fr','alice1234');
await Cs.goto(oppUrl); ok(await Cs.locator('a:has-text("Modifier l\'opportunité")').count()===0,'consultant : pas de bouton Modifier');
await Cs.goto(oppUrl+'/edit'); ok(Cs.url().endsWith('/dashboard'),'consultant : édition interdite');
console.log(`\n${n-ko}/${n} OK`); console.log('errors',errs); await b.close();
