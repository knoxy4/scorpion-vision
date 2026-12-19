// One bounded ring per experiment. Never store camera frames or audio.
let connection;
function open() {
  return connection ??= new Promise((resolve,reject)=>{
    const request=indexedDB.open('oracle-lessons',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('rounds');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}

async function transaction(write,operation) {
  const db=await open();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('rounds',write?'readwrite':'readonly');
    const request=operation(tx.objectStore('rounds'));
    tx.oncomplete=()=>resolve(request.result);
    tx.onabort=()=>reject(tx.error);
  });
}
const range = mode=>IDBKeyRange.bound([mode,0],[mode,199]);
export const storeLesson=(mode,index,lesson)=>transaction(true,s=>s.put(lesson,[mode,index%200]));
export const clearLessons=mode=>transaction(true,s=>s.delete(range(mode)));
export const readLessons=mode=>transaction(false,s=>s.getAll(range(mode)));
