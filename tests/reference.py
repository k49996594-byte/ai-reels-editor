"""Сочетание референса и свободного задания, проверка пикселей готового MP4."""
import os, subprocess as sp, tempfile
from playwright.sync_api import sync_playwright

def make(*args):
    sp.run(['ffmpeg','-loglevel','error',*args],check=True)

with tempfile.TemporaryDirectory() as folder, sync_playwright() as p:
    os.chdir(folder)
    make('-f','lavfi','-i','color=red:s=360x640:d=6:r=30',
         '-f','lavfi','-i',r'aevalsrc=0.6*sin(2*PI*200*t)*lt(mod(t\,0.5)\,0.08):d=6',
         '-vf',"drawbox=color=blue:t=fill:enable='between(t,2,3.99)',drawtext=text='REFERENCE':fontsize=38:fontcolor=yellow:borderw=5:bordercolor=black:x=50:y=410",
         '-c:a','aac','ref.mp4')
    make('-f','lavfi','-i','color=0x207fa0:s=360x640:d=6:r=30','source.mp4')
    make('-f','lavfi','-i','testsrc2=s=640x640:d=0.04',
         '-vf',"zoompan=z='1+on*0.006':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':s=400x400:d=60:fps=30",'zoom.mp4')
    b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--disable-gpu'])
    t=b.new_page()
    t.on('pageerror',lambda e:print(e))
    t.goto(os.getenv('KADR_URL','http://localhost:8000/docs/'))
    t.set_input_files('#files','source.mp4')
    t.wait_for_function('!!current')
    t.evaluate("""()=>{current.words=['Раз','два.','Три','четыре.','Пять','шесть.'].map((text,i)=>({text,start:i,end:i+.92}))}""")
    for name in ['zoom.mp4','ref.mp4']:
        t.set_input_files('#reference',name)
        t.click('#scan')
        t.wait_for_selector('#match:enabled')
        print(t.inner_text('#report'))
        if name=='zoom.mp4':
            assert t.evaluate("reference.moves.includes('in')")
    assert t.evaluate("""reference.lens.join(',')==='2,2,2' && reference.inserts.length===1 &&
        reference.style.position>60 && reference.style.ink!=='#ffffff' && Math.abs(reference.audio.period-.5)<.06""")
    request='Смонтируй мой Reels в стилистике загруженного видео-референса'
    ban='Не добавляй чёрно-белую обработку'
    # Проверяем именно путь, где прежняя E5 выбирала монохром из закрытого списка.
    assert t.evaluate("""async q=>{
        const [[legacy]]=await semantic([q],intents.map(i=>i[0]))
        const [now]=await matchInstructions([q])
        releaseLanguage()
        return intents[legacy.i][2]==='mono' && !now
    }""",request)
    assert t.evaluate('''()=>{
        const requests=['В стиле чёрно-белого кино','Хочу насыщенную историю с неожиданным финалом','Сделай в эстетике старого кино']
        if(requests.some(q=>interpret(q).tone))return false
        if(interpret('Сделай видео чёрно-белым').tone!=='mono')return false
        return ['Монохром не нужен','Без чёрно‑белого фильтра','Не обесцвечивай картинку','Исключи Ч/Б'].every(q=>{
            const g=creativeGuide(q)
            const clip={tone:'mono',grade:{sat:0}}
            enforceGuide(clip,g)
            return clip.tone==='plain'&&!clip.grade&&!g.warnings.length
        })
    }''')
    t.fill('#rules','Сделай видео чёрно-белым')
    t.select_option('#tone','mono')
    t.fill('#brief',request+'\n'+ban)
    for mode in ['semantic','creative']:
        t.select_option('#mode',mode)
        t.click('#plan')
        t.wait_for_selector('#busy',state='hidden',timeout=150000)
        assert 'Не удалось учесть' not in t.inner_text('#notice')
        assert 'Чёрно-белый кадр' not in t.inner_text('#changes')
        if mode=='semantic':
            # Запрет нельзя отключить, сняв галочку нейтрального цвета.
            t.locator('#changes input').last.uncheck()
        t.click('#apply')
        assert t.evaluate("""clips.length===3 && clips.every(c=>c.tone==='plain'&&!c.grade&&
          c.transition!=='fade'&&c.style.position===reference.style.position&&c.style.ink===reference.style.ink)""")
        if mode=='creative':
            t.click('#save')
            t.wait_for_function("$('cancel').hidden",timeout=150000)
            with t.expect_download() as d:
                t.click('a[download]')
            d.value.save_as('matching.mp4')
            pixels=sp.check_output(['ffmpeg','-v','error','-ss','0.5','-i','matching.mp4','-frames:v','1',
                '-vf','scale=270:480','-pix_fmt','rgb24','-f','rawvideo','-'])
            assert pixels[2]-pixels[0]>80
            lower=pixels[285*810:345*810]
            assert sum(lower[j]>190 and lower[j+1]>170 and lower[j+2]<165 for j in range(0,len(lower),3))>20
        t.click('#undo')
    t.fill('#rules','')
    t.select_option('#tone','')
    t.uncheck('#match')
    t.fill('#brief','Сделай что-нибудь необычное')
    t.click('#plan')
    t.wait_for_selector('#busy',state='hidden',timeout=150000)
    t.click('#apply')
    assert t.evaluate("""clips.length===1 && current.tone==='plain' && current.transition==='cut'
        && current.move==='still' && !current.captions.highlight && current.style.ink==='#ffffff'""")
    t.click('#undo')
    t.check('#match')
    t.fill('#brief','Напряжённая история с тайной. Сохрани исходный цвет. Белые субтитры вверху. Без резких переходов. Без приближений.')
    t.click('#plan')
    t.wait_for_selector('#busy',state='hidden',timeout=150000)
    print(t.inner_text('#changes'))
    t.click('#apply')
    assert t.evaluate("""clips.length===3 && clips.every(c=>!c.grade&&c.tone==='plain'&&c.move==='still'&&
       c.transition==='cut'&&c.style.position===24&&c.style.ink==='#ffffff') && total()===6""")
    t.click('#save')
    t.wait_for_function("$('cancel').hidden",timeout=150000)
    with t.expect_download() as d:
        t.click('a[download]')
    d.value.save_as('render.mp4')
    if os.getenv('KADR_TEST_PREVIEW'):
        make('-i','render.mp4','-vf',"select='eq(n,15)+eq(n,75)+eq(n,135)',scale=270:480,tile=3x1",'-frames:v','1',os.environ['KADR_TEST_PREVIEW'])
    t.click('#undo')
    assert t.evaluate('clips.length===1 && !current.captions')
    b.close()
    print(sp.check_output(['ffprobe','-v','error','-show_entries','stream=duration,nb_frames,r_frame_rate,avg_frame_rate','render.mp4']))
    frames=sp.check_output(['ffmpeg','-v','error','-i','render.mp4','-vsync','0','-vf','scale=270:480','-pix_fmt','rgb24','-f','rawvideo','-'])
    size=270*480*3
    print('frames', len(frames)//size)
    assert len(frames)==180*size
    for i in range(180):
        frame=frames[i*size:(i+1)*size]
        r,g,blue=frame[0:3]
        assert r<55 and g>105 and blue>140, (i,r,g,blue)
        if i in (15,75,135):
            top=frame[90*810:140*810]
            assert sum(min(top[j:j+3])>190 for j in range(0,len(top),3))>25
            assert max(frame[250*810:])<185
    print('Проверены 180 кадров, цвет на стыках и положение текста.')
