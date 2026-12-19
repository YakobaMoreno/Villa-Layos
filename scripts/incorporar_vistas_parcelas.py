"""Publica en recursos locales las vistas preparadas y genera perfiles SVG/PDF.

Ejecutar con el Python que contiene ReportLab. No regenera análisis ni informes originales.
"""
import html
import json
import math
import shutil
from pathlib import Path
from reportlab.pdfgen import canvas
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape

ROOT = Path(__file__).resolve().parents[1]
STAGING = ROOT / 'tmp/vistas-parcelas'


def add_return_link(text, parcel_id):
    text = text.replace('</head>', '<link rel="stylesheet" href="../viewer-navigation.css?v=1">\n</head>', 1)
    link = f'<a id="return-to-parcel" href="../../../index.html?parcela={html.escape(parcel_id, quote=True)}#ficha" target="_self"><span aria-hidden="true">×</span> Volver a la ficha</a>'
    return text.replace('<body>', '<body>\n' + link, 1)


def ranges(data):
    points = [p for line in data['profiles'] for p in line['points']]
    x = math.ceil(max(p['distance'] for p in points) / 5) * 5
    lo = math.floor(min(p['z'] for p in points) * 2) / 2 - .5
    hi = math.ceil(max(p['z'] for p in points) * 2) / 2 + .5
    return x, lo, hi


def graph(data, profile):
    xmax, lo, hi = ranges(data)
    x0, y0, w, h = 75, 35, 840, 240
    tr = lambda p: (x0 + p['distance']/xmax*w, y0+h - (p['z']-lo)/(hi-lo)*h)
    ticks = []
    for i in range(6):
        z = lo + (hi-lo)*i/5
        y = y0+h-i*h/5
        ticks.append(f'<path d="M{x0},{y}H{x0+w}" stroke="#d5dedf"/><text x="65" y="{y+4}" text-anchor="end">{z:.1f}</text>')
    for d in range(0, xmax+1, 5):
        x = x0+d/xmax*w
        ticks.append(f'<path d="M{x},{y0}V{y0+h}" stroke="#e1e7e7"/><text x="{x}" y="296" text-anchor="middle">{d}</text>')
    poly = ' '.join(f'{x:.2f},{y:.2f}' for x,y in map(tr,profile['points']))
    dots = ''.join(f'<circle cx="{x:.2f}" cy="{y:.2f}" r="3"/>' for x,y in map(tr,profile['points']))
    ve = h/(hi-lo)/(w/xmax)
    return f'''<svg viewBox="0 0 960 330" role="img" aria-label="Perfil {profile['name']}">
    <rect x="75" y="35" width="840" height="240" fill="#f6f9f8"/>
    <g font-size="13" fill="#425857">{''.join(ticks)}<text x="75" y="20">Cota (m)</text><text x="915" y="320" text-anchor="end">Distancia horizontal (m)</text></g>
    <polyline points="{poly}" fill="none" stroke="#176a53" stroke-width="2.5"/><g fill="#176a53">{dots}</g>
    <line class="cursor" x1="75" x2="75" y1="35" y2="275" stroke="#d23b58" visibility="hidden"/>
    </svg><p class="muted">Misma escala en ambos perfiles de esta parcela. Exageración vertical del gráfico: {ve:.1f}×. Puntos: muestras originales de Profile tool; líneas: unión entre muestras.</p>'''


