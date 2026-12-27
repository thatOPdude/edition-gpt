"""Local point tracking, motion-weighted reframing and luminance smoothing."""
import base64
import math
import subprocess
import threading
import timeline

_busy = threading.Lock()


def match(frame, point, template, anchor):
    import numpy as np
    # Local normalized correlation, with slow template adaptation.
    y, x = point
    radius = 8
    extent = 21
    y0, x0 = max(0, y-extent-radius), max(0, x-extent-radius)
    patch = frame[y0:y+extent+radius+1, x0:x+extent+radius+1]
    windows = np.lib.stride_tricks.sliding_window_view(patch, template.shape)
    sums = np.sum(windows, axis=(-2, -1))
    sq = np.sum(np.lib.stride_tricks.sliding_window_view(patch*patch, template.shape), axis=(-2, -1))
    std = np.sqrt(np.maximum(1., sq-sums*sums/template.size))
    ref = template*.75 + anchor*.25
    ref -= np.mean(ref)
    score = np.einsum('ijkl,kl->ij', windows, ref) / (std * max(1.,np.linalg.norm(ref)))
    # Disambiguate repeated textures by preferring nearby matches.
    dy, dx = np.ogrid[:score.shape[0], :score.shape[1]]
    distance = np.hypot(dy+y0+radius-y, dx+x0+radius-x)
    row, col = np.unravel_index(np.argmax(score - .003*distance), score.shape)
    if score[row,col] < .48:
        return point, template, False
    return (row+y0+radius, col+x0+radius), template*.85+windows[row,col]*.15, True


def analyze(stream, mode, x, y, width, height, fps, length):
    import numpy as np
    previous = None
    center = np.array([.5, .5])
    samples = []
    missed = 0
    for i in range(math.ceil(length*fps)):
        data = stream.read(width*height)
        if len(data) != width*height:
            break
        frame = np.frombuffer(data, np.uint8).reshape(height,width).astype(np.float32)
        if mode == 'point':
            if not i:
                cy, cx = max(8,min(height-9,round(y*height))), max(8,min(width-9,round(x*width)))
                point = (cy,cx)
                anchor = template = frame[cy-8:cy+9,cx-8:cx+9]
                if np.std(template)<4:
                    raise ValueError('Pick a more textured detail or a high-contrast edge.')
            else:
                point, template, ok = match(frame, point, template, anchor)
                missed += int(not ok)
            samples.append([point[1]/width,point[0]/height])
        elif mode == 'auto':
            if previous is not None:
                delta = np.abs(previous-frame)
                weight = np.maximum(delta-max(15.,np.median(delta)*1.4), 0.)
                mass = float(weight.sum())
                if mass>width*height*.4:
                    center = np.array([np.dot(weight.sum(0),np.arange(width))/(width*mass),
                                       np.dot(weight.sum(1),np.arange(height))/(height*mass)])
            samples.append(center)
            previous = frame
        elif mode == 'deflicker':
            samples.append(float(np.mean(frame)))
    if len(samples)<2:
        raise ValueError('No motion samples available. Check the clip and its duration.')
    points = np.asarray(samples)
    if mode == 'auto':
        points[0] = points[1]
    if mode != 'point':
        radius = 3 if mode=='auto' else 2
        smoothed = np.array([np.mean(points[max(0,i-radius):i+radius+1],axis=0) for i in range(len(points))])
        if mode == 'auto':
            points = smoothed
        else:
            points = np.clip((smoothed+8)/(points+8), .77, 1.3)
    return dict(samples=points.round(5).tolist(), fps=fps, missed=missed)


def handle(data):
    start, length = float(data['in']),float(data['length'])
    mode = data.get('mode')
    if not (0<=start<=864000 and 0<length<=120):
        raise ValueError('Analyze up to two minutes at a time. Split longer clips first.')
    path=timeline.asset(data['key'])
    args=['ffmpeg','-nostdin','-v','error','-threads','2','-filter_threads','1',
          '-ss',str(start),'-protocol_whitelist','file','-i',path,'-an','-sn','-dn']
    if mode=='frame':
        frame = timeline.run(*args,'-frames:v','1','-vf','scale=480:-2','-f','image2pipe','-vcodec','mjpeg','-')
        if not frame:
            raise ValueError('Cannot decode the first frame.')
        return base64.b64encode(frame).decode('ascii')
    if mode not in ('point','auto','deflicker'):
        raise ValueError('Unknown analysis mode.')
    if not _busy.acquire(blocking=False):
        raise ValueError('Another clip is already being analyzed.')
    try:
        fps = min(120,max(1,float(data.get('fps',30)))) if mode=='deflicker' else 10
        width,height = (96,54) if mode=='deflicker' else (320,180)
        with subprocess.Popen([*args,'-t',str(length),'-vf',f'fps={fps},scale={width}:{height}:flags=bilinear,format=gray',
                '-f','rawvideo','-'],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,creationflags=0x08000000) as proc:
            try:
                return analyze(proc.stdout,mode,float(data.get('x',.5)),float(data.get('y',.5)),width,height,fps,length)
            finally:
                if proc.poll() is None:
                    proc.kill()
    finally:
        _busy.release()
