# Vistas 3D y perfiles de las parcelas

La ficha de cada parcela y la tabla Topografía enlazan al visor 3D y a los perfiles. Los perfiles incluyen consulta de muestras con el puntero, PDF de dos páginas y CSV. Los informes topográficos originales se conservan.

El 3D usa Qgis2threejs 2.10.2, relieve sin exageración vertical y textura de linderos, curvas y secciones. Profile tool 4.3.4 obtiene las muestras con `dataRasterReaderTool(full)`. Esta lectura de píxel puede diferir de la interpolación bilineal de los informes anteriores. Las escalas son comunes a las dos secciones de cada parcela; la exageración vertical se indica en cada gráfico. La malla de origen sigue siendo de 2 m y estos productos no sustituyen un levantamiento profesional.

## Regeneración local

Desde la raíz del proyecto, ejecutar QGIS 3.44 con `PROJ_DATA=/Applications/QGIS.app/Contents/Resources/qgis/proj`, `QT_QPA_PLATFORM=offscreen` y `VILLA_LAYOS_ROOT="$PWD"`, pasando `--noplugins --code "$PWD/scripts/exportar_vistas_parcelas.py"`. Requiere los dos complementos instalados en el perfil de QGIS. `VILLA_PARCEL_IDS` limita el lote a IDs separados por comas. La preparación queda en `tmp/vistas-parcelas`; `manifest.json` enumera las parcelas completadas y `error.txt`, si existe, indica un fallo.

Después de verificar un lote completo, ejecutar `scripts/incorporar_vistas_parcelas.py` con un Python que tenga ReportLab. Genera los recursos de la app, conserva una copia previa en `outputs/vistas-parcelas/antes` y actualiza únicamente los enlaces de cada parcela. Las bibliotecas 3D se comparten para evitar veinte copias. Se conserva la licencia de Qgis2threejs y la de three.js junto a los recursos.

## Validación de la entrega

Se comprobaron las 20 fichas, 20 escenas 3D, 20 visores de perfiles y 20 PDF de dos páginas en navegador. Las 569 muestras de Profile tool se contrastaron directamente con los píxeles GDAL del MDT original. Se renderizaron y revisaron las 40 páginas de perfiles y las 20 escenas. Los datos técnicos y comerciales de las parcelas previas permanecen iguales.
