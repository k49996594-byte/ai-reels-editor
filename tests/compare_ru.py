"""Repeatable local Chromium benchmark. Only public fixtures, no client inputs."""
import os, re, subprocess, tempfile, threading, time
from urllib.request import urlretrieve
import psutil
from playwright.sync_api import sync_playwright

URL = os.getenv('KADR_URL', 'http://localhost:8000/docs/')
# Written by ear before comparing hypotheses. Keep fillers, normalize case,
# punctuation, ё and the number 11. No model-generated reference text.
fixtures = [
    ('CyberMaryVer/asr_meetings/2e425b9a0c7b96ac74bfac4389cc2ba1edb9b5fe/test.wav', 0, 21.78,
     'Дорогие друзья наверное вы поняли по такому красочному яркому немножко пугающему видеоряду что у нас продолжается тема искусственного интеллекта третий день марафона просветительского марафона Новое знание мы с вами находимся в городе Иннополис республика Татарстан и обсуждаем здесь самую актуальную наверное тему это цифровой мир потому что это не наше будущее это наш сегодняшний день'),
    ('toshiya-kutsukake/SpeechRecognition-recognize_google-Russian/eb494511ffc9a3b22d09d02bdafcd3903fa85f85/cutwithsound.mp4', 1.5, 12.42,
     'небоевых потерь так называемых из-за несчастных случаев и прочего вот ну всё вместе одиннадцать с половиной миллионов военные потери')
]

def tokens(text):
    return ['одиннадцать' if w=='11' else w for w in re.findall(r'[а-яa-z0-9]+',text.lower().replace('ё','е'))]

def errors(ref,hyp):
    # Edit distance and its decomposition into substitutions, deletions, insertions.
    row=[(j,0,0,j) for j in range(len(hyp)+1)]
    for i,a in enumerate(ref,1):
        new=[(i,0,i,0)]
        for j,b in enumerate(hyp,1):
            candidates=[]
            for cost,counts in [(row[j-1],(int(a!=b),0,0)),(row[j],(0,1,0)),(new[-1],(0,0,1))]:
                candidates.append((cost[0]+sum(counts),*(x+y for x,y in zip(cost[1:],counts))))
            new.append(min(candidates))
        row=new
    return row[-1]

def benchmark(p,model,files,cleanup):
    b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-gpu'])
    page=b.new_page()
    page.goto(URL)
    root=psutil.Process(next(x['id'] for x in b.new_browser_cdp_session().send('SystemInfo.getProcessInfo')['processInfo'] if x['type']=='browser'))
    samples=[]
    done=threading.Event()
    def sample():
        while not done.is_set():
            total=0
            for proc in [root]+root.children(recursive=True):
                try: total+=proc.memory_full_info().pss
                except psutil.NoSuchProcess: pass
            samples.append(total)
            done.wait(.3)
    monitor=threading.Thread(target=sample)
    monitor.start()
    counts=[0]*4
    elapsed=0
    try:
        for path,ref in files:
            page.set_input_files('#files',path)
            page.select_option('#speechModel',model)
            page.set_checked('#cleanup',cleanup)
            start=time.monotonic()
            page.click('#transcribe')
            page.wait_for_selector('#busy',state='hidden',timeout=900000)
            elapsed+=time.monotonic()-start
            hyp=page.evaluate("current.words.map(w=>w.text).join(' ')")
            err=errors(tokens(ref),tokens(hyp))
            print(model,cleanup,path,len(tokens(ref)),err,flush=True)
            counts=[x+y for x,y in zip(counts,err)]
            assert page.evaluate('current.words.every((w,i,a)=>w.start>=(a[i-1]?.end||current.start)&&w.end>w.start&&w.end<=current.end)')
    finally:
        done.set()
        monitor.join()
        b.close()
    print('TOTAL',model,cleanup,counts,'WER',round(100*counts[0]/sum(len(tokens(r)) for _,r in files),1),
          'seconds',round(elapsed,1),'peak PSS MiB',round(max(samples)/1048576),flush=True)

with tempfile.TemporaryDirectory() as folder, sync_playwright() as pw:
    os.chdir(folder)
    files=[]
    for i,(url,offset,length,ref) in enumerate(fixtures):
        urlretrieve('https://raw.githubusercontent.com/'+url,'source')
        path=str(i)+'.mp4'
        subprocess.run(['ffmpeg','-v','error','-ss',str(offset),'-i','source','-f','lavfi','-i','color=navy:s=180x320:r=25','-map','1:v','-map','0:a','-c:v','libx264','-c:a','aac','-t',str(length),path],check=True)
        files.append((path,ref))
    for model in os.getenv('MODELS','tiny base small').split():
        benchmark(pw,model,files,False)
    if os.getenv('COMPARE_NOISE'):
        # Deterministic, synthetic accompaniment and broadband noise, same speech.
        runmix = '0.018*(sin(2*PI*220*t)+sin(2*PI*330*t)+sin(2*PI*440*t))*(0.6+0.4*sin(2*PI*2*t))'
        subprocess.run(['ffmpeg','-v','error','-i',files[0][0],'-f','lavfi','-i','aevalsrc='+runmix+':d=22',
                        '-f','lavfi','-i','anoisesrc=amplitude=0.012:seed=72:d=22',
                        '-filter_complex','[0:a][1:a][2:a]amix=inputs=3:duration=first:normalize=0[a]',
                        '-map','0:v','-map','[a]','-c:v','copy','-c:a','aac','mixed.mp4'],check=True)
        for cleanup in [False,True]:
            benchmark(pw,'base',[('mixed.mp4',files[0][1])],cleanup)
