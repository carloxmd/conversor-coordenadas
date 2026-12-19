"""Genera las capas de prueba de tests/datos con GDAL (pyogrio + shapely)."""
import numpy as np, shapely, pyogrio
from shapely.geometry import Point, Polygon, MultiPolygon, LineString
# PSAD56 UTM 18S alrededor de Lima
pols = [Polygon([(279000,8667900),(279300,8667900),(279300,8668200),(279000,8668200)], [[(279100,8668000),(279150,8668000),(279150,8668050),(279100,8668050)]]),
        MultiPolygon([Polygon([(280000,8668000),(280100,8668000),(280050,8668100)]), Polygon([(280200,8668000),(280300,8668000),(280250,8668100)])])]
names = np.array(['Predio Ñaña', 'Área José'], dtype=object)
area = np.array([1234.5678, 99.1])
cod = np.array([1, 2], dtype=np.int64)
import os; os.chdir(os.path.join(os.path.dirname(__file__), "datos"))
for drv, f in [('ESRI Shapefile','pol.shp'), ('GPKG','pol.gpkg'), ('GeoJSON','pol.geojson')]:
    pyogrio.raw.write(f, shapely.to_wkb(np.array(pols, dtype=object)), [names, area, cod], fields=['nombre','area_m2','codigo'], crs='EPSG:24878', geometry_type='MultiPolygon' if drv!='GeoJSON' else 'Unknown', driver=drv, **({'layer_options':{'ENCODING':'UTF-8'}} if drv=='ESRI Shapefile' else {}))
lns=[LineString([(-77.05,-12.05),(-77.04,-12.04),(-77.03,-12.05)])]
pyogrio.raw.write('lin.shp', shapely.to_wkb(np.array(lns,dtype=object)), [np.array(['Vía 1'],dtype=object)], fields=['via'], crs='EPSG:4248', geometry_type='LineString', driver='ESRI Shapefile')
pts=[Point(-77.03,-12.04), Point(-71.5,-16.4)]
pyogrio.raw.write('pts.gpkg', shapely.to_wkb(np.array(pts,dtype=object)), [np.array(['A','B'],dtype=object)], fields=['id'], crs='EPSG:4326', geometry_type='Point', driver='GPKG')
print('ok')
