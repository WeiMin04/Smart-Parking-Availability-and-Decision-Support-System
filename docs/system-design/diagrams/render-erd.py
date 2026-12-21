"""Render the PlantUML schema with explicit, nonintersecting relationship lanes."""
from pathlib import Path
import re
from html import escape

root = Path(__file__).parent
model = (root / 'erd.puml').read_text()
fields = {name: re.findall(r'^  ([ *]) (\w+) : (\w+)(?: <<([^>]+)>>)?', body, re.M)
          for name, body in re.findall(r'entity (\w+) \{(.*?)\n}', model, re.S)}
edges = {(a,b): (card,stroke) for a,card,stroke,b in
         re.findall(r'^(\w+) (\|[o|])(--|\.\.)o\{ (\w+)', model, re.M)}
svg = []
navy, teal, blue, orange = '#142e49', '#126763', '#335b8e', '#a4530a'
width = 400
boxes = {}
paths = []

def text(x,y,value,size=16,color=navy,bold=False,anchor='start'):
    svg.append(f'<text x="{x}" y="{y}" fill="{color}" font-size="{size}" font-weight="{700 if bold else 400}" text-anchor="{anchor}">{escape(value)}</text>')

def table(name,x,y,color=teal):
    h = 52 + 23*len(fields[name])
    boxes[name] = (x,y,h)
    svg.append(f'<rect x="{x}" y="{y}" width="{width}" height="{h}" rx="8" fill="white" stroke="{color}" stroke-width="2"/>')
    svg.append(f'<rect x="{x}" y="{y}" width="{width}" height="38" rx="6" fill="{color}"/>')
    text(x+14,y+26,name,20,'white',True)
    for i,(req,col,typ,key) in enumerate(fields[name]):
        baseline = y+60+i*23
        if i%2:
            svg.append(f'<rect x="{x+2}" y="{baseline-17}" width="396" height="23" fill="#edf4f8"/>')
        text(x+9,baseline,req,15,color,True)
        text(x+23,baseline,col,16,navy,'PK' in key)
        text(x+258,baseline,typ,14,'#3e5970')
        text(x+390,baseline,key.replace(', ','/'),14,color,True,'end')
    return y+h

def link(parent,child,points):
    card,style=edges.pop((parent,child))
    color = orange if style=='..' else '#365f7d'
    dash = 'stroke-dasharray="8 6"' if style=='..' else ''
    coords=' '.join(f'{x},{y}' for x,y in points)
    svg.append(f'<polyline points="{coords}" stroke="{color}" stroke-width="2.5" fill="none" {dash}/>')
    for (x,y),(u,v) in zip(points,points[1:]):
        assert (x==u) != (y==v)
        paths.append((min(x,u),min(y,v),max(x,u),max(y,v),parent,child))
    for (x,y),(u,v),label in [(points[0],points[1],'1' if card=='||' else '0..1'),(points[-1],points[-2],'0..*')]:
        cx=x+(30 if u>x else -30 if u<x else 0)
        cy=y+(20 if v>y else -20 if v<y else 0)
        if x == u:
            text(cx+9,cy+5,label,16,color,True)
        else:
            text(cx,cy-7,label,16,color,True,'middle')

text(36,43,'Parkwise  /  Relational schema',30,navy,True)
text(36,80,'*  Required field       PK  Primary key       FK  Foreign key       UK  Unique key       1  Exactly one       0..1  Optional       0..*  Zero or more',18)
text(36,112,'Solid lines represent MySQL foreign keys. The dashed line connects each tariff snapshot to its original rate when that rate still exists.',17)
left,mid,right=36,616,1196
y=226
shared=['interaction_logs','saved_malls','notifications','situation_reports','trip_plans']
for name in shared:
    y=table(name,mid,y)+24
table('users',left,485,navy)
table('malls',right,485,navy)
table('password_reset_tokens',left,987)
table('mall_events',right,987)
for i,name in enumerate(shared):
    port=535+48*i
    lane=498+22*(2-abs(2-i))
    if i==2: lane=550
    for parent,x,turn,end in [('users',436,lane,mid),('malls',right,1632-lane,mid+width)]:
        fk = 'user_id' if parent=='users' else 'mall_id'
        dest = boxes[name][1]+54+23*next(j for j,f in enumerate(fields[name]) if f[1]==fk)
        link(parent,name,[(x,port),(turn,port),(turn,dest),(end,dest)])
link('malls','users',[(1396,485),(1396,166),(236,166),(236,485)])
text(816,154,'users.usual_mall_id',16,blue,True,'middle')
for parent,child,x in [('users','password_reset_tokens',236),('malls','mall_events',1396)]:
    link(parent,child,[(x,485+boxes[parent][2]),(x,987)])
y+=48
bottom=table('parking_rates',mid,y,blue)
table('parking_rate_sources',left,y,blue)
table('parking_rate_steps',left,y+380,blue)
table('parking_facilities',right,y,blue)
table('parking_rate_history',right,y+380,orange)
link('malls','parking_facilities',[(1596,580),(1660,580),(1660,y-45),(1396,y-45),(1396,y)])
for parent,x,end in [('parking_rate_sources',436,mid),('parking_facilities',right,mid+width)]:
    port = y + (100 if parent=='parking_rate_sources' else 77)
    link(parent,'parking_rates',[(x,port),(end,port)])
link('parking_rates','parking_rate_steps',[(mid,y+460),(436,y+460)])
link('parking_rates','parking_rate_history',[(mid+width,y+460),(right,y+460)])
assert not edges and set(boxes)==set(fields)
for i,(x,y,u,v,a,b) in enumerate(paths):
    for l,t,r,d,c,e in paths[:i]:
        if (a,b)!=(c,e):
            assert u<l or r<x or v<t or d<y, (a,b,c,e)
    for name,(l,t,h) in boxes.items():
        assert u<=l or x>=l+width or v<=t or y>=t+h, (a,b,name)
height=bottom+36
header=f'<svg xmlns="http://www.w3.org/2000/svg" width="1700" height="{height}" viewBox="0 0 1700 {height}" font-family="DejaVu Sans, sans-serif"><title>Parkwise relational schema</title><rect width="100%" height="100%" fill="white"/>'
(root/'erd.svg').write_text('\n'.join([header,*svg,'</svg>'])+'\n')
