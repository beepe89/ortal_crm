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
const theme=p=>p.evaluate(()=>document.documentElement.dataset.theme);

// ---- default, switch, persistence across sessions and devices
const A=await newPage(); await login(A,'admin@ortal.fr','admin1234');
ok(await theme(A)==='claude' && (await A.locator('.nav-theme-btn').textContent()).includes('Claude'),'thème par défaut : Claude, affiché dans la carte utilisateur');
await A.goto(base+'/radar'); await A.locator('.nav-theme-btn').click(); await A.waitForFunction(()=>document.documentElement.dataset.theme==='not_claude');
ok(A.url().includes('/radar') && sql(`select theme from "User" where email='admin@ortal.fr'`)==='NOT_CLAUDE','le bouton change le thème, reste sur la page, et l\'enregistre sur le compte');
for(const p of ['/dashboard','/activity?month=2026-12','/finance','/radar/renewals','/leads']){ await A.goto(base+p); if(await theme(A)!=='not_claude') { ok(false,`${p} pas en not_claude`); } }
ok(true,'toute l\'application suit le thème');
const html=await (await A.request.get(base+'/dashboard')).text();
ok(/<html[^>]*data-theme="not_claude"/.test(html),'thème posé par le serveur dans le HTML (pas de flash au chargement)');
const A2=await newPage(); await login(A2,'admin@ortal.fr','admin1234');
ok(await theme(A2)==='not_claude','autre appareil, nouvelle session : même thème');
// ---- login page follows the cookie
await A.locator('form button[aria-label="Se déconnecter"]').click(); await A.waitForURL(/\/login/);
ok(await theme(A)==='not_claude','page de connexion : suit le cookie');
const anon=await newPage(); await anon.goto(base+'/login'); ok(await theme(anon)==='claude','sans cookie ni session : thème par défaut');

// ---- admin default
await A2.goto(base+'/admin/users'); await A2.selectOption('select[name=theme]','not_claude'); await A2.locator('form:has(select[name=theme]) button').click(); await A2.waitForURL(/themeSaved=1/);
const anon2=await newPage(); await anon2.goto(base+'/login'); ok(await theme(anon2)==='not_claude','défaut de l\'application changé par l\'admin : appliqué aux pages sans choix');
const C=await newPage(); await login(C,'alice@ortal.fr','alice1234'); ok(await theme(C)==='not_claude' && sql(`select coalesce(theme::text,'null') from "User" where email='alice@ortal.fr'`)==='null','un compte sans choix suit le défaut');
await C.locator('.nav-theme-btn').click(); await C.waitForFunction(()=>document.documentElement.dataset.theme==='claude');
ok(sql(`select theme from "User" where email='alice@ortal.fr'`)==='CLAUDE','son choix l\'emporte sur le défaut');
await A2.goto(base+'/admin/users'); await A2.selectOption('select[name=theme]','claude'); await A2.locator('form:has(select[name=theme]) button').click(); await A2.waitForURL(/themeSaved=1/);
const B=await newPage(); await login(B,'commercial@ortal.fr','commercial1234'); await B.goto(base+'/admin/users'); ok(!B.url().includes('/admin/users'),'défaut réservé à l\'admin');
console.log(`\n${n-ko}/${n} OK`); console.log('errors',errs); await b.close();