def pdf(data, path):
    c = canvas.Canvas(str(path),pagesize=landscape(A4))
    c.setTitle(data['name'] + ' - perfiles Profile tool')
    xmax, lo, hi = ranges(data)
    for i, line in enumerate(data['profiles']):
        name = line['name']
        c.setFillColor(colors.HexColor('#173b37')); c.rect(0,535,842,60,fill=1,stroke=0)
        c.setFillColor(colors.white); c.setFont('Helvetica-Bold',19);c.drawString(35,560,data['name']+' - perfil '+name)
        c.setFont('Helvetica',9);c.drawString(35,543,f"Catastro {data['reference']} | Profile tool 4.3.4 | MDT02 de 2 m | {i+1}/2")
        c.setFillColor(colors.HexColor('#173b37'));c.setFont('Helvetica-Bold',11)
        length,delta=line['length'],line['delta']
        c.drawString(65,506,f"Longitud: {length:.2f} m     Cambio de cota: {delta:+.2f} m     Pendiente entre extremos: {delta/length*100:+.1f}%")
        x0,y0,w,h=65,235,710,240
        def tr(p):return x0+p['distance']/xmax*w,y0+(p['z']-lo)/(hi-lo)*h
        c.setFont('Helvetica',8)
        for j in range(6):
            y=y0+j*h/5;z=lo+(hi-lo)*j/5
            c.setStrokeColor(colors.HexColor('#d5dedf'));c.line(x0,y,x0+w,y)
            c.drawRightString(x0-8,y-3,f'{z:.1f}')
        for d in range(0,xmax+1,5):
            x=x0+d/xmax*w;c.setStrokeColor(colors.HexColor('#e1e7e7'));c.line(x,y0,x,y0+h);c.drawCentredString(x,y0-14,str(d))
        c.drawString(x0,y0+h+10,'Cota (m)');c.drawRightString(x0+w,y0-30,'Distancia horizontal (m)')
        c.setStrokeColor(colors.HexColor('#176a53'));c.setFillColor(colors.HexColor('#176a53'));c.setLineWidth(1.7)
        for a,b in zip(line['points'],line['points'][1:]):c.line(*tr(a),*tr(b))
        for p in line['points']:c.circle(*tr(p),2,fill=1,stroke=0)
        # Croquis en coordenadas UTM, sin invertir el norte ni deformar la planta.
        points=data['polygon'];xs=[p[0] for p in points];ys=[p[1] for p in points]
        scale=min(205/(max(xs)-min(xs)),130/(max(ys)-min(ys)))
        xy=lambda p:(70+(p[0]-min(xs))*scale,55+(p[1]-min(ys))*scale)
        c.setStrokeColor(colors.HexColor('#da1846'));c.setLineWidth(1.4)
        for a,b in zip(points,points[1:]+points[:1]):c.line(*xy(a),*xy(b))
        for j,section in enumerate(data['sections']):
            c.setStrokeColor(colors.HexColor('#176a53' if j==i else '#a7b8b2'));c.setLineWidth(2 if j==i else 1);c.line(*xy(section[0]),*xy(section[1]))
            for label,p in zip(('A' if j==0 else 'B',"A'" if j==0 else "B'"),section):c.drawString(xy(p)[0]+3,xy(p)[1]+3,label)
        c.drawString(65,195,'Norte: +Y')
        c.setFillColor(colors.HexColor('#314642'));c.setFont('Helvetica-Bold',10);c.drawString(340,184,'Lectura y límites')
        c.setFont('Helvetica',9)
        notes=[f"Inicio: {line['points'][0]['z']:.2f} m; final: {line['points'][-1]['z']:.2f} m; {len(line['points'])} muestras.",
               f"Exageración vertical del gráfico: {h/(hi-lo)/(w/xmax):.1f}x; igual en ambas páginas.",
               'A-A: dirección del plano general ajustado. B-B: sección perpendicular.',
               'Lectura del píxel MDT02 con Profile tool, sin suavizado adicional.',
               'Puede diferir del perfil bilineal del informe original por el muestreo.',
               'Más decimales y una curva más clara no aumentan la precisión.',
               'Criba preliminar. Requiere levantamiento topográfico para proyectar.']
        for j,note in enumerate(notes):c.drawString(340,165-j*16,note)
        c.setFont('Helvetica',7);c.drawString(35,20,'Fuente: MDT02 IGN/CNIG CC-BY 4.0 scne.es y Dirección General del Catastro. Geometría y altimetría originales conservadas.')
        c.showPage()
    c.save()


