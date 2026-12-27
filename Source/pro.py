"""Additional local media and rendering operations. No source files are modified."""
import subprocess, math, tempfile, json, shutil, re, secrets, os, time, struct, threading
from pathlib import Path
from fractions import Fraction
import timeline as e

jobs={}
def execute(*args):
    return e.run('ffmpeg','-nostdin','-v','error','-filter_threads','2','-filter_complex_threads','3',*args)

def inspect(key):
    path=e.asset(key)
    return json.loads(e.run('ffprobe','-v','error','-protocol_whitelist','file','-show_streams','-show_format','-of','json',path))

def unique(name,extension):
    safe=re.sub(r'[^\w .()-]+','_',name,flags=re.UNICODE).strip(' .')[:75]
    return e.dest/((safe or 'Edition')+'-'+secrets.token_hex(4)+'.'+extension)

def as_asset(path,kind,name):
    size=path.stat().st_size
    with path.open('rb') as stream:key=e.ingest(stream,size)
    return dict(key=key,name=name,kind=kind,size=size)

def fmt(doc):
    opts=doc.get('exporter') or {}
    ext=opts.get('format','mp4')
    if ext not in ('mp4','mov','webm','mkv','gif','wav','mp3','flac','aac'):raise ValueError('Unsupported format')
    return ext

def audio_only(doc):return fmt(doc) in ('wav','mp3','flac','aac')
def muted(doc,c):
    return c.get('muted') or doc.get('mutedTracks',{}).get(c['kind']+str(c['track'])) or not c.get('gain',1)

def export_span(doc,duration):
    part=(doc.get('exporter') or {}).get('range')
    if not part:return 0,duration
    a,b=float(part['a']),float(part['b'])
    if not 0<=a<b<=86400:raise ValueError('Invalid work area.')
    return a,b-a

def make_mix(doc,duration,path):
    base,_=export_span(doc,duration)
    filters=[];inputs=[];pairs=[]
    media={m['key']:m for m in doc['library']}
    sound_keys={}
    for c in doc['clips']:
        key=c['key']
        if muted(doc,c) or c.get('title') or media.get(key,{}).get('still') or c['start']>=base+duration or c['start']+c['length']<=base:continue
        if key not in sound_keys:sound_keys[key]=any(s['codec_type']=='audio' for s in inspect(key)['streams'])
        if not sound_keys[key]:continue
        start=float(c['start'])-base;offset=float(c['in']);d=min(duration-start,float(c['length']))
        if d<=0:continue
        inputs+=['-threads','1','-ss',str(offset),'-t',str(d),'-protocol_whitelist','file','-i',e.asset(key)]
        i=len(pairs)
        extra=''
        if c.get('audio'):
            import sound
            extra=sound.filters(c).strip(',')
        chain=f'[{i}:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=duration={d},asetpts=PTS-STARTPTS'
        if extra:chain+=','+extra
        if start<0:
            chain+=f',atrim=start={-start},asetpts=PTS-STARTPTS'
            start=0
        chain+=f",volume={float(c.get('gain',1))},adelay={round(start*48000)}S:all=1[a{i}]"
        filters.append(chain);pairs.append(f'[a{i}]')
    filters.append(f'anullsrc=r=48000:cl=stereo:d={duration}[blank]')
    filters.append('[blank]'+''.join(pairs)+f'amix=inputs={len(pairs)+1}:duration=first:normalize=0,alimiter=limit=0.98:level=false:latency=true[out]')
    execute(*inputs,'-filter_complex',';'.join(filters),'-map','[out]','-c:a','pcm_f32le','-rf64','auto',path)
    return bool(pairs)

def dump_audio(doc):
    ext=fmt(doc)
    duration=float(doc.get('fixed') or max((c['start']+c['length'] for c in doc['clips'] if c['kind']=='v'),default=0) or max((c['start']+c['length'] for c in doc['clips']),default=0))
    _,duration=export_span(doc,duration)
    if duration<=0:raise ValueError('Add sound before exporting.')
    with tempfile.TemporaryDirectory(dir=e.dest) as tmp:
        wav=Path(tmp)/'mix.wav'
        if not make_mix(doc,duration,wav):raise ValueError('No audible tracks. Check the mute buttons.')
        args={'wav':['pcm_s24le'],'mp3':['libmp3lame','-b:a','320k'],'aac':['aac','-b:a','256k'],'flac':['flac','-sample_fmt','s32']}[ext]
        out=Path(tmp)/('audio.'+ext)
        execute('-i',wav,'-c:a',*args,out)
        return str(out.rename(unique(doc['name'],ext)))

def process(args,log,**kwargs):
    return subprocess.Popen(['ffmpeg','-nostdin','-v','error','-filter_threads','2',*args],creationflags=0x08004000,stderr=log,**kwargs)

