"""Local, immutable audio and retime operations for Edition GPT."""
import json, math, subprocess, tempfile, threading
from fractions import Fraction
from pathlib import Path
import timeline as engine

_gate = threading.BoundedSemaphore(1)


def _num(value, lo, hi):
    v = float(value)
    if not math.isfinite(v):
        raise ValueError("Enter a finite value.")
    return min(hi, max(lo, v))


def filters(c):
    a = c.get('audio') or {}
    length = float(c['length'])
    fi = _num(a.get('fadeIn', 0), 0, length)
    fo = _num(a.get('fadeOut', 0), 0, length)
    chain = []
    if fi:
        chain.append(f'afade=t=in:st=0:d={fi:.8f}')
    if fo:
        chain.append(f'afade=t=out:st={length-fo:.8f}:d={fo:.8f}')
    points=a.get('points') or []
    if points:
        times=[(_num(x['time'],0,length),_num(x['level'],0,1)) for x in points[:82]]
        expr=str(times[0][1])
        for (at,vol),(bt,target) in zip(times,times[1:]):
            if bt-at>1e-7:expr+=f'+({target-vol:.9f})*clip((t-{at:.9f})/{bt-at:.9f},0,1)'
        chain+=['asetnsamples=n=240:p=0',f"volume='{expr}':eval=frame"]
    return ','.join(chain)


def _run(tmp, *cmd):
    p = subprocess.run(cmd, cwd=tmp, capture_output=True, creationflags=0x08004000)
    if p.returncode:
        raise ValueError(p.stderr.decode(errors='replace')[-400:] or 'Media processing failed.')
    return p.stdout


def _beats(tmp, args, length, sensitivity):
    # Spectral flux, normalized by local median energy. Bound FFT working set.
    if length > 1200:
        raise ValueError("Split into sections of 20 minutes or less for beat detection.")
    import numpy as np
    from scipy.signal import find_peaks, correlate
    from scipy.ndimage import median_filter
    buf = _run(tmp, *args, '-vn', '-ac', '1', '-ar', '12000', '-f', 'f32le', '-')
    x = np.frombuffer(buf, dtype='<f4')
    if x.size < 12000:
        raise ValueError("Select at least one second of audio.")
    frames = np.lib.stride_tricks.sliding_window_view(x, 480)[::120]
    window = np.hanning(480)
    prev = np.zeros((1, 241))
    flux = []
    last_power = 0
    for i in range(0, len(frames), 1024):
        spec = np.log1p(np.abs(np.fft.rfft(frames[i:i+1024] * window)) * 10)
        rise = np.maximum(0, np.diff(spec, axis=0, prepend=prev)).mean(axis=1)
        power = np.sqrt(np.mean(frames[i:i+1024]**2, axis=1))
        attack = np.maximum(0, np.diff(power, prepend=last_power))
        flux.extend(rise * np.sqrt(power+.0001) + 2 * attack)
        last_power = power[-1]
        prev = spec[-1:]
    y = np.array(flux)
    y = np.maximum(0, y - median_filter(y, 21))
    floor = max(.0002, np.percentile(y, 99)*.12, np.std(y)*(2.7-2.2*sensitivity))
    peaks = find_peaks(np.r_[0,y,0], height=floor, distance=18, prominence=floor/2)[0]-1
    if len(peaks) < 2:
        raise ValueError("No clear pulses detected. Try a louder or longer section.")
    ac = correlate(y, y, mode='full', method='fft')[len(y)-1:]
    lag = int(np.argmax(ac[30:101]))+30
    bpm = round(6000/lag, 1) if len(peaks)>3 and ac[lag]>.12*ac[0] else None
    return dict(times=[round(float(t)*.01+.02, 3) for t in peaks], bpm=bpm)


def _effects(d, channels):
    f = ['aresample=48000', 'aformat=sample_fmts=fltp:channel_layouts=stereo']
    mode = d.get('stereo')
    if mode in ('center','sides'):
        if channels < 2:
            raise ValueError('A stereo source is needed for center or side extraction.')
        sign = '+' if mode == 'center' else '-'
        channel = f'0.5*c0{sign}0.5*c1'
        f.append(f'pan=stereo|c0={channel}|c1={channel}')
    if d.get('denoise'):
        f.append('afftdn=nr=14:nf=-36:tn=1')
    if d.get('voice'):
        f.extend(['highpass=f=85','equalizer=f=2900:t=q:w=1:g=3',
                  'acompressor=threshold=0.125:ratio=3:attack=10:release=140:makeup=1.6'])
    pitch = _num(d.get('pitch',0), -12, 12)
    if pitch:
        f.append(f'rubberband=pitch={2**(pitch/12):.9f}')
    pan = _num(d.get('pan',0), -1, 1)
    if pan:
        f.append(f'pan=stereo|c0={min(1,1-pan):.6f}*c0|c1={min(1,1+pan):.6f}*c1')
    if d.get('normalize'):
        f.extend(['loudnorm=I=-16:LRA=11:TP=-1.5','aresample=48000'])
    return f


