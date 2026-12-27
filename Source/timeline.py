import json, math, os, secrets, subprocess, tempfile, hashlib, re, threading
from fractions import Fraction
from pathlib import Path

ROOT=Path(__file__).resolve().parent.parent
lock=threading.Lock()

def configure(test):
    global store, media, dest
    store=ROOT/("Work/QAProjects" if test else "Projects")
    media=store/"Media"
    dest=ROOT/("Work" if test else "Exports")
    for d in (store,media,dest): d.mkdir(exist_ok=True,parents=True)

def asset(key):
    if not re.fullmatch('[a-f0-9]{64}',key): raise ValueError("Invalid media reference")
    return media/key

def ingest(stream,size):
    if size<1: raise ValueError("Empty media")
    digest=hashlib.sha256()
    with tempfile.TemporaryDirectory(dir=media) as tmp:
        path=Path(tmp)/'import'
        with path.open('wb') as f:
            while size:
                block=stream.read(min(size,1048576))
                if not block: raise ValueError("Incomplete import")
                f.write(block);digest.update(block);size-=len(block)
        key=digest.hexdigest()
        with lock:
            if not asset(key).exists(): path.rename(asset(key))
    return key

def document(action,data):
    if action=='list':
        rows=[]
        for path in store.glob('*.json'):
            try:
                item=json.loads(path.read_text('utf8'))
                rows.append(dict(key=path.stem,name=item['name'],date=path.stat().st_mtime*1000))
            except (OSError,ValueError,KeyError): pass
        return sorted(rows,key=lambda x:-x['date'])
    key=data['key']
    if not re.fullmatch('(draft|save)-[a-f0-9-]{36}',key): raise ValueError("Invalid project")
    path=store/(key+'.json')
    if action=='open': return json.loads(path.read_text('utf8'))
    if action!='write': raise ValueError("Invalid action")
    with tempfile.TemporaryDirectory(dir=store) as tmp:
        p=Path(tmp)/'new'
        with p.open('w',encoding='utf8') as f:
            json.dump(data['doc'],f,allow_nan=False)
            f.flush();os.fsync(f.fileno())
        os.replace(p,path)
    return True

def run(*args):
    p=subprocess.run(args,capture_output=True,creationflags=0x08004000)
    if p.returncode: raise ValueError(p.stderr.decode(errors="replace")[-450:] or "Render failed")
    return p.stdout