class Composite:
    def __init__(self,doc):
        self.project=doc
        self.ident=secrets.token_hex(18)
        self.tmp=tempfile.TemporaryDirectory(dir=e.dest)
        self.log=(Path(self.tmp.name)/'encode.log').open('wb')
        self.decoders={};self.encoder=None;self.count=0;self.error=''
        self.fmt=fmt(doc)
        self.cancelled=False
        self.options=opts=doc.get('exporter') or {}
        self.limit=bool(opts.get('discord'))
        self.path=Path(self.tmp.name)/('out.'+self.fmt)
        self.last=time.monotonic()
        media={m['key']:m for m in doc['library']}
        visuals=[c for c in doc['clips'] if c['kind']=='v']
        if not visuals:raise ValueError('Add a visual layer first.')
        self.inputs=[(idx,c) for idx,c in enumerate(doc['clips']) if c['kind']=='v' and not c.get('title') and not media.get(c['key'],{}).get('still')]
        first=min(self.inputs,key=lambda pair:(pair[1]['track'],pair[1]['start']),default=None)
        fps=Fraction(30)
        width,height=doc.get('size') or doc.get('baseSize') or [1920,1080]
        if first:
            s=next(v for v in inspect(first[1]['key'])['streams'] if v['codec_type']=='video')
            if not doc.get('size'):
                width,height=s['width'],s['height']
                if any(t.get('rotation',0)%180 for t in s.get('side_data_list',[])):width,height=height,width
            for field in ('avg_frame_rate','r_frame_rate'):
                try:
                    if Fraction(s[field])>0:fps=Fraction(s[field]);break
                except Exception:pass
        if doc['fps']!='source':fps=Fraction(doc['fps'])
        hidden=doc.get('hiddenVideo') or {}
        self.inputs=[(idx,c) for idx,c in self.inputs if not hidden.get(str(c['track']))]
        self.rate=fps
        self.w=int(width);self.h=int(height)
        if not 1<=fps<=500 or not (16<=self.w<=8192 and 16<=self.h<=8192):raise ValueError('Unsupported output size or rate')
        self.offset,span=export_span(doc,float(doc.get('fixed') or max(c['start']+c['length'] for c in visuals)))
        self.frames=max(1,math.floor(.5+float(fps)*span))
        self.duration=self.frames/float(fps)
        self.result=dict(id=self.ident,offset=self.offset,w=self.w,h=self.h,rate=float(fps),count=self.frames)
    def start(self):
        codec=self.options.get('codec','h264')
        ext=self.fmt
        args=['-f','rawvideo','-pix_fmt','rgba','-s',f'{self.w}x{self.h}','-r',str(self.rate),'-i','pipe:0']
        if ext!='gif':
            wav=Path(self.tmp.name)/'mix.wav'
            make_mix(self.project,self.duration,wav)
            args+=['-i',wav,'-map','0:v','-map','1:a']
        q={'source':15,'high':13,'balanced':19,'small':25}.get(self.project.get('quality'),15)
        kbps=max(0,min(500000,int(self.options.get('kbps') or 0)))
        if self.limit:
            kbps=math.floor(18_200_000*8/self.duration/1000-144)
            if kbps<90:raise ValueError('Too long for this size limit. Shorten the selection.')
        if ext=='gif':
            args+=['-vf','format=rgb8','-loop','0']
        else:
            args+=['-c:a','libopus' if ext=='webm' else 'aac','-b:a','128k' if self.limit else '256k']
            if ext=='webm':
                args+=['-c:v','libvpx-vp9','-deadline','realtime','-cpu-used','5','-row-mt','1','-pix_fmt','yuv420p','-b:v',str(kbps)+'k' if kbps else '0','-crf',str(q+9)]
            elif codec=='prores' and ext=='mov':
                args+=['-c:v','prores_ks','-profile:v','3','-pix_fmt','yuv422p10le']
            else:
                args+=['-c:v','libx265' if codec=='hevc' else 'libx264','-preset','veryfast','-pix_fmt','yuv420p' if not(self.w%2 or self.h%2) else 'yuv444p']
                if codec=='hevc':args+=['-x265-params','pools=3:frame-threads=2:log-level=error','-tag:v','hvc1']
                if kbps:args+=['-b:v',f'{kbps}k','-maxrate',f'{kbps}k','-bufsize',f'{min(kbps*2,2500)}k']
                else:args+=['-crf',str(q)]
            if ext in ('mov','mp4'):args+=['-movflags','+faststart']
        self.encoder=process([*args,'-threads','4',self.path],self.log,stdin=subprocess.PIPE)
        jobs[self.ident]=self
        return self.result
    def source(self,i,c):
        if i in self.decoders:return self.decoders[i]
        asset=e.asset(c['key'])
        vs=next(s for s in inspect(c['key'])['streams'] if s['codec_type']=='video')
        w,h=vs['width'],vs['height']
        if any(s.get('rotation',0)%180 for s in vs.get('side_data_list',[])):w,h=h,w
        fac=min(1,max(self.w/w,self.h/h)*1.15)
        w,h=max(2,int(w*fac)),max(2,int(h*fac))
        vf=f'setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=4,fps={self.rate},scale={w}:{h}:flags=lanczos,format=rgba'
        length=float(c['length'])+float((c.get('transitionTail') or {}).get('handle',0))
        skip=min(max(0,length-max(.05,1/float(self.rate))),max(0,self.offset-c['start']))
        proc=process(['-threads','2','-ss',str(float(c['in'])+skip),'-t',str(length-skip),'-protocol_whitelist','file','-i',asset,'-an','-vf',vf,'-threads','1','-f','rawvideo','pipe:1'],self.log,stdout=subprocess.PIPE)
        self.decoders[i]=(proc,w,h)
        return proc,w,h
    def release(self,i):
        proc=self.decoders.pop(i)[0]
        if proc.poll() is None:proc.kill()
        proc.stdout.close();proc.wait()
    def stream(self,send):
        try:
            for n in range(self.frames):
                if self.cancelled:return
                t=self.offset+n/float(self.rate)
                active=[(i,c) for i,c in self.inputs if c['start']<=t<c['start']+c['length']+float((c.get('transitionTail') or {}).get('hold',0))]
                for i in list(self.decoders):
                    if not any(x[0]==i for x in active):self.release(i)
                send(struct.pack('<I',len(active)))
                for i,c in active:
                    proc,w,h=self.source(i,c)
                    data=proc.stdout.read(w*h*4)
                    if len(data)!=w*h*4:raise ValueError('Source did not supply a frame')
                    send(struct.pack('<III',i,w,h));send(data)
        except Exception as err:self.error=str(err)
        finally:
            for i in list(self.decoders):self.release(i)
    def feed(self,stream,size):
        if not size or size%(self.w*self.h*4) or size>max(self.w*self.h*4,32*1024*1024):raise ValueError('Invalid frame payload')
        total=size
        self.last=time.monotonic()
        while size:
            b=stream.read(min(size,1048576))
            if not b:raise ValueError('Incomplete output')
            self.encoder.stdin.write(b);size-=len(b)
        self.count+=total//(self.w*self.h*4)
    def finish(self):
        if self.error or self.count!=self.frames:raise ValueError(self.error or 'Incomplete render')
        self.encoder.stdin.close()
        if self.encoder.wait():raise ValueError((Path(self.tmp.name)/'encode.log').read_text(errors='replace')[-300:] or 'Encoder failed')
        if self.limit and self.path.stat().st_size>=20_000_000:raise ValueError('Over 20 MB. Choose a smaller resolution or a shorter duration.')
        if self.options.get('nest'):
            return as_asset(self.path,'v',self.project['name']+' · Compound.mp4')
        return str(self.path.rename(unique(self.project['name'],self.fmt)))
    def close(self):
        jobs.pop(self.ident,None);self.cancelled=True
        if self.encoder and self.encoder.poll() is None:
            self.encoder.kill();self.encoder.wait()
        self.log.close()
        try:self.tmp.cleanup()
        except OSError:pass


