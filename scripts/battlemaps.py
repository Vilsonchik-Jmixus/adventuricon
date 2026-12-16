"""Render original 32 x 22 encounter boards. Offline only: Python 3.12, Pillow, NumPy.
Run python scripts/battlemaps.py [woods-1 ...] to rebuild all or individual assets.
"""
from pathlib import Path
from math import sin, cos, pi
import sys
import random
import json

wall_masks = {}

import numpy as np
from PIL import Image, ImageDraw, ImageColor

ROOT = Path(__file__).resolve().parents[1] / 'ui/assets/battlemaps'
W, H = 512, 352
S = 16
Y, X = np.mgrid[:H,:W]
INK = (32,24,35)
GOLD = (242,180,75)
BONE = (249,221,157)
IRON = (104,111,130)
FIRE = (255,121,48)
CYAN = (64,230,236)
PINK = (248,81,151)
# ground, path, water, stone, vegetation, torch
PALETTES = {
    'woods':'78914c b98b5b 337c87 91816e 498043 ffaa58',
    'snow':'ccd7df a1bdce 3980a0 7b879d 37707a 6edbf8',
    'sand':'deaf71 b17b58 30958e ab7051 5f925f ffcb65',
    'sea':'d6ae75 80a858 236585 867976 448659 65ecdf',
    'depths':'514052 806271 2a485b 655061 68b6bc c886ff',
    'town':'83964e c79a6c 31777e 94857a 52824a ffad58',
    'crypt':'5b5261 795959 33615a 706371 6f925e 57dece',
    'keep':'967759 a48870 377583 8c7e77 627652 ffa548',
    'city':'686972 989593 254b61 868790 55805d ffa249',
    'space':'453856 8c5661 16335f 505872 94668b 56d4ff',
}
def mix(c, d):
    return tuple(min(255,max(0,k+d)) for k in c)

def points(coords):
    return [(round(x*S),round(y*S)) for x,y in coords]

def material(kind, *coords):
    return [kind, points(zip(coords[::2],coords[1::2]))]

def path(kind, width, *coords):
    kind, pts = material(kind,*coords)
    r = width*S/2
    g.line(pts,fill=kind,width=int(2*r),joint='curve')
    for x,y in pts:
        g.ellipse((x-r,y-r,x+r,y+r),fill=kind)

def oval(kind,x,y,w,h):
    g.ellipse(((x-w)*S,(y-h)*S,(x+w)*S,(y+h)*S),fill=kind)

def rect(kind,x,y,w,h):
    g.rectangle((x*S,y*S,(x+w)*S-1,(y+h)*S-1),fill=kind)

def place(kind,*coords):
    props.extend((y,x,kind) for x,y in zip(coords[::2],coords[1::2]))

def scatter(kind,count,valid,margin=1.65):
    for attempt in range(count*50):
        x,y = r.uniform(.15,31.85),r.uniform(.15,21.85)
        if plane.getpixel((int(x*S),int(y*S))) not in valid: continue
        if any((x-i)**2+(y-j)**2 < margin**2 for j,i,_ in props): continue
        place(kind,x,y)
        count -= 1
        if not count: break

def ring(kind,x,y,radius,n=8):
    for i in range(n):
        a = (i+.5)*2*pi/n
        place(kind,x+cos(a)*radius,y+sin(a)*radius)

def box(x,y,w,h,c,border=None):
    pen.rectangle((x,y,x+w-1,y+h-1),fill=c,outline=border)

def disc(x,y,w,h,c,border=None):
    pen.ellipse((x-w,y-h,x+w,y+h),fill=c,outline=border)

def stroke(c,*coords,w=1):
    pen.line(coords,fill=c,width=w)

def block(x,y,w,h,c,depth=3):
    box(x,y,w,h+depth,mix(c,-59),INK)
    box(x,y,w,h,c,INK)
    box(x+1,y+1,w-2,1,mix(c,43))
    if h>5: box(x+2,y+h-2,w-4,1,mix(c,-19))

