"""Synthetic regression matching reported duration, transcript size and sparse punctuation.
No client video, reference, or transcript is used."""
import os, tempfile, subprocess as sp, json, math
from playwright.sync_api import sync_playwright

with tempfile.TemporaryDirectory() as folder,sync_playwright() as p:
    os.chdir(folder)
    def generate(name,source,*args):
        sp.run(['ffmpeg','-loglevel','error','-f','lavfi','-i',source,*args,name],check=True)
    generate('test.mp4','color=c=0x5296aa:s=270x480:r=20:d=70.35','-vf','drawbox=x=45:y=65:w=180:h=310:color=white:t=3')
    generate('music.wav','sine=frequency=410:duration=3')
    generate('photo.png','color=c=yellow:s=310x220','-frames:v','1')
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--disable-gpu'])
    t=browser.new_page()
    errors=[]
    t.on('pageerror',lambda e:errors.append(str(e)))
    t.on('console',lambda m:print(m.text[:600]) if m.type=='error' else None)
    t.goto(os.getenv('KADR_URL','http://localhost:8000/docs/'))
    t.set_input_files('#files','test.mp4')
    t.wait_for_function('!!current')
    assert t.evaluate("""()=>{
      const variants=['Без переходов через чёрный','Переходы через черный не нужны','Переходы через черный: нет','Исключить фейды','Через чёрный — запрещено','никаких затемнений','Запреты:\\n- чёрные переходы','Не использовать fade to black','Запрещаю уходы в чёрное','Не затемняй видео']
      for(const s of variants){
        const g=creativeGuide(s),clip={transition:'fade'},part={fade:true}
        enforceGuide(clip,g);guardPart(part,g)
        if(clip.transition!=='cut'||part.fade)throw Error(s)
      }
      return canFade(creativeGuide('Переходы через чёрный'))
    }""")
    t.evaluate("""()=>{
      const tokens=['Проверяем','сегодня','как','работает','камера','и','свет','в','кадре']
      const times=[[0,37.68,82],[37.68,44.38,15],[44.38,70.35,56]]
      current.words=times.flatMap(([a,b,n])=>Array.from({length:n},(_,i)=>({
        text:tokens[i%tokens.length]+(i===n-1?'.':''),start:a+i*(b-a)/n,end:a+(i+.92)*(b-a)/n
      })))
      current.transition='fade'
      reference={lens:[4.8,6.4,5.6,7.2,5.2],moves:[],end:29.2,x:50,audio:{hits:[]},inserts:[],grade:{sat:1,light:0,contrast:1}}
      $('match').disabled=false
      $('match').checked=true
    }""")
    if os.getenv('SPARSE_REFERENCE'):
        t.evaluate('reference.lens=[35,5.84]; reference.end=40.84')
    t.select_option('#transition','fade')
    t.fill('#rules','Переходы через чёрный')
    t.fill('#brief','Смонтируй по референсу. Переходы через чёрный категорически запрещены. Без музыки и без вставок.')
    t.set_input_files('#music','music.wav')
    t.set_input_files('#roll','photo.png')
    t.select_option('#mode','creative')
    assert t.locator('#presets button').count()==5
    for key in ['minimal','premium','expert','podcast','dynamic']:
        t.click('[data-style="'+key+'"]')
        assert t.evaluate('current.style.preset')==key
    assert t.evaluate("new Set([...document.querySelectorAll('#presets canvas')].map(c=>c.toDataURL())).size") == 5
    t.click('#plan')
    t.wait_for_selector('#busy',state='hidden',timeout=240000)
    print(t.inner_text('#notice'),t.inner_text('#changes')[:750],errors)
    assert t.locator('.shot').count()>=11 and all('через чёрный' not in s for s in t.locator('.shot').all_text_contents())
    assert t.evaluate('clips.length')==1
    t.click('#apply')
    rows=t.evaluate("clips.map(c=>[c.start,c.end,c.move,c.zoom,c.transition,c.words.length])")
    print(rows)
    assert 11<=len(rows)<=13 and max(b-a for a,b,*_ in rows)<10
    assert sum(row[-1] for row in rows)==153 and len(set(r[3] for r in rows))>1
    assert all(r[4]=='cut' for r in rows) and {'still','in'}<=set(r[2] for r in rows)
    assert t.evaluate("!backing.music&&!backing.rolls.length&&clips.every(c=>c.bans.noFade)")
    t.click('#local summary')
    t.fill('#projectName','Ритм')
    t.click('#storeProject')
    t.wait_for_function("$('storageInfo').textContent.startsWith('Сохранено')")
    t.evaluate("Object.defineProperty(navigator.storage,'estimate',{value:async()=>({quota:2,usage:1})})")
    t.fill('#projectName','Проверка места')
    t.click('#storeProject')
    t.wait_for_function("$('storageInfo').textContent.includes('Освободите')")
    t.reload()
    t.click('#local summary')
    t.select_option('#projects','Ритм')
    t.click('#restoreProject')
    t.wait_for_function("$('storageInfo').textContent.includes('восстановлен')")
    assert t.evaluate("clips.map(c=>[c.start,c.end,c.move,c.zoom,c.transition,c.words.length])")==rows
    assert t.evaluate("clips.every(c=>c.style.preset==='dynamic'&&c.v===current.v)&&$('roll').files.length===1&&$('music').files.length===1")
    assert t.evaluate('reference.lens')==([35,5.84] if os.getenv('SPARSE_REFERENCE') else [4.8,6.4,5.6,7.2,5.2])
    # Intentionally corrupt transition state after restoration to exercise render guard.
    t.evaluate("clips.forEach(c=>c.transition='fade')")
    t.click('#save')
    t.wait_for_function("$('cancel').hidden",timeout=720000)
    print(t.inner_text('#status'),errors)
    assert t.is_visible('a[download]') and not errors
    with t.expect_download() as d:t.click('a[download]')
    d.value.save_as('result.mp4')
    browser.close()
    streams=json.loads(sp.check_output(['ffprobe','-v','error','-show_streams','-of','json','result.mp4']))['streams']
    v,a=streams
    print(v['duration'],a['duration'],v['nb_frames'])
    assert (v['width'],v['height'],v['codec_name'],a['codec_name'])==(1080,1920,'h264','aac')
    assert abs(float(v['duration'])-70.35)<.15
    frames=sp.check_output(['ffmpeg','-v','error','-i','result.mp4','-vf','scale=54:96','-fps_mode','passthrough','-pix_fmt','rgb24','-f','rawvideo','-'])
    size=54*96*3
    assert len(frames)//size==int(v['nb_frames'])>=2105
    # Uniform bright control in the top left must stay bright on every decoded frame.
    assert min(frames[1::size])>100
    assert max(frames[i] for i in range(54*55*3,54*65*3,3))>175 or any(max(frames[i+54*55*3:i+54*65*3:3])>180 for i in range(0,len(frames),size))
    print('OK',len(frames)//size)