def handle(action,data):
    if action=='mediaSize':
        s=next((s for s in inspect(data['key'])['streams'] if s['codec_type']=='video'),None)
        if not s:raise ValueError('No readable video stream.')
        w,h=s['width'],s['height']
        if any(t.get('rotation',0)%180 for t in s.get('side_data_list',[])):w,h=h,w
        return dict(w=w,h=h)
    if action=='scenes':
        raw=execute('-protocol_whitelist','file','-i',e.asset(data['key']),'-an','-vf',r'scale=320:-2,select=gt(scene\,.32),metadata=print:file=-','-f','null','-')
        return [float(t) for t in re.findall(rb'pts_time:([0-9.]+)',raw)]
    if action in ('sound','capture','track'):return __import__(action).handle(data)
    if action=='storage':return dict(free=shutil.disk_usage(e.store).free,folder=str(e.store),exports=str(e.dest))
    if action=='subtitle':
        ext=data['name'].split('.')[-1].lower()
        if ext not in ('srt','txt','vtt'):raise ValueError('Unsupported subtitles')
        out=unique(Path(data['name']).stem,ext)
        out.write_text(data['text'],'utf8')
        return str(out)
    if action=='audioOut':return dump_audio(data)
    if action=='begin':
        job=Composite(data)
        try:return job.start()
        except Exception:
            job.close();raise
    if action in ('finish','abort'):
        job=jobs[data['id']]
        try:return job.finish() if action=='finish' else True
        finally:job.close()
    return e.document(action,data)