def _retime(rate, final, length, audio):
    # Playback rate varies linearly in source time. Integrate reciprocal
    # speed for video timestamps. Match pitch-preserving audio by sections.
    if abs(final-rate)<.00001:
        return length/rate, f'setpts=(PTS-STARTPTS)/{rate}', f'rubberband=tempo={rate}'
    k = (final-rate)/length
    def mapped(t):
        return math.log1p(k*t/rate)/k
    pts = f'setpts=log(1+(PTS-STARTPTS)*TB*({k/rate:.12f}))/({k:.12f})/TB'
    sound = ''
    if audio:
        n = min(48, max(1, int(length/.22)))
        parts = ['asplit='+str(n)+''.join(f'[in{i}]' for i in range(n))]
        for i in range(n):
            left, right = length*i/n, length*(i+1)/n
            span = mapped(right)-mapped(left)
            speed = (right-left)/span
            parts.append(f'[in{i}]atrim=start={left:.8f}:end={right:.8f},asetpts=PTS-STARTPTS,'
                         f'rubberband=tempo={speed:.8f},apad,atrim=duration={span:.8f}[out{i}]')
        parts.append(''.join(f'[out{i}]' for i in range(n))+f'concat=n={n}:v=0:a=1')
        sound = ';'.join(parts)
    return mapped(length), pts, sound


def _chunk_reverse(cmd, tmp, src, v, fps, start, length, audio, budget=410_000_000):
    """Reverse frame-aligned portions and remux without a second video encode."""
    frames = max(1, round(length*float(fps)))
    limit = max(1, int(budget / (v['width']*v['height']*2)))
    count = math.ceil(frames/limit)
    # Keep boundaries on the same clock for seeks and edit lists.
    manifest = []
    for i in reversed(range(count)):
        first = round(frames*i/count)
        last = round(frames*(i+1)/count)
        left = start + first/float(fps)
        span = (last-first)/float(fps)
        part = f'part{i}.mp4'
        _run(tmp,*cmd,'-ss',f'{left:.8f}','-protocol_whitelist','file','-i',src,
             '-map',f'0:{v["index"]}','-an','-vf',
             f'fps={fps},trim=end_frame={last-first},pad=ceil(iw/2)*2:ceil(ih/2)*2,format=yuv420p,reverse',
             '-c:v','libx264','-threads:v','4','-crf','14','-preset','veryfast','-bf','0',part)
        manifest.extend(['file '+part, f'duration {span:.9f}'])
    (tmp/'reverse.txt').write_text('\n'.join(manifest)+'\n',encoding='ascii')
    args=cmd+['-f','concat','-safe','1','-i','reverse.txt']
    if audio:
        args += ['-ss',f'{start:.8f}','-t',f'{length:.8f}','-protocol_whitelist','file','-i',src,
                 '-map','1:a:0','-af',f'aresample=48000,aformat=channel_layouts=stereo,apad,atrim=duration={length:.8f},areverse',
                 '-c:a','aac','-b:a','320k']
    path = tmp/'version.mp4'
    _run(tmp,*args,'-map','0:v:0','-c:v','copy','-movflags','+faststart','-t',f'{length:.8f}',path)
    return path


def handle(data):
    if not _gate.acquire(False):
        raise ValueError("Wait for the current clip to finish.")
    try:
        with tempfile.TemporaryDirectory(dir=engine.store) as work:
            return _make(data, Path(work))
    finally:
        _gate.release()


def _save(path, label, video):
    size = path.stat().st_size
    with path.open('rb') as fp:
        key = engine.ingest(fp, size)
    return dict(key=key, size=size, kind='v' if video else 'a', name=label[:120]+path.suffix)