def render(doc):
    tracks=doc.get('mutedTracks',{})
    effective=[dict(c,gain=0) if c.get('muted') or tracks.get(c['kind']+str(c['track'])) else c for c in doc['clips']]
    clips=sorted(effective,key=lambda c:(c['track'],c['start']))
    videos=[c for c in clips if c['kind']=='v']
    if not videos: raise ValueError('Add a video before exporting.')
    content_end=max(c['start']+c['length'] for c in videos)
    fixed=float(doc.get('fixed') or 0)
    if not math.isfinite(fixed) or not 0<=fixed<=86400:raise ValueError('Invalid duration')
    duration=fixed or content_end
    quality=doc.get('quality','source')
    crf={'source':'15','high':'13','balanced':'19','small':'25'}.get(quality)
    if crf is None:raise ValueError('Invalid quality')
    info={}
    for c in clips:
        path=asset(c['key'])
        if not path.exists(): raise ValueError("Missing media. Import the same file again to restore it.")
        if path not in info:
            info[path]=json.loads(run('ffprobe','-v','error','-protocol_whitelist','file','-show_streams','-of','json',path))['streams']
        if not (0<=c['start'] and 0<=c['in'] and 0<c['length'] and 0<=c['gain']<=1 and math.isfinite(c['start']+c['in']+c['length'])):
            raise ValueError('Invalid clip timing')
    first=videos[0]
    v=next(s for s in info[asset(first['key'])] if s['codec_type']=='video')
    w,h=v['width'],v['height']
    if any(s.get("rotation",0)%180 for s in v.get("side_data_list",[])): w,h=h,w
    native=(w,h)
    if doc.get('size'):
        w,h=map(int,doc['size'])
        if not all(16<=n<=8192 and n%2==0 for n in (w,h)):raise ValueError('Use even dimensions between 16 and 8192.')
    choice=doc['fps']
    if choice not in ('source','15','30','60','120','180','240'): raise ValueError('Invalid frame rate')
    rate=Fraction(v['avg_frame_rate'] if v.get('avg_frame_rate','0/0') not in ('0/0','0/1') else v['r_frame_rate'])
    fps=rate if choice=='source' else Fraction(choice)
    if fixed:
        # A constant-rate video can end only on a frame boundary.
        duration=max(1,math.floor(fixed*float(fps)+0.5))/float(fps)
    full=abs(content_end-duration)<.00001 and all(c['key']==first['key'] and c['layout']=='full' and abs(c['in']-c['start'])<.00001 and abs(c['start']-(videos[i-1]['start']+videos[i-1]['length'] if i else 0))<.00001 for i,c in enumerate(videos)) and abs(duration-float(v.get('duration',-1)))<.001
    fades=any(c.get("audio") for c in clips)
    if full and not fades and all(c['gain']==first['gain'] for c in videos):
        videos=[dict(first,length=duration)]
    videos=[c for c in videos if c['start']<duration]
    copy_v=quality=='source' and native==(w,h) and full and len(videos)==1 and v['codec_name'] in ('h264','hevc','av1','mpeg4') and (choice=='source' or fps==rate==Fraction(v['r_frame_rate']))
    ordered=videos+[c for c in clips if c['kind']=='a' and c['start']<duration]
    audio=next((s for s in info[asset(first['key'])] if s['codec_type']=='audio'),None)
    copy_a=not fades and quality=='source' and full and len(ordered)==1 and first['gain']==1 and (not audio or audio['codec_name']=='aac')
    inputs=[];filters=[];sound=[]
    if not copy_v:
        total_frames=max(1,math.floor(duration*float(fps)+.5))
        filters.append(f'color=black:s={w}x{h}:r={fps},format=yuv444p,trim=end_frame={total_frames}[bg0]')
    for i,c in enumerate(ordered):
        path=asset(c['key'])
        t=c['start'];length=min(c['length'],duration-t)
        inputs.extend(['-threads','2'])
        if not (i==0 and (copy_v or copy_a)):
            inputs.extend(['-ss',str(c['in']),'-t',str(length)])
        inputs.extend(['-protocol_whitelist','file','-i',path])
        if i<len(videos) and not copy_v:
            layout=c['layout']
            sw,sh,x,y=w,h,0,0
            if layout!='full':
                sw,sh=max(2,round(w*.34)),max(2,round(h*.34))
                x=round(w*.04) if 'l' in layout else w-sw-round(w*.04)
                y=round(h*.04) if 't' in layout else h-sh-round(h*.04)
            start_frame=round(t*float(fps))
            end_frame=max(start_frame+1,round((t+length)*float(fps)))
            filters.append(f'[{i}:v:0]setpts=PTS-STARTPTS,scale={sw}:{sh}:force_original_aspect_ratio=decrease:flags=lanczos,format=yuv444p,pad={sw}:{sh}:(ow-iw)/2:(oh-ih)/2,setsar=1,tpad=stop_mode=clone:stop_duration=1,fps={fps},trim=duration={length},setpts=PTS+{start_frame}[p{i}]')
            filters.append(f"[bg{i}][p{i}]overlay={x}:{y}:format=yuv444:enable='gte(n,{start_frame})*lt(n,{end_frame})'[bg{i+1}]")
        if not copy_a and c['gain'] and any(s['codec_type']=='audio' for s in info[path]):
            import sound as dsp
            fade=dsp.filters(c).strip(",") if c.get("audio") else ""
            if fade:fade+=","
            filters.append(f"[{i}:a:0]aresample=48000,aformat=channel_layouts=stereo,atrim=duration={length},asetpts=PTS-STARTPTS,{fade}volume={float(c['gain'])},adelay={round(t*48000)}S:all=1[a{i}]")
            sound.append(f'[a{i}]')
    if copy_v: vo=['-map','0:v:0','-c:v','copy']
    else:
        fmt='yuv444p' if w%2 or h%2 else 'yuv420p'
        vo=['-map',f'[bg{len(videos)}]','-pix_fmt',fmt,'-c:v','libx264','-threads','4','-preset','fast','-crf',crf,'-r',str(fps)]
    if copy_a: ao=['-map','0:a:0?','-c:a','copy']
    else:
        filters.append(f'anullsrc=r=48000:cl=stereo:d={duration}[silence]')
        filters.append('[silence]'+''.join(sound)+f'amix=inputs={1+len(sound)}:duration=first:normalize=0,alimiter=limit=0.98:level=false:latency=true[mix]')
        ao=['-map','[mix]','-c:a','aac','-b:a','320k']
    graph=['-filter_complex_threads','3','-filter_complex',';'.join(filters)] if filters else []
    with tempfile.TemporaryDirectory(dir=dest) as tmp:
        out=Path(tmp)/'render.mp4'
        run('ffmpeg','-nostdin','-v','error',*inputs,*graph,*vo,*ao,'-movflags','+faststart',out)
        return str(out.rename(dest/('Edition-'+secrets.token_hex(5)+'.mp4')))





