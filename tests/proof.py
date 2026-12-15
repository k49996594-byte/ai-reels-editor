import os
import subprocess as sp
import tempfile
from playwright.sync_api import sync_playwright

url=os.getenv('KADR_URL','http://localhost:8000/docs/')
with tempfile.TemporaryDirectory() as folder,sync_playwright() as pw:
    os.chdir(folder)
    sp.run(['ffmpeg','-v','error','-f','lavfi','-i','color=black:s=180x320:d=4:r=30','-c:v','libx264','v.mp4'],check=True)
    browser=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-gpu'])
    t=browser.new_page()
    errors=[]
    t.on('pageerror',lambda e:errors.append(str(e)))
    t.goto(url)
    t.set_input_files('#files','v.mp4')
    t.click('#lexicon summary')
    t.fill('#terms','Иннополис\nрилс = Reels')
    t.click('#saveTerms')
    t.reload()
    assert t.input_value('#terms')=='Иннополис\nрилс = Reels'
    t.set_input_files('#files','v.mp4')
    t.wait_for_selector('#transcribe:enabled')
    t.evaluate("""()=>{
        current.words=['знаю','что','рекламная','компания','Иннополес','рилс'].map((text,i)=>({text,start:i*.5,end:i*.5+.35}))
        syncAI(true)
    }""")
    before=t.evaluate('current.words')
    t.click('#proof')
    assert not t.locator('#proofList input:checked').count()
    assert t.evaluate('current.words')==before
    for box in t.locator('#proofList input').all():
        box.check()
    t.locator('#proofList>button').click()
    after=t.evaluate('current.words')
    assert [w['text'] for w in after]==['Знаю,','что','рекламная','кампания','Иннополис','Reels']
    assert [(w['start'],w['end']) for w in after]==[(w['start'],w['end']) for w in before]
    t.click('#undo')
    assert t.evaluate('current.words')==before
    # Source 1.5–2.5 at 1.25x with a 1 s trim -> output 0.4–1.2 (frames 12–35).
    t.evaluate("""()=>{
        Object.assign(current,{start:1,end:3.5,rate:1.25,words:[{text:'Синхрон',start:1.5,end:2.5}]})
        select(current);syncAI(true)
    }""")
    t.click('#save')
    t.wait_for_function("document.querySelector('#cancel').hidden",timeout=120000)
    assert t.is_visible('a[download]'),t.inner_text('#status')
    with t.expect_download() as dl:
        t.click('a[download]')
    dl.value.save_as('render.mp4')
    frames=sp.check_output(['ffmpeg','-v','error','-i','render.mp4','-vf','scale=108:192','-pix_fmt','gray','-f','rawvideo','-'])
    stride=108*192
    visible=[i for i in range(len(frames)//stride) if max(frames[i*stride:(i+1)*stride])>50]
    print('Кадры',visible)
    assert abs(visible[0]-12)<=1 and abs(visible[-1]-35)<=1
    assert not errors,errors
    browser.close()
