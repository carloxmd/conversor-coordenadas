"""Genera tests/referencias.json con PROJ (pyproj) como fuente independiente.
Uso: python tests/generar_referencias.py   (requiere: pip install pyproj)"""
import json, pathlib
import pyproj
from pyproj import Transformer

PUNTOS = [  # (nombre, lat WGS84, lon WGS84)
    ("Lima - Plaza Mayor", -12.045722, -77.030472),
    ("Piura", -5.194490, -80.632820),
    ("Tumbes", -3.566930, -80.451530),
    ("Chiclayo", -6.771370, -79.840880),
    ("Trujillo", -8.111770, -79.028690),
    ("Cajamarca", -7.163780, -78.500270),
    ("Iquitos", -3.749120, -73.253830),
    ("Huancayo", -12.065100, -75.204860),
    ("Arequipa", -16.398890, -71.535000),
    ("Cusco", -13.531950, -71.967460),
    ("Puno", -15.840220, -70.021880),
    ("Tacna", -18.006570, -70.246270),
    ("Puerto Maldonado", -12.593100, -69.189210),
    ("Borde 17/18", -9.500000, -78.000500),
    ("Borde 18/19", -14.000000, -71.999500),
    ("Ica", -14.067760, -75.728610),
]
w2p = Transformer.from_pipeline("urn:ogc:def:coordinateOperation:EPSG::1208")  # PSAD56 -> WGS84
UTM_W = {17: 32717, 18: 32718, 19: 32719}
UTM_P = {17: 24877, 18: 24878, 19: 24879}

def zona(lon):
    return int((lon + 180) // 6) + 1

ref = []
for nombre, lat, lon in PUNTOS:
    z = zona(lon)
    plat, plon = w2p.transform(lat, lon, direction="INVERSE")
    vecina = z + 1 if (lon + 180) % 6 > 3 else z - 1
    zonas = sorted({z, vecina}) if nombre.startswith("Borde") else [z]
    for zz in zonas:
        tw = Transformer.from_crs(4326, UTM_W[zz], always_xy=True)
        tp = Transformer.from_crs(4248, UTM_P[zz], always_xy=True)
        Ew, Nw = tw.transform(lon, lat)
        Ep, Np = tp.transform(plon, plat)
        f = pyproj.Proj(UTM_W[zz]).get_factors(lon, lat)
        # Sentido directo PSAD56 -> WGS84 desde el punto PSAD56 (en 2D la ida y vuelta difiere unos mm)
        dlat, dlon = w2p.transform(plat, plon)
        ref.append({"nombre": nombre, "zona": zz, "wgs84": {"lat": lat, "lon": lon, "E": Ew, "N": Nw},
                    "wgs84_directo": {"lat": dlat, "lon": dlon},
                    "psad56": {"lat": plat, "lon": plon, "E": Ep, "N": Np},
                    "escala": f.meridional_scale, "convergencia": f.meridian_convergence})
# Helmert de 7 parámetros (parámetros ficticios) en ambas convenciones
P7 = dict(x=-280, y=170, z=-380, rx=1.5, ry=-0.8, rz=2.1, s=3.2)
siete = []
for conv in ("position_vector", "coordinate_frame"):
    pipe = ("+proj=pipeline +step +proj=axisswap +order=2,1 +step +proj=unitconvert +xy_in=deg +xy_out=rad "
            "+step +proj=push +v_3 +step +proj=cart +ellps=intl "
            "+step +proj=helmert +x={x} +y={y} +z={z} +rx={rx} +ry={ry} +rz={rz} +s={s} +convention=" + conv +
            " +step +inv +proj=cart +ellps=WGS84 +step +proj=pop +v_3 "
            "+step +proj=unitconvert +xy_in=rad +xy_out=deg +step +proj=axisswap +order=2,1").format(**P7)
    t = Transformer.from_pipeline(pipe)
    for lat, lon in [(-12.0, -77.0), (-5.2, -80.6), (-16.4, -71.5)]:
        rl, rn = t.transform(lat, lon)
        siete.append({"convencion": "vector" if conv == "position_vector" else "marco", "lat": lat, "lon": lon, "lat_wgs": rl, "lon_wgs": rn})

out = {"proj": pyproj.proj_version_str, "pyproj": pyproj.__version__, "transformacion": "EPSG:1208", "puntos": ref, "siete_parametros": {"parametros": P7, "casos": siete}}
pathlib.Path(__file__).with_name("referencias.json").write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding="utf-8")
print(len(ref), "puntos")