def _make(d, tmp):
    op = d['op']
    cmd = ['ffmpeg','-nostdin','-hide_banner','-v','error','-filter_threads','2','-threads','3']
    if op == 'tts':
        text = d.get('text','').strip()
        if not 1 <= len(text) <= 2000:
            raise ValueError('Enter between 1 and 2,000 characters.')
        voice = d.get('voice','slt')
        if voice not in ('slt','awb','rms','kal16'):
            raise ValueError('Unknown voice.')
        (tmp/'lines.txt').write_text(text, encoding='utf8')
        path = tmp/'voice.wav'
        _run(tmp,*cmd,'-f','lavfi','-i',f'flite=textfile=lines.txt:voice={voice}',
             '-ar','48000','-c:a','pcm_s16le',path)
        return _save(path,'Speech · '+voice.upper(),False)

    labels = dict(beats='Beats',extract='Audio',process='Mix',speed='Speed',reverse='Reverse',
                  freeze='Still',stabilize='Stable',blur='Motion blur')
    if op not in labels:
        raise ValueError('Choose a clip operation.')
    c = d['clip']
    src = engine.asset(c['key'])
    if not src.is_file():
        raise ValueError('Source unavailable. Relink this clip first.')
    info = json.loads(_run(tmp,'ffprobe','-v','error','-protocol_whitelist','file',
                           '-show_streams','-of','json',src))
    streams = info['streams']
    v = next((s for s in streams if s['codec_type']=='video' and not s.get('disposition',{}).get('attached_pic')),None)
    a = next((s for s in streams if s['codec_type']=='audio'),None)
    video = c['kind']=='v' and op!='extract'
    audio = bool(a) and op!='freeze'
    if video and not v or not video and op in ('freeze','stabilize','blur'):
        raise ValueError('Select a video clip.')
    if not audio and (not video or op in ('process','beats')):
        raise ValueError('This clip has no audio track.')
    start = _num(c['in'], 0, 864000)
    length = _num(c['length'], .001, 864000)
    if video:
        try:
            fps = Fraction(v.get('avg_frame_rate','0/0'))
        except (ZeroDivisionError,ValueError):
            fps = Fraction(30)
        if not 1 <= fps <= 240:
            fps = Fraction(30)
    if op == 'freeze':
        start += _num(d['offset'],0,max(0,length-1/float(fps)))
        length = _num(d.get('duration',2), .1, 120)
    args = cmd+['-ss',f'{start:.8f}','-t',f'{length:.8f}','-protocol_whitelist','file','-i',src]
    if op == 'beats':
        return _beats(tmp,args,length,_num(d.get('sensitivity',.5),0,1))

    duration = length
    vf, af = ['setpts=PTS-STARTPTS'], ['asetpts=PTS-STARTPTS']
    if op == 'process':
        af.extend(_effects(d,a.get('channels',1)))
    elif op == 'reverse':
        if length>900:
            raise ValueError('Split into sections under 15 minutes before reversing.')
        if video and v['width']*v['height']*float(fps)*length*2>410000000:
            path = _chunk_reverse(cmd,tmp,src,v,fps,start,length,audio)
            return _save(path,'Reverse · '+Path(d.get('name') or 'Clip').stem,True)
        vf.append('reverse')
        af.append('areverse')
    elif op == 'speed':
        rate = _num(d.get('rate',1),.25,4)
        final = _num(d.get('endRate',rate),.25,4)
        duration, pts, sound = _retime(rate,final,length,audio)
        vf += ['settb=AVTB',pts]
        af.append(sound)
        if video:
            vf.append('tpad=stop_mode=clone:stop_duration=0.6')
            if d.get('flow'):
                if min(v['width'],v['height'])<32:
                    raise ValueError('Optical flow requires at least 32 × 32 video.')
                vf.append(f'minterpolate=fps={fps}:mi_mode=mci:mc_mode=aobmc:vsbmc=1')
            else:
                vf.append(f'fps={fps}')
    elif op == 'freeze':
        vf.extend(['trim=end_frame=1',f'tpad=stop_mode=clone:stop_duration={length}'])
    elif op == 'stabilize':
        _run(tmp,*args,'-an','-vf','vidstabdetect=result=move.trf:shakiness=6:accuracy=10',
             '-f','null','-')
        vf.append('vidstabtransform=input=move.trf:smoothing=15:optzoom=1:interpol=bicubic')
    elif op == 'blur':
        frames = int(_num(d.get('frames',4), 2, 12))
        vf.append(f'tmix=frames={frames}')

    if video:
        vf.extend(['pad=ceil(iw/2)*2:ceil(ih/2)*2','format=yuv420p'])
        args += ['-map',f'0:{v["index"]}','-vf',','.join(vf),'-c:v','libx264','-threads:v','4',
                 '-crf','14','-preset','veryfast','-movflags','+faststart','-fps_mode','passthrough']
    if audio:
        af += ['apad',f'atrim=duration={duration:.8f}']
        args += ['-map','0:a:0','-af',','.join(af),'-ar','48000','-ac','2']
        args += ['-c:a','aac','-b:a','320k'] if video else ['-c:a','pcm_s24le']
    path = tmp/('version.mp4' if video else 'version.wav')
    _run(tmp,*args,'-t',f'{duration:.8f}',path)
    return _save(path,labels[op]+' · '+Path(d.get('name') or 'Clip').stem,video)