def moss(x,y,rad,c):
    disc(x,y,rad,rad,mix(c,-45),INK)
    for a in range(7):
        ang = a*.9
        i,j = x+round(cos(ang)*rad*.62),y+round(sin(ang)*rad*.58)
        size = round(rad*r.uniform(.42,.68))
        disc(i,j,size,size,mix(c,-32),mix(c,-52))
        disc(i-1,j-2,size-1,size-2,mix(c,r.randint(-20,13)))
        stroke(mix(c,36),i-2,j-size+1,i+1,j-size+1,i+1,j-size)
    disc(x-1,y-3,rad//2,rad//2,c)
    for _ in range(rad*2):
        i,j = r.randint(-rad,rad),r.randint(-rad,rad)
        if i*i+j*j<rad**2: box(x+i,y+j,r.randint(1,3),2,mix(c,r.choice([-20,22,48])))

def lamp(x,y,c,radius=45):
    lights.append((x,y,c,radius))

def prop(x,y,t):
    c = stone
    wood=(152,91,52)
    dark=(76,46,37)
    rad={'tree':22,'pine':16,'palm':11,'bush':9,'obelisk':10,'rock':14,'table':25,'tomb':11,'fountain':26,'altar':22,'car':17,'spire':11,'tent':24,'pillar':10,'chest':12,'bed':14,'rack':16,'stall':22,'crate':10,'vat':13,'console':14,'cask':9,'mast':11,'shroom':11}.get(t,8)
    if t!='rug':
        disc(x+3,y+4,rad+2,rad//2+2,(18,11,22,96))
        disc(x+1,y+3,rad,rad//2,(18,11,22,110))
    if t=='tree':
        box(x-4,y-10,9,15,dark,INK)
        hue=mix(green,r.randint(-17,22))
        moss(x,y-15,r.randint(18,23),hue)
        if group=='snow':
            for a,b in [(-9,-22),(3,-28),(12,-18),(-2,-12)]: disc(x+a,y+b,6,4,(225,242,255))
    elif t=='pine':
        box(x-3,y-10,7,15,dark,INK)
        for i in range(4):
            k=17-i*3
            v=y-i*8
            pen.polygon([(x-k,v-3),(x,v-23),(x+k,v-3),(x+5,v),(x,v+3),(x-6,v)],fill=mix(green,-20+i*6),outline=INK)
            pen.polygon([(x-k+2,v-6),(x,v-22),(x+4,v-10),(x-2,v-10),(x-5,v-5),(x-6,v-8)],fill=(232,244,248) if group=='snow' else mix(green,28))
    elif t=='palm':
        stroke(INK,x,y+3,x+2,y-14,x-3,y-23,w=6)
        stroke(wood,x,y+2,x+2,y-14,x-3,y-22,w=3)
        for a in range(8):
            dx,dy=round(cos(a*.78)*21),round(sin(a*.78)*17)
            i,j=x-3,y-25
            pen.polygon([(i,j),(i+dx//2+dy//4,j+dy//2-dx//4),(i+dx,j+dy+4),(i+dx//2-dy//4,j+dy//2+dx//4)],fill=mix(green,r.randint(-29,22)),outline=INK)
            stroke(mix(green,43),i,j,i+dx//2,j+dy//2-1,i+dx,j+dy+2)
    elif t=='bush': moss(x,y-5,9,green)
    elif t=='rock':
        for i,j,k in [(7,0,7),(-3,-4,r.randint(9,14)),(-10,2,5)]:
            h=x+i; v=y+j
            pen.polygon([(h-k,v),(h-k+2,v-k),(h,v-k-4),(h+k-3,v-k),(h+k,v+2),(h-2,v+4)],fill=mix(c,-26),outline=INK)
            pen.polygon([(h-k+1,v-1),(h-k+3,v-k),(h,v-k-3),(h+k-4,v-k),(h+2,v-3)],fill=mix(c,56 if group=='snow' else 19))
            stroke(mix(c,65),h-k+3,v-k,h,v-k-3)
    elif t=='spire':
        for a,b,len_ in [(7,0,16),(-2,2,27),(-8,2,12)]:
            i,j=x+a,y+b
            pen.polygon([(i-5,j-2),(i-5,j-len_+6),(i,j-len_),(i+5,j-len_+6),(i+5,j-2),(i,j+1)],fill=mix(accent,-79),outline=INK)
            pen.polygon([(i-4,j-3),(i-4,j-len_+6),(i,j-len_+2),(i,j)],fill=accent)
            stroke((240,255,255),i-3,j-len_+6,i-3,j-5)
        lamp(x,y-12,accent)
    elif t=='shroom':
        for a,b,k in [(0,0,12),(9,6,6),(-7,5,5)]:
            i,j=x+a,y+b
            box(i-2,j-k,5,k+1,BONE,INK)
            disc(i,j-k,k,k//2+1,mix(accent,-52),INK)
            disc(i-1,j-k-3,k-2,k//2,accent)
            disc(i-3,j-k-3,2,1,BONE)
        lamp(x,y-8,accent,30)
    elif t=='tent':
        pen.polygon([(x-25,y+5),(x-12,y-22),(x+11,y-22),(x+25,y+5)],fill=mix(BONE,-55),outline=INK)
        pen.polygon([(x+1,y+5),(x+12,y-21),(x+24,y+5)],fill=mix(wood,-12),outline=INK)
        pen.polygon([(x+8,y+5),(x+13,y-14),(x+17,y+5)],fill=INK)
        stroke(BONE,x-11,y-21,x+10,y-21,x,y+2,w=2)
        for u in [-25,0,25]: stroke(dark,x+u,y+4,x+u-3,y+9,w=2)
    elif t=='fire':
        for a in range(9): disc(x+round(cos(a*.7)*9),y+round(sin(a*.7)*6),3,2,c,INK)
        for i,j in [(-5,0),(3,-2),(0,2)]:
            pen.polygon([(x+i-4,y+j),(x+i,y+j-14),(x+i+4,y+j),(x+i,y+j+3)],fill=FIRE)
            disc(x+i,y+j-2,2,4,(255,231,102))
        lamp(x,y,FIRE,64)
    elif t in ('pillar','obelisk','mast','torch'):
        if t=='mast': c=wood
        d=6 if t=='torch' else 10
        block(x-d,y-d,2*d,2*d-2,c)
        disc(x,y-d,d-3,d-3,mix(c,-39),INK)
        box(x-d+3,y-2*d,2*d-5,d,c,INK)
        if t=='obelisk':
            pen.polygon([(x-6,y-7),(x,y-37),(x+6,y-7),(x,y-4)],fill=mix(c,18),outline=INK)
            stroke(accent,x,y-29,x,y-12,w=2)
        elif t=='torch':
            disc(x,y-d-7,5,6,FIRE,INK)
            disc(x,y-d-8,2,4,BONE)
            lamp(x,y-8,FIRE,54)
        else:
            disc(x,y-2*d,d-2,d//2+1,mix(c,31),INK)
            disc(x,y-2*d,d-5,d//2-1,c,mix(c,-28))
            if t=='mast': stroke(dark,x-21,y-17,x+21,y-17,w=3)
    elif t in ('fountain','altar','vat'):
        rad={'fountain':24,'altar':19,'vat':13}[t]
        for offset in [1,-3]:
            disc(x,y+offset,rad,rad*3//4,mix(c,offset*-9),INK)
        disc(x,y-3,rad-4,rad*3//4-4,water if t=='fountain' else INK,INK)
        glow=CYAN if t=='fountain' else accent
        for k in range(2):
            disc(x,y-3,rad-5-3*k,rad*3//4-5-3*k,None,glow)
        if t=='fountain': disc(x,y-11,5,10,mix(c,19),INK)
        disc(x,y-10,6,5,glow,INK)
        disc(x-1,y-12,3,2,(255,248,208))
        lamp(x,y-9,glow,65)
    elif t=='rug':
        col=r.choice([(132,49,49),(53,90,102),(100,49,81)])
        box(x-40,y-24,80,48,col,INK)
        for off in [1,4]:
            pen.rectangle((x-40+off,y-24+off,x+39-off,y+23-off),outline=GOLD)
        for i in [-24,0,24]:
            stroke(GOLD,x+i-9,y,x+i,y+12,x+i+9,y,x+i,y-12,x+i-9,y)
    elif t=='chest':
        block(x-10,y-13,21,12,wood,8)
        for i in [-7,5]: box(x+i,y-12,3,17,GOLD,dark)
        box(x-2,y-5,5,6,GOLD,INK)
    elif t=='table':
        for v in [-19,6]:
            block(x-18,y+v,36,5,wood)
        block(x-23,y-15,46,17,mix(wood,26))
        for i in [-16,-5,6,17]:
            disc(x+i,y-7,4,3,BONE,dark)
            disc(x+i,y-7,2,1,r.choice([green,wood,FIRE]))
    elif t=='stall':
        block(x-22,y-8,44,14,wood,4)
        for i in range(11): disc(x-19+4*i,y+2,2,2,r.choice([GOLD,FIRE,green]),dark)
        hue=r.choice([FIRE,(174,53,56),(48,148,139),(106,110,186)])
        for i in range(8):
            col=hue if i%2 else BONE
            box(x-24+i*6,y-27,6,20,col)
            box(x-24+i*6,y-13,6,6,mix(col,-38))
            disc(x-22+i*6,y-7,3,4,col,dark)
        box(x-24,y-28,48,2,dark)
    elif t=='bed' or t=='tomb':
        block(x-10,y-20,20,30,c if t=='tomb' else wood)
        if t=='bed':
            box(x-8,y-18,16,8,(241,227,203),dark)
            box(x-8,y-10,16,18,(128,53,51) if group=='keep' else (95,182,187),INK)
            box(x-7,y-9,14,2,BONE)
        else:
            stroke(mix(c,-40),x,y-16,x,y+4,w=3)
            stroke(mix(c,-40),x-5,y-9,x+5,y-9,w=3)
    elif t=='rack':
        block(x-16,y-17,32,21,wood)
        for j in [-14,-5]:
            for i in range(-13,14,3): box(x+i,y+j,2,6,r.choice([BONE,green,(110,38,35),dark,GOLD]))
    elif t=='crate':
        c=IRON if group in ('city','space') else wood
        block(x-10,y-14,20,18,c)
        for i in [-7,6]: box(x+i,y-12,2,15,mix(c,-38))
        stroke(mix(c,34),x-6,y-12,x+6,y+1,w=2)
        stroke(mix(c,34),x+6,y-12,x-6,y+1,w=2)
    elif t=='cask':
        disc(x,y,8,5,dark,INK)
        block(x-8,y-12,17,13,wood,2)
        box(x-7,y-4,15,2,IRON)
        disc(x,y-12,8,4,mix(wood,13),INK)
    elif t=='car':
        hue=r.choice([IRON,(149,61,43),(46,101,112),(209,172,82)])
        block(x-13,y-25,26,45,hue,4)
        box(x-11,y-16,22,30,(29,44,64),INK)
        box(x-9,y-9,18,18,mix(hue,16),INK)
        for i in [-9,6]:
            box(x+i,y+17,4,2,FIRE)
            box(x+i,y-25,4,3,BONE)
    elif t=='console':
        block(x-16,y-12,32,16,IRON)
        block(x-13,y-18,26,11,INK,1)
        box(x-11,y-16,22,6,mix(accent,-65))
        for i in [-9,-3,3,9]:
            box(x+i,y-4,3,3,r.choice([accent,GOLD,FIRE]))
            box(x+i,y-r.randint(12,15),4,1,accent)
        lamp(x,y-11,accent,35)

# Material codes. The coarse floor and each structure are drawn independently of the grid overlay.
EARTH,ROAD,WATER,VOID,WOOD,STONE,WALL,STEEL,LAVA,ICE,ASPHALT,ROCK = range(12)

def render(group_name, number):
    global r, group, g, props, pen, plane, stone, green, water, accent, lights
    group = group_name
    seed = list(PALETTES).index(group)*10+number
    r = random.Random(seed)
    np_rng = np.random.default_rng(seed)
    plane = Image.new('L',(W,H), EARTH)
    g = ImageDraw.Draw(plane)
    props,lights=[],[]
    earth,road,water,stone,green,accent = map(lambda s: ImageColor.getrgb('#'+s),PALETTES[group].split())
    if group=='woods' and number in (6,7):
        green=r.choice([(185,84,32),(202,129,37)])
        earth=(158,124,56)
    if group=='space':
        accent=[CYAN,GOLD,PINK,(95,245,163),CYAN,PINK,FIRE,CYAN,(132,160,255),PINK][number-1]
    if group=='depths' and number in (3,5,9): accent=FIRE
    if group=='snow' and number==5:
        earth,road,stone,green=[mix(c,-50) for c in (earth,road,stone,green)]
    if group=='space' and number==7:
        earth,road,stone=(169,77,57),(201,117,68),(106,65,68)
    layout(group,number)
    a=np.array(plane)
    if group in ('town','keep','crypt','city','space'):
        walls = a[S//2::S,S//2::S] == WALL
        if walls.any():
            wall_masks[f'{group}-{number}'] = [''.join('#' if cell else '.' for cell in row) for row in walls]
    if '--walls-only' in sys.argv: return
    def noise(size,amp):
        arr=np_rng.integers(-amp,amp+1,(H//size,W//size),dtype=np.int16)
        return np.array(Image.fromarray(arr).resize((W,H),Image.Resampling.BILINEAR))
    rough = np.isin(a,[EARTH,ROAD,WATER,LAVA,ICE,ROCK])
    organic = a[np.clip(Y+noise(12,7)+noise(3,3),0,H-1),np.clip(X+noise(11,7)+noise(3,3),0,W-1)]
    a = np.where(rough & np.isin(organic,[EARTH,ROAD,WATER,LAVA,ICE,ROCK]),organic,a)
    palette=np.array([earth,road,water,(25,22,34),(141,87,54),stone,mix(stone,19),(72,81,98),(230,77,35),(134,195,224),(69,70,78),mix(stone,-42)],dtype=np.int16)
    chips = np_rng.integers(-2,3,(H,W),dtype=np.int16)
    sh = noise(27,17)//6*6 + noise(5,10)//5*5 + np.where(chips>1,5,0)
    for mat,w,h in [(STONE,16,12),(STEEL,32,32),(WOOD,35,6),(WALL,12,8),(ROCK,21,12)]:
        m=a==mat
        if not m.any(): continue
        u=X + (Y//h%2)*(w//2 if mat!=STEEL else 0)
        tx,ty=u%w,Y%h
        seedtiles=np_rng.integers(-3,4,(H//h+2,W//w+2))
        sh[m]+=seedtiles[Y//h,u//w][m]*3
        sh[m&((tx==0)|(ty==0))]-=33
        sh[m&(ty==1)]+=17
        if mat==STEEL:
            sh[m&(((tx==2)|(tx==30))&((ty==2)|(ty==30)))]+=72
            sh[m&(ty==3)&(tx>8)&(tx<18)]-=22
    bank=np.isin(a,[WATER,VOID,LAVA])
    drop=np.isin(a,[WALL,ROCK])
    for mask,rev in [(bank,False),(drop,True)]:
        if not mask.any(): continue
        for dx,dy in [(0,1),(1,0),(0,-1),(-1,0)]:
            rim=mask & ~np.roll(mask,(dy,dx),(0,1))
            sh[rim]+=24 if rev else -22
            sh[~mask&np.roll(mask,(dy,dx),(0,1))]-=28 if rev else -6
        for n in [1,2,3,5,9,13]:
            edge=~mask&np.roll(mask,(n,n//3),(0,1)) if rev else mask&~np.roll(mask,(n,n//3),(0,1))
            sh[edge]-=12 if rev else 9
    arr=palette[a]+sh[:,:,None]
    arr[(a==LAVA)&(sh< -10)]=GOLD
    image=Image.fromarray(np.clip(arr,0,255).astype('uint8'))
    pen=ImageDraw.Draw(image,'RGBA')
    for _ in range(3200):
        x,y=r.randrange(W),r.randrange(H)
        mat=a[y,x]
        if mat==EARTH:
            col = mix(earth,r.choice([-22,-14,14,24]))
            stroke(col,x-1,y,x+2,y)
            if group in ('woods','town'):
                stroke(col,x-1,y-3,x,y,x+2,y-2)
                if r.random()<.09: box(x,y-3,2,2,r.choice([GOLD,BONE,(236,173,131)]))
        elif mat in (WATER,ICE,LAVA):
            col = r.choice([(255,239,195,84),(255,239,195,42),(26,43,61,50)])
            stroke(col,x,y,x+r.randint(2,10),y)
            if r.random()<.05: stroke(col,x+1,y-2,x+1,y+2)
        elif mat in (ROAD,STONE,ROCK):
            box(x,y,r.randint(1,4),2,(32,17,17,45))
            box(x,y-1,2,1,(255,231,190,62))
        elif mat==WOOD:
            box(x,y,r.randint(2,7),1,(35,13,13,47))
        elif mat==VOID and group=='space':
            if r.random()<.25: box(x,y,1,1,(181,202,255,180))
    if group == 'woods' and number==1:
        for x in range(156,251):
            stroke((171,225,234,r.randrange(40,180)),x,0,x,r.randint(27,38))
            disc(x,33+r.randint(-2,3),r.randint(1,4),2,(221,248,238,110))
    for x1,y1,x2,y2,col in markings:
        stroke(col,int(x1*S),int(y1*S),int(x2*S),int(y2*S),w=2)
    for y,x,t in sorted(props,key=lambda v:(v[2]!='rug',v[0])):
        prop(round(x*S),round(y*S),t)
    arr=np.array(image).astype('float32')
    if (a==LAVA).any():
        from PIL import ImageFilter
        glow = np.array(Image.fromarray((a==LAVA).astype('uint8')*255).filter(ImageFilter.GaussianBlur(17)))
        arr+=glow[:,:,None]*np.array([.47,.19,.02])
    for x,y,c,radius in lights:
        x1,x2=max(0,x-radius),min(W,x+radius)
        y1,y2=max(0,y-radius),min(H,y+radius)
        d=((X[y1:y2,x1:x2]-x)**2+(Y[y1:y2,x1:x2]-y)**2)/radius**2
        arr[y1:y2,x1:x2] += (np.maximum(0,1-np.sqrt(d))**2)[:,:,None]*np.array(c)*.68
    falloff=np.minimum(1.0,1.08-.18*((X/W-.5)**2+(Y/H-.5)**2)*4)
    image=Image.fromarray(np.clip(arr*falloff[:,:,None],0,255).astype('uint8'))
    name=group+'-'+str(number)+'.webp'
    image.quantize(224,dither=0).resize((W*4,H*4),Image.Resampling.NEAREST).save(ROOT/name,lossless=True,method=4)
    image.resize((256,176),Image.Resampling.BOX).save(ROOT/'thumbs'/name,quality=83)

def room(x,y,w,h,doors='s',floor=STONE):
    rect(WALL,x,y,w,h)
    rect(floor,x+1,y+1,w-2,h-2)
    for direction in doors:
        if direction in 'ns':
            rect(floor,x+(w-2)//2,y if direction=='n' else y+h-1,2,1)
        else:
            rect(floor,x if direction=='w' else x+w-1,y+(h-2)//2,1,2)

def bridge(x,y,w,h):
    rect(WOOD,x,y,w,h)
    if w>h:
        place('cask',x+.4,y+.3,x+w-.4,y+h-.3)
    else:
        place('cask',x+.4,y+.3,x+w-.4,y+h-.3)

def boat(x,y,length):
    coords=[(x-3,y+2),(x-1,y),(x+1,y),(x+3,y+2),(x+4,y+length-4),(x+3,y+length),(x-3,y+length),(x-4,y+length-4)]
    g.polygon(points(coords),fill=WOOD,outline=WALL,width=5)
    place('mast',x,y+4,x,y+length-6)
    place('crate',x-2,y+length-3,x+2,y+7)
    place('chest',x,y+length-1)

def layout(b,i):
    global markings
    markings=[]
    if b in ('woods','snow','sand'):
        outdoors(b,i)
    elif b=='sea':
        islands(i)
    elif b=='depths':
        caves(i)
    elif b=='town':
        city(i)
    elif b in ('crypt','keep'):
        dungeon(b,i)
    else:
        modern(b,i)

def outdoors(b,i):
    j=i+{'woods':0,'snow':10,'sand':20}[b]
    if j in (1,6,13,17,26,27):
        path(ROAD,4,-2,9,9,9,16,11,25,11,34,9)
        path({6:ROCK,13:VOID,26:ROAD,27:VOID}.get(j,WATER),5,9+j%7,-1,14,6,16,11,13,16,16,24)
        if j!=26: bridge(11,9,10,4)
        if j==17: bridge(9,3,11,3); bridge(8,16,11,3)
        if j==1: oval(WATER,13,3,7,4); place('rock',6,3,9,6,18,5,21,2)
        if j==6: place('rock',7,9,6,11,9,12,21,9,23,9,24,11)
        if j==13: room(20,3,9,7,'s',WOOD); place('fire',24,6); place('torch',19,12,11,13)
        if j==26: place('tomb',11,9,22,14); place('obelisk',15,7,18,15)
        if j==27: path(VOID,4,17,1,25,6,34,6); bridge(25,3,3,7)
    elif j in (2,5,9,18,25,29,30):
        path(ROAD,3,16,23,16,11,32,4)
        oval(ROAD,16,11,9,8)
        if j in (2,30): ring('pillar' if j==30 else 'obelisk',16,11,7,12)
        if j==5: ring('rock',16,11,5); oval(STONE,16,11,4,4)
        if j==9: place('pillar',9,7,11,14,19,13,22,6); rect(STONE,11,4,10,9)
        if j in (18,25):
            room(7,2,18,14,'wse')
            place('pillar',10,6,10,12,22,6,22,12)
            place('chest',12,5,20,5)
        if j==29:
            path(ROAD,7,0,11,32,11)
            for x in range(4,31,4): place('obelisk',x,7,x,15)
        else: place('altar' if j!=30 else 'fire',16,10)
    elif j in (3,7,16,19,22):
        path(ROAD,3,0,14,9,13,19,9,33,13)
        if j==3:
            place('tent',9,6,22,7,17,18); place('fire',16,11)
            place('chest',6,8); place('crate',23,14,24,16)
        if j in (7,16):
            room(6,3,20,16,'wes' if j==7 else 'ns',EARTH)
            place('tent',10,7,22,7,10,16)
            place('torch',14,18,18,18); place('fire',16,10)
            place('crate',21,14,23,16)
        if j==19:
            room(15,3,12,10,'s',WOOD); place('bed',18,6,24,6); place('fire',20,9,8,12)
        if j==22:
            place('tent',5,6,14,7,25,6,11,18,24,18)
            place('cask',18,16,15,14,7,14,28,12); place('crate',19,7,8,5)
            place('fire',13,11,24,12)
    elif j in (4,10,12,14,21,23,28):
        path(ROAD,3,1,0,6,9,6,14,9,23)
        oval(ICE if j==12 else WATER,18,10,9,7)
        if j in (4,14,28):
            rect(EARTH,13,2,4,16)
            rect(EARTH,9,9,17,3)
            if j==4: oval(WATER,4,7,4,3); oval(WATER,28,19,6,3)
            if j==28: place('pillar',15,8,15,14,21,8,21,14)
        if j==10: bridge(7,11,8,3); place('fire',7,9); place('shroom',9,5,14,18,25,16,27,9,21,3)
        if j==12: place('spire',13,8,19,11,21,14,25,9)
        if j==21: place('palm',10,8,23,16); place('tent',21,3)
        if j==23: oval(ROAD,18,10,8,6); place('fountain',18,10); place('tent',11,6,24,16)
    else:
        path(ROAD,3,-1,19,12,16,17,9,24,5,32,7)
        if j in (11,15,20,24):
            path(ROCK,7,-2,4,9,9,12,4,24,-1)
            path(ROCK,6,15,23,23,14,29,16,34,13)
            if j==24: rect(STONE,4,6,8,7); place('crate',5,10,10,8,20,14,23,12)
            else: scatter('spire',14 if j==20 else 5,[EARTH,ROCK])
        if j==8: scatter('shroom',35,[EARTH],2.3)
    if b=='woods':
        scatter('tree',30,[EARTH],3.3)
        scatter('bush',26,[EARTH],1.8)
    if b=='snow': scatter('pine',24 if i!=5 else 5,[EARTH],2.7)
    scatter('rock',10 if b=='woods' else 19,[EARTH,ROCK],2.1)
    if b=='sand': scatter('bush',10,[EARTH],2.4)

def islands(i):
    rect(WATER,0,0,32,22)
    if i in (1,6):
        boat(12 if i==1 else 9,1,19)
        if i==6: boat(23,2,17); bridge(12,8,8,2); bridge(12,14,8,2)
        else: rect(WOOD,24,0,8,22); bridge(15,11,10,3); place('crate',26,4,28,5,28,15,26,18)
    if i in (2,9):
        rect(WOOD,0,14,32,8)
        for x in ([2,12,23] if i==2 else [3,21]):
            bridge(x,2,5,13)
            place('crate',x+3,6,x+1,12)
        if i==9: rect(WATER,2,7,7,3); rect(WOOD,7,3,10,3); boat(14,1,12)
        place('stall',8,18,22,18)
    if i in (3,5,7,8,10):
        oval(EARTH,14,11,12,8)
        oval(ROAD,14,11,9,5)
        if i==3: place('chest',14,11); ring('rock',14,11,4,6)
        if i==5: oval(STONE,12,10,6,6); place('fountain',12,10); place('torch',9,7,15,13)
        if i==7: oval(WATER,13,11,7,4); bridge(10,6,3,10)
        if i==8: room(7,5,14,12,'es'); place('crate',10,8,18,8); place('fire',14,12)
        if i==10: oval(STONE,16,11,8,7); ring('pillar',16,11,6); place('altar',16,11)
        bridge(23,10,10,3)
        scatter('palm',7,[EARTH,ROAD],3)
    if i==4:
        for x,y in [(5,6),(15,12),(26,6),(26,19),(5,19)]:
            oval(EARTH,x,y,5,4); place('palm',x-2,y)
        bridge(4,9,2,8); bridge(25,9,2,8); bridge(8,8,5,2); bridge(19,12,6,2)
        place('chest',16,11)
    scatter('rock',9,[WATER],3.4)

def caves(i):
    rect(ROCK,0,0,32,22)
    centers = [(8,7),(23,14),(6,17),(24,5)] if i%2==0 else [(6,12),(16,9),(26,11)]
    for x,y in centers: oval(EARTH,x,y,r.randint(5,7),r.randint(4,7))
    path(EARTH,6,-1,12,15,10,33,10)
    if i in (2,6,10):
        rect(STONE,1,9,30,4)
        for x in (6,22): rect(STONE,x,0,4,22)
        place('torch',6,8,22,8,10,14,26,14)
        place('crate',4,10,24,6,9,17)
        if i==6: path(WATER,5,14,-1,18,11,15,23); bridge(12,10,10,2)
        if i==10: room(10,3,12,16,'nwes'); place('chest',16,6)
    if i in (3,4,5,7):
        mat=LAVA if i in (3,5) else WATER if i==4 else VOID
        path(mat,5,14,0,17,8,14,15,18,23)
        if i==5: oval(LAVA,16,11,10,6); oval(STONE,16,11,5,4); rect(STONE,4,10,24,2); place('altar',16,11)
        else:
            bridge(11,9,10,3)
            if i==3: bridge(11,4,11,2); bridge(9,15,11,2)
            if i==4: oval(WATER,9,18,8,5)
            if i==7: place('altar',9,11,22,11)
    if i==9:
        oval(ROAD,16,11,6,6)
        ring('chest',16,11,4,6); place('fire',16,11)
    scatter('shroom' if i==1 else 'spire',23 if i in (1,8) else 5,[EARTH],2.4)
    scatter('rock',37,[ROCK],2)


def city(i):
    rect(STONE,0,0,32,22)
    path(ROAD,4,0,11,32,11)
    path(ROAD,4,16,0,16,22)
    if i in (1,2,4,5,8,9):
        offset=4 if i==9 else 0
        if i==5:
            rect(EARTH,0,0,32,22); path(ROAD,4,0,10,32,10)
        for x,y,w,h in [(1,1,10+offset,7),(21-offset,1,10+offset,7),(1,14,9+offset,7),(22-offset,14,9+offset,7)]:
            room(x,y,w,h,'s' if y==1 else 'n',WOOD)
            place('rack' if r.random()<.4 else 'crate',x+2.5,y+2.6)
            place(r.choice(['table','bed','cask','chest']),x+w-3,y+4)
        if i==1:
            place('fountain',16,11); place('stall',13,5,20,16,7,10,26,11)
        if i==2:
            rect(WATER,14,0,5,22); bridge(11,9,11,4); bridge(11,2,11,2)
            place('torch',12,14,20,8)
        if i==4:
            place('fire',14,8,19,16); place('crate',20,8,20,6,12,16); place('cask',12,13,20,13,22,8)
        if i==5:
            path(WATER,4,15,0,17,13,13,23)
            bridge(10,9,12,3); scatter('tree',5,[EARTH],2.5)
        if i==8:
            rect(WATER,0,8,32,6)
            rect(WOOD,11,7,4,8); rect(WOOD,21,7,3,8)
            place('stall',13,17,19,4,5,7,27,16)
        if i==9:
            for x,y in [(14,3),(18,8),(14,14),(18,19),(5,8),(28,13)]: place('torch',x,y)
    if i==3:
        for x,y in [(2,1),(14,3),(22,13),(8,13)]:
            room(x,y,8,7,'nswe',WOOD); place('fire',x+3,y+4); place('rock',x+6,y+2)
        scatter('rock',15,[STONE],2)
    if i==6:
        for x in [2,20]:
            for y in [1,13]:
                rect(EARTH,x,y,10,8)
                oval(WATER,x+5,y+4,3,2)
                place('tree',x+1,y+2,x+9,y+7)
        place('fountain',16,11); ring('bush',16,11,4,8)
    if i==7:
        rect(WALL,0,7,13,3); rect(WALL,19,7,13,3)
        for x in [4,21]:
            room(x,4,7,9,'ns',WOOD); place('chest',x+2,7)
        place('torch',13,7,19,7); place('crate',9,16,12,18,22,17); place('cask',6,16,25,18)
    if i==10:
        rect(EARTH,0,0,32,22)
        room(2,2,28,18,'sn',EARTH)
        path(ROAD,4,16,0,16,22)
        for x in [6,10,22,26]:
            for y in [6,11,16]: place('tomb',x,y)
        place('altar',16,7); place('torch',14,3,18,3)
        scatter('bush',20,[EARTH],2)

def dungeon(b,i):
    dark=b=='crypt'
    mat=STONE if dark else WOOD
    rect(VOID,0,0,32,22)
    if i in (1,2,4,5,9):
        room(1,1,30,20,'ns',mat)
    if i in (1,5,9):
        width=9 if i==1 else 8 if i==5 else 10
        for x in (1,31-width):
            for y in (1,11):
                room(x,y,width,10,'e' if x==1 else 'w',mat)
                if dark:
                    place('tomb' if i!=9 else 'chest',x+3,y+4,x+width-3,y+7)
                    place('torch',x+width/2,y+2)
                elif i==1 and x==1:
                    place('rack',x+3,y+2,x+6,y+2)
                    place('cask',x+4,y+7,x+6,y+7)
                else:
                    place('bed',x+2.5,y+4,x+width-2.5,y+4)
                    place('chest',x+width/2,y+8)
        if dark:
            if i==5:
                for y in (5,11,17): place('pillar',11,y,21,y)
                place('altar',16,11)
            elif i==1:
                ring('pillar',16,11,5); place('tomb',16,11)
            else:
                place('altar',16,6); place('torch',14,14,18,14)
        elif i==5:
            place('rug',16,10); place('table',16,10); place('fire',16,4)
        else:
            place('table',14,7,18,13); place('fire',15,16); place('torch',12,3,20,3)
    elif i==2:
        if dark:
            for x in range(1,30,6):
                for y in (1,14):
                    room(x,y,6,7,'s' if y==1 else 'n')
                    place('bed',x+2.5,y+3)
            place('torch',8,11,24,11); place('table',16,11)
        else:
            rect(STONE,2,2,28,18)
            for y in (5,10,15):
                place('rug',16,y)
                for x in (7,11,21,25): place('pillar',x,y)
            place('torch',14,4,18,4)
            place('chest',16,4)
    elif i==3:
        room(2,6,28,10,'we',mat); room(10,0,12,22,'nswe',mat)
        if dark:
            place('altar',16,11); ring('torch',16,11,4,4)
            place('tomb',5,11,27,11,16,3,16,19)
        else:
            place('rug',16,11); place('table',16,11)
            for y in (3,6,16,19):
                place('rack',13,y,19,y)
            for x in (5,8,24,27): place('rack',x,9,x,14)
    elif i==4:
        if dark:
            rect(WATER,2,7,28,3);rect(WATER,2,13,28,3)
            rect(WATER,14,2,4,18)
            for x in (7,22): bridge(x,6,3,11)
            bridge(13,10,6,3)
            place('torch',4,4,28,4,4,18,28,18)
        else:
            for x in (7,16,25):
                place('rug',x,11)
                for y in (5,9,13,17): place('table',x,y)
            for x in (11,21): place('torch',x,5,x,17)
    elif i==6:
        room(0,7,32,8,'we',mat)
        for x in (1,19):
            room(x,1,12,20,'we',mat)
            for y in (5,17):
                place('pillar' if dark else 'rack',x+3,y,x+9,y)
            place('tomb' if dark else 'altar',x+6,11)
        if not dark: place('spire',15,9,17,13)
    elif i==7:
        room(1,2,30,18,'we',STONE)
        if dark:
            oval(LAVA,16,10,9,7); oval(STONE,16,10,5,4)
            rect(STONE,5,9,22,3); place('altar',16,10)
            place('pillar',5,6,27,6,5,16,27,16)
        else:
            for x in (1,23):
                for y in (2,13):
                    room(x,y,8,7,'s' if y==2 else 'n',WOOD)
                    place('crate',x+3,y+4,x+5,y+5)
            place('fountain',16,11); place('tree',11,6,21,16)
    elif i==8:
        room(1,4,30,14,'we',mat)
        room(18,1,12,20,'nw',mat)
        if dark:
            place('tomb',24,11); ring('torch',24,11,5,6)
            for x in (5,10,15): place('pillar',x,7,x,15)
        else:
            for x in (4,8,12,16):
                for y in (6,8,14,16): place('cask',x,y)
            place('table',24,11); place('crate',21,6,26,6)
    elif i==10:
        room(7,1,18,20,'ns',STONE)
        if dark:
            oval(VOID,16,11,7,7); oval(STONE,16,11,4,4)
            rect(STONE,15,2,2,18)
            ring('spire',16,11,3,4); place('altar',16,11)
        else:
            place('altar',16,4)
            for y in (8,11,14,17):
                place('table',12,y,20,y)
            place('torch',11,5,21,5,11,19,21,19)

def modern(b,i):
    space=b=='space'
    rect(VOID if space else ASPHALT,0,0,32,22)
    if (not space and i in (1,3,8,10)) or (space and i==3):
        rect(ASPHALT,0,0,32,22)
        for x in (0,21):
            for y in (0,16): rect(STONE,x,y,11,6)
        for x in range(0,32,3):
            if 11<=x<=21:continue
            markings.append((x,11,x+1.8,11,GOLD))
        for x in (9,22):
            for y in range(7,16): markings.append((x,y,x+1.2,y,BONE))
        if i==3 and not space:
            for x in (3,7,25,29): place('pillar',x,7,x,15)
            place('car',3,3,26,4,20,8,16,18,6,19)
        elif i==8:
            for x in (1,21):
                room(x,1,10,6,'s'); room(x,15,10,6,'n')
            place('tree',7,8,23,13,9,14,25,9)
            place('car',13,5,18,17)
        elif i==10:
            room(0,0,22,14,'se',STEEL)
            place('car',4,5,8,5,15,9,29,15); place('crate',16,4,18,4,6,11)
        else:
            place('car',13,4,18,16,24,10,6,12)
            for x in (9,23):
                place('console',x,4,x,18)
                if space:
                    place('vat',x,7,x,15)
                    for y in (5,17): markings.append((x-5,y,x+4,y,accent))
            if not space: place('tree',4,4,29,4,29,19,4,19)
        return
    if not space and i in (2,6):
        for y in ([3,15] if i==2 else [2,9,16]):
            rect(STEEL,0,y,32,4)
            for row in (y+1,y+3): markings.append((0,row,32,row,IRON))
            for x in range(32): markings.append((x,y+.5,x,y+3.5,INK))
        room(5,3,24,4,'sew',STEEL)
        if i==6: room(0,16,19,4,'nwe',STEEL)
        for x in (4,12,20,28):
            place('pillar',x,11 if i==2 else 14)
        place('console',24,9,7,13);place('crate',10,10,14,13)
        return
    if space and i==7:
        rect(EARTH,0,0,32,22); oval(ROAD,18,10,10,8)
        room(3,4,10,12,'e',STEEL)
        place('vat',6,8,6,13);place('console',10,6)
        scatter('rock',21,[EARTH],2.4); scatter('spire',8,[ROAD],2.8)
        return
    mat=STEEL if space else STONE
    room(1,1,30,20,'nswe',mat)
    if i in (1,10):
        oval(VOID,16,11,10,9); oval(STEEL,16,11,6,6)
        rect(STEEL,3,10,26,2); rect(STEEL,15,3,2,16)
        place('altar',16,11); ring('vat' if i==1 else 'spire',16,11,4,4 if i==1 else 8)
        place('console',5,6,27,6,5,16,27,16)
    elif i in (2,6):
        for x in (1,22):
            room(x,2,9,18,'we',STEEL)
            place('console',x+4,5,x+4,16)
        if i==2: scatter('crate',19,[STEEL],2.3)
        else:
            rect(VOID,10,1,12,6); rect(VOID,10,15,12,6)
            for x in (12,20): place('vat',x,8,x,14)
    elif i==5 and space:
        rect(VOID,1,1,30,3)
        rect(WALL,1,4,30,1)
        for x in (5,10,16,22,27): place('console',x,7)
        place('vat',6,16,26,16); place('altar',16,13)
    elif not space and i in (4,7):
        for x in (5,11,19,26):
            for y in (5,15): place('crate',x,y,x+2,y,x,y+2)
        if i==7: rect(ASPHALT,1,9,30,4); place('car',15,6,15,16)
        else: place('pillar',10,11,24,11)
    else:
        for x in (2,12,22):
            for y in (1,13):
                room(x,y,8,8,'s' if y==1 else 'n',mat)
                item=('rack' if i==8 else 'vat' if i==4 else 'bed') if space else ('bed' if i==5 else 'table')
                place(item,x+2.5,y+4,x+5.5,y+4) if item in ('bed','vat') else place(item,x+4,y+4)
        place('console',10,11,22,11)
        if space: place('vat',5,11,27,11)

if __name__ == '__main__':
    (ROOT/'thumbs').mkdir(parents=True,exist_ok=True)
    for category in PALETTES:
        for i in range(1,11):
            if len(sys.argv)>1 and '--walls-only' not in sys.argv and category+'-'+str(i) not in sys.argv[1:]: continue
            render(category,i)
    if len(sys.argv)==1 or '--walls-only' in sys.argv:
        (ROOT.parents[2]/'electron/battlemap-walls.json').write_text(json.dumps(wall_masks,indent=2)+'\n',encoding='utf8')
