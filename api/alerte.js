// ══════════════════════════════════════════════════════════════════
//  ALERTE TELEGRAM — C1 5-7pts / driver lambda, 5-10 min avant départ
// ══════════════════════════════════════════════════════════════════
// Déclenché par un cron EXTERNE (cron-job.org, GitHub Actions…) toutes
// les 5 minutes — Vercel Hobby ne permet pas de cron interne <1x/jour.
//
// ⚠️ MAINTENANCE : la logique de scoring ci-dessous (scoreE1, scoreE2,
// listes DRIVERS/CUMULARDS/TRAINERS, poids w/q) est une COPIE de celle
// d'index.html. Si tu modifies un critère côté app, réplique le
// changement ici, sinon les alertes Telegram divergeront de l'app.
//
// Appel : GET /api/alerte?secret=XXX  (secret = process.env.ALERT_SECRET)
// ══════════════════════════════════════════════════════════════════

const H = {
  "Accept": "application/json",
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
};

// ── Fenêtre d'alerte : course dont le départ tombe dans 5 à 12 min ──
// (fenêtre volontairement un peu plus large que l'intervalle de cron
// pour ne pas rater une course si le déclenchement externe est en retard)
const FENETRE_MIN = 5, FENETRE_MAX = 12;

// Vercel Hobby : on laisse de la marge au règlement des paris + appels PMU
export const config = { maxDuration: 30 };

