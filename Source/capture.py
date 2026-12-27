"""User-started local capture and preview-only proxy generation."""
import ctypes, datetime, os, re, secrets, shutil, subprocess, tempfile, threading, time
from ctypes import wintypes as win
from pathlib import Path
import timeline as engine

_lock = threading.Lock()
_proxy_gate = threading.BoundedSemaphore(1)
_recording = None
_devices = {'audio': [], 'video': []}
_NO_WINDOW = 0x08004000


def _enumerate():
    # Never run on startup. Only called by the device picker.
    p = subprocess.run(['ffmpeg','-hide_banner','-list_devices','true','-f','dshow','-i','dummy'],
                       creationflags=_NO_WINDOW,capture_output=True,timeout=15)
    rows = {'audio': [], 'video': []}
    for line in p.stderr.decode('utf8','replace').splitlines():
        match = re.search(r'\] "(.*)" \((video|audio)\)', line)
        if match:
            name, kind = match.groups()
            if name not in rows[kind]:
                rows[kind].append(name)
    _devices.update(rows)
    return rows


def _device(kind, index):
    i = int(index)
    if i<0 or i>=len(_devices[kind]):
        raise ValueError('Refresh devices and select an input.')
    return _devices[kind][i]


def _inputs(d):
    mode = d['mode']
    args = []
    if mode == 'screen':
        args += ['-thread_queue_size','16','-f','gdigrab','-framerate','30','-draw_mouse','1','-i','desktop']
    elif mode == 'camera':
        args += ['-f','dshow','-rtbufsize','128M','-i','video='+_device('video',d['camera'])]
    elif mode != 'voice':
        raise ValueError('Choose a capture source.')
    if mode == 'voice' or d.get('mic','')!='':
        args += ['-f','dshow','-rtbufsize','16M','-i','audio='+_device('audio',d['mic'])]
    return args


def _guard(proc):
    # Windows closes this job handle if the app terminates unexpectedly.
    # KILL_ON_JOB_CLOSE prevents FFmpeg surviving the app's media service.
    k = ctypes.WinDLL('kernel32',use_last_error=True)
    k.CreateJobObjectW.argtypes = [win.LPVOID, win.LPCWSTR]
    k.CreateJobObjectW.restype = win.HANDLE
    k.SetInformationJobObject.argtypes = [win.HANDLE,win.INT,win.LPVOID,win.DWORD]
    k.AssignProcessToJobObject.argtypes = [win.HANDLE,win.HANDLE]
    k.CloseHandle.argtypes = [win.HANDLE]
    job = k.CreateJobObjectW(None,None)
    if not job:
        raise ctypes.WinError(ctypes.get_last_error())
    # JOBOBJECT_EXTENDED_LIMIT_INFORMATION. Only LimitFlags is non-zero.
    info = ctypes.create_string_buffer(144 if ctypes.sizeof(win.HANDLE)==8 else 112)
    win.DWORD.from_buffer(info,16).value=0x2000
    if not k.SetInformationJobObject(job,9,info,len(info)) or not k.AssignProcessToJobObject(job,int(proc._handle)):
        error = ctypes.get_last_error()
        k.CloseHandle(job)
        raise ctypes.WinError(error)
    return lambda: k.CloseHandle(job)


def _begin(mode,inputs):
    global _recording
    if shutil.disk_usage(engine.store).free<256*1024**2:
        raise ValueError('Free disk space before recording.')
    temp = tempfile.TemporaryDirectory(dir=engine.store)
    tempdir=Path(temp.name)
    path=tempdir/('voice.wav' if mode=='voice' else 'take.mp4')
    err=tempdir/'error.log'
    args=['ffmpeg','-hide_banner','-loglevel','error','-nostats',*inputs,'-t','3600']
    if mode=='voice':
        args+=['-ar','48000','-c:a','pcm_s16le']
    else:
        args+=['-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2,format=yuv420p','-c:v','libx264','-threads','4',
               '-preset','ultrafast','-crf','18','-g','60','-c:a','aac','-b:a','192k',
               '-use_editlist','1']
    with err.open('wb') as out:
        p = subprocess.Popen(args+[path],stdin=subprocess.PIPE,stdout=subprocess.DEVNULL,
                             stderr=out,creationflags=_NO_WINDOW)
    try:
        close=_guard(p)
    except Exception:
        if p.poll() is None:
            p.kill()
        p.wait()
        temp.cleanup()
        raise ValueError('Secure recording session unavailable. Check the local device or permissions.')
    token=secrets.token_hex(16)
    _recording=dict(mode=mode,token=token,temp=temp,path=path,err=err,proc=p,close=close,seen=time.monotonic())
    threading.Thread(target=_watch,args=(token,),daemon=True).start()
    return dict(token=token)


