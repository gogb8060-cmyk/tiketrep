/* ============================================================
LSA SYNC v4 · Supabase-зеркало между устройствами
ИСПРАВЛЕНО: пишет колонку device (после SQL-патча таблиц);
kv-конфликты при старте решаются по времени (cloud-wins,
local-wins только если локальная правка новее облака);
+ синхронизация воронки (lsa_funnel → таблица funnel)
============================================================ */
(() => {
'use strict';
const SUPABASE_URL = 'https://mpznmzpyxrfscplvxkuk.supabase.co';
const SUPABASE_KEY = 'sb_publishable_Vcr5K3EVxnDBeeSeBi8Rrg_gltThmZD';
const KV_KEYS=['lsa_settings','lsa_content','lsa_academy','lsa_manual','lsa_users','lsa_payouts'];
const ITEM_KEYS=['lsa_leads','lsa_chat','lsa_funnel'];
const TABLE_OF={'lsa_leads':'leads','lsa_chat':'chat','lsa_funnel':'funnel'};
const KEY_OF={leads:'lsa_leads',chat:'lsa_chat',funnel:'lsa_funnel'};
const LS_KVMETA='lsa_sync_kvmeta';
const DEVICE='D-'+Math.random().toString(36).slice(2,8);
const PUSH_DEBOUNCE=300, FAST_POLL=5000, SAFE_POLL=30000, RT_TIMEOUT=4000;
const origSet=Storage.prototype.setItem.bind(localStorage);
const origGet=Storage.prototype.getItem.bind(localStorage);
const origRemove=Storage.prototype.removeItem.bind(localStorage);
let sb=null,ready=false,applyingRemote=false,rtHealthy=false,fastTimer=null;
const pushTimers={},pushCache={};
const hash=s=>{let h=5381;s=String(s);for(let i=0;i<s.length;i++)h=((h<<5)+h+s.charCodeAt(i))|0;return (h>>>0).toString(36);};
const emit=key=>{try{window.dispatchEvent(new StorageEvent('storage',{key}));}catch(e){}};
const cacheOf=key=>(pushCache[key]=pushCache[key]||{});
const getKvMeta=()=>{try{return JSON.parse(origGet(LS_KVMETA))||{}}catch(e){return{}}};
const setKvMeta=(k,ts)=>{const m=getKvMeta();m[k]=ts;origSet(LS_KVMETA,JSON.stringify(m));};
/* ---------- перехват локальных записей ---------- */
localStorage.setItem=function(key,value){
origSet(key,value);
if(!ready||applyingRemote)return;
if(KV_KEYS.includes(key)||ITEM_KEYS.includes(key)){
clearTimeout(pushTimers[key]);
pushTimers[key]=setTimeout(()=>{KV_KEYS.includes(key)?pushKv(key,value):pushItems(key,value);},PUSH_DEBOUNCE);
}};
localStorage.removeItem=function(key){
origRemove(key);
if(!ready||!sb)return;
if(KV_KEYS.includes(key))sb.from('kv').delete().eq('key',key).then(()=>{});
for(const k of ITEM_KEYS)if(k===key)sb.from(TABLE_OF[key]).delete().neq('id','').then(()=>{});
};
async function pushKv(key,value){
try{
const ts=Date.now();
await sb.from('kv').upsert({key,value:String(value),updated_at:new Date(ts).toISOString(),device:DEVICE});
setKvMeta(key,ts);
}catch(e){console.warn('[LSA SYNC] push kv fail',key,e);}
}
async function pushItems(key,value){
try{
const t=TABLE_OF[key];if(!t)return;
const list=JSON.parse(value)||[];
const cache=cacheOf(key);
const rows=[],seen={};
for(const item of list){
if(!item||!item.id)continue;
seen[item.id]=1;
const h=hash(JSON.stringify(item));
if(cache[item.id]===h)continue;
cache[item.id]=h;
rows.push({id:item.id,data:JSON.stringify(item),updated_at:new Date().toISOString(),device:DEVICE});
}
if(rows.length)await sb.from(t).upsert(rows);
for(const id of Object.keys(cache))if(!seen[id]){delete cache[id];await sb.from(t).delete().eq('id',id);}
}catch(e){console.warn('[LSA SYNC] push items fail',key,e);}
}
/* ---------- применение / сверка kv (без перетираний) ---------- */
function applyKv(row){
const str=row.value;
const cloudTs=Date.parse(row.updated_at)||Date.now();
if(origGet(row.key)===str){setKvMeta(row.key,Math.max(getKvMeta()[row.key]||0,cloudTs));return;}
applyingRemote=true;origSet(row.key,str);applyingRemote=false;
setKvMeta(row.key,cloudTs);
emit(row.key);
}
function reconcileKv(row){
const local=origGet(row.key);
const cloudTs=Date.parse(row.updated_at)||0;
if(local==null){applyKv(row);return;}
if(local===row.value){setKvMeta(row.key,Math.max(getKvMeta()[row.key]||0,cloudTs));return;}
const m=getKvMeta()[row.key]||0;
if(m>cloudTs)pushKv(row.key,local);   // локальная офлайн-правка новее облака
else applyKv(row);                     // облако новее — принимаем
}
function applyItem(t,row){
let item;try{item=JSON.parse(row.data);}catch(e){return;}
if(!item||!item.id)return;
const key=KEY_OF[t];if(!key)return;
const cache=cacheOf(key),h=hash(JSON.stringify(item));
if(cache[item.id]===h)return;
cache[item.id]=h;
const list=JSON.parse(origGet(key)||'[]')||[];
const i=list.findIndex(x=>x.id===item.id);
if(i>=0)list[i]=item;else list.push(item);
applyingRemote=true;origSet(key,JSON.stringify(list));applyingRemote=false;
emit(key);
}
function removeItemLocal(t,id){
const key=KEY_OF[t];if(!key)return;
const list=JSON.parse(origGet(key)||'[]')||[];
const n=list.filter(x=>x.id!==id);
if(n.length!==list.length){applyingRemote=true;origSet(key,JSON.stringify(n));applyingRemote=false;emit(key);}
delete cacheOf(key)[id];
}
/* ---------- первичное слияние ---------- */
async function initialSync(){
const {data:kvRows}=await sb.from('kv').select('key,value,updated_at');
const have=new Set();
(kvRows||[]).forEach(row=>{have.add(row.key);reconcileKv(row);});
for(const key of KV_KEYS){           // локальное есть, а в облаке нет → дозагрузить
if(origGet(key)!=null&&!have.has(key))await pushKv(key,origGet(key));
}
for(const t of ['leads','chat','funnel']){
const key=KEY_OF[t];
const {data:rows}=await sb.from(t).select('id,data');
const local=JSON.parse(origGet(key)||'[]')||[];
const ids=new Set(local.map(x=>x&&x.id));
let changed=false;
(rows||[]).forEach(r=>{if(!ids.has(r.id)){try{local.push(JSON.parse(r.data));changed=true;}catch(e){}}});
if(changed){applyingRemote=true;origSet(key,JSON.stringify(local));applyingRemote=false;emit(key);}
const remoteIds=new Set((rows||[]).map(r=>r.id));
const toPush=local.filter(x=>x&&x.id&&!remoteIds.has(x.id));
if(toPush.length)await sb.from(t).upsert(toPush.map(x=>({id:x.id,data:JSON.stringify(x),updated_at:new Date().toISOString(),device:DEVICE})));
const cache=cacheOf(key);
local.forEach(x=>{if(x&&x.id)cache[x.id]=hash(JSON.stringify(x));});
}
}
/* ---------- резервный добор ---------- */
async function pullAll(){
if(!sb)return;
try{
const {data:kvRows}=await sb.from('kv').select('key,value,updated_at');
(kvRows||[]).forEach(row=>reconcileKv(row));
for(const t of ['leads','chat','funnel']){
const key=KEY_OF[t];
if(pushTimers[key])continue;
const {data:rows}=await sb.from(t).select('id,data');
const remote=new Map();
(rows||[]).forEach(r=>{let d;try{d=JSON.parse(r.data);}catch(e){return;}remote.set(r.id,d);});
const local=JSON.parse(origGet(key)||'[]')||[];
const cache=cacheOf(key);
let changed=false;
const ids=new Set();
local.forEach((x,i)=>{
ids.add(x&&x.id);
if(x&&x.id&&remote.has(x.id)){
const rd=remote.get(x.id),rh=hash(JSON.stringify(rd));
if(cache[x.id]!==rh&&hash(JSON.stringify(x))!==rh){local[i]=rd;cache[x.id]=rh;changed=true;}
}
});
remote.forEach((rd,id)=>{if(!ids.has(id)){local.push(rd);cache[id]=hash(JSON.stringify(rd));changed=true;}});
if(changed){applyingRemote=true;origSet(key,JSON.stringify(local));applyingRemote=false;emit(key);}
}
}catch(e){}
}
/* ---------- Realtime ---------- */
function subscribe(){
const ch=sb.channel('lsa-sync-'+DEVICE);
ch.on('postgres_changes',{event:'*',schema:'public',table:'kv'},p=>{if(p.new&&p.new.key)reconcileKv(p.new);})
.on('postgres_changes',{event:'*',schema:'public',table:'leads'},p=>{
if(p.eventType==='DELETE')removeItemLocal('leads',p.old&&p.old.id);else if(p.new)applyItem('leads',p.new);})
.on('postgres_changes',{event:'*',schema:'public',table:'chat'},p=>{
if(p.eventType==='DELETE')removeItemLocal('chat',p.old&&p.old.id);else if(p.new)applyItem('chat',p.new);})
.on('postgres_changes',{event:'*',schema:'public',table:'funnel'},p=>{
if(p.eventType==='DELETE')removeItemLocal('funnel',p.old&&p.old.id);else if(p.new)applyItem('funnel',p.new);})
.subscribe(state=>{
if(state==='SUBSCRIBED'){rtHealthy=true;stopFast();console.info('[LSA SYNC] realtime: ON');}
else if(state==='CHANNEL_ERROR'||state==='TIMED_OUT'||state==='CLOSED'){rtHealthy=false;startFast();console.warn('[LSA SYNC] realtime: '+state+' → быстрый опрос 5s');}
});
setTimeout(()=>{if(!rtHealthy){startFast();console.warn('[LSA SYNC] realtime не поднялся за 4s → быстрый опрос 5s');}},RT_TIMEOUT);
}
function startFast(){if(fastTimer)return;fastTimer=setInterval(pullAll,FAST_POLL);}
function stopFast(){if(fastTimer){clearInterval(fastTimer);fastTimer=null;}}
window.addEventListener('focus',()=>pullAll());
document.addEventListener('visibilitychange',()=>{if(!document.hidden)pullAll();});
/* ---------- файлы в Storage ---------- */
function wrapFiles(){
const F=window.LSAFiles;
if(!F||F.__syncWrapped||!sb)return;
const origAdd=F.addFile,origUrl=F.url,origDel=F.del;
F.addFile=async file=>{
const r=await origAdd(file);
if(r.ok){
sb.storage.from('lsa-files').upload(r.meta.id,file,{upsert:true,contentType:file.type})
.then(()=>sb.from('files_meta').upsert({id:r.meta.id,name:r.meta.name,type:r.meta.type,size:r.meta.size,updated_at:new Date().toISOString()}))
.catch(e=>console.warn('[LSA SYNC] file upload fail',e));
}
return r;};
F.url=async id=>{const u=await origUrl(id);if(u)return u;return sb.storage.from('lsa-files').getPublicUrl(id).publicUrl;};
F.del=async id=>{await origDel(id);sb.storage.from('lsa-files').remove([id]).catch(()=>{});sb.from('files_meta').delete().eq('id',id).then(()=>{});};
F.__syncWrapped=true;
}
/* ---------- старт ---------- */
async function start(){
if(SUPABASE_URL.includes('ВСТАВЬ')||SUPABASE_KEY.includes('ВСТАВЬ')){console.info('[LSA SYNC] не настроен — локальный режим');return;}
if(!window.supabase){console.warn('[LSA SYNC] SDK не подключён');return;}
sb=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY);
try{await initialSync();}catch(e){console.warn('[LSA SYNC] initial fail',e);}
ready=true;
subscribe();
wrapFiles();
setInterval(pullAll,SAFE_POLL);
console.info('[LSA SYNC] ☁️ connected (v4)');
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
window.addEventListener('load',wrapFiles);
window.LSASync={get ready(){return ready;},get realtime(){return rtHealthy;},pullAll,wrapFiles};
})();