// ══════════════════════════════════════════════════════
//  PERSISTANCE — Upstash Redis (REST), optionnelle
//  Variables : UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN
//  (ou KV_REST_API_URL / KV_REST_API_TOKEN si créé via Vercel Storage)
// ══════════════════════════════════════════════════════
const REDIS_URL = () => process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const REDIS_TOKEN = () => process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
const redisOn = () => !!(REDIS_URL() && REDIS_TOKEN());
async function redis(cmd) {
  const r = await fetch(REDIS_URL(), {
    method: 'POST',
    headers: { Authorization: `Bearer ${REDIS_TOKEN()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd)
  });
  if (!r.ok) throw new Error('Redis HTTP ' + r.status);
  const j = await r.json();
  if (j.error) throw new Error('Redis: ' + j.error);
  return j.result;
}

// ── Heure de Paris (le serveur Vercel tourne en UTC) ──
function dateParisDDMMYYYY(now) {
  const [dd, mm, yyyy] = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' }).format(now).split('/');
  return { dd, mm, yyyy, fmt: dd + mm + yyyy };
}
function parisWallToMs(y, mo, d, hh, mm) {
  const want = String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
  for (const off of [1, 2]) {
    const ms = Date.UTC(y, mo, d, hh - off, mm);
    const got = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms));
    if (got === want) return ms;
  }
  return Date.UTC(y, mo, d, hh - 1, mm);
}

// ══════════════════════════════════════════════════════
//  EXPERT 1 — copie exacte de index.html
// ══════════════════════════════════════════════════════
const HIPPO_SC = {VINCENNES:4,'PARIS VINCENNES':4,ENGHIEN:3,CABOURG:2,VICHY:2,'CAGNES SUR MER':2,CAGNES:2};
const sh = h => { const u=(h||'').toUpperCase().replace(/-/g,' '); for(const[k,v] of Object.entries(HIPPO_SC)) if(u.includes(k)) return v; return 0; };
const sd = d => { if(!d) return null; const n=parseInt(d); return isNaN(n)?null:n<=2100?2:n<=2900?3:4; };
const sp = n => { if(!n) return null; const v=parseInt(n); return isNaN(v)?null:v>=18?'ELIM':v<=16?4:2; };
const sg = c => { const s=(c||'').toLowerCase(); return /\d+\s*(à|a)\s*\d+\s*ans/.test(s)?4:/pour\s+\d+\s*ans/.test(s)&&!s.includes(' et ')?1:4; };
const spot = c => { const s=(c||'').toLowerCase(); return s.includes('autostart')||s.includes('auto-start')?3:s.includes('volté')||s.includes('2 poteaux')?1:3; };
const isExclu = c => ['apprenti','lads','amateur','gentlemen','gentleman','ladies'].some(k=>(c||'').toLowerCase().includes(k));

function scoreE1(c) {
  if(isExclu(c.conditions)) return {verdict:'ÉLIMINÉE'};
  const np = parseInt(c.partants)||0;
  if(np > 0 && np < 8) return {verdict:'ÉLIMINÉE'};
  const p=sp(c.partants);
  if(p==='ELIM') return {verdict:'ÉLIMINÉE'};
  const h=sh(c.hippodrome), d=sd(c.distance), g=sg(c.conditions), t=spot(c.conditions);
  const total=[h,d,p,g,t].filter(v=>typeof v==='number').reduce((a,b)=>a+b,0);
  if(total>16)  return {verdict:'JOUABLE', total};
  if(total>=14) return {verdict:'PRUDENCE', total};
  return             {verdict:'À ÉVITER', total};
}

// ══════════════════════════════════════════════════════
//  EXPERT 2 — copie exacte de index.html
// ══════════════════════════════════════════════════════
const DRIVERS_BY_YEAR = {
  2021: ['raffin','m. abrivard','lebourgeois','a. abrivard','thomain','rochard'],
  2022: ['raffin','a. abrivard','m. abrivard','lebourgeois','thomain','rochard'],
  2023: ['raffin','lebourgeois','a. abrivard','m. abrivard','békaert','bekaert','thomain'],
  2024: ['raffin','lebourgeois','rochard','békaert','bekaert','m. abrivard','thomain'],
  2025: ['raffin','rochard','lebourgeois','a. abrivard','thomain','m. abrivard'],
  2026: ['raffin','rochard','mottier','a. abrivard','m. abrivard','lebourgeois'],
};
const CUMULARDS_BY_YEAR = {
  2021: ['bazire','duvaldestin','m. abrivard','derieux','henry','anne'],
  2022: ['bazire','duvaldestin','m. abrivard','derieux','henry','nivard'],
  2023: ['bazire','duvaldestin','m. abrivard','henry','leblanc','derieux'],
  2024: ['mottier','duvaldestin','bazire','m. abrivard','derieux','henry'],
  2025: ['mottier','duvaldestin','n. bazire','m. abrivard','derieux','henry'],
  2026: ['mottier','bazire','derieux','m. abrivard','a. abrivard','n. bazire'],
};
const TRAINERS_BY_YEAR = {
  2021: ['bazire','duvaldestin','guarato','henry','m. abrivard','derieux'],
  2022: ['duvaldestin','bazire','guarato','henry','m. abrivard','derieux'],
  2023: ['duvaldestin','guarato','bazire','henry','m. abrivard','leblanc'],
  2024: ['duvaldestin','mottier','bazire','henry','m. abrivard','derieux'],
  2025: ['duvaldestin','terry','n. bazire','l-c. abrivard','lc. abrivard','mottier','guarato'],
  2026: ['duvaldestin','l-c. abrivard','lc. abrivard','terry','n. bazire','guarato','derieux'],
};
const nearestYear = (obj, year) => {
  if(obj[year]) return obj[year];
  const annees = Object.keys(obj).map(Number).sort((a,b)=>a-b);
  let best = annees[0];
  for(const a of annees){ if(a<=year) best=a; }
  return obj[best];
};
const getTopDrivers  = year => nearestYear(DRIVERS_BY_YEAR, year);
const getCumulards   = year => nearestYear(CUMULARDS_BY_YEAR, year);
const getTopTrainers = year => nearestYear(TRAINERS_BY_YEAR, year);
// DECALAGE_ANNUEL_COMPLET = true côté app (mode anti-fuite) → toujours année-1.
// ⚠️ Si tu bascules ce flag dans index.html, réplique le changement ici.
const yearAujourdhui = () => new Date().getFullYear() - 1;

const NUM_STARS=[4,5,6], NUM_ELIM=[1,2,10,11,17,18];

function scoreE2(p, course) {
  const pts=[];
  const num=parseInt(p.numPmu||p.numero)||0;
  const driver=(p.driver||p.nomJockey||'').toLowerCase();
  const entr=(p.entraineur||p.nomEntraineur||'').toLowerCase();
  const musique=p.musique||'';
  const gains=parseFloat(p.gainsParticipant?.gainsCarriere||0);
  const gainsAnnee=parseFloat(p.gainsParticipant?.gainsAnneeEnCours||0);
  const gainsAnneePrec=parseFloat(p.gainsParticipant?.gainsAnneePrecedente||0);
  const allocJ=parseFloat(course.allocation)||0;
  const nbCourses=parseInt(p.nombreCourses)||0;
  const nbVict=parseInt(p.nombreVictoires)||0;
  const nbPlaces=parseInt(p.nombrePlaces)||0;
  const deferre=(p.deferre||'').toUpperCase();
  const favori=p.dernierRapportReference?.favoris||p.dernierRapportDirect?.favoris||false;
  const cote=parseFloat(p.dernierRapportReference?.rapport||p.dernierRapportDirect?.rapport||99);
  const avis=(p.avisEntraineur||'').toUpperCase();
  const driverChange=p.driverChange;
  const rk=parseInt(p.reductionKilometrique)||0;

  if(NUM_STARS.includes(num)) pts.push({p:1,w:0});
  else if(NUM_ELIM.includes(num)) pts.push({p:-1,w:0});

  if(musique){
    const clean=musique.replace(/\(\d+\)/g,'');
    const f=clean.trim()[0];
    const debutSansD=!clean.slice(0,6).toUpperCase().includes('D');
    if(f==='1'&&debutSansD) pts.push({p:1,w:1,q:0.38});
  }

  if(driverChange===false && driver) pts.push({p:1,w:0});

  const year = yearAujourdhui();
  const TOP_DRV_Y = getTopDrivers(year);
  const TOP_CUM_Y = getCumulards(year);
  if(TOP_DRV_Y.some(d=>driver.includes(d))) pts.push({p:1,w:1,q:0.31});

  const isCum=TOP_CUM_Y.some(c=>driver.includes(c)||entr.includes(c));
  const dEq=driver&&entr&&(driver.split(/[\s.]+/).some(w=>w.length>3&&entr.includes(w))||entr.split(/[\s.]+/).some(w=>w.length>3&&driver.includes(w)));
  if(isCum&&dEq) pts.push({p:1,w:1,q:0.36});

  if(deferre.includes('ANTERIEURS_POSTERIEURS')) pts.push({p:1,w:0});

  if(nbCourses>=5){
    const tauxPlace=(nbVict+nbPlaces)/nbCourses;
    if(tauxPlace>=0.5) pts.push({p:1,w:0});
  }

  if(gainsAnnee>0 && gainsAnneePrec>0){
    if(gainsAnnee >= gainsAnneePrec*0.5) pts.push({p:1,w:0});
  }

  if(favori) pts.push({p:1,w:1,q:0.57});

  if(avis==='POSITIF') pts.push({p:1,w:1,q:0.38});
  else if(avis==='NEGATIF') pts.push({p:-1,w:-1});

  if(rk>0 && rk<=113000) pts.push({p:1,w:1,q:0.30});

  if(p.vmRank&&p.vmRank<=3) pts.push({p:1,w:1,q:0.34});

  if(gains>0&&allocJ>0){const diff=(allocJ-gains)/allocJ;if(diff>=0&&diff<=0.05)pts.push({p:1,w:0});}

  if(nbCourses>=10 && nbVict>=3){const tauxV=nbVict/nbCourses;if(tauxV>=0.15)pts.push({p:1,w:1,q:0.28});}

  let allocPrec=parseFloat(p.allocPrec)||0;
  let allocJour=allocJ;
  if(allocJour>0 && allocPrec>0){
    const ratio = allocJour/allocPrec;
    if(ratio>50) allocJour = allocJour/100;
    else if(ratio<0.02) allocPrec = allocPrec/100;
  }
  if(allocPrec>0 && allocJour>0){
    const diffPct=((allocPrec-allocJour)/allocPrec)*100;
    if(diffPct>=10) pts.push({p:1,w:0});
  }
  if(allocPrec>0 && allocJour>0){
    const ecart=Math.abs(allocPrec-allocJour)/Math.max(allocPrec,allocJour)*100;
    if(ecart>=10 && allocPrec>allocJour) pts.push({p:1,w:0});
  }

  if(p.domHierarchie && p.nbConfront>0) pts.push({p:1,w:1,q:0.34});

  const totalPondere = pts.reduce((s,x)=> s + (x.w!==undefined ? x.w : x.p), 0);
  return { total: Math.max(0, totalPondere), driver, isLambda: !TOP_DRV_Y.some(d=>driver.includes(d)) };
}

// ══════════════════════════════════════════════════════
//  ENRICHISSEMENT (Vraie Musique, domination hiérarchique) — copie de lancerScan2
// ══════════════════════════════════════════════════════
async function fetchPerformances(date, reunion, courseNum) {
  const urls = [
    `https://offline.turfinfo.api.pmu.fr/rest/client/7/programme/${date}/R${reunion}/C${courseNum}/performances-detaillees/pretty`,
    `https://online.turfinfo.api.pmu.fr/rest/client/61/programme/${date}/R${reunion}/C${courseNum}/performances-detaillees/pretty`,
  ];
  for(const url of urls){
    try{ const r=await fetch(url,{headers:H}); if(r.ok) return await r.json(); }catch(e){}
  }
  return null;
}

async function enrichirEtScorer(course, dateFmt) {
  const partRes = await fetch(`https://offline.turfinfo.api.pmu.fr/rest/client/7/programme/${dateFmt}/R${course.reunion}/C${course.courseNum}/participants?specialisation=OFFLINE`, {headers:H});
  if(!partRes.ok) throw new Error('partants HTTP '+partRes.status);
  const partJson = await partRes.json();
  const participants = partJson.participants||partJson.partants||[];
  if(!participants.length) throw new Error('aucun partant');

  const perfJson = await fetchPerformances(dateFmt, course.reunion, course.courseNum);
  let perfMap = {};
  if(perfJson){
    (perfJson.participants||[]).forEach(pp=>{ perfMap[pp.nomCheval||pp.nom] = pp.coursesCourues||[]; });
  }

  const calcVraieMusique = (nom) => {
    const courses = (perfMap[nom]||[]).slice(0,3);
    if(!courses.length) return 999;
    const indices = courses.map(c=>{
      const alloc = parseFloat(c.allocation)||0;
      let place = 10;
      const moi = (c.participants||[]).find(x=> (x.nomCheval||'').toUpperCase()===nom.toUpperCase());
      if(moi?.place?.place){ const pl=parseInt(moi.place.place); place = (isNaN(pl)||pl>10)?10:pl; }
      return alloc>0 ? (100000/alloc)*place : 10;
    });
    return parseFloat((indices.reduce((a,b)=>a+b,0)/indices.length).toFixed(2));
  };
  const vmArr=participants.map(p=>({ nom:p.nom||'', ind:calcVraieMusique(p.nom||'') })).sort((a,b)=>a.ind-b.ind);
  const vmMap={}; vmArr.forEach((v,i)=>{vmMap[v.nom]={rank:i+1,indice:v.ind};});

  const nomsJour = participants.map(p=>(p.nom||'').toUpperCase());
  const placesParCheval = {};
  participants.forEach(p=>{
    const nom=(p.nom||'').toUpperCase();
    placesParCheval[nom]=[];
    (perfMap[p.nom]||[]).forEach(c=>{
      const key = `${c.date}_${c.hippodrome}`;
      const moi=(c.participants||[]).find(x=>(x.nomCheval||'').toUpperCase()===nom);
      const pl = moi?.place?.place ? parseInt(moi.place.place) : null;
      if(pl && !isNaN(pl)) placesParCheval[nom].push({key, place:pl});
    });
  });
  const domDirect = {};
  nomsJour.forEach(n=>domDirect[n]=0);
  for(let i=0;i<nomsJour.length;i++){
    for(let j=i+1;j<nomsJour.length;j++){
      const A=nomsJour[i], B=nomsJour[j];
      let aGagne=0, bGagne=0;
      placesParCheval[A].forEach(ca=>{
        const cb=placesParCheval[B].find(x=>x.key===ca.key);
        if(cb){ if(ca.place<cb.place) aGagne++; else if(cb.place<ca.place) bGagne++; }
      });
      if(aGagne>bGagne) domDirect[A]++;
      else if(bGagne>aGagne) domDirect[B]++;
    }
  }
  const maxDom = Math.max(0,...Object.values(domDirect));

  const scored = participants.map(p=>{
    const nom=p.nom||p.nomCheval||'';
    const vm=vmMap[nom];
    const lastCourse = (perfMap[nom]||[])[0];
    const allocPrec = lastCourse ? parseFloat(lastCourse.allocation)||0 : 0;
    const domHierarchie = maxDom>0 && domDirect[(nom||'').toUpperCase()]===maxDom;
    const pvm={...p,nom,vmRank:vm?.rank,vmIndice:vm?.indice,allocPrec,domHierarchie,nbConfront:domDirect[(nom||'').toUpperCase()]||0};
    const r=scoreE2(pvm,course);
    return {...pvm,...r};
  }).sort((a,b)=>{
    if(b.total!==a.total) return b.total-a.total;
    return (a.numPmu||a.numero||0)-(b.numPmu||b.numero||0);
  });

  return scored;
}

// ══════════════════════════════════════════════════════
//  TELEGRAM
// ══════════════════════════════════════════════════════
async function envoyerTelegram(texte) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if(!token || !chatId) return false;   // Telegram non configuré : on ignore sans erreur
  const url = `https://api.telegram.org/bot${token}/sendMessage`;
  const r = await fetch(url, {
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body: JSON.stringify({ chat_id: chatId, text: texte, parse_mode:'HTML' })
  });
  if(!r.ok) throw new Error('Telegram HTTP '+r.status+': '+(await r.text()));
  return await r.json();
}

// ══════════════════════════════════════════════════════
//  RÈGLEMENT DES PAPER BETS (après la course)
//  Un pari « pending » est réglé quand l'arrivée + le rapport placé
//  définitif sont publiés (≥12 min après le départ).
// ══════════════════════════════════════════════════════
async function reglerParis(nowMs, debug) {
  const keys = await redis(['SMEMBERS', 'paper:keys']);
  if (!keys || !keys.length) return;
  const vals = await redis(['MGET', ...keys]);
  let traites = 0;
  for (let i = 0; i < keys.length && traites < 6; i++) {
    if (!vals[i]) continue;
    let b; try { b = JSON.parse(vals[i]); } catch (e) { continue; }
    if (b.status !== 'pending') continue;
    const age = (nowMs - Date.parse(b.depart)) / 60000;
    if (age < 12) continue;
    traites++;
    try {
      const m = String(b.id).match(/R(\d+)C(\d+)/); if (!m) continue;
      const base = `https://offline.turfinfo.api.pmu.fr/rest/client/7/programme/${b.date}/R${m[1]}/C${m[2]}`;
      const [pr, rr] = await Promise.all([
        fetch(base + '/participants?specialisation=OFFLINE', { headers: H }),
        fetch(base + '/rapports-definitifs', { headers: H }).catch(() => null)
      ]);
      if (!pr.ok) continue;
      const pj = await pr.json();
      const parts = pj.participants || pj.partants || [];
      const moi = parts.find(p => String(p.numPmu || p.numero) === String(b.numero));
      if (moi && String(moi.statut || '').toUpperCase().includes('NON_PARTANT')) {
        b.status = 'void'; b.note = 'non-partant';
      } else {
        const arrivee = parts.filter(p => p.ordreArrivee && p.ordreArrivee > 0).sort((x, y) => x.ordreArrivee - y.ordreArrivee).map(p => p.numPmu);
        if (arrivee.length < 3) {
          if (age > 360) { b.status = 'void'; b.note = 'sans arrivée'; } else continue;
        } else {
          let blocs = [];
          if (rr && rr.ok) { try { const rj = await rr.json(); blocs = Array.isArray(rj) ? rj : (rj.rapportsDefinitifs || []); } catch (e) {} }
          const blocPlace = blocs.find(x => x.typePari === 'SIMPLE_PLACE');
          const placed = arrivee.slice(0, 3).map(String).includes(String(b.numero));
          if (!blocPlace && age <= 180) continue;      // rapports pas encore publiés : on réessaie au prochain passage
          if (!placed) { b.status = 'done'; b.placed = false; b.rapport = 0; }
          else {
            const ligne = blocPlace && (blocPlace.rapports || []).find(r => String(r.combinaison) === String(b.numero));
            const div = ligne ? (parseFloat(ligne.dividendePourUnEuro) || 0) / 100 : 0;
            if (div > 0) { b.status = 'done'; b.placed = true; b.rapport = div; }
            else { b.status = 'norapport'; b.placed = true; b.rapport = 0; }
          }
        }
      }
      b.settledAt = new Date(nowMs).toISOString();
      await redis(['SET', keys[i], JSON.stringify(b)]);
      debug.settled.push({ id: b.id, status: b.status, placed: b.placed, rapport: b.rapport });
    } catch (e) {
      debug.errors.push({ id: b.id, error: 'règlement: ' + e.message });
    }
  }
}

// ══════════════════════════════════════════════════════
//  HANDLER PRINCIPAL
//  ?secret=XXX            → run normal (cron toutes les 5 min)
//  ?secret=XXX&dry=1      → TEST : évalue les 3 prochaines courses (ou &limit=N),
//                           ignore la fenêtre, n'écrit rien, n'envoie rien
// ══════════════════════════════════════════════════════
export default async function handler(req, res) {
  const secret = req.query.secret;
  if (!process.env.ALERT_SECRET || secret !== process.env.ALERT_SECRET) {
    return res.status(401).json({ error: 'secret invalide' });
  }

  const dry = req.query.dry === '1';
  const limit = Math.min(8, parseInt(req.query.limit) || 3);
  const nowMs = Date.now();
  const now = new Date(nowMs);
  const dp = dateParisDDMMYYYY(now);
  const dateFmt = dp.fmt;
  const debug = {
    mode: dry ? 'DRY-RUN (rien écrit, rien envoyé)' : 'normal',
    dateParis: dateFmt,
    paper: redisOn() ? 'actif (Redis OK)' : 'DÉSACTIVÉ — Upstash non configuré',
    telegram: (process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID) ? 'configuré' : 'non configuré',
    checked: [], evalues: [], alerted: [], deja: [], settled: [], wouldAlert: [], errors: []
  };

  try {
    const progRes = await fetch(`https://offline.turfinfo.api.pmu.fr/rest/client/7/programme/${dateFmt}`, { headers: H });
    if (!progRes.ok) throw new Error('programme HTTP ' + progRes.status);
    const progJson = await progRes.json();
    const reunions = progJson?.programme?.reunions || [];

    const courses = [];
    for (const r of reunions) {
      const hippo = r.hippodrome?.libelleLong || r.hippodrome?.libelleCourt || '';
      const rNum = r.numOfficiel || r.numReunion || '?';
      for (const c of (r.courses || [])) {
        const disc = (c.discipline || c.specialite || '').toUpperCase();
        if (!disc.includes('ATTELE')) continue;
        const heureRaw = String(c.heureDepart || '');
        if (heureRaw.length < 3) continue;
        // heureDepart PMU = epoch ms (cas courant) OU HHMM (heure de Paris) — on gère les deux
        let departMs;
        if (heureRaw.length >= 10) departMs = parseInt(heureRaw);
        else {
          const hh = parseInt(heureRaw.slice(0, -2)) || 0, mi = parseInt(heureRaw.slice(-2)) || 0;
          departMs = parisWallToMs(+dp.yyyy, +dp.mm - 1, +dp.dd, hh, mi);
        }
        courses.push({
          id: `R${rNum}C${c.numOrdre}`, reunion: String(rNum), courseNum: String(c.numOrdre),
          hippodrome: hippo, nom: c.libelle || c.libelleCourt || '',
          distance: c.distance, partants: c.nombreDeclaresPartants || c.nombrePartants,
          allocation: c.montantPrix || c.montantTotalOffert || c.montantAlloue || c.montant || null,
          conditions: c.categorieParticularite || c.conditions || '',
          minsLeft: (departMs - nowMs) / 60000, departMs
        });
      }
    }

    const fenetre = dry
      ? courses.filter(c => c.minsLeft > 0).sort((a, b) => a.minsLeft - b.minsLeft).slice(0, limit)
      : courses.filter(c => c.minsLeft >= FENETRE_MIN && c.minsLeft <= FENETRE_MAX);
    debug.fenetre = fenetre.map(c => ({ id: c.id, minsLeft: Math.round(c.minsLeft) }));

    for (const course of fenetre) {
      debug.checked.push(course.id);
      const e1 = scoreE1(course);
      if (e1.verdict !== 'JOUABLE') { debug.evalues.push({ id: course.id, e1: e1.verdict }); continue; }
      try {
        const scored = await enrichirEtScorer(course, dateFmt);
        const c1 = scored[0];
        if (!c1) continue;
        const t = Math.round(c1.total);
        const num = c1.numPmu || c1.numero;
        const cote = c1.dernierRapportReference?.rapport || c1.dernierRapportDirect?.rapport;
        debug.evalues.push({ id: course.id, e1: 'JOUABLE', c1: num, nom: c1.nom, total: t, lambda: c1.isLambda, cote });
        if (t >= 5 && t <= 7 && c1.isLambda) {
          const rec = {
            id: course.id, date: dateFmt, hippodrome: course.hippodrome, nomCourse: course.nom,
            depart: new Date(course.departMs).toISOString(), numero: num, nom: c1.nom, driver: c1.driver,
            score: t, cote: Number(cote) || null, status: 'pending', loggedAt: new Date(nowMs).toISOString()
          };
          if (dry) { debug.wouldAlert.push(rec); continue; }
          // Enregistrement du paper bet — SET NX = un seul enregistrement par course (anti-doublon)
          let isNew = true;
          if (redisOn()) {
            const key = `paper:${dateFmt}:${course.id}`;
            const ok = await redis(['SET', key, JSON.stringify(rec), 'NX']);
            isNew = (ok === 'OK');
            if (isNew) await redis(['SADD', 'paper:keys', key]);
          }
          if (!isNew) { debug.deja.push(course.id); continue; }
          debug.alerted.push({ id: course.id, numero: num, nom: c1.nom, total: t });
          const msg = `🐎 <b>Alerte C1 ${t}pts</b>\n${course.id} — ${course.hippodrome}\nDépart dans ~${Math.round(course.minsLeft)} min\n\n<b>#${num} ${c1.nom}</b> — ${t}pts 💚 lambda\nDriver : ${c1.driver}\nCote : ${cote}€`;
          try { await envoyerTelegram(msg); } catch (e) { debug.errors.push({ id: course.id, error: 'telegram: ' + e.message }); }
        }
      } catch (e) {
        debug.errors.push({ id: course.id, error: e.message });
      }
    }

    // Règlement des paper bets des courses terminées
    if (redisOn() && !dry) {
      try { await reglerParis(nowMs, debug); } catch (e) { debug.errors.push({ error: 'règlement: ' + e.message }); }
    }

    return res.status(200).json(debug);
  } catch (e) {
    return res.status(500).json({ error: e.message, debug });
  }
}