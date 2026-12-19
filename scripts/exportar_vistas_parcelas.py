"""Ejecutar con QGIS --code: exporta 3D y muestrea con Profile tool sin alterar originales.

VILLA_PARCEL_IDS permite limitar la ejecución a IDs separados por comas.
Los resultados se preparan en tmp/vistas-parcelas antes de incorporarlos a la app.
"""
import csv
import json
import math
import os
import traceback
from pathlib import Path

from qgis.core import (
    QgsApplication, QgsProject, QgsRasterLayer, QgsVectorLayer, QgsMapSettings,
    QgsCoordinateReferenceSystem, QgsRectangle, QgsFillSymbol, QgsSingleSymbolRenderer,
    QgsRasterShader, QgsColorRampShader, QgsSingleBandPseudoColorRenderer,
    QgsFeature, QgsGeometry, QgsPointXY, QgsPalLayerSettings, QgsTextFormat,
    QgsVectorLayerSimpleLabeling,
)
from qgis.gui import QgsMapTool
from qgis.utils import iface
from qgis.PyQt.QtCore import QSize, QTimer
from qgis.PyQt.QtGui import QColor
from Qgis2threejs.core.exportsettings import ExportSettings
from Qgis2threejs.core.export.export import ThreeJSExporter
from profiletool.tools.dataReaderTool import DataReaderTool

ROOT = Path(os.environ.get('VILLA_LAYOS_ROOT', Path.cwd())).resolve()
OUT = ROOT / 'tmp/vistas-parcelas'