def _watch(token):
    while True:
        time.sleep(2)
        with _lock:
            r=_recording
            if not r or r['token']!=token or r['proc'].poll() is not None:
                return
            if time.monotonic()-r['seen']>90 or shutil.disk_usage(engine.store).free<200*1024**2:
                _stop(r['proc'])
                return


def _stop(p):
    if p.poll() is None:
        try:
            p.communicate(input=b'q\n',timeout=10)
        except (OSError,subprocess.TimeoutExpired):
            p.kill()
            p.wait()


def _finish(r):
    global _recording
    p=r['proc']
    try:
        _stop(p)
        path=r['path']
        if p.returncode or not path.is_file() or path.stat().st_size<256:
            log=r['err'].read_text(encoding='utf8',errors='replace').strip()
            raise ValueError('Cannot record this source. Check device access. '+log[-220:])
        # A same-volume rename avoids making a second full-size copy.
        import hashlib
        size=path.stat().st_size
        with path.open('rb') as f:
            key=hashlib.file_digest(f,'sha256').hexdigest()
        with engine.lock:
            if not engine.asset(key).exists():
                path.rename(engine.asset(key))
        label=r['mode'].capitalize()+datetime.datetime.now().strftime(' %Y-%m-%d %H.%M.%S')+path.suffix
        return dict(key=key,name=label,size=size,kind='a' if r['mode']=='voice' else 'v')
    finally:
        r['close']()
        _recording=None
        r['temp'].cleanup()


def _proxy(d):
    h=int(d['height'])
    if h not in (360,540,720):
        raise ValueError('Choose a proxy size.')
    src=engine.asset(d['key'])
    if not src.is_file():
        raise ValueError('Relink the original video first.')
    with tempfile.TemporaryDirectory(dir=engine.store) as tmp:
        path=Path(tmp)/'proxy.mp4'
        engine.run('ffmpeg','-v','error','-nostdin','-protocol_whitelist','file','-threads','3',
                   '-i',src,'-map','0:v:0','-map','0:a:0?','-vf',
                   f'scale=-2:trunc(min(ih\\,{h})/2)*2:flags=fast_bilinear,format=yuv420p',
                   '-c:v','libx264','-threads','4','-crf','21','-preset','veryfast','-g','12',
                   '-fps_mode','passthrough','-c:a','aac','-b:a','192k','-movflags','+faststart',path)
        size=path.stat().st_size
        with path.open('rb') as fp:
            key=engine.ingest(fp,size)
        return dict(key=key,size=size)


def handle(d):
    global _recording
    op=d['op']
    if op=='proxy':
        if not _proxy_gate.acquire(False):
            raise ValueError('A proxy is already rendering.')
        try:
            return _proxy(d)
        finally:
            _proxy_gate.release()
    with _lock:
        if op=='devices':
            return _enumerate()
        if op=='start':
            if _recording is not None:
                raise ValueError('Stop the current recording first.')
            return _begin(d['mode'],_inputs(d))
        r=_recording
        if not r or r['token']!=d.get('token'):
            raise ValueError('Recording session no longer available.')
        if op=='status':
            r['seen']=time.monotonic()
            return dict(done=r['proc'].poll() is not None)
        if op=='stop':
            return _finish(r)
        raise ValueError('Unknown recording action.')
