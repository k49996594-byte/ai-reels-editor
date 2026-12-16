// One IndexedDB record per project. Files are shared across all of their cuts.
const projectStore='projects'
let projectDb,restoring=false
const storageMessage=text=>$('storageInfo').textContent=text
const megabytes=n=>(n/1048576).toFixed(1)+' МБ'
const projectFields=()=>[...document.querySelectorAll('#studio input,#studio select,#studio textarea,#ai select,#ai input,#brief')]
  .filter(el=>el.id&&el.type!=='file'&&!el.closest('#words,#changes,#proofList')&&!['clients','automatic'].includes(el.id))
const uploads=['reference','roll','music','sfx']
function dbAction(action,mode='readonly'){
  return new Promise((resolve,reject)=>{
    const tx=projectDb.transaction(projectStore,mode)
    const request=action(tx.objectStore(projectStore))
    tx.oncomplete=()=>resolve(request.result)
    tx.onabort=()=>reject(tx.error)
  })
}
async function listProjects(name=''){
  const keys=await dbAction(store=>store.getAllKeys())
  $('projects').replaceChildren(new Option('Выберите проект',''),...keys.map(k=>new Option(k,k)))
  $('projects').value=name
}
async function availableSpace(){
  try{
    const {quota,usage}=await navigator.storage.estimate()
    if(Number.isFinite(quota-usage))return Math.max(0,quota-usage)
  }catch{}
  return null
}
function snapshot(){
  const media=[],files=new Set(),ids=new Map()
  const add=file=>{if(file)files.add(file)}
  const segments=clips.map(({v,file,original,...c})=>{
    if(!ids.has(v)){
      ids.set(v,media.length)
      media.push({file,original})
      add(file);add(original)
    }
    return {...c,mediaId:ids.get(v)}
  })
  const attachments=Object.fromEntries(uploads.map(id=>[id,[...$(id).files]]))
  Object.values(attachments).flat().forEach(add)
  add(backing.music);add(backing.sfx);backing.rolls?.forEach(r=>add(r.file))
  const fields=Object.fromEntries(projectFields().map(el=>[el.id,el.type==='checkbox'?el.checked:el.value]))
  return {version:1,record:$('planRecord').textContent,media,segments,attachments,fields,backing,reference,report:$('report').textContent,
    selected:clips.indexOf(current),time:current.v.currentTime,bytes:[...files].reduce((s,f)=>s+f.size,0)}
}
async function restore(data){
  if(data?.version!==1||!data.segments.length)throw Error('version')
  const opened=[]
  const controller=new AbortController()
  try{
    for(const m of data.media){
      const v=await openVideo(m.file,controller.signal)
      if(!v)throw Error('media')
      opened.push({...m,v})
    }
    const next=data.segments.map(({mediaId,...c})=>({...c,...opened[mediaId]}))
    const transfers=uploads.map(id=>{
      const transfer=new DataTransfer()
      data.attachments[id].forEach(f=>transfer.items.add(f))
      return [id,transfer.files]
    })
    stop()
    checkpoint()
    invalidate()
    clips.splice(0,clips.length,...next)
    for(const {v} of opened)v.onseeked=draw
    for(const [id,files] of transfers){
      $(id).files=files
      $(id).dispatchEvent(new Event('change'))
    }
    $('clients').value=''
    for(const el of projectFields()){
      const value=data.fields[el.id]
      if(value===undefined)continue
      if(el.type==='checkbox')el.checked=value
      else el.value=value
    }
    $('automatic').checked=false
    $('mode').dispatchEvent(new Event('change'))
    showRecord(data.record)
    backing=data.backing
    reference=data.reference
    $('match').disabled=!reference
    $('report').textContent=data.report
    $('speechReport').textContent=''
    $('importInfo').hidden=true
    select(clips[data.selected],data.time)
  }catch(e){
    release(opened)
    throw e
  }
}
async function projectTask(kind){
  if(restoring||$('desk').disabled||scanId)return storageMessage('Дождитесь окончания обработки.')
  const name=kind==='save'?$('projectName').value.trim():$('projects').value
  if(!name)return storageMessage(kind==='save'?'Введите название проекта.':'Выберите сохранённый проект.')
  if(kind==='save'&&!current)return storageMessage('Сначала добавьте видео.')
  if(kind==='save'&&[...$('projects').options].some(o=>o.value===name)&&!confirm('Заменить местную копию «'+name+'»?'))return
  if(kind==='delete'&&!confirm('Удалить местную копию «'+name+'» из браузера?'))return
  if(kind==='load'&&current&&!confirm('Открыть «'+name+'» вместо текущего монтажа? Сначала сохраните нужные правки.'))return
  restoring=true
  stop()
  $('library').disabled=$('desk').disabled=$('save').disabled=true
  syncAI()
  storageMessage('Работаю с хранилищем браузера…')
  try{
    if(kind==='save'){
      const data=snapshot(),free=await availableSpace()
      if(free!==null&&free<data.bytes)return storageMessage('Для копии нужно около '+megabytes(data.bytes)+', доступно '+megabytes(free)+'. Освободите место. Предыдущая копия сохранена.')
      await dbAction(s=>s.put(data,name),'readwrite')
      await listProjects(name)
      storageMessage('Сохранено в этом браузере · медиа '+megabytes(data.bytes)+'.')
    }else if(kind==='load'){
      await restore(await dbAction(s=>s.get(name)))
      $('projectName').value=name
      storageMessage('Монтаж восстановлен. Автоматическое применение выключено.')
    }else{
      await dbAction(s=>s.delete(name),'readwrite')
      await listProjects()
      storageMessage('Местная копия удалена.')
    }
  }catch(e){
    storageMessage(e.name==='QuotaExceededError'?'Не хватило места. Копия не записана.':'Не удалось выполнить действие. Проверьте доступ к хранилищу и файлам.')
  }finally{
    restoring=false
    $('library').disabled=$('desk').disabled=false
    $('save').disabled=!current
    syncAI()
  }
}
async function initLibrary(){
  try{
    projectDb=await new Promise((resolve,reject)=>{
      const request=indexedDB.open('kadr-projects-v1',1)
      request.onupgradeneeded=()=>request.result.createObjectStore(projectStore)
      request.onsuccess=()=>resolve(request.result)
      request.onerror=()=>reject(request.error)
    })
    await listProjects()
    $('library').disabled=false
    const free=await availableSpace()
    if(free!==null)storageMessage('Доступно примерно '+megabytes(free)+'.')
  }catch{storageMessage('Хранилище этого браузера недоступно. Можно продолжать монтаж и скачать MP4.')}
}
$('storeProject').onclick=()=>projectTask('save')
$('restoreProject').onclick=()=>projectTask('load')
$('deleteProject').onclick=()=>projectTask('delete')
initLibrary()
