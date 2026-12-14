"""Проверка подбора, монтажа и скачанного MP4 с локальной E5."""
import json
import os
import subprocess as sp
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

url = os.getenv('KADR_URL', 'http://localhost:8000/docs/')
sentences = [
    'Почему большинство людей бросают занятия через неделю?',
    'Они начинают со слишком большой нагрузки.',
    'Попробуйте ходить десять минут каждый день.',
    'В итоге привычка останется надолго.',
    'Оказалось, что сон влияет на память.',
    'Но это верно только при регулярном отдыхе.',
    'Например, выключите телефон за час до сна.',
    'Поэтому начинать стоит с вечернего режима.',
    'Как сэкономить время во время работы?',
    'Попробуйте отключить лишние уведомления.',
    'Запишите три главные задачи на сегодня.',
    'В итоге вы успеете закончить главное.',
    'Повтор повтор и ещё несколько слов.',
    'Этот текст оборван и никогда не должен попасть в результат'
]
words = []
for i, sentence in enumerate(sentences):
    tokens = sentence.split()
    for j, token in enumerate(tokens):
        start = i*9.375 + .2 + j*9/len(tokens)
        words.append(dict(text=token, start=start, end=start+8.8/len(tokens)))

with tempfile.TemporaryDirectory() as folder, sync_playwright() as pw:
    media = Path(folder)/'source.mp4'
    out = Path(folder)/'reel.mp4'
    sp.run(['ffmpeg','-v','error','-f','lavfi','-i','color=navy:s=180x320:d=132',
            '-f','lavfi','-i','sine=d=132','-c:v','libx264','-c:a','aac',media],check=True)
    browser = pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-gpu'])
    page = browser.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('request', lambda r: errors.append('Внешний запрос') if r.url.startswith('http') and not r.url.startswith(url) else None)
    page.goto(url)
    page.set_input_files('#files',media)
    page.wait_for_selector('#findMoments:enabled')
    # Controlled timestamps test sentence boundaries independently of ASR errors.
    page.evaluate("""words=>{
      Object.assign(current,{words,rate:1.25,transition:'fade',style:{visible:true}})
      select(current);syncAI(true)
    }""", words)
    page.click('#findMoments')
    page.wait_for_selector('#busy',state='hidden',timeout=180000)
    cards = page.locator('#picks article')
    print(page.inner_text('#notice'),cards.count())
    assert cards.count()==3
    texts = cards.locator('blockquote').all_text_contents()
    assert len(set(texts))==3
    for text in texts:
        assert text.endswith('.') and not text.startswith(('Но ', 'Поэтому '))
        assert 'оборван' not in text and 'Повтор повтор' not in text
        assert '?' not in text.split('?',1)[-1] and not ('сон' in text and 'Как сэкономить' in text)
        assert ('Оказалось' in text)==('Но это' in text)
    assert page.evaluate('current.end>120')
    cards.first.locator('button').first.click()
    page.wait_for_function('playing')
    cards.first.locator('button').last.click()
    assert page.evaluate("""clips.length===1 && Math.abs(total()-30)<1 &&
        current.transition==='fade' && styleOf(current).visible &&
        current.words.every(w=>w.start>=current.start && w.end<=current.end)""")
    assert page.evaluate("current.words.map(w=>w.text).join(' ')")==texts[0]
    page.click('#save')
    page.wait_for_function("document.querySelector('#cancel').hidden",timeout=300000)
    print(page.inner_text('#status'))
    with page.expect_download() as download:
        page.click('a[download]')
    download.value.save_as(out)
    v,a=json.loads(sp.check_output(['ffprobe','-v','error','-show_streams','-of','json',out]))['streams']
    assert (v['width'],v['height'],v['codec_name'],a['codec_name'])==(1080,1920,'h264','aac')
    assert abs(float(v['duration'])-30)<1
    rgb=sp.check_output(['ffmpeg','-v','error','-ss','1','-i',out,'-frames:v','1','-pix_fmt','rgb24','-f','rawvideo','-'])
    assert sum(x>180 for x in rgb[::3])>200
    page.click('#undo')
    assert page.evaluate('current.end>120 && current.words.length')==len(words)
    page.evaluate("current.words=[{text:'Незаконченная',start:1,end:2}]")
    page.click('#findMoments')
    assert not cards.count() and 'Нет полных' in page.inner_text('#notice')
    assert not errors, errors
    browser.close()
