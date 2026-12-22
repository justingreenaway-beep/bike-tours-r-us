/* Bike Tours R Us: ride-day features, ported from the 2026 crew app and scoped per tour.
   Loaded after app.js and shares its globals (S, FB, $, $$, esc, render, dlg, toast ...).
   Firestore, all under tours/{t}:
     riders/{uid}   { name, email, likes{photoId:1}, ticks{bakId:1}, ratings{bakId:1..10}, quiz{dayId:{s,n}}, votes{dayId:leg}, kc[], kcj[], at }  (each rider writes only their own)
     live/pos       { dayId, stopId, opt, at, by }   the "We're here" tracker
     wall/{id}      { stopId, dayId, town, thumb, uid, rider, at }   photo wall thumbnails;  wallfull/{id} { img }
     extras/{id}    { town, name, must, why, uid, by, at }   bakeries riders add on the road */
'use strict';
const R={riders:{},live:null,wall:[],extras:[],kcNight:null,kcForm:{to:'',off:'',other:'',pts:1,note:'',bto:'',bnote:''},quiz:null,review:null,saveT:null};
const RIDE_ICONS={
  bakeries:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14c0-4 3.6-7 8-7s8 3 8 7v3H4z"/><path d="M8 10.5 9 14M12 9.5V14M16 10.5 15 14"/></svg>',
  court:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m14 4 6 6M11 7l6 6M12.5 5.5l-4 4 6 6 4-4zM9.5 12.5 3 19M3 21h9"/></svg>',
  crew:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14.2c2.9.4 5 2.7 5 5.8"/></svg>'};
Object.assign(icon,RIDE_ICONS);
const RIDE_TABS=[['bakeries','Bakeries'],['court','Court'],['crew','Crew']];
const OFFENCES=['Missing a turn','Forgetting gear','Taking too long','Poor parking','Delaying a photo','Walking slowly','Existing in an annoying fashion','Indicator misuse','Overtaking-related misconduct','Looking too pleased with yourself'];
const tickSvg='<svg width="16" height="12" viewBox="0 0 16 12" aria-hidden="true"><path d="M1.5 6.5l4.5 4 8.5-9" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const rid=()=>Math.random().toString(36).slice(2,10);
const todayIso=()=>iso(new Date());
const hm2min=hm=>{ if(!hm)return null; const [h,m]=String(hm).split(':').map(Number); return h*60+m; };
const min2hm=m=>m==null?'':`${pad(Math.floor(m/60)%24)}:${pad(Math.round(m%60))}`;

/* ---------- data ---------- */
function rideReset(){ R.ridersFor=null; R.riders={}; R.live=null; R.livePos={}; R.locs={}; R.wall=[]; R.extras=[]; R.wallAll=[]; R.extrasAll=[]; R.kcNight=null; R.quiz=null; }
function rideWatch(id){
  rideReset(); R.liveSeen=false; if(typeof locResume==='function')setTimeout(()=>locResume(id),0);
  const quiet=()=>{};
  return [
    FB.watchCol(`tours/${id}/riders`,docs=>{ R.riders={}; docs.forEach(d=>{ if(d.exists)R.riders[d.id]=d.data; }); R.ridersFor=id; applyBlocks(); markSeen(id); render(); if(typeof PV!=='undefined'&&PV.el&&!PV.el.hidden)pvActions(); },quiet),
    FB.watchCol(`tours/${id}/live`,docs=>{ const was=JSON.stringify([R.live,R.livePos]); R.live=null; R.livePos={}; R.locs={};
      docs.forEach(d=>{ if(!d.exists)return; if(d.id==='pos')R.live=d.data; else if(d.id.startsWith('pos-'))R.livePos[d.id]=d.data; else if(d.id.startsWith('loc-'))R.locs[d.id.slice(4)]=d.data; });
      if(JSON.stringify([R.live,R.livePos])!==was||!R.liveSeen){ R.liveSeen=true; render(); } else if($('.loccard'))locRefresh(); },quiet), // v5.7: shared locations only redraw their card
    FB.watchCol(`tours/${id}/wall`,docs=>{ R.wallAll=docs.filter(d=>d.exists).map(d=>({id:d.id,...d.data})); applyBlocks(); render(); },quiet),
    FB.watchCol(`tours/${id}/extras`,docs=>{ R.extrasAll=docs.filter(d=>d.exists).map(d=>({id:'x:'+d.id,docId:d.id,extra:true,...d.data})); applyBlocks(); render(); },quiet)
  ];
}
const blankMe=()=>({name:'',email:'',ticks:{},ratings:{},quiz:{},votes:{},kc:[],kcj:[],check:{},likes:{}});
const myUid=()=>S.user&&S.user.uid;
function me(){ // name from this tour's crew list; otherwise keep the name already saved (e.g. imported from 2026)
  const m=R.riders[myUid()], c=(S.tour&&S.tour.crew||[]).find(x=>x.email&&x.email.toLowerCase()===S.user.email);
  return Object.assign(blankMe(),m||{},{name:c?c.name:(m&&m.name)||myName(),email:S.user.email}); }
function saveMe(m,keys){ // v4.23: writes only the fields this action changed (whole fields, so removed ticks really go).
  // Never before this tour's records have loaded (a blank record used to overwrite the real one), never the profile.
  if(R.ridersFor!==S.tourId){ toast('Still loading your details. Try again in a moment.'); return; }
  const uid=myUid(), cur=R.riders[uid]||{}; R.riders[uid]={...cur,...m,profile:cur.profile}; render();
  const ks=keys&&keys.length?keys:[], data={name:m.name||cur.name||myName(),email:S.user.email,at:FB.now()};
  ks.forEach(k=>{ data[k]=JSON.parse(JSON.stringify(m[k]??(Array.isArray(blankMe()[k])?[]:{}))); });
  R.pend=Object.assign(R.pend||{},data); const path=tp('riders',uid);
  clearTimeout(R.saveT);
  R.saveT=setTimeout(()=>{ const d=R.pend; R.pend=null; FB.update(path,d).catch(e=>{ if(e&&e.code==='not-found')return FB.set(path,d,true); throw e; }).catch(e=>toast(e&&e.code==='permission-denied'?'Your account can\u2019t save to this tour yet. Ask the tour\u2019s organiser for help.':'Saved on this phone. It will sync when you have signal.')); },400);
}
const canRide=()=>!!(S.tour&&(S.tour.memberEmails||[]).includes(S.user.email))||S.editor;
const riders=()=>Object.entries(R.riders).map(([id,v])=>({id,...v})).filter(v=>v.name);
const groupDays=()=>daysSorted().filter(d=>d.kind!=='solo');
const allBak=()=>[...S.bakeries,...R.extras];
const bakById=id=>allBak().find(b=>b.id===id);
function townsOfDay(d){ return [...new Set(S.stops.filter(s=>s.dayId===d.id&&!s.ref).map(s=>s.town))]; }
function dayBakIds(d){ const t=new Set(townsOfDay(d)); return allBak().filter(b=>t.has(b.town)).map(b=>b.id); }
function tourBakIds(){ const s=new Set(); groupDays().forEach(d=>dayBakIds(d).forEach(id=>s.add(id))); return [...s]; }
function crewAvg(){ const sum={},cnt={}; riders().forEach(v=>Object.entries(v.ratings||{}).forEach(([n,r])=>{ if(typeof r==='number'){ sum[n]=(sum[n]||0)+r; cnt[n]=(cnt[n]||0)+1; } }));
  const out={}; Object.keys(sum).forEach(n=>out[n]={a:sum[n]/cnt[n],c:cnt[n]}); return out; }
const isPie=b=>b&&/\bpie\b|pasties?|pastie/i.test(b.must||'')&&!/meringue|cherry|apple|lemon/i.test(b.must||'');

/* ---------- times along a day (anchors from arrive/depart, the rest estimated by km or position) ---------- */
function dayTimes(day,opt,grp){ // grp: a group id (v4.27), null = the shared stops, undefined = all stops
  const key=pathKey(grp,opt), st=stopsOf(day.id,opt,grp), out=st.map((s,i)=>{ const k=kmFor(s,key); return {s,i,km:k!=null&&k!==''?+k:null,arr:hm2min(s.arrive),dep:hm2min(s.depart),est:false}; });
  if(grp&&out[0]&&out[0].arr==null&&out[0].dep==null&&typeof suggestLeave==='function'){ const L=suggestLeave(day,grp,opt); if(L){ out[0].dep=L.t; out[0].est=true; } }
  const anchor=x=>x.arr!=null||x.dep!=null;
  out.forEach((x,i)=>{ if(anchor(x))return;
    let p=i-1; while(p>=0&&!anchor(out[p]))p--; let n=i+1; while(n<out.length&&!anchor(out[n]))n++;
    if(p<0||n>=out.length)return;
    const P=out[p],N=out[n], t0=P.dep??P.arr, t1=N.arr??N.dep;
    const f=(P.km!=null&&N.km!=null&&x.km!=null&&N.km>P.km)?(x.km-P.km)/(N.km-P.km):(i-p)/(n-p);
    x.arr=Math.round(t0+(t1-t0)*f); x.est=true; });
  return out;
}
const etaOf=x=>x?(x.arr??x.dep):null;
// "We're here": live/pos for the whole crew; on a day with groups, live/pos-{groupId} for each group (v4.27)
function liveOn(day,grp){ const g=grp!==undefined?grp:viewGrp(day), G=g&&R.livePos&&R.livePos['pos-'+g];
  if(G&&G.dayId===day.id)return G; return R.live&&R.live.dayId===day.id?R.live:null; }
function optFor(day){ const L=liveOn(day), o=dayOpts(day); if(!o.length)return null; return S.opt[day.id]==null&&L&&o.some(x=>x.id===L.opt)?L.opt:viewOpt(day); }

/* ---------- weather (Open-Meteo, cached per tour on this phone) ---------- */
const WXC={0:['Clear','\u2600\ufe0f'],1:['Mostly clear','\ud83c\udf24\ufe0f'],2:['Partly cloudy','\u26c5'],3:['Overcast','\u2601\ufe0f'],45:['Fog','\ud83c\udf2b\ufe0f'],48:['Icy fog','\ud83c\udf2b\ufe0f'],51:['Light drizzle','\ud83c\udf26\ufe0f'],53:['Drizzle','\ud83c\udf26\ufe0f'],55:['Heavy drizzle','\ud83c\udf27\ufe0f'],56:['Freezing drizzle','\ud83c\udf27\ufe0f'],57:['Freezing drizzle','\ud83c\udf27\ufe0f'],61:['Light rain','\ud83c\udf26\ufe0f'],63:['Rain','\ud83c\udf27\ufe0f'],65:['Heavy rain','\ud83c\udf27\ufe0f'],66:['Freezing rain','\ud83c\udf27\ufe0f'],67:['Freezing rain','\ud83c\udf27\ufe0f'],71:['Light snow','\ud83c\udf28\ufe0f'],73:['Snow','\ud83c\udf28\ufe0f'],75:['Heavy snow','\ud83c\udf28\ufe0f'],77:['Snow grains','\ud83c\udf28\ufe0f'],80:['Showers','\ud83c\udf26\ufe0f'],81:['Showers','\ud83c\udf27\ufe0f'],82:['Heavy showers','\ud83c\udf27\ufe0f'],85:['Snow showers','\ud83c\udf28\ufe0f'],86:['Snow showers','\ud83c\udf28\ufe0f'],95:['Thunderstorm','\u26c8\ufe0f'],96:['Storm with hail','\u26c8\ufe0f'],99:['Storm with hail','\u26c8\ufe0f']};
const wxc=c=>WXC[c]||['\u2014',''];
let WX=null, wxBusy=false, wxErr='';
const wxKey=()=>'tru-wx-'+S.tourId;
const wxPlace=s=>`${(+s.lat).toFixed(2)},${(+s.lon).toFixed(2)}`;
function wxPlaces(){ const m=new Map(); S.stops.filter(hasLL).forEach(s=>m.set(wxPlace(s),[+(+s.lat).toFixed(3),+(+s.lon).toFixed(3)])); return [...m.entries()].slice(0,90); }
function tourSpan(){ const ds=daysSorted().map(d=>dateFor(d)).filter(Boolean); if(!ds.length)return null; return {first:iso(ds.reduce((a,b)=>a<b?a:b)),last:iso(ds.reduce((a,b)=>a>b?a:b))}; }
function wxWanted(){ const sp=tourSpan(); if(!sp)return false; const t=todayIso(), soon=iso(new Date(Date.now()+16*864e5)); return sp.last>=t&&sp.first<=soon; }
async function wxFetch(force){
  if(!S.tourId||wxBusy||!navigator.onLine||!feat('weather'))return;
  if(!WX||WX.tour!==S.tourId){ try{WX=JSON.parse(localStorage.getItem(wxKey())||'null')}catch(e){WX=null} }
  if(!wxWanted())return;
  if(!force&&WX&&Date.now()-WX.at<45*60e3)return;
  const places=wxPlaces(); if(!places.length)return;
  wxBusy=true;
  try{
    const lat=places.map(p=>p[1][0]).join(','), lon=places.map(p=>p[1][1]).join(',');
    const url=`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_gusts_10m`+
      `&hourly=temperature_2m,apparent_temperature,precipitation_probability,weather_code,wind_speed_10m,wind_gusts_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_gusts_10m_max`+
      `&timezone=Australia%2FSydney&wind_speed_unit=kmh&forecast_days=16`;
    const r=await fetch(url); if(!r.ok)throw new Error('wx '+r.status); let j=await r.json(); if(!Array.isArray(j))j=[j];
    const sp=tourSpan(), keep=d=>d===todayIso()||(sp&&d>=sp.first&&d<=sp.last);
    const at={}; j.forEach((o,i)=>{ const key=places[i]&&places[i][0]; if(!key||!o)return; const h=o.hourly||{}, H={};
      (h.time||[]).forEach((ts,k)=>{ if(keep(ts.slice(0,10)))H[ts]=[h.temperature_2m[k],h.apparent_temperature[k],h.precipitation_probability[k],h.weather_code[k],h.wind_speed_10m[k],h.wind_gusts_10m[k]]; });
      const dd=o.daily||{}, D={}; (dd.time||[]).forEach((ds,k)=>{ if(keep(ds))D[ds]=[dd.weather_code[k],dd.temperature_2m_max[k],dd.temperature_2m_min[k],dd.precipitation_probability_max[k],dd.wind_gusts_10m_max[k]]; });
      const c=o.current||{}; at[key]={c:[c.temperature_2m,c.apparent_temperature,c.precipitation,c.weather_code,c.wind_speed_10m,c.wind_gusts_10m],H,D}; });
    WX={tour:S.tourId,at:Date.now(),places:at}; wxErr=''; try{localStorage.setItem(wxKey(),JSON.stringify(WX))}catch(e){}
  }catch(e){ wxErr='Couldn\u2019t reach the weather service.'; }
  wxBusy=false; render();
}
function wxFlags(t,feels,pp,gust,code){ const f=[];
  if(gust>=60)f.push(['Strong gusts','bad']); else if(gust>=45)f.push(['Gusty','warn']);
  if(pp>=70||[63,65,81,82].includes(code))f.push(['Wet roads likely','bad']); else if(pp>=40)f.push(['Chance of rain','warn']);
  if(code>=95)f.push(['Storms','bad']); if([45,48].includes(code))f.push(['Fog','warn']);
  if(feels!=null&&feels<=4)f.push(['Very cold','bad']); else if(feels!=null&&feels<=9)f.push(['Cold','warn']);
  if(t!=null&&t>=33)f.push(['Hot','warn']); return f; }
const flagHtml=f=>f.map(([n,k])=>`<span class="wxflag ${k}">${n}</span>`).join('');
const wxOf=s=>WX&&WX.tour===S.tourId&&hasLL(s)?WX.places[wxPlace(s)]:null;
function hourAt(W,date,min){ if(!W||!date||min==null)return null; const h=Math.min(23,Math.round(min/60)); return W.H[`${iso(date)}T${pad(h)}:00`]||null; }
function stopWx(s,day,eta){
  if(!feat('weather'))return '';
  const W=wxOf(s); if(!W)return '';
  const date=dateFor(day); if(!date)return '';
  const ds=iso(date), t=todayIso(); if(ds<t)return '';
  const H=hourAt(W,date,eta), D=W.D[ds];
  if(H){ const [ht,hf,hp,hc,hw,hg]=H, [hl,hi]=wxc(hc);
    return `<div class="wx"><span class="wxic" aria-hidden="true">${hi}</span><div><small>Forecast${eta!=null?` at ${t12(min2hm(eta))}`:''}</small><b>${Math.round(ht)}\u00b0 ${hl}</b> <span>feels ${Math.round(hf)}\u00b0</span><small>Rain ${hp??0}%, wind ${Math.round(hw)} km/h, gusts ${Math.round(hg)}</small><div class="wxflags">${flagHtml(wxFlags(ht,hf,hp,hg,hc))}</div></div></div>`; }
  if(D){ const [dc,mx,mn,pp,gx]=D, [dl,di]=wxc(dc);
    return `<div class="wx"><span class="wxic" aria-hidden="true">${di}</span><div><small>Forecast for the day</small><b>${Math.round(mn)}\u2013${Math.round(mx)}\u00b0 ${dl}</b><small>Rain up to ${pp??0}%, gusts to ${Math.round(gx)} km/h</small><div class="wxflags">${flagHtml(wxFlags(mx,mn,pp,gx,dc))}</div></div></div>`; }
  return '';
}
function dayWx(day){
  if(!feat('weather'))return '';
  const date=dateFor(day); if(!date)return '';
  const ds=iso(date); if(ds<todayIso())return '';
  if(!wxWanted())return '';
  if(!WX||WX.tour!==S.tourId){ if(!wxBusy&&!wxErr)setTimeout(()=>wxFetch(false),0); return '<p class="wxmuted">Loading the forecast\u2026</p>'; }
  const times=dayTimes(day,optFor(day),viewGrp(day)); let lo=99,hi=-99,pp=0,gu=0,codes=[],n=0;
  times.forEach(x=>{ const W=wxOf(x.s); if(!W)return; const H=hourAt(W,date,etaOf(x));
    if(H){n++;lo=Math.min(lo,H[1]);hi=Math.max(hi,H[0]);pp=Math.max(pp,H[2]||0);gu=Math.max(gu,H[5]);codes.push(H[3]);}
    else if(W.D[ds]){n++;const D=W.D[ds];lo=Math.min(lo,D[2]);hi=Math.max(hi,D[1]);pp=Math.max(pp,D[3]||0);gu=Math.max(gu,D[4]);codes.push(D[0]);} });
  if(!n)return `<p class="wxmuted">The forecast for ${esc(shortDate(date))} appears about 16 days out.</p>`;
  const worst=Math.max(...codes), [l,i]=wxc(worst), fl=wxFlags(hi,lo,pp,gu,worst);
  return `<div class="wxday"><span class="wxic" aria-hidden="true">${i}</span><div><b>Ride-day outlook, ${esc(shortDate(date))}</b><span>${Math.round(lo)}\u2013${Math.round(hi)}\u00b0 at our stops (feels-like low), rain up to ${pp}%, gusts to ${Math.round(gu)} km/h. Worst: ${l.toLowerCase()}.</span><div class="wxflags">${fl.length?flagHtml(fl):'<span class="wxflag ok">Good riding weather</span>'}</div><small class="wxmuted">Open-Meteo, updated ${ago(WX.at)}${wxErr?'. '+esc(wxErr):''}</small></div></div>`;
}
document.addEventListener('visibilitychange',()=>{ if(document.visibilityState==='visible')wxFetch(false); });
setInterval(()=>{ if(document.visibilityState==='visible')wxFetch(false); },10*60e3);

/* ---------- roadbook hooks ---------- */
function rideExtrasIn(town){ return R.extras.filter(b=>b.town===town).sort((a,b)=>tsMs(a.at)-tsMs(b.at)); }
function rideBakBits(b){ // tick, my score, crew average
  if(!canRide())return '';
  const m=me(), on=!!m.ticks[b.id], a=crewAvg()[b.id];
  return `${a?`<span class="cavg">Crew ${a.a.toFixed(1)}/10 (${a.c})</span>`:''}${b.extra?`<span class="near">Crew find${b.by?', '+esc(b.by):''}</span>${b.uid===myUid()||S.editor?` <button type="button" class="linkb" data-xdel="${esc(b.docId)}">Remove</button>`:''}`:''}
    ${on?`<div class="rate"><span>Your score</span><div class="rchips">${[1,2,3,4,5,6,7,8,9,10].map(n=>`<button type="button" data-rate="${esc(b.id)}|${n}" aria-pressed="${m.ratings[b.id]===n}" aria-label="Score ${n}">${n}</button>`).join('')}</div></div>`:''}`;
}
function rideTick(b){ if(!canRide())return ''; const on=!!me().ticks[b.id];
  return `<button type="button" class="tick" data-tick="${esc(b.id)}" aria-pressed="${on}" aria-label="${on?'Untick':'Tick'} ${esc(b.name)}">${tickSvg}</button>`; }
function rideAuditBits(s){
  if(!canRide())return '';
  const list=[...bakeriesIn(s.town),...rideExtrasIn(s.town)], m=me(), c=list.filter(b=>m.ticks[b.id]).length;
  return `<div class="aud-actions">${list.length>1?`<button type="button" class="mini" data-pick>Can\u2019t decide? Pick for me</button>`:''}${c?`<span class="townprog">${c} of ${list.length} tried</span>`:''}<button type="button" class="mini" data-addbak="${esc(s.town)}">+ Add a bakery</button></div>`;
}
function rideStopClass(s,day){ const L=liveOn(day); if(!L||!L.stopId)return '';
  const st=stopsOf(day.id,optFor(day),viewGrp(day)), i=st.findIndex(x=>x.id===L.stopId), k=st.findIndex(x=>x.id===s.id);
  if(i<0||k<0)return ''; return k===i?' is-here':k<i&&iso(new Date())===iso(dateFor(day)||new Date(0))?' passed':''; }
function rideStopBits(s,day){
  if(!day)return '';
  const times=dayTimes(day,optFor(day),viewGrp(day)), x=times.find(t=>t.s.id===s.id), L=liveOn(day);
  const here=L&&L.stopId===s.id;
  const ph=R.wall.filter(p=>p.stopId===s.id).sort((a,b)=>tsMs(a.at)-tsMs(b.at));
  const bf=s.breakfast&&(s.breakfast.items||[]).length?`<details class="brekkie" data-k="bf-${esc(s.id)}"><summary>Coffee and breakfast</summary>${s.breakfast.note?`<p class="bknote">${esc(s.breakfast.note)}</p>`:''}<ul class="bklist">${s.breakfast.items.map(i=>`<li><a href="${mapsUrl({name:i.name,town:s.town,placeId:i.placeId})}" target="_blank" rel="noopener">${esc(i.name)}</a> <span class="bkmeta">${i.hours?esc(i.hours):''}</span>${i.why?`<div class="bkwhy">${esc(i.why)}</div>`:''}${i.must?`<div class="must">Order: ${esc(i.must)}</div>`:''}</li>`).join('')}</ul></details>`:'';
  return `${here?'<div class="here-flag">We\u2019re here</div>':''}${stopWx(s,day,etaOf(x))}${bf}
    ${ph.length&&feat('photos')?`<div class="pstrip">${ph.map(p=>`<button type="button" class="thumb" data-photo="${esc(p.id)}"><img src="${p.thumb}" alt="Photo at ${esc(p.town)} by ${esc(p.rider||'')}"></button>`).join('')}</div>`:''}
    <div class="stop-actions">${navMenu(stopTarget(s))}${canRide()?`${day.kind!=='solo'&&feat('live')?`<button type="button" class="mini here" data-here="${esc(day.id)}|${esc(s.id)}" aria-pressed="${!!here}">We\u2019re here</button>`:''}${feat('photos')?`<label class="mini addph">Add photo<input type="file" accept="image/*" data-ph="${esc(day.id)}|${esc(s.id)}" hidden></label>`:''}`:''}</div>`;
}
function rideVote(day){
  if(!canRide()||!day.best||!day.best.title||day.kind==='solo')return '';
  const st=stopsOf(day.id,optFor(day),viewGrp(day)), legs=[]; for(let i=0;i<st.length-1;i++)legs.push(`${st[i].town} to ${st[i+1].town}`);
  const best=day.best.title, tally={}; riders().forEach(v=>{ const x=v.votes&&v.votes[day.id]; if(x)tally[x]=(tally[x]||0)+1; });
  const mine=me().votes[day.id], agree=tally[best]||0, others=Object.entries(tally).filter(([k])=>k!==best).sort((a,b)=>b[1]-a[1]);
  return `<div class="vote"><div class="vhead">Crew verdict</div><div class="vrow"><button type="button" class="mini" data-vote="${esc(day.id)}" aria-pressed="${mine===best}">Agree, best leg</button>
    <select class="vsel" data-votesel="${esc(day.id)}" aria-label="Pick a better leg"><option value="">Better leg was\u2026</option>${legs.filter(l=>l!==best).map(l=>`<option${mine===l?' selected':''}>${esc(l)}</option>`).join('')}</select></div>
    <p class="vtally">${agree} agree${others.length?'. '+others.map(([k,c])=>`${esc(k)}: ${c}`).join(', '):''}</p></div>`;
}
function dayDone(day){ const d=dateFor(day); return !!d&&iso(d)<todayIso(); }
S.dayOpen=new Set();
function rideDayDone(day){
  if(!dayDone(day))return {cls:'',bar:''};
  const ids=dayBakIds(day), m=me(), t=ids.filter(id=>m.ticks[id]).length, ph=R.wall.filter(p=>p.dayId===day.id).length, open=S.dayOpen.has(day.id);
  return {cls:open?' done open':' done',bar:`<div class="donebar"><span class="dbtick" aria-hidden="true">\u2713</span><span><b>Done.</b> ${feat('bakeries')?`${t} of ${ids.length} bakeries ticked`:'All ridden'}${ph&&feat('photos')?`, ${ph} photo${ph===1?'':'s'}`:''}</span><button type="button" class="mini" data-dayopen="${esc(day.id)}" aria-expanded="${open}">${open?'Hide':'Show day'}</button></div>`};
}

/* ---------- Today ---------- */
/* Home (Today tab): a personal "You" card, then a main card that changes with the tour's timeline:
   more than 7 days out (countdown, route, who's coming), the final week (meet, outlook, pre-ride checklist),
   ride days (live tracker), and afterwards (Wrapped, awards, photos). */
const CHECK_DEFAULT=['Bike serviced','Tyres and pressures checked','Chain lubed','Comms paired and charged','Puncture kit and tools packed','Read the tour brief','Fuel up the night before'];
const checkItems=()=>{ const c=S.tour&&S.tour.checklist; return Array.isArray(c)&&c.length?c:CHECK_DEFAULT; };
const checkKey=t=>slug(t).slice(0,40)||'item';
function checkDone(v){ const c=(v&&v.check)||{}; return checkItems().filter(t=>c[checkKey(t)]).length; }
const firstName=()=>String(me().name||'').split(/\s+/)[0]||'there';
function tourStage(){ // {stage:'nodates'|'before'|'week'|'ride'|'after', days, firstG, lastG, todays}
  const t=todayIso(), dated=daysSorted().map(d=>({d,date:dateFor(d)})).filter(x=>x.date);
  if(!S.tour.startDate||!dated.length)return {stage:'nodates'};
  const group=dated.filter(x=>x.d.kind!=='solo'), firstG=group[0]||dated[0], lastG=group[group.length-1]||dated[dated.length-1];
  const mineSolo=x=>x.d.kind!=='solo'||!x.d.who||new RegExp('\\b'+String(me().name).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\b','i').test(x.d.who)||S.editor;
  const todays=dated.filter(x=>iso(x.date)===t).filter(mineSolo).map(x=>x.d);
  if(todays.length)return {stage:'ride',todays,firstG,lastG};
  if(iso(firstG.date)>t){ const days=Math.round((new Date(iso(firstG.date))-new Date(t))/864e5); return {stage:days<=7?'week':'before',days,firstG,lastG}; }
  if(iso(lastG.date)>=t)return {stage:'ride',todays:[],firstG,lastG}; // a rest day in the middle
  return {stage:'after',firstG,lastG};
}
function myRoom(dayIds){ const nm=me().name;
  for(const id of dayIds){ for(const n of nightsOf(id)){ const r=(n.rooms||[]).find(x=>(x.who||[]).includes(nm)); if(r){ const d=S.days.find(x=>x.id===id);
    return {title:`${r.type||'Room'}${r.who.length>1?' with '+r.who.filter(x=>x!==nm).join(', '):', just you'}`,where:`${d?d.label+', ':''}${n.place||''}`}; } } }
  return null; }
function unreadAnn(){ const a=S.anns[0]; if(!a)return null; let seen=''; try{seen=localStorage.getItem(annSeenKey())||''}catch(e){} return seen===a.id?null:a; }
function youCard(st){
  const m=me(), ids=tourBakIds(), mine=ids.filter(id=>m.ticks[id]).length, items=[];
  const it=(b,s)=>items.push(`<div><b>${b}</b>${s}</div>`);
  if(st.stage==='ride'&&st.todays.length){
    const d=st.todays[0], room=myRoom([d.id]); if(feat('nights'))it(room?esc(room.title):'No room listed',room?'Tonight, '+esc(room.where.split(', ').pop()):'Check the roadbook for tonight');
    const today=dayBakIds(d).filter(id=>m.ticks[id]).length; if(feat('bakeries'))it(`${mine} ${mine===1?'bakery':'bakeries'}`,`${today} ticked today`);
    const night=courtNights().find(n=>n.dayId===d.id);
    if(night){ const used=(m.kc||[]).filter(c=>c.night===d.id).reduce((a,c)=>a+c.pts,0); it(`${Math.max(0,5-used)} of 5 points`,'left for Koala Court tonight'); }
    const against=kcAll().filter(c=>c.to===m.name).length; if(feat('court'))it(`${against} charge${against===1?'':'s'}`,'against you so far');
  } else if(st.stage==='after'){
    const rows=boardRows(), pos=rows.findIndex(r=>r.id===myUid());
    if(feat('bakeries'))it(`${mine} ${mine===1?'bakery':'bakeries'}`,pos>=0&&mine?`${ordinal(pos+1)} on the board`:'on the board');
    const {t}=courtTotals(), ct=Object.entries(t).sort((a,b)=>b[1].tot-a[1].tot), cp=ct.findIndex(([n])=>n===m.name);
    if(feat('court'))it(`${cp>=0?ct[cp][1].tot:0} points`,cp>=0?`Koala Court, ${ordinal(cp+1)} most wanted`:'Koala Court: a clean record');
    const q=Object.values(m.quiz||{}).reduce((a,x)=>a+(x&&x.s||0),0), qn=Object.values(m.quiz||{}).reduce((a,x)=>a+(x&&x.n||0),0); if(feat('trivia'))it(qn?`${q} of ${qn}`:'No trivia','trivia');
    const ph=R.wall.filter(p=>p.uid===myUid()).length; if(feat('photos'))it(`${ph} photo${ph===1?'':'s'}`,'on the wall');
  } else {
    const room=myRoom(groupDays().map(d=>d.id)); if(feat('nights'))it(room?esc(room.title):'No room yet',room?esc(room.where):'Beds still being booked');
    if(st.stage==='week'&&feat('checklist')){ const n=checkItems().length, k=checkDone(m); it(`${k} of ${n} ready`,'your pre-ride checklist'); }
    else it(canRide()?'On the crew':'Not on the crew list',esc(S.tour.name||''));
  }
  if(!items.length)it(canRide()?'On the crew':'Not on the crew list',esc(S.tour.name||''));
  const a=unreadAnn();
  return `<div class="you"><div class="lbl">${st.stage==='after'?'Your tour':'You'}</div><div class="ygrid">${items.join('')}</div>
    ${a?`<div class="unread"><span class="dot"></span><span><b>${esc(a.by||'Update')}:</b> ${esc(a.text)} <button type="button" class="linkb" data-anndismiss="${esc(a.id)}">Got it</button></span></div>`:''}</div>`;
}
const ordinal=n=>n+(n%100>=11&&n%100<=13?'th':['th','st','nd','rd'][n%10]||'th');
function routeList(){ return `<div class="days">${daysSorted().map(d=>`<div style="--c:var(--${esc(d.colour||'blue')})"><i></i><span>${esc(d.label)} \u00b7 ${esc(d.title||'')}</span><b>${dayKm(d)?esc(Math.round(dayKm(d)))+' km':'\u2014'}</b></div>`).join('')}</div>`; }
function whosComing(){
  const seen=new Set(Object.values(R.riders).map(v=>String(v.email||'').toLowerCase()).filter(Boolean)), names=new Set(Object.values(R.riders).map(v=>v.name));
  const crew=(S.tour.crew||[]).slice().sort((a,b)=>String(a.name).localeCompare(b.name));
  if(!crew.length)return '';
  return `<div class="tdcard"><h3 class="tdh">Who\u2019s coming</h3><div class="whochips">${crew.map(c=>{ const on=(c.email&&seen.has(c.email.toLowerCase()))||names.has(c.name);
    return `<button type="button" data-person="${esc(c.name)}" class="${on?'':'no'}" title="${on?'Has opened the app':'Hasn\u2019t opened the app yet'}">${esc(c.name)}${on?'':'?'}</button>`; }).join('')}</div><p class="muted" style="font-size:12.5px;margin:6px 0 0">Faded names haven\u2019t opened this tour in the app yet.</p></div>`;
}
function miniOutlook(){ // one tile per riding day, from the first stop's daily forecast
  if(!feat('weather'))return '';
  if(!WX||WX.tour!==S.tourId){ if(wxWanted()&&!wxBusy&&!wxErr)setTimeout(()=>wxFetch(false),0); return '<p class="wxmuted">The forecast appears about 16 days out.</p>'; }
  const tiles=groupDays().map(d=>{ const date=dateFor(d), s=stopsOf(d.id).find(hasLL), W=s&&wxOf(s), D=W&&date&&W.D[iso(date)];
    const wd=date?date.toLocaleDateString('en-AU',{weekday:'short'}):d.label;
    if(!D)return `<div>${esc(wd)}<b>\u2014</b>Not yet</div>`; const [c,mx,mn,pp,gx]=D, [l,ic]=wxc(c);
    return `<div>${esc(wd)}<b>${ic} ${Math.round(mn)}\u2013${Math.round(mx)}\u00b0</b>${gx>=45?'Gusty':(pp>=20||c>=51)?(pp||0)+'% rain':'Dry'}</div>`; });
  return `<div class="wxmini">${tiles.join('')}</div>`;
}
function checklistCard(){
  if(!canRide())return ''; const m=me(), c=m.check||{};
  return `<div class="tdcard"><h3 class="tdh">Before you go</h3><ul class="check">${checkItems().map(t=>{ const k=checkKey(t), on=!!c[k];
    return `<li><button type="button" class="box${on?' on':''}" data-check="${esc(k)}" aria-pressed="${on}" aria-label="${esc(t)}">${on?'\u2713':''}</button><span>${esc(t)}</span></li>`; }).join('')}</ul></div>`;
}
const locFor=st=>st.stage==='week'||st.stage==='ride'||locList().length||locSharing()?locCard():''; // v5.7
function rideToday(){
  markSeen(S.tourId);
  const T=S.tour, st=tourStage();
  if(st.stage==='nodates') return `<p class="hi">G\u2019day ${esc(firstName())}</p>${youCard({stage:'before'})}<div class="tdhead"><span class="tdday">${esc(T.name)}</span><h2>Dates to be set</h2><p class="muted">${S.editor?'Set the start date in the Plan tab.':'Check back once the organisers set the dates.'}</p></div>${whosComing()}`;
  const fcol=`var(--${esc(st.firstG.d.colour||'blue')})`;
  if(st.stage==='before'){
    const gd=groupDays(), km=gd.reduce((a,d)=>a+dayKm(d),0);
    return `<p class="hi">G\u2019day ${esc(firstName())}</p><p class="hisub">${esc(T.name)} is taking shape.</p>${youCard(st)}${locFor(st)}
      <div class="tdmain" style="--c:${fcol}"><span class="tag">${T.kind==='day'?'Next ride':'Next tour'}</span><h2>${st.days} days to go</h2><p class="muted" style="margin:0">${esc(longDate(st.firstG.date))}${T.meet?' \u00b7 '+esc(T.meet):''}</p>
        <div class="stats"><div>${gd.length}<small>riding days</small></div><div>${km?Math.round(km).toLocaleString():'\u2014'}<small>km</small></div>${feat('bakeries')?`<div>${tourBakIds().length}<small>bakeries</small></div>`:''}</div></div>
      <div class="tdcard"><h3 class="tdh">The route so far</h3>${routeList()}<p style="margin:8px 0 0"><button type="button" class="linkb" data-tab-go="roadbook">Open the roadbook</button></p></div>
      ${whosComing()}`;
  }
  if(st.stage==='week'){
    return `<p class="hi">G\u2019day ${esc(firstName())}</p><p class="hisub">${st.days===1?(T.kind==='day'?'The ride’s tomorrow.':'Tour starts tomorrow.'):`${st.days} sleeps. Time to get the bike ready.`}</p>${youCard(st)}${locFor(st)}
      <div class="tdmain" style="--c:${fcol}"><span class="tag">${esc(st.firstG.d.label)}, ${esc(longDate(st.firstG.date))}</span><h2>${st.days===1?'Tomorrow':`${st.days} days to go`}</h2><p class="muted" style="margin:0">${esc(T.meet||st.firstG.d.title||'')}</p></div>
      ${feat('weather')?`<div class="tdcard"><h3 class="tdh">Ride-day outlook</h3>${miniOutlook()}</div>`:''}
      ${feat('checklist')?checklistCard():''}
      <p class="tdfoot"><button type="button" class="linkb" data-tab-go="roadbook">Read the tour brief in the roadbook</button></p>`;
  }
  if(st.stage==='ride'){
    if(!st.todays.length) return `<p class="hi">Rest day, ${esc(firstName())}</p>${youCard(st)}${locFor(st)}<div class="tdmain" style="--c:${fcol}"><span class="tag">${esc(T.name)}</span><h2>No riding today</h2><p class="muted" style="margin:0">Back on the bikes soon. The full plan is in the roadbook.</p></div>`;
    const d=st.todays[0];
    return `<p class="hi">${esc(d.label)}, ${esc(firstName())}</p>${youCard(st)}${locFor(st)}${st.todays.map(todayDay).join('')}`;
  }
  const rows=boardRows(), A=awards(), b=A.B, {t}=courtTotals(), wanted=Object.entries(t).filter(([,v])=>v.tot>0).sort((x,y)=>y[1].tot-x[1].tot)[0];
  const ph=R.wall.slice().sort((x,y)=>tsMs(y.at)-tsMs(x.at)).slice(0,4);
  return `<p class="hi">What a ride, ${esc(firstName())}</p><p class="hisub">${esc(T.name)} is in the books.</p>${youCard(st)}${locFor(st)}
    ${feat('wrapped')?`    <div class="tdmain" style="--c:var(--purple)"><span class="tag">That\u2019s a wrap</span><h2>Your Wrapped is ready</h2><p class="muted" style="margin:0">A picture card of your tour to save or share.</p>
      <div class="planbar"><button class="btn primary" type="button" data-wrapped="me">My Wrapped</button><button class="btn" type="button" data-wrapped="crew">Crew Wrapped</button></div></div>`:''}
    ${feat('bakeries')?`    <div class="tdcard"><h3 class="tdh">The awards</h3><div class="awmini">
      <div>Best bakery<b>${A.bo?esc(b(A.bo).name):'Not judged'}</b></div>${feat('court')?`<div>Most wanted<b>${wanted?esc(wanted[0]):'Nobody'}</b></div>`:''}</div>
      <p style="margin:8px 0 0"><button type="button" class="linkb" data-tab-go="bakeries">See the full board</button></p></div>`:''}
    ${feat('photos')&&R.wall.length?`<div class="tdcard"><h3 class="tdh">Photo wall</h3><span class="muted" style="font-size:13px">${R.wall.length} photos from the crew</span><div class="phmini">${ph.map(p=>`<button type="button" class="thumb" data-photo="${esc(p.id)}"><img src="${p.thumb}" alt=""></button>`).join('')}</div><p style="margin:8px 0 0"><button type="button" class="linkb" data-tab-go="crew">Open the photo wall</button></p></div>`:''}`;
}
document.addEventListener('click',e=>{ const b=e.target.closest('[data-check]'); if(!b)return; const m=me(); m.check=Object.assign({},m.check); const k=b.dataset.check; if(m.check[k])delete m.check[k]; else m.check[k]=true; saveMe(m,['check']); });

/* Home on a day with groups (v4.27): your group, the meet-up, and where the other groups are */
function meetCard(d,times,i,grp,opt){
  const G=dayGroups(d); if(!G.length)return ''; const g=groupOf(d,grp);
  const mi=times.findIndex(x=>(x.s.tags||[]).includes('Meet up')), m=mi>=0?times[mi]:null, before=m&&i<mi;
  const others=G.filter(x=>x.id!==grp).map(x=>{ const L=liveOn(d,x.id), at=L&&S.stops.find(s=>s.id===L.stopId);
    return `<p><span class="gdot" style="--g:var(--${esc(x.colour||'blue')})"></span><b>${esc(x.name)}</b>: ${at?`at ${esc(at.town)}${L.at?`, ${esc(ago(L.at))}`:''}`:'no position yet'}</p>`; }).join('');
  return `<div class="tdcard meetcard" style="--c:var(--${esc((g&&g.colour)||d.colour||'blue')})"><small>${g?'Your group':'Groups today'}</small><h3>${g?esc(g.name):esc(andList(G.map(x=>x.name)))}</h3>
    ${g&&(g.who||[]).length?`<p class="tdmeta">${esc(g.who.join(', '))}</p>`:''}
    ${m?`<p class="meetline">${before?'Meet-up':'Met up at'} <b>${esc(m.s.town)}</b>${etaOf(m)!=null?`, ${m.est?'about ':''}${esc(t12(min2hm(etaOf(m))))}`:''}</p>`:''}
    ${before||!m?others:''}</div>`;
}
function todayDay(d){
  const col=`var(--${esc(d.colour||'blue')})`, opt=optFor(d), grp=viewGrp(d), times=dayTimes(d,opt,grp), L=liveOn(d);
  let i=L?times.findIndex(x=>x.s.id===L.stopId):-1; const started=i>=0; if(i<0)i=0;
  const cur=times[i], nx=times[i+1], rule=Number(S.tour.fuelRangeKm)||0, myR=typeof myFuelVehicle==='function'?Number((myFuelVehicle()||{}).fuelRange)||0:0, mine=myR&&(!rule||myR<rule), range=mine?myR:rule;
  if(!cur) return `<div class="tdhead" style="--c:${col}"><span class="tdday">${esc(d.label)}</span><h2>${esc(d.title)}</h2></div><p class="muted">No stops yet.</p>`;
  let lf=0; for(let j=i;j>=0;j--){ if((times[j].s.tags||[]).includes('Fuel')||j===0){lf=j;break} }
  const since=cur.km!=null&&times[lf].km!=null?cur.km-times[lf].km:null;
  const nf=times.findIndex((x,j)=>j>i&&(x.s.tags||[]).includes('Fuel')), toF=nf>0&&times[nf].km!=null&&cur.km!=null?times[nf].km-cur.km:null;
  const low=range&&since!=null&&toF!=null&&since+toF>range;
  const ahead=times.slice(i).filter(x=>!x.s.ref).map(x=>{ const date=dateFor(d), eta=x===cur?(cur.dep??cur.arr):etaOf(x);
    const open=[...bakeriesIn(x.s.town),...rideExtrasIn(x.s.town)].filter(b=>{ const o=openState(b,{date,t:min2hm(eta)}); return !o||o.cls!=='shut'; }).slice(0,3);
    return open.length?`<li><b>${esc(x.s.town)}</b> <span class="muted">${x===cur?'here':(x.est?'about ':'')+t12(min2hm(eta))}</span><span class="tdbk">${open.map(b=>`${esc(b.name)}${b.must?` <i>(${esc(b.must)})</i>`:''}`).join('; ')}</span></li>`:''; }).filter(Boolean).slice(0,4);
  const bf=!started&&cur.s.breakfast&&(cur.s.breakfast.items||[]).length?`<div class="tdcard"><h3 class="tdh">Coffee and breakfast</h3>${cur.s.breakfast.note?`<p style="margin:0 0 6px">${esc(cur.s.breakfast.note)}</p>`:''}<ul class="bklist">${cur.s.breakfast.items.map(x=>`<li><b>${esc(x.name)}</b>${x.hours?` <span class="bkmeta">${esc(x.hours)}</span>`:''}</li>`).join('')}</ul></div>`:'';
  const night=nightsOf(d.id);
  return `<div class="tdhead" style="--c:${col}"><span class="tdday">${esc(d.label)}${d.who?`, ${esc(d.who)}`:''}, ${esc(longDate(dateFor(d)))}</span><h2>${esc(d.title)}</h2></div>
    ${meetCard(d,times,i,grp,opt)}
    <div class="tdcard tdnow" style="--c:${col}">${started?`<small>The group is at</small><h3>${esc(cur.s.town)}</h3>`:`<small>Starting from</small><h3>${esc(cur.s.town)}</h3>${cur.dep!=null?`<p>Depart ${esc(t12(min2hm(cur.dep)))}</p>`:''}`}</div>
    ${nx?`<div class="tdcard tdnext" style="--c:${col}"><small>Next stop</small><h3>${esc(nx.s.town)}</h3><p class="tdmeta">${etaOf(nx)!=null?`${nx.est?'About':'ETA'} ${esc(t12(min2hm(etaOf(nx))))}`:''}${nx.km!=null&&cur.km!=null?`, ${nx.km-cur.km} km`:''}</p>${stopWx(nx.s,d,etaOf(nx))}
        ${canRide()&&d.kind!=='solo'&&feat('live')?`<button type="button" class="tdgo" data-here="${esc(d.id)}|${esc(nx.s.id)}">We\u2019re here: ${esc(nx.s.town)}</button>`:''}</div>
      <div class="tdfuel"><div><small>Since fuel</small><b>${since!=null?since+' km':'\u2014'}</b></div><div><small>Next fuel</small><b>${nf>0?esc(times[nf].s.town)+(toF!=null?', '+toF+' km':''):'End of day'}</b></div></div>
      ${low?`<p class="warn tdwarn">More than ${mine?`your bike\u2019s ${range} km range`:`the ${range} km range`} to the next fuel stop. Top up here if you can.</p>`:''}`
    :`<div class="tdcard tdnext" style="--c:${col}"><small>End of the day</small><h3>Made it to ${esc(cur.s.town)}</h3>${night.length?'':''}${courtNights().some(n=>n.dayId===d.id)?`<button type="button" class="btn primary tdgo" data-tab-go="court">Koala Court tonight</button>`:''}</div>`}
    ${nightBlock(d.id)}
    ${bf}
    <div class="tdwx" style="--c:${col}">${dayWx(d)}</div>
    ${feat('bakeries')&&ahead.length?`<div class="tdcard"><h3 class="tdh">Bakeries open ahead</h3><ul class="tdlist2">${ahead.join('')}</ul></div>`:''}
    <div style="--c:${col}">${restOfDayNav(d)}${mapBlock(d)}</div>
    <p class="tdfoot"><button type="button" class="linkb" data-tab-go="roadbook">Open ${esc(d.label)} in the roadbook</button>${started&&canRide()?` <button type="button" class="linkb" data-here="-|${esc(d.id)}">Reset position</button>`:''}</p>`;
}

/* ---------- Bakeries tab: passport, board, awards ---------- */
function boardRows(){
  const ids=new Set(tourBakIds());
  return riders().map(v=>{ const t=Object.keys(v.ticks||{}).filter(n=>ids.has(n)); const q=Object.values(v.quiz||{}).reduce((a,x)=>a+(x&&x.s||0),0);
    const per={}; groupDays().forEach(d=>{ const di=new Set(dayBakIds(d)); per[d.id]=t.filter(n=>di.has(n)).length; });
    return {id:v.id,name:v.name,t:t.length,r:Object.keys(v.ratings||{}).length,q,per,mine:v.id===myUid()}; }).sort((a,b)=>b.t-a.t||b.r-a.r||a.name.localeCompare(b.name)); // bakeries ticked, then bakeries scored
}
const BEST_MIN=3; // Best bakery needs scores from at least this many riders
function awards(){ // v4.19: one award (Best bakery); the trivia champion lives in the Trivia section
  const ent=Object.entries(crewAvg()).filter(([id])=>bakById(id)), rows=boardRows();
  const bo=ent.filter(([,v])=>v.c>=BEST_MIN).sort((a,b)=>b[1].a-a[1].a||b[1].c-a[1].c)[0]||null;
  const near=ent.filter(([,v])=>v.c<BEST_MIN).sort((a,b)=>b[1].c-a[1].c||b[1].a-a[1].a)[0]||null;
  const quizTop=rows.filter(r=>r.q>0).sort((a,b)=>b.q-a.q)[0];
  return {bo,near,rows,quizTop,B:x=>x&&bakById(x[0])};
}
function rideBakeries(){
  if(!canRide())return notRiding();
  const m=me(), ids=tourBakIds(), mine=ids.filter(id=>m.ticks[id]).length, A=awards(), rows=A.rows;
  const aw=(t,n,sub)=>`<div class="award"><small>${t}</small><b>${n?esc(n):'Still being judged'}</b>${sub?`<span>${sub}</span>`:''}</div>`;
  const b=A.B;
  const tried=allBak().filter(x=>m.ticks[x.id]);
  return `<section class="sec" style="margin-top:14px"><h2>Bakery passport</h2>
    <div class="ppbig"><b>${mine}</b><span>of ${ids.length} bakeries on the group route</span></div>
    <div class="pdays">${groupDays().map(d=>{ const di=dayBakIds(d), you=di.filter(id=>m.ticks[id]).length, top=rows.filter(r=>r.per[d.id]>0).sort((a,c)=>c.per[d.id]-a.per[d.id])[0];
      return `<div class="pday" style="--c:var(--${esc(d.colour||'blue')})"><h3>${esc(d.label)}</h3><div class="bar"><i style="width:${di.length?Math.round(you/di.length*100):0}%"></i></div><small>You: ${you} of ${di.length}</small><small>Leader: ${top?esc(top.name)+' ('+top.per[d.id]+')':'nobody yet'}</small></div>`; }).join('')}</div>
    <div class="bkrules"><span class="bkh">How it works</span><p><b>Tick</b> a bakery in the roadbook when you eat there, then <b>score</b> it out of 10.</p><p><b>Best bakery</b> goes to the crew\u2019s highest average score, from at least ${BEST_MIN} riders.</p></div></section>
    <section class="sec"><h2>Leaderboard</h2><div class="lbwrap">${rows.length?`<table class="lb"><thead><tr><th></th><th>Rider</th><th>Bakeries</th><th>Rated</th></tr></thead><tbody>${rows.map((r,i)=>`<tr class="${r.mine?'mine':''}"><td class="pos">${i+1}</td><td>${personBtn(r.name)}</td><td><b>${r.t}</b></td><td>${r.r}</td></tr>`).join('')}</tbody></table>`:'<p class="muted">No one on the board yet. Tick a bakery to get started.</p>'}</div></section>
    <section class="sec"><h2>Best bakery</h2><div class="awards one">
      ${aw(`Best bakery of ${esc(S.tour.name||'the tour')}`,A.bo&&b(A.bo).name,A.bo?`${esc(b(A.bo).town)} · crew average ${A.bo[1].a.toFixed(1)}/10 from ${A.bo[1].c} riders`:(A.near?`Closest so far: ${esc(b(A.near).name)}, scored by ${A.near[1].c} of the ${BEST_MIN} riders needed`:`Needs scores from at least ${BEST_MIN} riders`))}</div></section>
    <section class="sec"><h2>What I\u2019ve tried</h2><ul class="tried">${tried.length?tried.map(x=>`<li>${esc(x.name)}${m.ratings[x.id]?` <b>${m.ratings[x.id]}/10</b>`:''} <span class="muted">${esc(x.town)}</span></li>`).join(''):'<li class="muted" style="list-style:none;margin-left:-18px">Nothing ticked yet.</li>'}</ul>
      <div class="planbar"><button type="button" class="btn" data-wrapped="me">My Wrapped</button><button type="button" class="btn" data-wrapped="crew">Crew Wrapped</button>${tried.length||Object.keys(m.quiz).length?'<button type="button" class="btn small danger" data-ride="resetme">Clear my ticks and scores</button>':''}</div></section>`;
}
function notRiding(){ return `<div class="empty"><h2 style="margin-bottom:8px">Not on this tour</h2><p>Ask the tour\u2019s organiser to add <b>${esc(S.user.email)}</b> to this tour\u2019s crew list.</p></div>`; }

/* ---------- Koala Court ---------- */
function courtNights(){ // group days that end with an overnight stop or a booked bed
  if(!feat('court'))return [];
  return groupDays().filter(d=>stopsOf(d.id).some(s=>(s.tags||[]).includes('Overnight'))||nightsOf(d.id).length).map((d,i)=>{
    const st=stopsOf(d.id), ov=st.filter(s=>(s.tags||[]).includes('Overnight')).pop()||st[st.length-1];
    return {n:i+1,dayId:d.id,place:ov?ov.town:'',colour:d.colour}; });
}
function officersList(){ const out=[]; (S.tour.roles||[]).forEach(r=>{ if(!r.name)return; if(/koala.*judge/i.test(r.role))out.push([r.name,'Judge']); else if(/koala.*(deputy|marshal)/i.test(r.role))out.push([r.name,'Deputy']); }); return out; }
// rider name -> bench title; "Mel" also matches a role filled as "Melissa" (and the other way round)
function bench(){ const out={}, pool=[...new Set([...crewNames(),...riders().map(v=>v.name)])];
  officersList().forEach(([n,title])=>{ out[n]=title; const a=n.toLowerCase();
    pool.forEach(p=>{ const b=String(p).toLowerCase(); if(b.length>=3&&a.length>=3&&(a.startsWith(b)||b.startsWith(a)))out[p]=title; }); });
  return out; }
// people I've blocked: their photos, bakery finds and charges are hidden from me (v4.18)
function applyBlocks(){ const B=typeof isBlocked==='function'?isBlocked:()=>false; R.wall=(R.wallAll||[]).filter(p=>!B(p.uid)); R.extras=(R.extrasAll||[]).filter(x=>!B(x.uid)); if(S.annsAll)S.anns=S.annsAll.filter(a=>!B(a.uid)); }
function kcAll(){ const out=[]; riders().filter(v=>!(typeof isBlocked==='function'&&isBlocked(v.id))).forEach(v=>(v.kc||[]).forEach(c=>out.push({...c,by:v.name,byId:v.id}))); return out; }
function kcBench(){ const B=bench(), out=[]; riders().forEach(v=>{ if(B[v.name])(v.kcj||[]).forEach(c=>out.push({...c,by:v.name,byId:v.id})); }); return out; }
function courtTotals(){ const t={}, nights=courtNights(), add=(c,charge)=>{ const r=t[c.to]=t[c.to]||{tot:0,n:{},charges:0}; r.tot+=c.pts; r.n[c.night]=(r.n[c.night]||0)+c.pts; if(charge)r.charges++; };
  kcAll().forEach(c=>add(c,true)); kcBench().forEach(c=>add(c,false)); return {t,nights}; }
function curNight(){ const ns=courtNights(); if(!ns.length)return null;
  if(R.kcNight&&ns.some(n=>n.dayId===R.kcNight))return ns.find(n=>n.dayId===R.kcNight);
  const t=todayIso(); const d=ns.find(n=>{ const day=S.days.find(x=>x.id===n.dayId); const dt=day&&dateFor(day); return dt&&iso(dt)>=t; });
  return d||ns[ns.length-1]; }
function rideCourt(){
  if(!canRide())return notRiding();
  const ns=courtNights(), B=bench(), m=me();
  const officers=officersList();
  let h=`<section class="court"><div class="courthead"><p class="kicker">Koala Court</p><h2>Koala Court</h2><p class="lede">Judicial Reform Package. Last year\u2019s system was apparently too loose, too corrupt and insufficiently documented. This year\u2019s is documented.</p></div>
    <div class="officers">${officers.length?officers.map(([n,r])=>`<div><small>${r}</small><b>${esc(n)}</b></div>`).join(''):`<div><small>Bench</small><b>Not appointed</b></div>`}<div><small>Legal status</small><b>Extremely robust if your legal system is a pub</b></div></div>
    ${officers.length?'':`<p class="notice">No Judge or Deputy yet. ${S.editor?'Add the Koala Court judge and deputy in Plan, Crew, Roles.':'The tour’s editors will appoint them.'}</p>`}
    <details class="rules" data-k="kc-rules"><summary>The rules</summary><div class="rgrid"><div class="rcard"><h3>Procedure</h3><ul><li>Each rider gets <b>five points per night</b> to allocate.</li><li>Participation is mandatory.</li><li>A person has <b>60 seconds</b> to present charges.</li><li>The accused receives <b>no rebuttal</b>.</li><li>No appeal mechanism exists.</li><li>Evidence is not required. Witnesses are not required. Truth is apparently optional.</li><li>The Judge and Deputy may impose sanctions and grant good-behaviour reductions.</li></ul></div>
      <div class="rcard"><h3>Possible offences</h3><ul class="offlist">${OFFENCES.map(o=>`<li>${esc(o)}</li>`).join('')}</ul></div></div></details>`;
  if(!ns.length) return h+`<p class="muted">The court sits on nights away. This tour has no overnight stops yet.</p></section>`;
  const night=curNight(); R.kcNight=night.dayId;
  const used=(m.kc||[]).filter(c=>c.night===night.dayId).reduce((a,c)=>a+c.pts,0), left=5-used, F=R.kcForm;
  const din=dinnerFor(night.dayId);
  const names=crewNames();
  h+=`<div class="nights" role="group" aria-label="Night">${ns.map(n=>`<button type="button" class="kn" data-kn="${esc(n.dayId)}" aria-pressed="${n.dayId===night.dayId}"><b>Night ${n.n}</b><small>${esc(n.place)}</small></button>`).join('')}</div>
    <p class="kcdin">${din?`Court sits at dinner: ${esc(din.place)}${din.time?', '+esc(t12(din.time)):''}.`:'Court sits at dinner. Venue to be confirmed.'}</p>
    <div class="kgrid"><div class="kcard"><h3>Lay a charge</h3><p class="pill">${left} of 5 points left tonight</p>
      <label class="fl">Accused<select data-kcf="to"><option value="">Accused\u2026</option>${names.filter(n=>n!==m.name).map(n=>`<option${F.to===n?' selected':''}>${esc(n)}</option>`).join('')}</select></label>
      <label class="fl">Offence<select data-kcf="off"><option value="">Offence\u2026</option>${OFFENCES.map(o=>`<option${F.off===o?' selected':''}>${esc(o)}</option>`).join('')}<option value="other"${F.off==='other'?' selected':''}>Other (specify)</option></select></label>
      ${F.off==='other'?`<label class="fl">Describe the offence<input data-kcf="other" maxlength="60" value="${esc(F.other)}" placeholder="e.g. Ordering a salad at a bakery"></label>`:''}
      <label class="fl">Points<input data-kcf="pts" type="number" min="1" max="${Math.max(1,left)}" value="${Math.min(F.pts||1,Math.max(1,left))}" inputmode="numeric"></label>
      <label class="fl">Particulars (optional)<input data-kcf="note" maxlength="100" value="${esc(F.note)}" placeholder="What happened, allegedly"></label>
      <button class="btn primary" type="button" data-ride="kcsub"${left<=0?' disabled':''}>Lay charge</button>
      <p class="kcowe">${(()=>{ const owing=riders().map(v=>({r:v.name,left:5-(v.kc||[]).filter(c=>c.night===night.dayId).reduce((a,c)=>a+c.pts,0)})).filter(x=>x.left>0);
        return owing.length?`Mandatory participation: ${owing.map(o=>`<b>${esc(o.r)}</b> (${o.left})`).join(', ')} still ${owing.length>1?'have':'has'} points to allocate.`:riders().length?'All points allocated. The court is in session.':''; })()}</p></div>
    <div class="kcard"><h3>Prosecution clock</h3><div class="timer" id="kctimer"><div class="ring" id="kcring"><span id="kctime">60</span></div></div><p class="verdict-line" id="kcverdict">Sixty seconds per charge. Not one more.</p><button class="btn" type="button" data-ride="kctimer">Start 60 seconds</button>
      ${B[m.name]?`<div class="bench"><h4>Sitting as ${B[m.name]}</h4><label class="fl">Rider<select data-kcf="bto"><option value="">Rider\u2026</option>${names.map(n=>`<option${F.bto===n?' selected':''}>${esc(n)}</option>`).join('')}</select></label>
        <label class="fl">Reason<input data-kcf="bnote" maxlength="100" value="${esc(F.bnote)}" placeholder="e.g. Contempt of court"></label>
        <div class="bbtns"><button class="mini" type="button" data-bench="1">Sanction +1</button><button class="mini" type="button" data-bench="2">Sanction +2</button><button class="mini good" type="button" data-bench="-1">Reduction \u22121</button><button class="mini good" type="button" data-bench="-2">Reduction \u22122</button></div></div>`:''}</div></div>`;
  const ch=kcAll().filter(c=>c.night===night.dayId).sort((a,b)=>a.at-b.at), bj=kcBench().filter(c=>c.night===night.dayId).sort((a,b)=>a.at-b.at);
  h+=`<div class="docket"><div class="dhead2"><h3>Tonight\u2019s docket</h3><button class="btn primary" type="button" data-ride="kcreview">Start dinner review</button></div><ol>
    ${ch.length||bj.length?ch.map(c=>`<li><b class="pts">+${c.pts}</b><div><div><b>${personBtn(c.to)}</b> charged by ${personBtn(c.by)}</div><div class="off">${esc(c.off)}${c.note?`: \u201c${esc(c.note)}\u201d`:''}</div></div>${c.byId===myUid()?`<button class="mini" type="button" data-kcdel="${esc(c.id)}">Withdraw</button>`:`<button class="mini rep" type="button" data-report="charge|||${esc(c.byId)}|${esc(c.id)}|||${esc(c.by)}" aria-label="Report this charge">Report</button>`}</li>`).join('')+
      bj.map(c=>`<li class="${c.pts<0?'red':'san'}"><b class="pts">${c.pts>0?'+':''}${c.pts}</b><div><div><b>${esc(c.to)}</b> ${c.pts<0?'good-behaviour reduction':'sanction'} from the ${esc(B[c.by]||'bench')}</div><div class="off">${esc(c.note||'')}</div></div>${c.byId===myUid()?`<button class="mini" type="button" data-kcjdel="${esc(c.id)}">Undo</button>`:''}</li>`).join('')
    :'<li class="muted" style="display:block">No charges yet tonight. Suspicious.</li>'}</ol></div>`;
  const {t}=courtTotals(), rows=Object.entries(t).filter(([,v])=>v.tot!==0||v.charges).sort((a,b)=>b[1].tot-a[1].tot);
  h+=`<h3 class="sub">Court leaderboard</h3><div class="lbwrap">${rows.length?`<table class="lb"><thead><tr><th></th><th>Accused</th>${ns.map(n=>`<th>N${n.n}</th>`).join('')}<th>Total</th></tr></thead><tbody>${rows.map(([r,v],i)=>`<tr class="${r===m.name?'mine':''}"><td class="pos">${i===0?'<span class="crown wanted">Most wanted</span>':i+1}</td><td>${esc(r)}</td>${ns.map(n=>`<td>${v.n[n.dayId]||''}</td>`).join('')}<td><b>${v.tot}</b></td></tr>`).join('')}</tbody></table>`:'<p class="muted">A clean record so far. It won\u2019t last.</p>'}</div></section>`;
  return h;
}
let kcT=null;
function startTimer(){
  clearInterval(kcT); let s=60; const tick=()=>{ const el=$('#kctime'), ring=$('#kcring'), box=$('#kctimer'), v=$('#kcverdict'); if(!el)return;
    el.textContent=s; ring.style.setProperty('--p',s/60); box.classList.add('run'); box.classList.toggle('late',s<=10);
    v.textContent=s>0?'The prosecution may begin.':'Time. The accused receives no rebuttal.'; if(s<=0){box.classList.remove('run','late');} };
  tick(); kcT=setInterval(()=>{ s--; tick(); if(s<=0){ clearInterval(kcT); kcT=null; try{navigator.vibrate&&navigator.vibrate([200,100,200])}catch(e){} } },1000);
}
function reviewStep(){
  const D=R.review, n=courtNights().find(x=>x.dayId===D.night), B=bench();
  if(D.i<0) return dlg(`<p class="drk">Night ${n.n}, ${esc(n.place)}</p><h3 class="drh">Koala Court is now in session</h3><p>${D.list.length} matter${D.list.length===1?'':'s'} before the court. No rebuttals. No appeals. Evidence optional.</p><div class="dbtns"><button class="btn primary" type="button" data-dr="next">Hear the first charge</button><button class="btn" type="button" data-close>Adjourn</button></div>`);
  if(D.i>=D.list.length){ const t={}; D.list.forEach(c=>t[c.to]=(t[c.to]||0)+c.pts); const r=Object.entries(t).sort((a,b)=>b[1]-a[1]);
    return dlg(`<p class="drk">Tonight\u2019s verdict</p>${r.length?`<h3 class="drh">${esc(r[0][0])}</h3><p>Most charged tonight with ${r[0][1]} point${r[0][1]===1?'':'s'}.</p><ol class="drlist">${r.map(([k,v])=>`<li><span>${esc(k)}</span><b>${v}</b></li>`).join('')}</ol>`:'<h3 class="drh">No charges</h3><p>Either a perfect day or a cover-up.</p>'}<div class="dbtns"><button class="btn primary" type="button" data-close>Court adjourned</button></div>`); }
  const c=D.list[D.i];
  dlg(`<p class="drk">Matter ${D.i+1} of ${D.list.length}</p><h3 class="drh">${esc(c.to)}</h3><p class="droff">${esc(c.off)}</p>${c.note&&!c.bench?`<p class="drnote">\u201c${esc(c.note)}\u201d</p>`:''}<p class="drby">${c.bench?'Ruled by the '+esc(B[c.by]||'bench'):'Brought by '+esc(c.by)}</p><p class="drpts">${c.pts>0?'+':''}${c.pts}</p>
    <div class="dbtns"><button class="btn primary" type="button" data-dr="next">${D.i===D.list.length-1?'Hand down the verdict':'Next charge'}</button><button class="btn" type="button" data-dr="timer">60-second timer</button></div>`);
}

/* ---------- Crew tab: trivia, photo wall, updates ---------- */
function seeded(seed){ let x=seed; return ()=>{ x=(x*9301+49297)%233280; return x/233280; }; }
function quizFor(day,idx){
  const towns=[...new Set(S.stops.map(s=>s.town).filter(Boolean))];
  const facts=stopsOf(day.id).filter(s=>s.fact&&!s.ref); const seen=new Set(); const rnd=seeded((idx+1)*77);
  return facts.filter(s=>!seen.has(s.town)&&seen.add(s.town)).map(s=>{
    const clue=s.fact.replace(new RegExp(s.town.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'gi'),'___');
    const pool=towns.filter(x=>x!==s.town&&!s.fact.includes(x)); const opts=[s.town];
    for(let g=0;opts.length<4&&g<200;g++){ const c=pool[Math.floor(rnd()*pool.length)]; if(c&&!opts.includes(c))opts.push(c); }
    for(let i=opts.length-1;i>0;i--){ const j=Math.floor(rnd()*(i+1)); [opts[i],opts[j]]=[opts[j],opts[i]]; }
    return {t:s.town,clue,opts}; });
}
function quizHtml(){
  const m=me(), Q=R.quiz;
  if(Q){ const d=S.days.find(x=>x.id===Q.dayId), qs=quizFor(d,groupDays().indexOf(d)), col=`var(--${esc(d.colour||'blue')})`;
    if(Q.done) return `<div class="qcard" style="--c:${col}"><p class="qscore">${Q.s}/${qs.length}</p><p>${Q.s===qs.length?'Perfect round. Drinks are on you.':Q.s>=qs.length/2?'Solid effort.':'Koala Court may have questions.'}${Q.practice?' Practice round, so your saved score hasn\u2019t changed.':''}</p><button type="button" class="btn" data-ride="qhome">Back to quizzes</button></div>`;
    const q=qs[Q.i];
    return `<div class="qcard" style="--c:${col}"><div class="qmeta">${esc(d.label)}, question ${Q.i+1} of ${qs.length}${Q.practice?' (practice, score already saved)':''}</div><p class="qclue">${esc(q.clue)}</p>
      <div class="qopts">${q.opts.map(o=>`<button type="button" class="qopt${Q.ans?(o===q.t?' right':o===Q.ans?' wrong':''):''}" data-qa="${esc(o)}"${Q.ans?' disabled':''}>${esc(o)}</button>`).join('')}</div>
      ${Q.ans?`<div class="qfoot"><p>${Q.ans===q.t?'Correct.':'It was '+esc(q.t)+'.'}</p><button type="button" class="btn" data-ride="${Q.i===qs.length-1?'qdone':'qnext'}">${Q.i===qs.length-1?'See score':'Next question'}</button></div>`:''}</div>`; }
  const days=groupDays().map((d,i)=>({d,qs:quizFor(d,i)})).filter(x=>x.qs.length), qt=boardRows().filter(r=>r.q>0).sort((a,b)=>b.q-a.q)[0];
  if(!days.length) return '<p class="muted">Trivia is built from the \u201cDid you know?\u201d facts on each stop. None yet for this tour.</p>';
  return `${qt?`<p class="qchamp">Trivia champion: <b>${esc(qt.name)}</b>, ${qt.q} point${qt.q===1?'':'s'}</p>`:''}<div class="qtabs">${days.map(({d,qs})=>{ const r=m.quiz[d.id]; return `<button type="button" class="qtab" style="--c:var(--${esc(d.colour||'blue')})" data-qday="${esc(d.id)}"><b>${esc(d.label)}</b><small>${qs.length} questions</small><span>${r?`Your score ${r.s}/${r.n}`:'Not played'}</span></button>`; }).join('')}</div>`;
}
/* Photo wall (v4.11): filter pills, collapsible days with counts, likes. Viewer below. */
S.wallF='all'; S.wallClosed=new Set();
const likeCounts=()=>{ const c={}; riders().forEach(v=>Object.keys(v.likes||{}).forEach(id=>c[id]=(c[id]||0)+1)); return c; };
const dayIdx=id=>daysSorted().findIndex(d=>d.id===id);
const tripOrder=(a,b)=>(dayIdx(a.dayId)-dayIdx(b.dayId))||(tsMs(a.at)-tsMs(b.at));
const tripList=()=>R.wall.slice().sort(tripOrder);
function wallList(){ // the photos the wall is showing, in the order shown
  const f=S.wallF, lk=likeCounts(); let ps=tripList();
  if(f==='mine')ps=ps.filter(p=>p.uid===myUid());
  else if(f==='loved')ps=ps.filter(p=>lk[p.id]).sort((a,b)=>lk[b.id]-lk[a.id]||tripOrder(a,b));
  else if(f.startsWith('d:'))ps=ps.filter(p=>p.dayId===f.slice(2));
  else if(f.startsWith('r:'))ps=ps.filter(p=>(p.uid||p.rider)===f.slice(2));
  return ps;
}
function wcell(p,lk){ return `<button type="button" class="wcell" data-photo="${esc(p.id)}"><img src="${p.thumb}" alt="Photo at ${esc(p.town)}${p.rider?' by '+esc(p.rider):''}" loading="lazy">${lk[p.id]?`<i class="wlike">♥ ${lk[p.id]}</i>`:''}<span>${esc(p.town)}<small>${esc(p.rider||'')}</small></span></button>`; }
function wallHtml(){
  if(!R.wall.length) return '<p class="muted">No photos yet. Tap “Add photo” on any stop in the roadbook.</p>';
  const lk=likeCounts(), all=tripList(), f=S.wallF;
  const days=daysSorted().filter(d=>all.some(p=>p.dayId===d.id));
  const by={}; all.forEach(p=>{ const k=p.uid||p.rider; if(!k)return; (by[k]=by[k]||{name:p.rider||'Someone',n:0}).n++; });
  const pill=(k,l)=>`<button type="button" data-wallf="${esc(k)}" aria-pressed="${f===k}">${l}</button>`;
  const mine=all.filter(p=>p.uid===myUid()).length, loved=all.filter(p=>lk[p.id]).length;
  let h=`<div class="wfil" role="group" aria-label="Show photos">${pill('all',`All <small>${all.length}</small>`)}${mine?pill('mine',`Mine <small>${mine}</small>`):''}${loved?pill('loved',`♥ Most loved <small>${loved}</small>`):''}${days.map(d=>pill('d:'+d.id,esc(d.label))).join('')}</div>`;
  const ks=Object.keys(by).sort((a,b)=>by[b].n-by[a].n||by[a].name.localeCompare(by[b].name));
  if(ks.length>1)h+=`<div class="wfil" role="group" aria-label="Photos by rider">${ks.map(k=>pill('r:'+k,`${esc(by[k].name)} <small>${by[k].n}</small>`)).join('')}</div>`;
  const ps=wallList();
  if(!ps.length)h+='<p class="muted">No photos here yet.</p>';
  else if(f==='loved')h+=`<div class="wgrid">${ps.map(p=>wcell(p,lk)).join('')}</div>`;
  else h+=daysSorted().map(d=>{ const dp=ps.filter(p=>p.dayId===d.id); if(!dp.length)return '';
    return `<details class="wdet" data-k="wd-${esc(d.id)}" data-wd="${esc(d.id)}"${S.wallClosed.has(d.id)?'':' open'}><summary class="wday" style="color:var(--${esc(d.colour||'blue')})">${esc(d.label)}: ${esc(d.title||'')} <small>${dp.length} photo${dp.length===1?'':'s'}</small></summary><div class="wgrid">${dp.map(p=>wcell(p,lk)).join('')}</div></details>`; }).join('');
  return h+`<div class="planbar"><button type="button" class="btn" data-ride="savephotos">Save all photos (${R.wall.length})</button></div><p class="muted" id="pdlstatus" style="font-size:13px"></p>`;
}
document.addEventListener('toggle',e=>{ const d=e.target; if(d.matches&&d.matches('details.wdet')){ d.open?S.wallClosed.delete(d.dataset.wd):S.wallClosed.add(d.dataset.wd); } },true);
function rideCrew(){
  if(!canRide())return notRiding();
  return `<section class="sec" style="margin-top:14px"><h2>Updates</h2>${updatesHtml()}</section>
    ${feat('trivia')?`<section class="sec"><h2>Trivia</h2>${quizHtml()}</section>`:''}
    ${feat('photos')?`<section class="sec"><h2>Photo wall</h2>${wallHtml()}</section>`:''}
    ${feat('wrapped')?`    <section class="sec"><h2>Wrapped</h2><p class="muted" style="margin:0 0 8px">A picture card of your tour to save or share.</p><div class="planbar"><button type="button" class="btn primary" data-wrapped="me">My Wrapped</button><button type="button" class="btn" data-wrapped="crew">Crew Wrapped</button></div></section>`:''}`;
}
function rideView(tab){ const h=typeof crew2026Hint==='function'?crew2026Hint():''; if(tab==='bakeries')return h+rideBakeries(); if(tab==='court')return h+rideCourt(); if(tab==='crew')return h+rideCrew(); return ''; }

/* ---------- photos ---------- */
function loadImg(file){ return new Promise((res,rej)=>{ const u=URL.createObjectURL(file), im=new Image(); im.onload=()=>res(im); im.onerror=rej; im.src=u; }); }
function shrink(im,max,q){ const s=Math.min(1,max/Math.max(im.naturalWidth,im.naturalHeight)), c=document.createElement('canvas'); c.width=Math.round(im.naturalWidth*s); c.height=Math.round(im.naturalHeight*s); c.getContext('2d').drawImage(im,0,0,c.width,c.height); return c.toDataURL('image/jpeg',q); }
async function addPhoto(file,spec){
  const [dayId,stopId]=spec.split('|'), s=S.stops.find(x=>x.id===stopId); if(!file||!s)return;
  toast('Adding photo\u2026');
  try{ const im=await loadImg(file);
    let full=shrink(im,1400,.72); if(full.length>230000)full=shrink(im,1100,.62); if(full.length>230000)full=shrink(im,900,.55);
    const thumb=shrink(im,360,.6), id=FB.newId(tp('wall'));
    FB.batch([{op:'set',path:tp('wallfull',id),data:{img:full}},{op:'set',path:tp('wall',id),data:{stopId,dayId,town:s.town,thumb,uid:myUid(),rider:myName(),at:FB.now()}}])
      .catch(e=>toast(e&&e.code==='permission-denied'?'You don\u2019t have permission to add photos.':'That photo didn\u2019t upload.'));
    toast(navigator.onLine?'Photo added to the wall':'Photo saved. It will upload when you have signal.');
  }catch(e){ toast('Couldn\u2019t add that photo. Try again.'); }
}
function dataUrlFile(u,name){ const b=atob(u.split(',')[1]), a=new Uint8Array(b.length); for(let i=0;i<b.length;i++)a[i]=b.charCodeAt(i); return new File([a],name,{type:'image/jpeg'}); }
async function savePhotos(){
  const st=t=>{ const el=$('#pdlstatus'); if(el)el.textContent=t; };
  const list=R.wall.slice().sort((a,b)=>(daysSorted().findIndex(d=>d.id===a.dayId)-daysSorted().findIndex(d=>d.id===b.dayId))||(tsMs(a.at)-tsMs(b.at)));
  const files=[]; for(let i=0;i<list.length;i++){ st(`Getting photo ${i+1} of ${list.length}\u2026`); const p=list[i]; let img=p.thumb;
    try{ const s=await FB.get(tp('wallfull',p.id)); if(s.exists&&s.data.img)img=s.data.img; }catch(e){}
    files.push(dataUrlFile(img,`${S.tourId}-${pad(i+1)}-${slug(p.town)}.jpg`)); }
  for(let i=0;i<files.length;i+=20){ const batch=files.slice(i,i+20);
    if(navigator.canShare&&navigator.canShare({files:batch})){ try{ await navigator.share({files:batch,title:`${S.tour.name} photos`}); }catch(e){ if(e&&e.name==='AbortError'){ st('Stopped.'); return; } } }
    else batch.forEach(f=>{ const a=document.createElement('a'); a.href=URL.createObjectURL(f); a.download=f.name; document.body.appendChild(a); a.click(); a.remove(); });
    if(i+20<files.length&&!confirm(`Saved ${Math.min(i+20,files.length)} of ${files.length}. Save the next ${Math.min(20,files.length-i-20)}?`))break; }
  st('Done. On iPhone, choose \u201cSave Images\u201d in the share sheet.');
}

/* ---------- full-screen photo viewer (v4.11) ----------
   Swipe left/right (or arrow keys, or the ‹ › buttons) to move, swipe down or ✕ / Esc to close, tap the photo to hide the bars.
   Moves through a list: the wall's current filter when opened from the wall, otherwise every photo in trip order.
   Shows the thumbnail at once and swaps in the full photo; the photos either side are fetched ahead. */
const PV={el:null,ids:[],i:0,full:new Map(),busy:new Set(),drag:null};
function openViewer(id,list){
  const ids=(list||tripList()).map(p=>p.id); let i=ids.indexOf(id); if(i<0){ ids.unshift(id); i=0; }
  PV.ids=ids; PV.i=i;
  if(!PV.el){ PV.el=document.createElement('div'); PV.el.className='pv'; PV.el.setAttribute('role','dialog'); PV.el.setAttribute('aria-modal','true'); PV.el.setAttribute('aria-label','Photo viewer'); document.body.appendChild(PV.el); }
  PV.el.hidden=false; PV.el.classList.remove('bare'); document.documentElement.classList.add('pvopen');
  PV.el.innerHTML=`<div class="pvtop"><div class="pvcap" id="pvcap" aria-live="polite"></div><button type="button" class="pvx" data-pv="close" aria-label="Close">✕</button></div>
    <div class="pvstage" id="pvstage"><div class="pvtrack" id="pvtrack"></div>
      <button type="button" class="pvnav prev" data-pv="prev" aria-label="Previous photo">‹</button><button type="button" class="pvnav next" data-pv="next" aria-label="Next photo">›</button></div>
    <div class="pvact" id="pvact"></div><div class="pvfilm" id="pvfilm"></div>`;
  pvFilm(); pvShow();
}
function closeViewer(){ if(!PV.el||PV.el.hidden)return; PV.el.hidden=true; PV.el.innerHTML=''; document.documentElement.classList.remove('pvopen'); }
const pvPhoto=id=>R.wall.find(p=>p.id===id);
const pvSrc=p=>PV.full.get(p.id)||p.thumb;
async function pvLoad(id){
  if(!id||PV.full.has(id)||PV.busy.has(id))return; PV.busy.add(id);
  try{ const s=await FB.get(tp('wallfull',id)); if(s.exists&&s.data.img){ PV.full.set(id,s.data.img); if(PV.full.size>40)PV.full.delete(PV.full.keys().next().value);
    if(PV.el)$$(`img[data-pid="${CSS.escape(id)}"]`,PV.el).forEach(im=>im.src=s.data.img); } }catch(e){}
  PV.busy.delete(id);
}
function pvSlide(id){ const p=id&&pvPhoto(id); return `<div class="pvslide">${p?`<img src="${pvSrc(p)}" data-pid="${esc(p.id)}" alt="Photo at ${esc(p.town)}${p.rider?' by '+esc(p.rider):''}" draggable="false">`:''}</div>`; }
function pvShow(){
  PV.ids=PV.ids.filter(id=>pvPhoto(id)); if(!PV.ids.length)return closeViewer();
  PV.i=Math.max(0,Math.min(PV.i,PV.ids.length-1));
  const id=PV.ids[PV.i], p=pvPhoto(id), d=S.days.find(x=>x.id===p.dayId), tr=$('#pvtrack'); if(!tr)return;
  tr.classList.remove('anim'); tr.style.transform=''; tr.innerHTML=pvSlide(PV.ids[PV.i-1])+pvSlide(id)+pvSlide(PV.ids[PV.i+1]);
  const when=p.at?new Date(tsMs(p.at)):null;
  $('#pvcap').innerHTML=`<b>${d?esc(d.label)+' · ':''}${esc(p.town||'')}</b><small>${PV.i+1} of ${PV.ids.length}${p.rider?' · by '+esc(p.rider):''}${when?' · '+esc(shortDate(when))+', '+esc(t12(pad(when.getHours())+':'+pad(when.getMinutes()))):''}</small>`;
  $('.pvnav.prev',PV.el).disabled=PV.i===0; $('.pvnav.next',PV.el).disabled=PV.i===PV.ids.length-1;
  pvActions(); $$('#pvfilm button',PV.el).forEach((b,k)=>{ b.classList.toggle('on',k===PV.i); b.setAttribute('aria-current',k===PV.i?'true':'false'); });
  const on=$('#pvfilm .on',PV.el); if(on)on.scrollIntoView({block:'nearest',inline:'center',behavior:'smooth'});
  [0,1,-1,2].forEach(k=>pvLoad(PV.ids[PV.i+k]));
}
function pvFilm(){ $('#pvfilm').innerHTML=PV.ids.map((id,k)=>{ const p=pvPhoto(id); return p?`<button type="button" data-pvgo="${k}" aria-label="Photo ${k+1}: ${esc(p.town)}"><img src="${p.thumb}" alt="" loading="lazy"></button>`:''; }).join(''); }
function pvActions(){
  const p=pvPhoto(PV.ids[PV.i]); if(!p)return; const n=likeCounts()[p.id]||0, mine=!!(me().likes||{})[p.id];
  $('#pvact').innerHTML=`${canRide()?`<button type="button" data-pv="like" class="${mine?'liked':''}" aria-pressed="${mine}">${mine?'♥':'♡'} ${n?n+' ':''}${n===1?'like':n?'likes':'Like'}</button>`:n?`<span class="pvn">♥ ${n}</span>`:''}
    <button type="button" data-pv="share">Save or share</button>${S.stops.some(s=>s.id===p.stopId)?'<button type="button" data-pv="stop">Show the stop</button>':''}
    ${p.uid!==myUid()?`<button type="button" data-report="photo|||${esc(p.id)}|||${esc(p.rider||'')}">Report</button>`:''}${p.uid===myUid()||S.editor?'<button type="button" data-pv="del" class="del">Delete</button>':''}`;
}
function pvGo(dir){ // animate one step, then redraw around the new photo
  const j=PV.i+dir, tr=$('#pvtrack'); if(tr&&!dir){ tr.classList.add('anim'); tr.style.transform=''; return; }
  if(!tr||j<0||j>=PV.ids.length){ if(tr){ tr.classList.add('anim'); tr.style.transform=''; } return; }
  tr.classList.add('anim'); tr.style.transform=`translateX(${dir>0?-66.6667:0}%)`;
  let done=false; const fin=()=>{ if(done)return; done=true; PV.i=j; pvShow(); };
  tr.addEventListener('transitionend',fin,{once:true}); setTimeout(fin,320);
}
async function pvShare(p){
  await pvLoad(p.id); const img=PV.full.get(p.id)||p.thumb, f=dataUrlFile(img,`${slug(S.tour.name||S.tourId)}-${slug(p.town||'photo')}.jpg`);
  if(navigator.canShare&&navigator.canShare({files:[f]})){ try{ await navigator.share({files:[f],title:p.town}); }catch(e){} return; }
  const a=document.createElement('a'); a.href=URL.createObjectURL(f); a.download=f.name; document.body.appendChild(a); a.click(); a.remove();
}
document.addEventListener('click',async e=>{
  if(!PV.el||PV.el.hidden||!PV.el.contains(e.target))return;
  const g=e.target.closest('[data-pvgo]'); if(g){ PV.i=+g.dataset.pvgo; pvShow(); return; }
  const b=e.target.closest('[data-pv]'); if(!b)return; const a=b.dataset.pv, p=pvPhoto(PV.ids[PV.i]);
  if(a==='close')return closeViewer();
  if(a==='prev'||a==='next')return pvGo(a==='next'?1:-1);
  if(!p)return;
  if(a==='like'){ const m=me(); m.likes={...(m.likes||{})}; m.likes[p.id]?delete m.likes[p.id]:m.likes[p.id]=1; saveMe(m,['likes']); pvActions(); return; }
  if(a==='share')return pvShare(p);
  if(a==='stop'){ closeViewer(); S.tab='roadbook'; sessionStorage.setItem('tru-tab','roadbook'); S.dayOpen.add(p.dayId); render();
    setTimeout(()=>{ const el=document.getElementById('stop-'+p.stopId); if(el){ el.scrollIntoView({block:'center',behavior:'smooth'}); el.classList.add('flash'); setTimeout(()=>el.classList.remove('flash'),1800); } },120); return; }
  if(a==='del'){ if(!confirm('Delete this photo for everyone?'))return;
    try{ await FB.batch([{op:'del',path:tp('wallfull',p.id)},{op:'del',path:tp('wall',p.id)}]); R.wall=R.wall.filter(x=>x.id!==p.id); PV.ids=PV.ids.filter(x=>x!==p.id); toast('Photo deleted'); if(PV.ids.length){ pvFilm(); pvShow(); } else closeViewer(); render(); }
    catch(x){ toast('Couldn’t delete that photo.'); } }
});
document.addEventListener('keydown',e=>{ if(!PV.el||PV.el.hidden)return;
  if(e.key==='ArrowRight'){ e.preventDefault(); pvGo(1); } else if(e.key==='ArrowLeft'){ e.preventDefault(); pvGo(-1); } else if(e.key==='Escape'){ e.preventDefault(); closeViewer(); } });
// swipe: sideways moves, down closes, a tap hides or shows the bars
document.addEventListener('pointerdown',e=>{ const st=e.target.closest('#pvstage'); if(!st||e.target.closest('.pvnav')||e.button>0)return;
  PV.drag={x:e.clientX,y:e.clientY,t:Date.now(),ax:null,id:e.pointerId}; try{st.setPointerCapture(e.pointerId)}catch(x){} });
document.addEventListener('pointermove',e=>{ const D=PV.drag; if(!D||e.pointerId!==D.id)return; const dx=e.clientX-D.x, dy=e.clientY-D.y;
  if(!D.ax&&Math.hypot(dx,dy)>8)D.ax=Math.abs(dx)>Math.abs(dy)?'x':'y';
  const tr=$('#pvtrack'), st=$('#pvstage'); if(!tr)return;
  if(D.ax==='x'){ const edge=(dx>0&&PV.i===0)||(dx<0&&PV.i===PV.ids.length-1); tr.style.transform=`translateX(calc(-33.3333% + ${edge?dx/3:dx}px))`; }
  if(D.ax==='y'&&dy>0){ st.style.transform=`translateY(${dy}px)`; PV.el.style.background=`rgba(0,0,0,${Math.max(.3,1-dy/400)})`; } });
function pvEnd(e){ const D=PV.drag; if(!D||(e&&e.pointerId!==D.id))return; PV.drag=null; const st=$('#pvstage'); if(!st)return;
  const dx=e.clientX-D.x, dy=e.clientY-D.y, fast=Date.now()-D.t<300, w=st.offsetWidth;
  st.style.transform=''; PV.el.style.background='';
  if(D.ax==='x'){ if(dx<-w*.18||(fast&&dx<-40))pvGo(1); else if(dx>w*.18||(fast&&dx>40))pvGo(-1); else pvGo(0); return; }
  if(D.ax==='y'){ if(dy>110||(fast&&dy>60))closeViewer(); return; }
  if(!D.ax&&e.type==='pointerup')PV.el.classList.toggle('bare');
}
document.addEventListener('pointerup',pvEnd); document.addEventListener('pointercancel',pvEnd);

/* ---------- Wrapped (picture card) ---------- */
// Wrapped share images (v5.1): the design system's dark palette, drawn with Geist and Geist Mono
const WR={W:1080,H:1350,bg:'#0A0A0B',ink:'#F4F4F5',mut:'#A8A8B0',ln:'#27272B',vis:'#F2C200',red:'#F26B5E',d:['#5AA2F5','#F59A3A','#3CC57F','#B48CF5','#F26B5E']};
function wrText(x,t,X,Y,maxW,lh,maxLines=2){ const words=String(t||'').split(' '); let line='',n=0;
  for(let i=0;i<words.length;i++){ const test=line?line+' '+words[i]:words[i]; if(x.measureText(test).width>maxW&&line){ x.fillText(n===maxLines-1?line+'\u2026':line,X,Y+n*lh); n++; line=words[i]; if(n>=maxLines)return n; } else line=test; }
  if(line){ x.fillText(line,X,Y+n*lh); n++; } return n; }
async function wrDraw(kind){ // v5.1: the design system's look (Geist, mono numbers, ruled sections, one yellow), same content rules as v4.20
  try{ await Promise.all(['600 40px "Geist"','500 20px "Geist"','400 20px "Geist"','400 40px "Geist Mono"'].map(f=>document.fonts.load(f))); }catch(e){}
  const src=await new Promise(r=>{ const i=new Image(); i.onload=()=>r(i); i.onerror=()=>r(null); i.src='icons/logo-bike.png'; });
  let logo=null; if(src){ const t=document.createElement('canvas'); t.width=src.width; t.height=src.height; const tx=t.getContext('2d'); tx.drawImage(src,0,0); tx.globalCompositeOperation='source-in'; tx.fillStyle=WR.ink; tx.fillRect(0,0,t.width,t.height); logo=t; }
  const c=document.createElement('canvas'); c.width=WR.W; c.height=WR.H; const x=c.getContext('2d');
  const G=(w,s)=>`${w} ${s}px "Geist", -apple-system, system-ui, sans-serif`, M=(w,s)=>`${w} ${s}px "Geist Mono", ui-monospace, Menlo, monospace`;
  const LS=v=>{ if('letterSpacing' in x)x.letterSpacing=v; };
  const pl=(n,one,many)=>`${n} ${n===1?one:(many||one+'s')}`;
  const P=72, CW=WR.W-P*2;
  x.fillStyle=WR.bg; x.fillRect(0,0,WR.W,WR.H);
  const gd=groupDays(), ds=daysSorted(); gd.forEach((d,i)=>{ x.fillStyle=WR.d[COLOURS.indexOf(d.colour)]||WR.d[i%4]; x.fillRect(i*WR.W/gd.length,0,WR.W/gd.length+1,10); });
  // brand row: the mark, the name, and what this is
  if(logo){ const lw=64, lh=Math.round(lw*logo.height/logo.width); x.drawImage(logo,P,94-lh/2,lw,lh); }
  x.fillStyle=WR.ink; x.font=G(600,30); LS('-0.3px'); x.fillText('Ride Together',logo?P+80:P,105);
  x.fillStyle=WR.mut; x.font=G(500,22); LS('2.6px'); x.textAlign='right'; x.fillText(S.tour.kind==='day'?'THE RIDE · WRAPPED':'WRAPPED',WR.W-P,105); x.textAlign='left'; LS('0px');
  // title, shrunk to fit one line
  const title=String(S.tour.name||S.tourId); let ts=104; x.font=G(600,ts); LS('-4px'); while(ts>64&&x.measureText(title).width>CW){ ts-=4; x.font=G(600,ts); LS(`${-ts*.04}px`); }
  let y=172+Math.round(ts*.8); x.fillStyle=WR.ink; wrText(x,title,P,y,CW,ts,1); LS('0px');
  // when and where
  const dated=(gd.length?gd:ds).map(d=>dateFor(d)).filter(Boolean), f=dated[0], l=dated[dated.length-1];
  const when=f?(S.tour.kind==='day'||iso(f)===iso(l)?f.toLocaleDateString('en-AU',{weekday:'long',day:'numeric',month:'long',year:'numeric'})
    :`${f.toLocaleDateString('en-AU',{day:'numeric',month:'short'})} – ${l.toLocaleDateString('en-AU',{day:'numeric',month:'short',year:'numeric'})}`):'';
  const ctx=[when,S.tour.kind==='day'?'':pl(gd.length,'riding day'),S.tour.subtitle||''].filter(Boolean).join(' · ');
  if(ctx){ x.fillStyle=WR.mut; x.font=G(400,28); const n=wrText(x,ctx,P,y+52,CW,38,2); y+=52+(n-1)*38; }
  // who: a 2px rule, then the heading
  y+=40; x.fillStyle=WR.ink; x.fillRect(P,y,CW,2); y+=24+38;
  x.font=G(600,38); LS('-0.8px'); x.fillText(kind==='me'?`${me().name}’s ${S.tour.kind==='day'?'ride':'tour'}`:'The crew',P,y); LS('0px');
  if(kind!=='me'){ const names=[...new Set((S.tour.crew||[]).map(c2=>c2.name).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
    if(names.length){ x.fillStyle=WR.mut; x.font=G(400,26); const n=wrText(x,names.join(' · '),P,y+44,CW,34,2); y+=44+(n-1)*34; } }
  let head=y;
  const km=gd.reduce((a,d)=>a+dayKm(d),0), ids=tourBakIds(), {t:ct}=courtTotals();
  const BAK=feat('bakeries')&&tourBakIds().length>0, COURT=feat('court'), TRIV=feat('trivia'), PHOTOS=feat('photos'), lk=likeCounts();
  const stops=gd.flatMap(d=>stopsOf(d.id)).filter(s=>s.town&&!s.ref), route=stops.length?{t:stops.length>1?(stops[0].town===stops[stops.length-1].town?`Loop from ${stops[0].town}`:`${stops[0].town} to ${stops[stops.length-1].town}`):stops[0].town,s:`${pl(new Set(stops.map(s=>s.town)).size,'town')}${km?' · '+Math.round(km).toLocaleString()+' km':''}`}:null;
if(S.tour.kind==='day'&&stops.length>1){ // the route as a line of towns
  const towns=stops.map(s2=>s2.town).filter((t2,i,a)=>t2!==a[i-1]); let show=towns; if(towns.length>6)show=[...towns.slice(0,2),`+${towns.length-4} more`,...towns.slice(-2)];
  const Y=head+64, X0=P+12, X1=WR.W-P-12, step=show.length>1?(X1-X0)/(show.length-1):0;
  x.fillStyle=WR.ln; x.fillRect(X0,Y-1.5,X1-X0,3);
  show.forEach((t2,i)=>{ const X=X0+i*step, more=/^\d|^\+/.test(t2); x.fillStyle=more?WR.bg:WR.ink; x.beginPath(); x.arc(X,Y,more?7:10,0,Math.PI*2); x.fill(); if(more){ x.strokeStyle=WR.mut; x.lineWidth=2; x.stroke(); }
    x.fillStyle=more?WR.mut:WR.ink; x.font=G(500,24); x.textAlign=i===0?'left':i===show.length-1?'right':'center'; wrText(x,t2,X+(i===0?-12:i===show.length-1?12:0),Y+46,step||300,28,1); x.textAlign='left'; });
  head=Y+54; }
  const stats=[], boxes=[]; // stats: [big, label, colour]; boxes: [label, title, sub, colour]
  if(kind==='me'){
    const m=me(), mine=ids.filter(id=>m.ticks[id]), rated=Object.entries(m.ratings||{}).filter(([id])=>bakById(id)).sort((a,b)=>b[1]-a[1]);
    const q=Object.values(m.quiz||{}).reduce((a,v)=>a+(v&&v.s||0),0), myPh=R.wall.filter(p=>p.uid===myUid());
    const nTowns=new Set(stops.map(s2=>s2.town)).size;
    if(km)stats.push([Math.round(km).toLocaleString(),'km ridden']); else if(S.tour.kind==='day'&&nTowns)stats.push([String(nTowns),nTowns===1?'town':'towns']); else stats.push([String(gd.length),gd.length===1?'riding day':'riding days']);
    if(BAK)stats.push([String(mine.length),`of ${pl(ids.length,'bakery','bakeries')}`,WR.vis]);
    if(TRIV&&q)stats.push([String(q),q===1?'trivia point':'trivia points']);
    if(PHOTOS&&myPh.length&&stats.length<3)stats.push([String(myPh.length),myPh.length===1?'photo':'photos']);
    if(BAK){ const top=rated[0], B=r=>bakById(r[0]);
      if(top)boxes.push(['Best thing I ate',B(top).must||B(top).name,`${B(top).name}, ${top[1]}/10`]);
      const per=gd.map(d=>({d,n:dayBakIds(d).filter(id=>m.ticks[id]).length})).sort((a,b)=>b.n-a.n)[0];
      if(per&&per.n)boxes.push(['Best day',per.d.label,`${per.d.title?per.d.title+' · ':''}${pl(per.n,'bakery','bakeries')} ticked`]);
      const tc={}; mine.forEach(id=>{ const b=bakById(id); tc[b.town]=(tc[b.town]||0)+1; }); const town=Object.entries(tc).sort((a,b)=>b[1]-a[1])[0];
      if(town&&town[1]>1)boxes.push(['Bakery capital',town[0],`${town[1]} bakeries tried there`]); }
    if(PHOTOS){ const at={}; myPh.forEach(p=>{ if(p.town)at[p.town]=(at[p.town]||0)+1; }); const fav=Object.entries(at).sort((a,b)=>b[1]-a[1])[0];
      if(fav&&fav[1]>1)boxes.push(['Favourite stop',fav[0],`${fav[1]} photos taken there`]); }
    if(COURT){ const kp=ct[m.name]?ct[m.name].tot:0, laid=(m.kc||[]).reduce((a,c2)=>a+c2.pts,0);
      boxes.push(['Koala Court',kp?`${pl(kp,'point')} against me`:'A clean record',laid?`${pl(laid,'point')} laid on others`:'No charges laid',WR.red]); }
  } else {
    const tc={}; riders().forEach(v=>Object.keys(v.ticks||{}).forEach(n=>{ if(bakById(n))tc[n]=1; }));
    const crewN=(S.tour.crew||[]).length||riders().length;
    stats.push([String(crewN),crewN===1?'rider':'riders']);
    if(km)stats.push([Math.round(km).toLocaleString(),'km']); else { const nT=new Set(stops.map(s2=>s2.town)).size; if(nT)stats.push([String(nT),nT===1?'town':'towns']); }
    if(BAK)stats.push([String(Object.keys(tc).length),Object.keys(tc).length===1?'bakery':'bakeries',WR.vis]);
    if(PHOTOS&&R.wall.length)stats.push([String(R.wall.length),R.wall.length===1?'photo':'photos']);
    if(BAK){ const A=awards(), B=A.B; boxes.push(['Best bakery',A.bo?B(A.bo).name:(A.near?B(A.near).name:null),A.bo?`${B(A.bo).town}, crew average ${A.bo[1].a.toFixed(1)}/10 from ${A.bo[1].c} riders`:(A.near?`Crew favourite so far (${pl(A.near[1].c,'score')})`:'No bakeries scored')]); }
    if(COURT){ const wanted=Object.entries(ct).filter(([,v])=>v.tot>0).sort((a,b)=>b[1].tot-a[1].tot)[0];
      boxes.push(['Koala Court: most wanted',wanted?wanted[0]:'A clean tour',wanted?pl(wanted[1].tot,'point'):'No charges laid',WR.red]); }
  }
  if(boxes.length<2&&route)boxes.push(['The route',route.t,route.s]);
  boxes.splice(4);
  // photos: the most-liked (mine on My Wrapped)
  const ph=!PHOTOS?[]:(kind==='me'?R.wall.filter(p=>p.uid===myUid()):R.wall.slice()).sort((a,b)=>(lk[b.id]||0)-(lk[a.id]||0)||tsMs(b.at)-tsMs(a.at)).slice(0,4);
  // layout: the numbers, then the sections, stacked under the heading; photos sit at the bottom
  const bottom=ph.length?1036:1236, rows=boxes.length<=2?1:2;
  y=head+64; const room=bottom-y-(stats.length?176:0)-40*(rows-1), rowH=boxes.length?Math.min(220,Math.max(168,Math.floor(room/rows))):0;
  if(stats.length){ const n=stats.length, w=CW/n; let big=n>3?88:104; x.font=M(400,big); LS(`${-big*.05}px`);
    while(big>56&&stats.some(([b])=>x.measureText(b).width>w-28)){ big-=4; x.font=M(400,big); LS(`${-big*.05}px`); } LS('0px');
    stats.forEach(([b,s2,col],i)=>{ const X=P+i*w; x.fillStyle=col||WR.ink; x.font=M(400,big); LS(`${-big*.05}px`); wrText(x,b,X,y+big*.82,w-20,big,1); LS('0px');
      x.fillStyle=WR.mut; x.font=G(400,26); wrText(x,s2,X,y+big*.82+48,w-20,34,1); });
    y+=176; }
  const card=(X,Y,w,h,label,title2,sub)=>{ x.fillStyle=WR.ln; x.fillRect(X,Y,w,1);
    x.fillStyle=WR.mut; x.font=G(500,20); LS('2.4px'); wrText(x,String(label||'').toUpperCase(),X,Y+44,w,28,1); LS('0px');
    x.fillStyle=WR.ink; x.font=G(600,46); LS('-1.1px'); const n=wrText(x,title2||'',X,Y+104,w,54,h>=210?2:1); LS('0px');
    if(sub){ x.fillStyle=WR.mut; x.font=G(400,25); wrText(x,sub,X,Y+104+(n-1)*54+42,w,34,2); } };
  boxes.forEach((b,i)=>{ const n=boxes.length, full=n===1||(n===3&&i===2), r=n<=2?0:Math.floor(i/2), col=full?0:i%2, gap=48, half=(CW-gap)/2;
    const w=n===2||(!full&&n>2)?half:CW; card(P+(n===2?i*(half+gap):col*(half+gap)),y+r*(rowH+40),w,rowH,b[0],b[1],b[2]); });
  for(let i=0;i<ph.length;i++){ const im=await new Promise(r=>{ const k=new Image(); k.onload=()=>r(k); k.onerror=()=>r(null); k.src=ph[i].thumb; }); if(!im)continue;
    const s2=216, X=P+i*(s2+24), Y=1060, sc=Math.max(s2/im.width,s2/im.height); x.save(); x.beginPath(); x.roundRect?x.roundRect(X,Y,s2,s2,10):x.rect(X,Y,s2,s2); x.clip(); x.drawImage(im,X+(s2-im.width*sc)/2,Y+(s2-im.height*sc)/2,im.width*sc,im.height*sc); x.restore(); }
  // footer: a hairline, the mark and the name; the tour on the right
  x.fillStyle=WR.ln; x.fillRect(P,WR.H-90,CW,1);
  if(logo){ const lw=44, lh=Math.round(lw*logo.height/logo.width); x.globalAlpha=.8; x.drawImage(logo,P,WR.H-46-lh/2,lw,lh); x.globalAlpha=1; }
  x.fillStyle=WR.mut; x.font=G(500,24); x.fillText('Ride Together',logo?P+58:P,WR.H-38);
  x.textAlign='right'; x.fillText(String(S.tour.name||''),WR.W-P,WR.H-38); x.textAlign='left';
  return c;
}

async function showWrapped(kind){
  dlg('<p class="muted">Drawing your card\u2026</p>');
  const c=await wrDraw(kind), url=c.toDataURL('image/png'), name=`${slug(S.tour.name||S.tourId)}-wrapped-${kind==='me'?slug(myName()):'crew'}.png`;
  dlg(`<img class="lbimg" src="${url}" alt="${kind==='me'?'My':'Crew'} Wrapped card"><div class="dbtns"><button type="button" class="btn primary" data-wrshare="${esc(name)}">Save or share</button><button type="button" class="btn" data-close>Close</button></div>`);
  R.wrUrl=url;
}

/* ---------- events ---------- */
document.addEventListener('click',async e=>{
  const t=e.target;
  const tk=t.closest('[data-tick]'); if(tk){ const id=tk.dataset.tick, m=me(); if(m.ticks[id]){ delete m.ticks[id]; delete m.ratings[id]; } else m.ticks[id]=1; saveMe(m,['ticks','ratings']); return; }
  const rt=t.closest('[data-rate]'); if(rt){ const [id,v]=rt.dataset.rate.split('|'), m=me(); if(m.ratings[id]===+v)delete m.ratings[id]; else m.ratings[id]=+v; saveMe(m,['ratings']); return; }
  const pk=t.closest('[data-pick]'); if(pk){ const items=$$('ol.bk > li',pk.closest('details')); if(!items.length)return; items.forEach(li=>li.classList.remove('picked'));
    let i=0; const spins=8+Math.floor(Math.random()*items.length); const iv=setInterval(()=>{ items.forEach(li=>li.classList.remove('picked')); items[i%items.length].classList.add('picked'); i++; if(i>spins){ clearInterval(iv); items[(i-1)%items.length].scrollIntoView({block:'nearest',behavior:'smooth'}); } },110); return; }
  const hr=t.closest('[data-here]'); if(hr){ const v=hr.dataset.here; if(!v||v.startsWith('-|')){ if(!confirm('Clear the group\u2019s position?'))return; const dd=v?S.days.find(x=>x.id===v.slice(2)):null, g=dd?viewGrp(dd):null;
      FB.batch([{op:'del',path:tp('live','pos')},...(g?[{op:'del',path:tp('live','pos-'+g)}]:[])]).catch(()=>{}); return; }
    const [dayId,stopId]=v.split('|'), s=S.stops.find(x=>x.id===stopId), d=S.days.find(x=>x.id===dayId), G=d?dayGroups(d):[];
    const data={dayId,stopId,opt:d?optFor(d):null,at:FB.now(),by:myName()};
    // a group's own stop moves just that group; a shared stop moves everyone (each group's marker too)
    const paths=G.length?(s&&s.group?['pos-'+s.group]:['pos',...G.map(g=>'pos-'+g.id)]):['pos'];
    FB.batch(paths.map(p=>({op:'set',path:tp('live',p),data:{...data,...(p!=='pos'?{grp:p.slice(4)}:{})}}))).then(()=>toast(`${s&&s.group&&groupOf(d,s.group)?groupOf(d,s.group).name:'Crew'} position set: ${s?s.town:''}`)).catch(()=>toast('Couldn\u2019t set the position.')); return; }
  const vt=t.closest('[data-vote]'); if(vt){ const id=vt.dataset.vote, d=S.days.find(x=>x.id===id), m=me(); if(m.votes[id]===d.best.title)delete m.votes[id]; else m.votes[id]=d.best.title; saveMe(m,['votes']); return; }
  const dop=t.closest('[data-dayopen]'); if(dop){ const id=dop.dataset.dayopen; S.dayOpen.has(id)?S.dayOpen.delete(id):S.dayOpen.add(id); render(); return; }
  const ph=t.closest('[data-photo]'); if(ph){ openViewer(ph.dataset.photo,ph.closest('.wgrid')?wallList():null); return; }
  const wf=t.closest('[data-wallf]'); if(wf){ S.wallF=S.wallF===wf.dataset.wallf&&wf.dataset.wallf!=='all'?'all':wf.dataset.wallf; render(); return; }
  const pd=t.closest('[data-photodel]'); if(pd){ if(!confirm('Delete this photo?'))return; const id=pd.dataset.photodel; try{ await FB.batch([{op:'del',path:tp('wallfull',id)},{op:'del',path:tp('wall',id)}]); closeDlg(); toast('Photo deleted'); }catch(x){ toast('Couldn\u2019t delete it.'); } return; }
  const ab=t.closest('[data-addbak]'); if(ab){ const town=ab.dataset.addbak; dlg(`<h3>Add a bakery</h3><p class="muted" style="margin:0 0 8px">Found somewhere good in ${esc(town)}? Add it so the crew can tick and score it.</p>${field('Name','xname','',{ph:'e.g. The Pie Shop'})}${field('What to order','xmust','',{ph:'e.g. Steak and mushroom pie'})}${field('Why (optional)','xwhy','',{area:true,max:300})}<div class="dbtns"><button type="button" class="btn primary" data-ride="addbak" data-town="${esc(town)}">Add</button><button type="button" class="btn" data-close>Cancel</button></div>`); return; }
  const xd=t.closest('[data-xdel]'); if(xd){ if(!confirm('Remove this bakery you added?'))return; FB.del(tp('extras',xd.dataset.xdel)).catch(()=>toast('Couldn\u2019t remove it.')); return; }
  const kn=t.closest('[data-kn]'); if(kn){ R.kcNight=kn.dataset.kn; render(); return; }
  const kd=t.closest('[data-kcdel]'); if(kd){ const m=me(); m.kc=(m.kc||[]).filter(c=>c.id!==kd.dataset.kcdel); saveMe(m,['kc']); return; }
  const kj=t.closest('[data-kcjdel]'); if(kj){ const m=me(); m.kcj=(m.kcj||[]).filter(c=>c.id!==kj.dataset.kcjdel); saveMe(m,['kcj']); return; }
  const bb=t.closest('[data-bench]'); if(bb){ const F=R.kcForm; if(!F.bto){ toast('Choose a rider.'); return; } const m=me(); m.kcj=m.kcj||[];
    m.kcj.push({id:rid(),night:R.kcNight,to:F.bto,pts:+bb.dataset.bench,note:(F.bnote||'').slice(0,100),at:Date.now()}); F.bnote=''; saveMe(m,['kcj']); toast(+bb.dataset.bench<0?'Reduction granted':'Sanction imposed'); return; }
  const dr=t.closest('[data-dr]'); if(dr){ if(dr.dataset.dr==='next'){ R.review.i++; reviewStep(); } else { closeDlg(); S.tab='court'; render(); setTimeout(startTimer,50); } return; }
  const qd=t.closest('[data-qday]'); if(qd){ R.quiz={dayId:qd.dataset.qday,i:0,s:0,ans:null,practice:!!me().quiz[qd.dataset.qday]}; render(); return; }
  const qa=t.closest('[data-qa]'); if(qa&&R.quiz&&!R.quiz.ans){ const Q=R.quiz, d=S.days.find(x=>x.id===Q.dayId), q=quizFor(d,groupDays().indexOf(d))[Q.i]; Q.ans=qa.dataset.qa; if(Q.ans===q.t)Q.s++; render(); return; }
  const wr=t.closest('[data-wrapped]'); if(wr){ showWrapped(wr.dataset.wrapped); return; }
  const ws=t.closest('[data-wrshare]'); if(ws){ const file=new File([await (await fetch(R.wrUrl)).blob()],ws.dataset.wrshare,{type:'image/png'});
    if(navigator.canShare&&navigator.canShare({files:[file]})){ try{ await navigator.share({files:[file]}); }catch(x){} } else { const a=document.createElement('a'); a.href=R.wrUrl; a.download=ws.dataset.wrshare; a.click(); } return; }
  const a=t.closest('[data-ride]'); if(!a)return; const act=a.dataset.ride;
  if(act==='kcsub'){ const F=R.kcForm, m=me(), used=(m.kc||[]).filter(c=>c.night===R.kcNight).reduce((s,c)=>s+c.pts,0);
    const off=F.off==='other'?((F.other||'').trim()||'Unspecified misconduct'):F.off, pts=Math.min(+F.pts||1,5-used);
    if(!F.to){ toast('Choose the accused.'); return; } if(!off){ toast('Choose an offence.'); return; } if(pts<=0){ toast('No points left tonight.'); return; }
    m.kc=m.kc||[]; m.kc.push({id:rid(),night:R.kcNight,to:F.to,pts,off,note:(F.note||'').trim().slice(0,100),at:Date.now()});
    Object.assign(F,{note:'',other:'',pts:1}); saveMe(m,['kc']); toast(`Charge laid against ${F.to}`); return; }
  if(act==='kctimer'){ startTimer(); return; }
  if(act==='kcreview'){ const n=R.kcNight, B=bench();
    const ch=kcAll().filter(c=>c.night===n).sort((x,y)=>x.at-y.at), bj=kcBench().filter(c=>c.night===n).map(c=>({...c,off:(c.pts<0?'Good-behaviour reduction':'Sanction')+(c.note?': '+c.note:''),bench:true}));
    R.review={night:n,list:[...ch,...bj],i:-1}; reviewStep(); return; }
  if(act==='qnext'){ R.quiz.i++; R.quiz.ans=null; render(); return; }
  if(act==='qdone'){ const Q=R.quiz, d=S.days.find(x=>x.id===Q.dayId), n=quizFor(d,groupDays().indexOf(d)).length; if(!Q.practice){ const m=me(); m.quiz[Q.dayId]={s:Q.s,n}; saveMe(m,['quiz']); } Q.done=true; render(); return; }
  if(act==='qhome'){ R.quiz=null; render(); return; }
  if(act==='savephotos'){ savePhotos(); return; }
  if(act==='resetme'){ if(!confirm('Clear your ticks, scores and trivia results for this tour?'))return; const m=me(); Object.assign(m,{ticks:{},ratings:{},quiz:{},votes:{}}); saveMe(m,['ticks','ratings','quiz','votes']); return; }
  if(act==='addbak'){ const name=val('xname'); if(!name){ dlgError('Add the bakery\u2019s name.'); return; } const town=a.dataset.town;
    if([...bakeriesIn(town),...rideExtrasIn(town)].some(b=>b.name.toLowerCase()===name.toLowerCase())){ dlgError(`${name} is already on the list.`); return; }
    return save(()=>FB.set(tp('extras',FB.newId(tp('extras'))),{town,name,must:val('xmust'),why:val('xwhy'),uid:myUid(),by:myName(),at:FB.now()}),'Bakery added for the crew'); }
});
document.addEventListener('change',e=>{
  const vs=e.target.closest('[data-votesel]'); if(vs){ const m=me(), id=vs.dataset.votesel; if(vs.value)m.votes[id]=vs.value; else delete m.votes[id]; saveMe(m,['votes']); return; }
  const f=e.target.closest('[data-ph]'); if(f){ const file=f.files[0], spec=f.dataset.ph; f.value=''; addPhoto(file,spec); return; }
  const k=e.target.closest('[data-kcf]'); if(k){ R.kcForm[k.dataset.kcf]=k.value; if(k.dataset.kcf==='off')render(); }
});
document.addEventListener('input',e=>{ const k=e.target.closest('[data-kcf]'); if(k)R.kcForm[k.dataset.kcf]=k.value; });

/* ---------- one-off: bring the 2026 crew app's results into tours/2026 ----------
   The 2026 app (same Firebase project) kept them at the top level: crew/{uid} (rider, ticks/ratings keyed by bakery NAME,
   quiz/votes keyed by day number, kc/kcj with night 1-3), wall + wallfull (key "day|town"), live/bk-* (rider-added bakeries),
   live/dinners, live/news. Safe to run again: everything is written to the same ids. */
function hm24(txt){ const m=String(txt||'').toLowerCase().match(/(\d{1,2})(?:[:.](\d\d))?\s*(am|pm)?/); if(!m)return null;
  let h=+m[1]; const mi=+(m[2]||0); if(m[3]==='pm'&&h<12)h+=12; if(m[3]==='am'&&h===12)h=0; if(!m[3]&&h<11)h+=12; return h<24&&mi<60?`${pad(h)}:${pad(mi)}`:null; }
async function importCrew2026(){
  if(S.tourId!=='2026'||!S.editor)return;
  if(!confirm('Bring in the 2026 crew app results: bakery ticks and scores, Koala Court charges and rulings, trivia, votes, crew bakery finds, dinners, updates and photos? Running it again just refreshes them.'))return;
  const step=t=>dlg(`<h3>Bringing in 2026</h3><p class="muted" id="impmsg">${esc(t)}</p>`), say=t=>{ const el=$('#impmsg'); if(el)el.textContent=t; else step(t); };
  step('Reading the old crew app…');
  try{
    const [crew,live,wall]=await Promise.all([FB.list('crew'),FB.list('live'),FB.list('wall')]);
    const dn=n=>'d'+n, now=stamp(), bakId={};
    S.bakeries.forEach(b=>bakId[String(b.name).toLowerCase()]=b.id);
    const finds=live.filter(d=>d.exists&&/^bk-/.test(d.id));
    finds.forEach(d=>{ const k=String(d.data.name||'').toLowerCase(); if(k&&!bakId[k])bakId[k]='x:'+d.id; });
    const byName=o=>{ const out={}; Object.entries(o||{}).forEach(([n,v])=>{ const id=bakId[String(n).toLowerCase()]; if(id&&v!=null)out[id]=v; }); return out; };
    const byDay=o=>Object.fromEntries(Object.entries(o||{}).map(([k,v])=>[dn(k),v]));
    const ops=[];
    crew.filter(d=>d.exists).forEach(d=>{ const v=d.data||{};
      ops.push({op:'set',path:tp('riders',d.id),data:{name:v.rider||'',email:'',ticks:byName(v.ticks),ratings:byName(v.ratings),quiz:byDay(v.quiz),votes:byDay(v.votes),
        kc:(v.kc||[]).map(c=>({...c,night:dn(c.night)})),kcj:(v.kcj||[]).map(c=>({...c,night:dn(c.night)})),importedFrom:'2026 crew app',at:FB.now()}}); });
    finds.forEach(d=>{ const v=d.data||{}; ops.push({op:'set',path:tp('extras',d.id),data:{town:v.town||'',name:v.name||'',must:v.must||'',why:v.note||'',hours:v.hours||'',uid:v.uid||'',by:v.by||'',at:v.at||Date.now()}}); });
    const din=live.find(d=>d.id==='dinners'&&d.exists), news=live.find(d=>d.id==='news'&&d.exists);
    if(din) [1,2,3].forEach(n=>{ const x=din.data[n]||din.data[String(n)]; if(!x||nightsOf(dn(n)).length)return;
      const ov=stopsOf(dn(n)).filter(s=>(s.tags||[]).includes('Overnight')).pop(), stay=(ov&&ov.stay)||'', [place,...addr]=stay.replace(/\.\s*Dinner booked\.?$/i,'').split(',');
      const time=hm24(x.time);
      ops.push({op:'set',path:tp('nights','n2026-'+n),data:{dayId:dn(n),place:(place||'').trim(),address:addr.join(',').trim(),phone:'',checkIn:null,booking:'Imported from the 2026 crew app',note:'',rooms:[],
        dinner:{place:x.venue||'',time,address:x.addr||'',booked:true,note:[x.notes,time?'':x.time].filter(Boolean).join('. ')},...now}}); });
    if(news&&Array.isArray(news.data.items)) news.data.items.forEach((a,i)=>{ if(a&&a.text)ops.push({op:'set',path:tp('announcements','n2026-'+i),data:{text:a.text,kind:'update',by:a.by||'',at:a.at||Date.now()}}); });
    say(`Saving ${crew.length} riders’ results…`);
    await FB.batch(ops);
    const stopFor=(day,town)=>{ const st=S.stops.filter(s=>s.dayId===dn(day)); return st.find(s=>s.town===town)||st.find(s=>String(town||'').startsWith(s.town))||null; };
    const thumbs=wall.filter(d=>d.exists).map(d=>{ const v=d.data, s=stopFor(v.day,v.town);
      return {id:d.id,data:{stopId:s?s.id:'',dayId:dn(v.day),town:v.town||'',thumb:v.thumb,uid:v.uid||'',rider:v.rider||'',at:v.at||Date.now()}}; });
    for(let i=0;i<thumbs.length;i+=40){ say(`Photo wall: ${Math.min(i+40,thumbs.length)} of ${thumbs.length} thumbnails…`); await FB.batch(thumbs.slice(i,i+40).map(p=>({op:'set',path:tp('wall',p.id),data:p.data}))); }
    let done=0, missing=0;
    for(let i=0;i<thumbs.length;i+=6){ const grp=thumbs.slice(i,i+6);
      const full=await Promise.all(grp.map(p=>FB.get('wallfull/'+p.id).catch(()=>null)));
      const w=[]; full.forEach((f,k)=>{ if(f&&f.exists&&f.data.img)w.push({op:'set',path:tp('wallfull',grp[k].id),data:{img:f.data.img}}); else missing++; });
      if(w.length)await FB.batch(w); done+=grp.length; say(`Full-size photos: ${done} of ${thumbs.length}…`); }
    const kc=crew.reduce((a,d)=>a+((d.data||{}).kc||[]).length+((d.data||{}).kcj||[]).length,0);
    dlg(`<h3>2026 is in</h3><p>${crew.length} riders, ${kc} Koala Court entries, ${finds.length} crew bakery find${finds.length===1?'':'s'} and ${thumbs.length} photo${thumbs.length===1?'':'s'}${missing?` (${missing} only as thumbnails)`:''}.</p><div class="dbtns"><button type="button" class="btn primary" data-close>Done</button></div>`);
  }catch(e){ dlg(`<h3>Couldn’t finish</h3><p class="err">${e&&e.code==='permission-denied'?'Firebase didn’t allow reading the old crew app. Check you’re signed in with your 2026 email.':'Something went wrong part way ('+esc((e&&(e.code||e.message))||'unknown')+'). Run it again with good signal; it picks up where it left off.'}</p><div class="dbtns"><button type="button" class="btn" data-close>Close</button></div>`); }
}
document.addEventListener('click',e=>{ if(e.target.closest('[data-ride="import26crew"]'))importCrew2026(); });
function crew2026Hint(){ return S.tourId==='2026'&&S.editor&&!Object.keys(R.riders).length?`<div class="notice">The 2026 results are still in the old crew app. <div class="planbar"><button type="button" class="btn small primary" data-ride="import26crew">Bring in 2026 crew results</button></div></div>`:''; }

/* "Who's coming": a rider's document is created (or gets their email) the first time they open a tour they're on */
let seenFor=null;
function markSeen(id){
  if(seenFor===id||S.tourId!==id||!S.user||!S.tour)return;
  const onCrew=(S.tour.memberEmails||[]).includes(S.user.email), mine=R.riders[myUid()];
  if(!onCrew)return; seenFor=id; // check again later if they're added to the crew after opening
  if(R.ridersFor!==id){ seenFor=null; return; } // wait for the real records
  if(!mine||!mine.email||mine.name!==me().name){ const nm=me().name; R.riders[myUid()]={...(mine||blankMe()),name:nm,email:S.user.email};
    FB.set(tp('riders',myUid()),{name:nm,email:S.user.email,at:FB.now()},true).catch(()=>{}); }
}

/* Plan > Brief: the pre-ride checklist riders tick on the Today screen in the final week, and who's ready */
function planChecklist(){
  const items=checkItems(), custom=Array.isArray(S.tour.checklist)&&S.tour.checklist.length;
  const people=(S.tour.crew||[]).map(c=>{ const v=Object.values(R.riders).find(r=>(c.email&&String(r.email||'').toLowerCase()===c.email.toLowerCase())||r.name===c.name); return {name:c.name,done:v?checkDone(v):null}; })
    .sort((a,b)=>(b.done??-1)-(a.done??-1)||String(a.name).localeCompare(b.name));
  return `<h2>Pre-ride checklist</h2><div class="card"><p class="muted" style="margin:0 0 6px;font-size:14px">Riders tick these off on the Today screen in the week before the tour.${custom?'':' These are the standard items; edit them to suit this tour.'}</p>
    <ul class="check">${items.map(t=>`<li><span class="box"></span><span>${esc(t)}</span></li>`).join('')}</ul>
    <div class="planbar"><button type="button" class="btn small" data-ride="editcheck">Edit the list</button></div></div>
    <h2>Who’s ready</h2><div class="card">${people.length?people.map(p=>`<div class="prow"><div class="pmain"><b>${esc(p.name)}</b><small>${p.done==null?'Hasn’t opened the app for this tour yet':`${p.done} of ${items.length} ticked`}</small></div>${p.done!=null&&p.done===items.length?'<span class="pill ok">Ready</span>':''}</div>`).join(''):'<p class="muted">Add riders to the crew list first.</p>'}</div>`;
}
document.addEventListener('click',async e=>{
  if(e.target.closest('[data-ride="editcheck"]')) return dlg(`<h3>Pre-ride checklist</h3>${field('One item per line','checklist',checkItems().join('\n'),{area:true,max:1500})}<p class="muted" style="font-size:13px;margin:0 0 6px">Riders keep their ticks if an item’s wording stays the same.</p><div class="dbtns"><button type="button" class="btn primary" data-ride="savecheck">Save</button><button type="button" class="btn" data-close>Cancel</button></div>`);
  if(e.target.closest('[data-ride="savecheck"]')){ const raw=($('#dlg [name="checklist"]')||{}).value||''; const items=lines(raw).slice(0,30);
    if(!items.length){ dlgError('Add at least one item.'); return; }
    return save(()=>FB.update(`tours/${S.tourId}`,{checklist:items,...stamp()}),'Checklist saved'); }
});

/* ---------- navigation hand-off: free links that open Google Maps, Waze or Apple Maps (no API key, nothing stored) ----------
   A target is {lat,lon} or {q:"place, address"}. Google takes up to 9 waypoints per link, so long days are split into parts. */
const llOf=s=>hasLL(s)?`${(+s.lat).toFixed(5)},${(+s.lon).toFixed(5)}`:null;
const stopTarget=s=>hasLL(s)?{lat:+s.lat,lon:+s.lon}:{q:`${s.town}, Australia`};
const tq=t=>t.q?t.q:`${t.lat.toFixed(5)},${t.lon.toFixed(5)}`;
const gmapsTo=t=>'https://www.google.com/maps/dir/?api=1&travelmode=driving&destination='+encodeURIComponent(tq(t));
const wazeTo=t=>t.q?'https://waze.com/ul?navigate=yes&q='+encodeURIComponent(t.q):`https://waze.com/ul?navigate=yes&ll=${t.lat.toFixed(5)}%2C${t.lon.toFixed(5)}`;
const appleTo=t=>'https://maps.apple.com/?dirflg=d&daddr='+encodeURIComponent(tq(t));
function navMenu(t,label){
  const pref=typeof myProfile==='function'?myProfile().navApp:'', links={google:gmapsTo(t),waze:wazeTo(t),apple:appleTo(t)}, names={google:'Google Maps',waze:'Waze',apple:'Apple Maps'};
  if(pref&&links[pref]) return `<span class="navpair"><a class="mini navdirect" href="${links[pref]}" target="_blank" rel="noopener">\u27A4 ${label||'Navigate'}</a><details class="navgo navmore" data-k="navm-${esc(slug(tq(t)+(label||'')))}"><summary>Other apps</summary><div class="navopts">${Object.keys(links).filter(k=>k!==pref).map(k=>`<a href="${links[k]}" target="_blank" rel="noopener">${names[k]}</a>`).join('')}</div></details></span>`;
  return `<details class="navgo" data-k="nav-${esc(slug(tq(t)+(label||'')))}"><summary>${label||'Navigate'}</summary><div class="navopts">
    <a href="${gmapsTo(t)}" target="_blank" rel="noopener">Google Maps</a><a href="${wazeTo(t)}" target="_blank" rel="noopener">Waze</a><a href="${appleTo(t)}" target="_blank" rel="noopener">Apple Maps</a></div></details>`;
}
function gmapsRoute(points){ // points: [{lat,lon}|{q}], first = start, last = finish
  const o=points[0], d=points[points.length-1], w=points.slice(1,-1);
  return 'https://www.google.com/maps/dir/?api=1&travelmode=driving&origin='+encodeURIComponent(tq(o))+'&destination='+encodeURIComponent(tq(d))+(w.length?'&waypoints='+encodeURIComponent(w.map(tq).join('|')):'');
}
function routeParts(stops){ // split into links of at most 11 points (start + 9 waypoints + finish); each part starts where the last ended
  const pts=stops.filter(s=>s.town).map(s=>({s,t:stopTarget(s)})), out=[];
  if(pts.length<2)return out;
  for(let i=0;i<pts.length-1;i+=10){ const part=pts.slice(i,i+11); if(part.length>1)out.push(part); }
  return out;
}
function routeButtons(stops,what){
  const parts=routeParts(stops); if(!parts.length)return '';
  const one=parts.length===1, idx=s=>stops.indexOf(s)+1;
  return `<div class="navroute"><span class="navlbl">${esc(what)} in Google Maps</span>${parts.map((p,i)=>`<a class="mini" href="${gmapsRoute(p.map(x=>x.t))}" target="_blank" rel="noopener">${one?`${esc(p[0].s.town)} to ${esc(p[p.length-1].s.town)}`:`Part ${i+1}: stops ${idx(p[0].s)}–${idx(p[p.length-1].s)}`}</a>`).join('')}
    <small>${one?'':'Google allows 9 stops between start and finish, so this day is in parts. '}Google picks its own roads between stops; follow the roadbook where it differs.</small></div>`;
}
function dayNavBlock(day){ return routeButtons(stopsOf(day.id,optFor(day),viewGrp(day)),`${day.label} route`); }
function restOfDayNav(day){
  const st=stopsOf(day.id,optFor(day),viewGrp(day)), L=liveOn(day), i=L?st.findIndex(s=>s.id===L.stopId):0;
  const rest=st.slice(Math.max(0,i)); if(rest.length<2)return '';
  return routeButtons(rest,i>0?'Rest of today':'Today’s route');
}

/* ---------- updates from anyone on the crew (v4.22) ----------
   tours/{t}/announcements/{id} {text, kind 'publish'|'update' (editors, from Plan) or 'post' (anyone on the crew), by, uid, at}.
   Posters delete their own; editors delete any; others can report a post; posts from blocked people are hidden (S.anns). */
function updatesHtml(){
  const list=S.anns.slice(0,15);
  return `${canRide()?`<div class="card annpost"><label class="fl" style="margin:0">Post an update for the crew<textarea id="annpost" maxlength="500" rows="2" placeholder="e.g. Running 20 minutes late, start without me"></textarea></label>
      <div class="planbar" style="margin-top:6px"><button type="button" class="btn primary small" data-act="annpost">Post</button><small class="muted">Everyone on the tour sees it on Home and here.</small></div></div>`:''}
    ${list.length?`<div class="updates">${list.map(a=>{ const mine=a.uid&&a.uid===myUid();
      return `<div class="card"><small class="muted">${annLabel(a)}, ${ago(a.at)}</small><p style="margin:4px 0 0;white-space:pre-line">${esc(a.text)}</p>
        ${mine||S.editor?`<div class="annact"><button type="button" class="linkb" data-del="ann|${esc(a.id)}">Delete</button></div>`:a.uid?`<div class="annact"><button type="button" class="linkb" data-report="post|||${esc(a.id)}|||${esc(a.by||'')}">Report</button></div>`:''}</div>`; }).join('')}</div>`
      :'<p class="muted">No updates yet.</p>'}`;
}
document.addEventListener('click',async e=>{ const b=e.target.closest('[data-act="annpost"]'); if(!b)return;
  const ta=$('#annpost'), text=(ta&&ta.value||'').trim(); if(!text){ toast('Write something first.'); return; }
  b.disabled=true; const id=FB.newId(tp('announcements'));
  try{ await FB.set(tp('announcements',id),{text:text.slice(0,500),kind:'post',by:myName(),uid:myUid(),at:FB.now()}); try{localStorage.setItem(annSeenKey(),id)}catch(x){}
    if($('#annpost'))$('#annpost').value=''; toast('Posted to the crew'); render(); }
  catch(x){ toast(x&&x.code==='permission-denied'?'Posting needs the latest Firebase rules. Ask the organiser.':'Couldn’t post. Check your signal.'); }
  b.disabled=false; });

/* ---------- v5.7: share my location with the crew ----------
   A rider chooses to share for an hour or until tonight. While Ride Together is open on their phone, watchPosition sends
   their spot to tours/{t}/live/loc-{uid} {uid,name,colour,lat,lon,acc,kmh,at,atMs,until} at most once a minute, or sooner
   after moving 150 m. Web apps can't send it from the background, so the crew sees the last spot and how long ago.
   Stopping (or the time running out) deletes the document. The choice is kept on this phone ('tru-share') so it carries on
   when the app is reopened. Uses the existing live rules (anyone on the tour can write there); 'live' feature switch. */
const LOC={watch:null,tour:null,until:0,last:null,lastAt:0,err:'',map:null,marks:{},fitted:false};
const LOC_KEY='tru-share';
const locPath=(t,uid)=>`tours/${t}/live/loc-${uid}`;
const locSharing=()=>LOC.watch!=null&&LOC.tour===S.tourId&&LOC.until>Date.now();
const locMs=x=>x.atMs||tsMs(x.at);
function locList(){ const now=Date.now(), B=typeof isBlocked==='function'?isBlocked:()=>false;
  return Object.values(R.locs||{}).filter(x=>x&&isFinite(x.lat)&&isFinite(x.lon)&&x.until>now&&now-locMs(x)<3*3600e3&&!B(x.uid)).sort((a,b)=>String(a.name).localeCompare(String(b.name))); }
function locAgo(x){ const m=Math.round((Date.now()-locMs(x))/60e3); return m<1?'just now':m<60?`${m} min ago`:`${Math.floor(m/60)} h ${m%60} min ago`; }
const locStale=x=>Date.now()-locMs(x)>10*60e3;
function locStart(how){ if(!navigator.geolocation){ toast('This phone can’t share its location.'); return; }
  const end=new Date(); end.setHours(23,59,0,0);
  LOC.tour=S.tourId; LOC.until=how==='day'?end.getTime():Date.now()+Number(how)*60e3; LOC.last=null; LOC.lastAt=0; LOC.err='';
  try{ localStorage.setItem(LOC_KEY,JSON.stringify({tour:LOC.tour,until:LOC.until})); }catch(e){}
  locWatch(); toast('Finding you…'); render(); }
function locWatch(){ if(LOC.watch!=null)navigator.geolocation.clearWatch(LOC.watch);
  LOC.watch=navigator.geolocation.watchPosition(locGot,locErr,{enableHighAccuracy:true,maximumAge:15000,timeout:30000}); }
async function locGot(p){ if(LOC.watch==null||!S.user)return; if(Date.now()>LOC.until){ locStop(true); return; }
  const c=p.coords, pt={lat:c.latitude,lon:c.longitude}, moved=LOC.last?kmBetween(LOC.last,pt)*1000:Infinity, first=!LOC.last;
  if(moved<150&&Date.now()-LOC.lastAt<60e3)return;
  LOC.last=pt; LOC.lastAt=Date.now();
  const pr=typeof myProfile==='function'?myProfile():{}, data={uid:myUid(),name:me().name||myName(),colour:pr.colour||'',lat:+pt.lat.toFixed(5),lon:+pt.lon.toFixed(5),
    acc:Math.round(c.accuracy||0),kmh:c.speed!=null&&c.speed>=0?Math.round(c.speed*3.6):null,at:FB.now(),atMs:Date.now(),until:LOC.until};
  try{ await FB.set(locPath(LOC.tour,myUid()),data); if(LOC.err){ LOC.err=''; render(); } if(first)toast('The crew can see where you are'); }
  catch(e){ LOC.err='Couldn’t send your location. It’ll try again when you have signal.'; LOC.lastAt=0; render(); } }
function locErr(e){ if(e&&e.code===1){ locStop(false,true);
    dlg(`<h3>Location is off</h3><p>Ride Together isn’t allowed to use your location. On an iPhone, open <b>Settings › Privacy &amp; Security › Location Services</b>, turn it on, then set <b>Safari Websites</b> to <b>While Using the App</b>. Then try again.</p><div class="dbtns"><button type="button" class="btn primary" data-close>OK</button></div>`); return; }
  LOC.err='Can’t find your location right now. Still trying.'; render(); }
async function locStop(expired,quiet){ if(LOC.watch!=null)navigator.geolocation.clearWatch(LOC.watch); LOC.watch=null;
  const t=LOC.tour; LOC.tour=null; LOC.until=0; LOC.last=null; LOC.err=''; try{ localStorage.removeItem(LOC_KEY); }catch(e){}
  if(t&&S.user)try{ await FB.del(locPath(t,S.user.uid)); }catch(e){}
  if(!quiet)toast(expired?'Location sharing ended':'You’ve stopped sharing your location'); render(); }
function locResume(id){ let s=null; try{ s=JSON.parse(localStorage.getItem(LOC_KEY)||'null'); }catch(e){}
  if(!s||LOC.watch!=null||!S.user)return;
  if(s.until<=Date.now()){ try{ localStorage.removeItem(LOC_KEY); }catch(e){} FB.del(locPath(s.tour,S.user.uid)).catch(()=>{}); return; }
  if(s.tour===id&&navigator.geolocation){ LOC.tour=s.tour; LOC.until=s.until; locWatch(); } }
function locRows(){ const L=locList(), mine=LOC.last&&locSharing()?LOC.last:null;
  return L.map(x=>{ const you=x.uid===myUid(), d=mine&&!you?kmBetween(mine,x):null, col=AV_COLOURS.includes(x.colour)?`var(--${x.colour})`:'var(--color-text)';
    return `<li class="${locStale(x)?'stale':''}"><span class="lkdot" style="--c:${col}"></span><span class="lkmain"><b>${you?'You':esc(x.name||'Rider')}</b><small>${esc(locAgo(x))}${x.kmh!=null&&x.kmh>3&&!locStale(x)?` · ${x.kmh} km/h`:''}${d!=null?` · ${d<1?'under 1':Math.round(d)} km away`:''}</small></span>${you?'':navMenu({lat:+x.lat,lon:+x.lon},'Go to them')}</li>`; }).join(''); }
function locCard(){ if(!feat('live')||!S.tour||!canRide())return '';
  const L=locList(), on=locSharing();
  return `<div class="tdcard loccard"><h3 class="tdh">Where’s everyone</h3>
    ${on?`<p class="locme"><span class="livedot"></span><span class="loctxt">Sharing your location until ${esc(t12(toHM(new Date(LOC.until).getHours()*60+new Date(LOC.until).getMinutes())))}${LOC.err?`<small class="locerr">${esc(LOC.err)}</small>`:''}</span><button type="button" class="btn small" data-locstop>Stop</button></p>`
      :`<p class="muted" style="margin:0 0 8px">Let the crew see where you are on a map. You choose how long.</p><div class="planbar"><button type="button" class="btn small primary" data-locshare="60">Share for 1 hour</button><button type="button" class="btn small" data-locshare="day">Until tonight</button></div>`}
    ${L.length?`<div class="map locmap"></div><ul class="loclist">${locRows()}</ul>`:`<p class="muted" style="margin:8px 0 0">Nobody’s sharing their location right now.</p>`}
    <p class="hint" style="margin:8px 0 0">Your phone only sends your spot while Ride Together is open on screen. Lock it or switch apps and the crew sees your last spot and how long ago. Only people on this tour can see it.</p></div>`; }
async function drawLocMap(){ const el=$('.locmap'); if(!el||el._drawn)return; el._drawn=true;
  try{ await loadLeaflet(); }catch(e){ el.outerHTML='<p class="muted">The map couldn’t load. Check your signal.</p>'; return; }
  if(!document.body.contains(el))return;
  if(LOC.map)try{ LOC.map.remove(); }catch(e){}
  const m=LOC.map=L.map(el,{scrollWheelZoom:false,tap:true}); LOC.marks={}; LOC.fitted=false;
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:18,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'}).addTo(m);
  locMarks(); }
function locMarks(){ const m=LOC.map; if(!m||!document.body.contains(m.getContainer()))return; const L_=locList(), keep=new Set();
  L_.forEach(x=>{ keep.add(x.uid); const col=AV_COLOURS.includes(x.colour)?`var(--${x.colour})`:'#111113', you=x.uid===myUid(), ini=(you?'You':(x.name||'?'))[0].toUpperCase();
    const html=`<span class="${locStale(x)?'stale':''}" style="--c:${col}">${esc(you?'Me':ini)}</span>`, pop=`<b>${you?'You':esc(x.name||'Rider')}</b><br>${esc(locAgo(x))}`;
    const k=LOC.marks[x.uid]; if(k){ k.setLatLng([+x.lat,+x.lon]); k.setIcon(L.divIcon({className:'lk',html,iconSize:[34,34],iconAnchor:[17,17]})); k.setPopupContent(pop); }
    else LOC.marks[x.uid]=L.marker([+x.lat,+x.lon],{icon:L.divIcon({className:'lk',html,iconSize:[34,34],iconAnchor:[17,17]})}).bindPopup(pop).addTo(m); });
  Object.keys(LOC.marks).forEach(u=>{ if(!keep.has(u)){ m.removeLayer(LOC.marks[u]); delete LOC.marks[u]; } });
  const pts=L_.map(x=>[+x.lat,+x.lon]);
  if(!LOC.fitted&&pts.length){ LOC.fitted=true; if(pts.length>1)m.fitBounds(L.latLngBounds(pts),{padding:[30,30],maxZoom:14}); else m.setView(pts[0],13); } }
/* a location update redraws just the list and markers (not the whole screen) when nothing else changed */
function locRefresh(){ const ul=$('.loccard .loclist'), had=!!ul, has=locList().length>0;
  if(had!==has){ render(); return; } if(ul)ul.innerHTML=locRows(); locMarks(); }
{ const _dm=drawMaps; drawMaps=function(){ _dm(); drawLocMap(); }; }
setInterval(()=>{ if($('.loccard'))locRefresh(); if(LOC.watch!=null&&Date.now()>LOC.until)locStop(true); },60e3);
document.addEventListener('click',e=>{ const s=e.target.closest('[data-locshare]'); if(s){ locStart(s.dataset.locshare); return; }
  if(e.target.closest('[data-locstop]'))locStop(false); });