# Derived, replaceable display data. No thumbnail work is needed for rendering.
preview_gate=threading.Semaphore(2)
def inspect_media(request):
    import base64,array
    path=asset(request['key'])
    mode=request['mode']
    if mode=='detail':
        start,step=float(request['start']),float(request['step'])
        if not 0<=start<10000000 or not .001<=step<=1:raise ValueError('Invalid interval')
        with preview_gate:
            vf=f'fps=1/{step}:round=up,scale=144:82:force_original_aspect_ratio=decrease:flags=fast_bilinear,pad=144:82:(ow-iw)/2:(oh-ih)/2,tile=8x4'
            img=run('ffmpeg','-nostdin','-v','error','-threads','2','-filter_threads','1','-ss',str(start),'-t',str(step*32),'-protocol_whitelist','file','-i',path,'-an','-vf',vf,'-frames:v','1','-c:v','mjpeg','-q:v','4','-threads','1','-f','image2pipe','-')
            return dict(image=base64.b64encode(img).decode())
    if mode not in ('rate','peaks','film'):raise ValueError('Unknown preview request')
    cache=store/'TimelineCache'
    cache.mkdir(exist_ok=True)
    out=cache/(path.name+'-'+mode+'-1.json')
    if out.exists():return json.loads(out.read_text())
    streams=json.loads(run('ffprobe','-v','error','-protocol_whitelist','file','-show_streams','-show_format','-of','json',path))
    video=next((s for s in streams['streams'] if s['codec_type']=='video' and not s.get('disposition',{}).get('attached_pic')),None)
    audio=any(s['codec_type']=='audio' for s in streams['streams'])
    length=float(streams['format'].get('duration') or request['length'])
    if mode=='rate':
        rate=0
        if video:
            for field in ['avg_frame_rate','r_frame_rate']:
                try:
                    rate=float(Fraction(video[field]))
                    if rate>0:break
                except (KeyError,ValueError,ZeroDivisionError):pass
        return dict(rate=rate,sound=audio)
    source=['ffmpeg','-nostdin','-v','error','-threads','2','-filter_threads','1','-protocol_whitelist','file','-i',path]
    with preview_gate:
        if mode=='film' and video:
            count=min(96,max(8,math.ceil(length*2/8)*8))
            interval=length/count
            vf=f'fps={count}/{max(1,round(length*1000))}*1000:round=up,scale=144:82:force_original_aspect_ratio=decrease:flags=fast_bilinear,pad=144:82:(ow-iw)/2:(oh-ih)/2,tile=8x{count//8}'
            img=run(*source,'-an','-vf',vf,'-frames:v','1','-c:v','mjpeg','-q:v','4','-threads','1','-f','image2pipe','-')
            value=dict(step=interval,count=count,image=base64.b64encode(img).decode())
        elif mode=='peaks' and audio:
            # Keep memory bounded for long recordings. Each bucket covers a time interval.
            stride=max(32,math.ceil(length*8000/1400000))
            peaks=bytearray()
            proc=subprocess.Popen([*source,'-map','0:a:0','-vn','-ac','1','-ar','8000','-f','s16le','-'],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,creationflags=0x08004000)
            try:
                while True:
                    block=proc.stdout.read(stride*2*1024)
                    if not block:break
                    pcm=array.array('h',block)
                    for i in range(0,len(pcm),stride):
                        bucket=pcm[i:i+stride]
                        peaks.append(min(255,max(max(bucket),-min(bucket))>>7))
                if proc.wait():raise ValueError('Waveform unavailable')
            finally:
                if proc.poll() is None:proc.kill()
            value=dict(hz=8000/stride,peaks=base64.b64encode(peaks).decode())
        else:return {}
    with tempfile.TemporaryDirectory(dir=cache) as tmp:
        p=Path(tmp)/'preview'
        p.write_text(json.dumps(value));os.replace(p,out)
    return value





