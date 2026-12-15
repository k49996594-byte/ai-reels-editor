"""Свободные ТЗ в Chromium с локальной E5 и заданными метками речи."""
import os, subprocess, tempfile
from playwright.sync_api import sync_playwright

with tempfile.TemporaryDirectory() as folder, sync_playwright() as p:
    os.chdir(folder)
    subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i',
                    'testsrc2=s=240x320:r=24:d=12','demo.mp4'],check=True)
    photo='Обжарка кофейных зёрен.png'
    subprocess.run(['ffmpeg','-loglevel','error','-i','demo.mp4','-frames:v','1',photo],check=True)
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--disable-gpu'])
    page=browser.new_page()
    page.on('pageerror',lambda e:print(e))
    page.goto(os.getenv('KADR_URL','http://localhost:8000/docs/'))
    page.set_input_files('#files','demo.mp4')
    page.wait_for_function('!!current')
    page.evaluate("""()=>{
      current.rate=1.25
      current.words=['Мы открыли кафе.','Вот наш секрет.','Обжарка кофейных зёрен.','Попробуйте сами.'].flatMap(
        (s,i)=>s.split(' ').map((text,j)=>({text,start:i*3+j*.7,end:i*3+j*.7+.6})))
    }""")
    page.select_option('#mode','creative')
    page.fill('#topic','Обжарка кофейных зёрен')
    page.set_input_files('#roll',photo)
    for i,brief in enumerate([
        'Хочу, чтобы зритель почувствовал азарт гонки и бешеный драйв рекламы, без резких переходов, не обрезай начало, не используй яркие эффекты',
        'Нужна нежная уютная история для тихого вечера у камина без суеты, без приближений и без музыки',
        'Пусть будет тревожно, словно в кино перед разгадкой страшной тайны. Без субтитров и без вставок'
    ]):
        page.fill('#brief',brief)
        page.click('#plan')
        page.wait_for_selector('#busy',state='hidden',timeout=150000)
        print(page.inner_text('#notice'),page.inner_text('#changes'))
        assert page.evaluate('clips.length===1&&!current.words.some(w=>w.key)')
        page.click('#apply')
        assert page.evaluate('Math.abs(total()-9.6)<.01 && current.start===0 && clips.flatMap(c=>c.words).length===11')
        if i<2:
            assert page.evaluate('backing.rolls[0].start===4.8 && clips.some(c=>c.words.some(w=>w.key&&w.start===6))')
        if i==0:
            assert page.evaluate("clips.every(c=>c.transition==='cut'&&c.tone==='plain') && clips.length>=3")
        if i==1:
            assert page.evaluate("clips.every(c=>c.move==='still') && clips.length<4")
        if i==2:
            assert page.evaluate("!backing.rolls.length && clips.every(c=>!c.style.visible&&c.tone==='plain'&&c.transition==='cut')")
        if i==0:
            page.click('#save')
            page.wait_for_function("document.querySelector('#cancel').hidden",timeout=180000)
            with page.expect_download() as download:
                page.click('a[download]')
            download.value.save_as('result.mp4')
            info=subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_entries',
                'stream=codec_name,width,height,duration','-of','csv=p=0','result.mp4'],text=True)
            print(info)
            codec,width,height,duration=info.strip().split(',')
            assert (codec,width,height)==('h264','1080','1920') and abs(float(duration)-9.6)<.15
        page.click('#undo')
        assert page.evaluate('clips.length===1&&!current.words.some(w=>w.key)')
    browser.close()
