"""On-demand, bounded and cancellable CPU caption analysis."""
import os, json, re, subprocess, threading, tempfile, time, math, ctypes, secrets, difflib
from pathlib import Path
import timeline as e

TOOLS=e.ROOT/'Tools'/'Speech'
gate=threading.Lock()
jobs={}

def norm(s):
    return re.sub('[^a-z0-9]','',s.casefold())

def align(words,lyrics,group):
    if not lyrics.strip():
        slices=[]
        for i,w in enumerate(words):
            if not slices or len(slices[-1])>=group or w['s']-words[i-1]['e']>.48 or re.search('[.!?]$',words[i-1]['text']):
                slices.append([])
            slices[-1].append(i)
        return [make_row([words[i]['text'] for i in ids],[words[i] for i in ids],False) for ids in slices]
    lines=[line.split() for line in lyrics.splitlines() if line.strip()]
    phrases=[line[i:i+group] for line in lines for i in range(0,len(line),group)]
    tokens=[norm(x) for line in phrases for x in line]
    if len(tokens)>600:raise ValueError('Select lyrics for this section only (up to 600 words).')
    # Monotonic word matches. Unmatched lines never get made-up timestamps.
    n,m=len(tokens),len(words)
    prev=[0]*(m+1)
    trace=[bytearray(m+1) for _ in range(n+1)]
    source=[norm(w['text']) for w in words]
    for i,a in enumerate(tokens,1):
        cur=[0]
        for j,b in enumerate(source,1):
            score=prev[j-1]+(3 if a and a==b else -1)
            if len(a)>4 and a!=b and len(b)>4 and abs(len(a)-len(b))<=1 and a[:2]==b[:2]:
                if difflib.SequenceMatcher(None,a,b).ratio()>=.83:score=prev[j-1]+1
            best=max(prev[j],cur[-1],score)
            trace[i][j]=1 if best==prev[j] else 2 if best==cur[-1] else 3
            cur.append(best)
        prev=cur
    matches=[None]*n
    while n and m:
        how=trace[n][m]
        if how==3:matches[n-1]=words[m-1]
        if how!=2:n-=1
        if how!=1:m-=1
    rows=[];k=0
    for line in phrases:
        rows.append(make_row(line,matches[k:k+len(line)],True));k+=len(line)
    return rows

def make_row(tokens,matched,supplied):
    actual=[w for w in matched if w]
    start=actual[0]['s'] if actual else None
    end=actual[-1]['e'] if actual else None
    firm=bool(actual) and len(actual)==len(tokens) and end>start and all(w['p']>=.35 for w in actual)
    if supplied and actual and end-start>max(3,len(tokens)*1.4):firm=False
    return dict(text=' '.join(tokens),s=start,e=end,matched=len(actual),review=not firm,
                words=[dict(text=t,s=w['s'] if w else None,e=w['e'] if w else None) for t,w in zip(tokens,matched)])

def launch(args,tmp,cancel,metrics):
    env=os.environ.copy()
    for key in ['HOME','USERPROFILE','TEMP','TMP','LOCALAPPDATA','APPDATA','XDG_CACHE_HOME','HF_HOME','PIP_CACHE_DIR','PYTHONPYCACHEPREFIX']:env[key]=str(tmp)
    env.update(OMP_NUM_THREADS='2',OPENBLAS_NUM_THREADS='1',CUDA_VISIBLE_DEVICES='-1',PYTHONDONTWRITEBYTECODE='1')
    log=tmp/'run.log'
    with log.open('wb') as out:
        with subprocess.Popen(args,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=out,env=env,cwd=tmp,creationflags=0x08004000) as p:
            try:
                handle=ctypes.c_void_p(int(p._handle))
                metrics['priority']=ctypes.windll.kernel32.GetPriorityClass(handle)
                mask=ctypes.c_size_t();system=ctypes.c_size_t()
                if ctypes.windll.kernel32.GetProcessAffinityMask(handle,ctypes.byref(mask),ctypes.byref(system)):
                    low=mask.value&-mask.value
                    rest=mask.value-low
                    use=low|(rest&-rest)
                    if ctypes.windll.kernel32.SetProcessAffinityMask(handle,ctypes.c_size_t(use)):metrics['cpus']=use.bit_count()
                while p.poll() is None:
                    if cancel.wait(.08):raise ValueError('Cancelled. Timeline unchanged.')
                    counters=(ctypes.c_size_t*12)()
                    if ctypes.windll.psapi.GetProcessMemoryInfo(handle,counters,ctypes.sizeof(counters)):
                        metrics['peakMB']=max(metrics.get('peakMB',0),round(counters[1]/1048576,1))
            finally:
                if p.poll() is None:p.kill();p.wait()
    if p.returncode:raise ValueError('Could not decode audio or run the local model. Check the selection and available space.')
    if 'n_threads' in (s:=log.read_text(errors='replace')):
        metrics['gpuOff']=bool(re.search(r'use gpu\s*=\s*0',s))
        metrics['threads']=int(re.search(r'n_threads\s*=\s*(\d+)',s)[1])

def handle(data):
    job=data['job']
    if data.get('cancel'):
        if job in jobs:jobs[job].set()
        return True
    if not gate.acquire(False):raise ValueError('One local transcription is already running.')
    jobs[job]=cancel=threading.Event()
    try:
        t0=time.monotonic()
        start=float(data['offset']);length=float(data['duration'])
        if not 0<=start<=86400 or not .5<=length<=60.001:raise ValueError('Choose 0.5 to 60 seconds of the selected clip.')
        source=e.asset(data['key'])
        if not source.exists():raise ValueError('Relink this file first.')
        metrics={}
        with tempfile.TemporaryDirectory(dir=e.ROOT/'Temp') as folder:
            tmp=Path(folder);wav=tmp/'audio.wav'
            launch(['ffmpeg','-v','error','-nostdin','-threads','1','-filter_threads','1','-ss',str(start),'-t',str(length),'-protocol_whitelist','file','-i',source,'-map','0:a:0','-ar','16000','-ac','1',wav],tmp,cancel,metrics)
            if cancel.is_set():raise ValueError('Cancelled.')
            launch([TOOLS/'whisper-cli.exe','-m',TOOLS/'ggml-base.en-q5_1.bin','-f',wav,'-l','en','-t','2','-p','1','-ng','-ml','1','-sow','-nf','-bo','1','-bs','1','-ojf','-of',tmp/'draft'],tmp,cancel,metrics)
            results=json.loads((tmp/'draft.json').read_text('utf-8'))['transcription']
            words=[]
            for item in results:
                text=item['text'].strip()
                if not norm(text) or text.startswith(('(','[','♪')):continue
                s=max(0,item['offsets']['from']/1000)
                end=min(length,item['offsets']['to']/1000)
                if end<=s:continue
                probs=[t['p'] for t in item['tokens'] if norm(t['text']) and not t['text'].startswith('[')]
                words.append(dict(text=text,s=s,e=end,p=sum(probs)/max(1,len(probs))))
            if cancel.is_set():raise ValueError('Cancelled.')
            if not words:raise ValueError('No timed English words found. Try a clearer section or use manual beats.')
            rows=align(words,data.get('lyrics',''),max(1,min(8,int(data.get('group',4)))))
            metrics['seconds']=round(time.monotonic()-t0,2)
            return dict(rows=rows,count=len(words),metrics=metrics)
    finally:
        jobs.pop(job,None);gate.release()