# Preview JPEGs are separate from media and render data. Blocks are written
# atomically, so a cancelled build cannot leave an apparently usable partial.
scrub_gate=threading.Semaphore(1)
def preview_stream(key,block,coarse,send):
    import struct
    path=asset(key)
    if block<0 or block>100000:raise ValueError('Invalid preview block')
    cache=store/'ScrubCache'
    cache.mkdir(exist_ok=True)
    prefix=key+'-'+str(block)+'-v1'
    dest=cache/(prefix+('-keys' if coarse else '-24')+'.bin')
    # Evict old, derived previews only. Project media is stored separately.
    def trim_cache():
        try:
            size=0
            for entry in sorted(cache.glob('*.bin'),key=lambda f:f.stat().st_mtime,reverse=True):
                if not re.fullmatch('[a-f0-9]{64}-[0-9]+-v1-(keys|24)\\.bin',entry.name):continue
                size+=entry.stat().st_size
                if size>1024**3 and entry!=dest:entry.unlink(missing_ok=True)
        except OSError:pass
    def cached():
        os.utime(dest,None)
        with dest.open('rb') as f:
            while True:
                buf=f.read(131072)
                if not buf:return
                send(buf)
    if dest.exists():return cached()
    seek=['-ss',str(block*48)] if block else []
    base=['ffmpeg','-hide_banner','-nostdin','-threads','2','-filter_threads','1',*seek]
    src=['-protocol_whitelist','file','-i',path,'-t','48','-map','0:v:0','-an','-sn']
    end=['-threads','2','-c:v','mjpeg','-q:v','5','-f','image2pipe','-']
    def record(out,at,image):
        packet=struct.pack('<fI',at,len(image))+image
        out.write(packet);send(packet)
    if coarse:
        # A sparse index is usable while the denser samples are still building.
        p=subprocess.run([*base,'-skip_frame','nokey',*src,'-vf','select=lt(t\\,48),scale=320:180:flags=fast_bilinear,showinfo','-fps_mode','passthrough',*end],
                         capture_output=True,creationflags=0x08004000)
        times=re.findall(rb'pts_time:\s*([0-9.e+-]+)',p.stderr)
        if p.returncode or not times:return
        with tempfile.TemporaryDirectory(dir=cache) as tmp:
            part=Path(tmp)/'new'
            with part.open('wb') as out:
                for at,body in zip(times,p.stdout.split(b'\xff\xd9')[:-1]):
                    record(out,float(at),body+b'\xff\xd9')
            os.replace(part,dest)
        return
    with scrub_gate:
        if dest.exists():return cached()
        codec=run('ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=codec_name','-of','csv=p=0','-protocol_whitelist','file',path).decode().strip()
        variants=[[]]
        if codec in ('h264','hevc','av1','vp9'):
            variants.insert(0,['-c:v',codec+'_cuvid','-resize','480x270'])
        with tempfile.TemporaryDirectory(dir=cache) as tmp:
            part=Path(tmp)/'new'
            for decoder in variants:
                proc=subprocess.Popen([*base,'-v','error',*decoder,*src,'-vf','fps=24:round=near,scale=480:270:flags=fast_bilinear',*end],
                    stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,creationflags=0x08004000)
                try:
                    index=0
                    with part.open('wb') as out:
                        pending=bytearray()
                        while True:
                            chunk=proc.stdout.read(65536)
                            if not chunk:break
                            pending.extend(chunk)
                            while True:
                                pos=pending.find(b'\xff\xd9')
                                if pos<0:break
                                record(out,index/24,bytes(pending[:pos+2]))
                                index+=1
                                del pending[:pos+2]
                    if not proc.wait() and index:
                        os.replace(part,dest)
                        trim_cache()
                        return
                finally:
                    if proc.poll() is None:proc.kill()
                    proc.wait()
