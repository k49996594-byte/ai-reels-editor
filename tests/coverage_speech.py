"""Проверка покрытия речи в браузере. Тестовые записи хранятся во временной папке."""
import os
from subprocess import run
from tempfile import TemporaryDirectory
from urllib.request import urlretrieve
from playwright.sync_api import sync_playwright

URL = os.getenv('KADR_URL','http://localhost:8000/docs/')


def ffmpeg(*args):
    run(['ffmpeg','-loglevel','error',*args],check=True)


def check(page, model, length):
    page.select_option('#speechModel',model)
    page.evaluate("""()=>{
        window.steps=[]
        const progress=document.querySelector('#speechProgress')
        new MutationObserver(()=>{
          if(progress.hasAttribute('value')) steps.push(progress.value)
        }).observe(progress,{attributes:true,attributeFilter:['value']})
    }""")
    page.click('#transcribe')
    page.wait_for_selector('#busy',state='hidden',timeout=1200000)
    print(page.inner_text('#speechReport'))
    assert page.evaluate('steps.some(x=>x>0 && x<1)')
    assert page.evaluate('steps.at(-1)===1')
    assert page.evaluate("""len=>{
        const words=current.words
        return words?.length>10 && words[0].start<3 && words.at(-1).end>len-3 &&
          words.every((w,i)=>w.end>w.start && w.end<=current.end &&
          w.start>=(words[i-1]?.end||0)) &&
          Array.from({length:Math.floor(len/10)},(_,i)=>words.some(w=>w.start>=10*i&&w.start<10*i+10)).every(Boolean)
    }""",length)


with TemporaryDirectory() as folder, sync_playwright() as p:
    os.chdir(folder)
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-gpu'])
    page=browser.new_page()
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('request',lambda r:errors.append('Внешний запрос') if r.url.startswith('http') and not r.url.startswith(URL) else None)
    if os.getenv('LONG_SPEECH'):
        # The faster-whisper benchmark is in French. Use English recordings
        # for the language offered by the editor, keeping the same assertions.
        urlretrieve('https://raw.githubusercontent.com/SYSTRAN/faster-whisper/6cb639e70786aea42b9233006ae60eaf07190bdb/tests/data/physicsworks.wav','lecture.wav')
        urlretrieve('https://raw.githubusercontent.com/snakers4/silero-vad/446da2ad95fc90d67a3b12e12ea3f5410b9b3ec4/examples/c++/aepyx.wav','news.wav')
        ffmpeg('-i','lecture.wav','-i','news.wav','-filter_complex','[0:a]atrim=duration=170[one];[one][1:a]concat=n=2:v=0:a=1','talk.wav')
        ffmpeg('-i','talk.wav','-f','lavfi','-i','testsrc2=s=180x320:r=15',
               '-t','300','-c:v','libx264','-preset','ultrafast','-c:a','aac','talk.mp4')
        page.goto(URL)
        page.set_input_files('#files','talk.mp4')
        page.select_option('#language','en')
        check(page,'tiny',300)
    else:
        urlretrieve('https://raw.githubusercontent.com/rhasspy/piper-samples/b178e4f14f31fe1a40ab1884b0253cd707e30e8f/samples/ru/ru_RU/irina/medium/speaker_0.mp3','speech.mp3')
        ffmpeg('-stream_loop','-1','-i','speech.mp3','-f','lavfi','-i','testsrc2=s=180x320:r=100',
               '-filter_complex',"[0:a]aresample=48000,aeval='val(0)|if(lt(t,1.3),val(0),-val(0))':c=stereo,aformat=channel_layouts=stereo[a]",
               '-map','1:v','-map','[a]','-t','37.91','-c:v','libx264','-c:a','aac','stereo.mp4')
        page.goto(URL)
        page.set_input_files('#files','stereo.mp4')
        page.wait_for_selector('#transcribe:enabled')
        assert page.evaluate("""async()=>{
          const a=await samples(current)
          return current.end===37.91&&Math.abs(a.length-606560)<320&&
            [1,10,20,30,36].every(i=>a.subarray(i*16000,(i+1)*16000).some(x=>Math.abs(x)>.02))
        }""")
        for model in ('tiny','base'):
            check(page,model,37.91)
        # Synthetic word timings isolate pause handling from model punctuation.
        page.evaluate("""()=>{
          current.words=Array.from({length:3},(_,i)=>'каждый день делайте один небольшой шаг'.split(' ').map(
            (text,j)=>({text,start:10*i+j,end:10*i+j+.8}))).flat()
        }""")
        page.fill('#goal','6')
        page.click('#findMoments')
        page.wait_for_selector('#busy',state='hidden',timeout=180000)
        assert 'по паузам' in page.inner_text('#picks')
        page.evaluate('current.words=current.words.slice(0,3)')
        page.click('#findMoments')
        assert 'слишком мало слов' in page.inner_text('#notice')
        assert not page.locator('#picks article').count()
    assert not errors,errors
    browser.close()