def main():
    file=ROOT/'data/project-data.json';data=json.loads(file.read_text())
    manifest=json.loads((STAGING/'manifest.json').read_text())
    if {r['id'] for r in manifest}!={p['id'] for p in data['parcels']}:
        raise ValueError('El lote debe contener exactamente todas las parcelas de la app')
    backup=ROOT/'outputs/vistas-parcelas/antes';backup.mkdir(parents=True,exist_ok=True)
    for parcel in data['parcels']:
        pid=parcel['id'];src=STAGING/pid;d=json.loads((src/'profiles.json').read_text())
        if d['reference']!=parcel['topography']['reference']:raise ValueError('Referencia cruzada')
        dest=ROOT/'assets/3d'/pid
        if dest.exists() and not (backup/pid).exists():shutil.copytree(dest,backup/pid)
        shutil.copytree(src/'3d',dest,dirs_exist_ok=True)
        # Una única copia de las bibliotecas comunes para las veinte escenas.
        shared=ROOT/'assets/3d/shared';shared.mkdir(exist_ok=True)
        for item in list(dest.iterdir()):
            if item.name in ('threejs','Qgis2threejs.js','Qgis2threejs.css','Qgis2threejs.png'):
                target=shared/item.name
                if item.is_dir():shutil.copytree(item,target,dirs_exist_ok=True);shutil.rmtree(item)
                else:shutil.copyfile(item,target);item.unlink()
        text=(dest/'index.html').read_text()
        for name in ('threejs/','Qgis2threejs.js','Qgis2threejs.css','Qgis2threejs.png'):
            text=text.replace('./'+name,'../shared/'+name)
        text=add_return_link(text,pid)
        (dest/'index.html').write_text(text)
        out=ROOT/'assets/profiles'/pid;out.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(src/'profiles.csv',out/'profiles.csv')
        cards=[]
        for idx,line in enumerate(d['profiles']):
            label="A-A’ · dirección del plano general" if idx==0 else "B-B’ · sección transversal"
            cards.append(f'''<section data-profile="{idx}"><h2>{label}</h2><p>Longitud <strong>{line['length']:.2f} m</strong> · cambio de cota <strong>{line['delta']:+.2f} m</strong> · pendiente entre extremos <strong>{line['delta']/line['length']*100:+.1f}%</strong></p>{graph(d,line)}<output aria-live="polite">Mueve el puntero por el gráfico para consultar las muestras.</output></section>''')
        xmax,lo,hi=ranges(d)
        payload=json.dumps({'profiles':d['profiles'],'xmax':xmax},ensure_ascii=False).replace('<','\\u003c')
        page=f'''<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{html.escape(d['name'])} · Perfiles del terreno</title><link rel="stylesheet" href="../profiles.css"><main><header><p>VILLA LAYOS · PROFILE TOOL 4.3.4</p><h1>{html.escape(d['name'])} · Perfiles del terreno</h1><p>Referencia {d['reference']} · MDT02 de 2 m · muestras sin suavizado</p><nav><a href="profiles.pdf" target="_blank">Descargar PDF</a><a href="profiles.csv" download>Descargar CSV</a><a href="../../3d/{pid}/index.html" target="_blank">Abrir vista 3D</a></nav></header>{''.join(cards)}<aside><strong>Interpretación:</strong> A-A’ sigue la dirección del plano general; B-B’ es perpendicular. La pendiente indicada une los extremos y no describe todos los tramos. La identificación del píxel puede diferir del perfil bilineal del informe original. Los gráficos tienen la misma escala dentro de esta parcela, y exageración vertical indicada. Estudio preliminar; no sustituye levantamiento profesional.</aside><footer>MDT02 IGN/CNIG CC-BY 4.0 scne.es · Dirección General del Catastro.</footer></main><script type="application/json" id="profile-data">{payload}</script><script src="../profiles.js"></script></html>'''
        (out/'index.html').write_text(page)
        pdf(d,out/'profiles.pdf')
        parcel['topography'].update(viewer3d=f'assets/3d/{pid}/index.html',profiles=f'assets/profiles/{pid}/index.html',profilesPdf=f'assets/profiles/{pid}/profiles.pdf')
        print('INCORPORADA',pid)
    # Mantener exactamente el formato del resto del archivo y las decisiones previas.
    original=file.read_text()
    old=json.loads(original)
    for a,b in zip(old['parcels'],data['parcels']):
        marker='"report": '+json.dumps(a['topography']['report'])+','
        additions=[]
        for key in ('viewer3d','profiles','profilesPdf'):
            value=b['topography'][key]
            if key in a['topography']:
                previous=json.dumps(key)+': '+json.dumps(a['topography'][key])
                original=original.replace(previous,json.dumps(key)+': '+json.dumps(value),1)
            else:
                additions.append('        '+json.dumps(key)+': '+json.dumps(value)+',')
        if additions:
            original=original.replace(marker,marker+'\n'+'\n'.join(additions),1)
    if json.loads(original)!=data:raise ValueError('La incorporación ha cambiado datos ajenos')
    file.write_text(original)


if __name__=='__main__':main()