def export_parcel(parcel, folder):
    metrics = json.loads((folder / 'metricas.json').read_text())
    project = QgsProject.instance()
    project.clear()
    project.setCrs(QgsCoordinateReferenceSystem('EPSG:25830'))
    dem = QgsRasterLayer(str(folder / 'mdt02_recorte_100m.tif'), 'MDT02 IGN - elevación')
    boundary = QgsVectorLayer(str(folder / 'topografia.gpkg') + '|layername=parcela_catastro', 'Lindero catastral', 'ogr')
    contours = QgsVectorLayer(str(folder / 'topografia.gpkg') + '|layername=curvas_0_5m', 'Curvas cada 0,5 m', 'ogr')
    for layer in (dem, boundary, contours):
        if not layer.isValid() or layer.crs().authid() != 'EPSG:25830':
            raise ValueError(f'Capa o CRS incorrecto: {layer.name()}')
        project.addMapLayer(layer)
    if boundary.featureCount() != 1:
        raise ValueError('Se esperaba una única parcela')
    ring = next(boundary.getFeatures()).geometry()
    if not ring.isGeosValid():
        raise ValueError('Geometría catastral inválida')
    boundary.setRenderer(QgsSingleSymbolRenderer(QgsFillSymbol.createSimple({
        'color': '255,255,255,0', 'outline_color': '#da1846', 'outline_width': '1.1',
    })))
    contours.renderer().symbol().setColor(QColor('#795d41'))
    contours.renderer().symbol().setWidth(0.18)
    shader = QgsRasterShader()
    ramp = QgsColorRampShader()
    ramp.setColorRampType(QgsColorRampShader.Interpolated)
    lo, hi = metrics['z_min'] - 3, metrics['z_max'] + 3
    ramp.setColorRampItemList([
        QgsColorRampShader.ColorRampItem(lo, QColor('#65b4db')),
        QgsColorRampShader.ColorRampItem((lo + hi) / 2, QColor('#f0eeb4')),
        QgsColorRampShader.ColorRampItem(hi, QColor('#bf855e')),
    ])
    shader.setRasterShaderFunction(ramp)
    dem.setRenderer(QgsSingleBandPseudoColorRenderer(dem.dataProvider(), 1, shader))
    axes = QgsVectorLayer('LineString?crs=EPSG:25830&field=perfil:string', 'Secciones A-A y B-B', 'memory')
    for label, key in [('A-A', 'long_line'), ('B-B', 'cross_line')]:
        feature = QgsFeature(axes.fields())
        feature['perfil'] = label
        feature.setGeometry(QgsGeometry.fromPolylineXY([QgsPointXY(*p) for p in metrics[key]]))
        axes.dataProvider().addFeatures([feature])
    axes.updateExtents()
    axes.renderer().symbol().setColor(QColor('#176a53'))
    axes.renderer().symbol().setWidth(0.65)
    labels = QgsPalLayerSettings()
    labels.fieldName = 'perfil'
    labels.enabled = True
    fmt = QgsTextFormat()
    fmt.setSize(11)
    fmt.setColor(QColor('#124d3c'))
    labels.setFormat(fmt)
    axes.setLabeling(QgsVectorLayerSimpleLabeling(labels))
    axes.setLabelsEnabled(True)
    project.addMapLayer(axes)
    extent = boundary.extent().buffered(15)
    side = max(extent.width(), extent.height())
    center = extent.center()
    extent = QgsRectangle(center.x()-side/2, center.y()-side/2, center.x()+side/2, center.y()+side/2)
    if not dem.extent().contains(extent):
        raise ValueError('El MDT no cubre toda la vista 3D')
    ms = QgsMapSettings()
    ms.setDestinationCrs(project.crs())
    ms.setOutputSize(QSize(1024, 1024))
    ms.setExtent(extent)
    ms.setLayers([axes, boundary, contours, dem])
    canvas = iface.mapCanvas()
    canvas.setDestinationCrs(project.crs())
    canvas.setLayers([axes, boundary, contours, dem])
    canvas.setExtent(extent)
    tool = QgsMapTool(canvas)
    reader = DataReaderTool()
    profiles = []
    for label, key in [('A-A', 'long_line'), ('B-B', 'cross_line')]:
        result = reader.dataRasterReaderTool(iface, tool, {'layer': dem, 'band': 1}, metrics[key], 'full')
        points = [{'distance': float(d), 'z': float(z), 'x': float(x), 'y': float(y)}
                  for d, z, x, y in zip(result['l'], result['z'], result['x'], result['y'])]
        if len(points) < 2 or not all(math.isfinite(p['z']) and -1000 < p['z'] < 9000 for p in points):
            raise ValueError('Perfil sin cobertura o con NoData')
        profiles.append({'name': label, 'points': points, 'length': points[-1]['distance'],
                         'delta': points[-1]['z'] - points[0]['z']})
    dest = OUT / parcel['id']
    dest.mkdir(parents=True, exist_ok=True)
    profile_data = {'id': parcel['id'], 'name': parcel['name'], 'reference': metrics['reference'],
                    'gridM': 2, 'plugin': 'Profile tool 4.3.4',
                    'method': 'dataRasterReaderTool(full): identificación de píxel del MDT02, sin suavizado; segmentos adaptados a la malla.',
                    'profiles': profiles,
                    'polygon': [[v['x'], v['y']] for v in metrics['vertices']],
                    'sections': [metrics['long_line'], metrics['cross_line']]}
    (dest / 'profiles.json').write_text(json.dumps(profile_data, ensure_ascii=False, indent=2))
    with (dest / 'profiles.csv').open('w', newline='') as f:
        w = csv.writer(f, lineterminator='\n')
        w.writerow(['perfil', 'distancia_m', 'cota_m', 'x_utm30', 'y_utm30'])
        for profile in profiles:
            for p in profile['points']:
                w.writerow([profile['name'], p['distance'], p['z'], p['x'], p['y']])
    settings = ExportSettings()
    settings.initialize(ms, requiresJsonSerializable=True)
    settings.localMode = True
    settings.setTitle(parcel['name'] + ' - terreno 3D')
    settings.setHeaderLabel(parcel['name'] + ' · MDT02 de 2 m · relieve real (×1)')
    settings.setFooterLabel('Criba preliminar. IGN/CNIG CC-BY 4.0 · Catastro. Arrastrar para girar; rueda para acercar.')
    settings.setSceneProperties({'lineEdit_zFactor': '1', 'comboBox_xyShift': True})
    settings.updateLayers()
    settings.getLayer(dem.id()).visible = True
    exporter = ThreeJSExporter(settings=settings, progress=lambda *a, **k: None)
    exporter.export(str(dest / '3d/index.html'))
    html = (dest / '3d/index.html').read_text()
    marker = '  // all associated files have been loaded\n'
    if marker not in html:
        raise ValueError('Plantilla 3D inesperada')
    z = (metrics['z_min'] + metrics['z_max']) / 2
    html = html.replace(marker, marker + f'  app.camera.position.set(0, {-side*1.1}, {z+side});\n'
                        f'  app.controls.target.set(0, 0, {z});\n  app.controls.update();\n  app.render();\n')
    (dest / '3d/index.html').write_text(html)
    return {'id': parcel['id'], 'reference': metrics['reference'], 'profiles': len(profiles),
            'sampleCounts': [len(p['points']) for p in profiles], 'source': str(folder.relative_to(ROOT))}


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / 'error.txt').unlink(missing_ok=True)
    refs = {}
    for f in (ROOT / 'Parcelas').rglob('metricas.json'):
        ref = json.loads(f.read_text())['reference']
        if ref in refs:
            raise ValueError('Referencia repetida: ' + ref)
        refs[ref] = f.parent
    selected = os.environ.get('VILLA_PARCEL_IDS', '').split(',')
    parcels = json.loads((ROOT / 'data/project-data.json').read_text())['parcels']
    rows = []
    for p in parcels:
        if selected != [''] and p['id'] not in selected:
            continue
        result = export_parcel(p, refs[p['topography']['reference']])
        rows.append(result)
        (OUT / 'manifest.json').write_text(json.dumps(rows, ensure_ascii=False, indent=2))
        print('EXPORTADA', p['id'], result['sampleCounts'], flush=True)


def run():
    try:
        main()
    except Exception:
        OUT.mkdir(parents=True, exist_ok=True)
        (OUT / 'error.txt').write_text(traceback.format_exc())
        traceback.print_exc()
    finally:
        iface.mapCanvas().setLayers([])
        QgsProject.instance().clear()
        QTimer.singleShot(0, QgsApplication.quit)


QTimer.singleShot(0, run)
