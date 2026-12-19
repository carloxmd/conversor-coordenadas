/* Datums, elipsoides y parámetros de transformación.
   Se guarda como JS (objeto JSON asignado a una variable) para que la página
   funcione abriendo index.html directamente, sin servidor. */
const DATOS_GEODESICOS = {
  "elipsoides": {
    "WGS84":   {"nombre": "WGS 84",             "a": 6378137, "f_inv": 298.257223563, "epsg": "7030"},
    "INT1924": {"nombre": "Internacional 1924", "a": 6378388, "f_inv": 297,           "epsg": "7022"}
  },
  "datums": {
    "WGS84": {
      "nombre": "WGS 84",
      "elipsoide": "WGS84",
      "epsg_geo": "4326",
      "epsg_utm": {"17": "32717", "18": "32718", "19": "32719"},
      "nota": "Para fines prácticos equivale a SIRGAS / REGGEN, sistema oficial del Perú (RJ 079-2006-IGN-OAJ-DGC)."
    },
    "PSAD56": {
      "nombre": "PSAD56",
      "elipsoide": "INT1924",
      "epsg_geo": "4248",
      "epsg_utm": {"17": "24877", "18": "24878", "19": "24879"},
      "nota": "Provisional South American Datum 1956 (La Canoa, Venezuela). Usado en la cartografía nacional hasta los años 80-90.",
      "bbox": {"lat_min": -18.35, "lat_max": -0.03, "lon_min": -81.41, "lon_max": -68.67}
    }
  },
  "transformaciones": {
    "EPSG:1208": {
      "nombre": "PSAD56 to WGS 84 (8)",
      "desde": "PSAD56",
      "hacia": "WGS84",
      "metodo": "Traslación geocéntrica (3 parámetros)",
      "tx": -279, "ty": 175, "tz": -379,
      "rx": 0, "ry": 0, "rz": 0, "ds": 0,
      "exactitud_m": 16,
      "exactitud_ejes": "±6 m (X), ±8 m (Y), ±12 m (Z)",
      "area": "Perú, territorio continental",
      "fuente": "U.S. Defense Mapping Agency TR8350.2 (1987), 6 estaciones. Registro EPSG revisado 2020-03-14."
    }
  },
  "zonas_peru": [17, 18, 19]
};
if (typeof module !== 'undefined') module.exports = DATOS_GEODESICOS;
