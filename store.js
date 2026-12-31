// Houses and photos. On claude.ai they live with the artifact (db + assets). In an exported copy they live in this browser (IndexedDB).
const STORE=(()=>{
const data={houses:new Map(),photos:new Map()},queue={};
let impl,tell=()=>{};
// One write at a time per document
const line=(key,f)=>{const p=(queue[key]||Promise.resolve()).catch(()=>{}).then(f);queue[key]=p;return p};
function cloud(db,assets){
 let done,fail;const first=new Promise((r,j)=>{done=r;fail=j}),seen=new Set();first.catch(()=>{});
 for(const kind of['houses','photos'])db.collection(kind).onSnapshot(s=>{
  data[kind]=new Map(s.docs.map(d=>[d.id,d.data()]));
  if(!s.metadata.fromCache){seen.add(kind);if(seen.size===2)done()}
  tell(seen.size===2)},e=>{fail(e);tell(false,e)});
 return{where:'account',ready:first,
  write:(kind,id,all,part,isNew)=>{const d=db.doc(kind+'/'+id);return isNew||kind==='photos'?d.set(all):d.update(part)},
  remove:(kind,id)=>db.doc(kind+'/'+id).delete(),
  addFile:async b=>(await assets.upload(b)).id,
  file:async id=>{const r=await fetch('/_blob/'+id);if(!r.ok)throw Error('photo '+r.status);return r.blob()},
  dropFile:id=>assets.delete(id)}}
async function local(){
 const d=await new Promise((ok,no)=>{const r=indexedDB.open('house-colours',1);r.onupgradeneeded=()=>['houses','photos','files'].forEach(n=>r.result.createObjectStore(n));r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
 const run=(n,mode,f)=>new Promise((ok,no)=>{const t=d.transaction(n,mode),r=f(t.objectStore(n));t.oncomplete=()=>ok(r.result);t.onerror=t.onabort=()=>no(t.error)});
 for(const n of['houses','photos']){const[k,v]=await Promise.all([run(n,'readonly',s=>s.getAllKeys()),run(n,'readonly',s=>s.getAll())]);data[n]=new Map(k.map((x,i)=>[x,v[i]]))}
 return{where:'browser',ready:Promise.resolve(),
  write:(kind,id,all)=>run(kind,'readwrite',s=>s.put(all,id)),remove:(kind,id)=>run(kind,'readwrite',s=>s.delete(id)),
  addFile:async b=>{const id=newId();await run('files','readwrite',s=>s.put(b,id));return id},
  file:async id=>{const b=await run('files','readonly',s=>s.get(id));if(!b)throw Error('photo missing');return b},
  dropFile:id=>run('files','readwrite',s=>s.delete(id))}}
const newId=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
return{newId,get where(){return impl?.where},all:kind=>data[kind],
 async open(cb){tell=cb;
  if(window.claude?.use){const[db,as]=await Promise.all(['db','assets'].map(n=>window.claude.use(n).catch(()=>null)));if(db&&as)impl=cloud(db,as)}
  impl||=await local();await impl.ready;tell(true)},
 async save(kind,id,part){await impl.ready;const old=data[kind].get(id),all={...old,...part};data[kind].set(id,all);await line(kind+id,()=>impl.write(kind,id,all,part,!old));tell(true)},
 async remove(kind,id){await impl.ready;data[kind].delete(id);await line(kind+id,()=>impl.remove(kind,id));tell(true)},
 addFile:b=>impl.addFile(b),file:id=>impl.file(id),dropFile:id=>impl.dropFile(id)}})();
