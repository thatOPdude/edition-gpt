import pro
import http.server as http
import json, secrets, sys, re
from pathlib import Path
import timeline as engine
ROOT=Path(__file__).resolve().parent/'Tracks'
TOKEN='/'+secrets.token_hex(24)

THEMES=('dark','night','paper','iris')
def theme_path():
    return engine.ROOT/('Work' if '--test' in sys.argv else 'Data')/'theme.txt'
def get_theme():
    try:
        t=theme_path().read_text('ascii').strip()
        if t in THEMES:return t
    except (OSError,UnicodeError):pass
    return 'dark'
def set_theme(t):
    if t not in THEMES:raise ValueError('Unknown theme')
    path=theme_path()
    path.parent.mkdir(parents=True,exist_ok=True)
    tmp=path.with_suffix('.'+secrets.token_hex(5)+'.tmp')
    tmp.write_text(t,'ascii')
    tmp.replace(path)
    return t

class Handler(http.BaseHTTPRequestHandler):
    def reply(self,msg,kind='application/json',status=200):
        body=msg.encode()
        self.send_response(status)
        self.send_header("Content-Type",kind+"; charset=utf-8")
        self.send_header("Cache-Control","no-store")
        self.send_header("X-Frame-Options","DENY")
        self.send_header("Content-Length",str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.headers.get('Host')!=address:return self.send_error(404)
        if self.path==TOKEN:
            page=(ROOT/'studio.html').read_text('utf8')
            for key,file in [('STYLE','style.css'),('SCRIPT','studio.js')]:
                page=page.replace('/*'+key+'*/',(ROOT/file).read_text('utf-8-sig'))
            for suffix,key in [('css','EXTRA'),('js','TOOLS')]:
                separator='\n' if suffix=='css' else '\n;\n'
                page=page.replace('/*'+key+'*/',separator.join(p.read_text('utf-8-sig') for module in ['motion','titles','sound','capture','bin','pro','cut','shell'] if (p:=ROOT/(module+'.'+suffix)).exists()))
            return self.reply(page.replace('THEME_SETTING',get_theme()),'text/html')
        if self.path.startswith(TOKEN+'/frames/'):
            job=pro.jobs.get(self.path.split('/')[-1])
            if not job:return self.send_error(404)
            self.send_response(200)
            self.send_header('Content-Type','application/octet-stream')
            self.send_header('Cache-Control','no-store')
            self.send_header('Connection','close')
            self.end_headers()
            job.stream(self.wfile.write)
            return
        if self.path.startswith(TOKEN+'/scrub/'):
            match=re.fullmatch(TOKEN+r'/scrub/([0-9a-f]{64})/(\d{1,6})/(keys|frames)',self.path)
            if not match:return self.send_error(404)
            self.send_response(200)
            self.send_header('Content-Type','application/octet-stream')
            self.send_header('Cache-Control','no-store')
            self.send_header('Connection','close')
            self.end_headers()
            try:engine.preview_stream(match[1],int(match[2]),match[3]=='keys',self.wfile.write)
            except (ConnectionError,OSError,ValueError):pass
            return
        if not self.path.startswith(TOKEN+'/media/'):return self.send_error(404)
        try:
            path=engine.asset(self.path.split('/')[-1])
            size=path.stat().st_size
        except (ValueError,OSError):return self.send_error(404)
        match=re.fullmatch(r'bytes=(\d+)-(\d*)',self.headers.get('Range',''))
        start,end=(int(match[1]),min(int(match[2] or size-1),size-1)) if match else (0,size-1)
        if start>end:return self.send_error(416)
        self.send_response(206 if match else 200)
        self.send_header('Accept-Ranges','bytes')
        self.send_header('Content-Type','application/octet-stream')
        if match:self.send_header('Content-Range',f'bytes {start}-{end}/{size}')
        self.send_header('Content-Length',str(end-start+1))
        self.end_headers()
        try:
            with path.open('rb') as f:
                f.seek(start)
                while start<=end:
                    block=f.read(min(262144,end-start+1))
                    if not block:break
                    self.wfile.write(block);start+=len(block)
        except (ConnectionError,OSError):pass

    def do_POST(self):
        if not self.path.startswith(TOKEN+'/') or self.headers.get('Origin')!='http://'+address or self.headers.get('X-Edition')!='1':return self.send_error(403)
        action=self.path.split('/')[-1]
        try:
            n=int(self.headers['Content-Length'])
            if self.path.startswith(TOKEN+'/feed/'):
                pro.jobs[action].feed(self.rfile,n);result=True
            elif action=='import': result=engine.ingest(self.rfile,n)
            else:
                if n>16777216:raise ValueError('Project metadata too large')
                data=json.loads(self.rfile.read(n))
                if action=='theme':result=set_theme(data['theme'])
                elif action=='speech':
                    import speech
                    result=speech.handle(data)
                elif action=='inspect': result=engine.inspect_media(data)
                elif action=='export': result=engine.render(data)
                else: result=pro.handle(action,data)
        except Exception as e:return self.reply(json.dumps(str(e) or 'Cannot read media'),status=400)
        self.reply(json.dumps(result))

if __name__=='__main__':
    engine.configure('--test' in sys.argv)
    with http.ThreadingHTTPServer(('127.0.0.1',0),Handler) as server:
        address='127.0.0.1:'+str(server.server_port)
        print('http://'+address+TOKEN,flush=True)
        server.serve_forever()
