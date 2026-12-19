/* Sistemas de referencia: detección desde EPSG o WKT (.prj, GPKG) y WKT de salida.
   Modelo: {sistema: 'geo'|'utm', datum: 'WGS84'|'PSAD56', zona: 17|18|19|null}. */
const CRS = (() => {
  const EPSG = {
    4326: {sistema: 'geo', datum: 'WGS84'},
    4248: {sistema: 'geo', datum: 'PSAD56'},
    4674: {sistema: 'geo', datum: 'WGS84', nota: 'SIRGAS 2000, tratado como WGS84'},
    32717: {sistema: 'utm', datum: 'WGS84', zona: 17}, 32718: {sistema: 'utm', datum: 'WGS84', zona: 18}, 32719: {sistema: 'utm', datum: 'WGS84', zona: 19},
    24877: {sistema: 'utm', datum: 'PSAD56', zona: 17}, 24878: {sistema: 'utm', datum: 'PSAD56', zona: 18}, 24879: {sistema: 'utm', datum: 'PSAD56', zona: 19},
    31977: {sistema: 'utm', datum: 'WGS84', zona: 17, nota: 'SIRGAS 2000, tratado como WGS84'},
    31978: {sistema: 'utm', datum: 'WGS84', zona: 18, nota: 'SIRGAS 2000, tratado como WGS84'},
    31979: {sistema: 'utm', datum: 'WGS84', zona: 19, nota: 'SIRGAS 2000, tratado como WGS84'}
  };

  function desdeEPSG(codigo) {
    const c = EPSG[+codigo];
    if (!c) return {error: `EPSG:${codigo} no es un sistema soportado (WGS84 o PSAD56, geográficas o UTM 17S-19S).`, epsg: +codigo};
    return {...c, zona: c.zona || null, epsg: +codigo};
  }

  function desdeWKT(wkt) {
    const s = String(wkt || '').trim();
    if (!s) return null;
    // Código EPSG de nivel superior (último AUTHORITY / ID del texto)
    const auts = [...s.matchAll(/(?:AUTHORITY|ID)\[\s*"EPSG"\s*,\s*"?(\d+)"?\s*\]/gi)];
    if (auts.length) {
      const r = desdeEPSG(auts[auts.length - 1][1]);
      if (!r.error) return {...r, fuente: 'código EPSG del archivo'};
    }
    let datum = null, nota;
    if (/PSAD|Provisional_S(outh)?_American|Provisional South American/i.test(s)) datum = 'PSAD56';
    else if (/WGS[_ ]?(19)?84/i.test(s)) datum = 'WGS84';
    else if (/SIRGAS/i.test(s)) { datum = 'WGS84'; nota = 'SIRGAS, tratado como WGS84'; }
    const proyectado = /^\s*(PROJCS|PROJCRS|PROJECTEDCRS)\b/i.test(s);
    if (!datum) {
      const nom = (s.match(/DATUM\[\s*"([^"]+)"/i) || [])[1];
      return {error: `Datum no soportado${nom ? ' (' + nom + ')' : ''}.`};
    }
    if (!proyectado) return {sistema: 'geo', datum, zona: null, nota, fuente: 'definición del sistema (WKT)'};
    let zona = null;
    const mz = s.match(/UTM[ _]?zone[ _]?(\d{1,2})\s*([NS])?/i);
    if (mz) {
      zona = +mz[1];
      if (mz[2] && mz[2].toUpperCase() === 'N') return {error: `UTM zona ${zona} norte no está soportada (solo hemisferio sur).`};
    } else {
      const cm = s.match(/"central_meridian"\s*,\s*(-?[\d.]+)|"Longitude of natural origin"\s*,\s*(-?[\d.]+)/i);
      const tm = /Transverse_Mercator|Transverse Mercator/i.test(s);
      const k = s.match(/"scale_factor"\s*,\s*([\d.]+)|"Scale factor at natural origin"\s*,\s*([\d.]+)/i);
      const fe = s.match(/"false_easting"\s*,\s*([\d.]+)|"False easting"\s*,\s*([\d.]+)/i);
      const fn = s.match(/"false_northing"\s*,\s*([\d.]+)|"False northing"\s*,\s*([\d.]+)/i);
      const val = m => m ? +(m[1] ?? m[2]) : null;
      const lon0 = val(cm);
      if (tm && lon0 != null && Math.abs(val(k) - 0.9996) < 1e-7 && val(fe) === 500000 && val(fn) === 10000000 && Number.isInteger((lon0 + 183) / 6))
        zona = (lon0 + 183) / 6;
      else return {error: 'La proyección del archivo no es UTM sur (por ejemplo, PSAD56 / Peru west zone). No está soportada.'};
    }
    if (![17, 18, 19].includes(zona)) return {error: `UTM zona ${zona}S está fuera del Perú (17S a 19S).`};
    return {sistema: 'utm', datum, zona, nota, fuente: 'definición del sistema (WKT)'};
  }

  const codigo = c => c.sistema === 'geo' ? (c.datum === 'WGS84' ? 4326 : 4248) : (c.datum === 'WGS84' ? 32700 : 24860) + c.zona;
  const nombre = c => c.sistema === 'geo' ? `${c.datum} geográficas` : `${c.datum} / UTM ${c.zona}S`;

  // WKT estilo ESRI para el .prj del shapefile
  function prjESRI(c) {
    const geo = c.datum === 'WGS84'
      ? 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]'
      : 'GEOGCS["GCS_Provisional_S_American_1956",DATUM["D_Provisional_S_American_1956",SPHEROID["International_1924",6378388.0,297.0]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';
    if (c.sistema === 'geo') return geo;
    const pre = c.datum === 'WGS84' ? 'WGS_1984' : 'PSAD_1956';
    return `PROJCS["${pre}_UTM_Zone_${c.zona}S",${geo},PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",500000.0],PARAMETER["False_Northing",10000000.0],PARAMETER["Central_Meridian",${c.zona * 6 - 183}.0],PARAMETER["Scale_Factor",0.9996],PARAMETER["Latitude_Of_Origin",0.0],UNIT["Meter",1.0]]`;
  }

  // WKT OGC con códigos EPSG, para gpkg_spatial_ref_sys
  function wktOGC(c) {
    const unidad = 'PRIMEM["Greenwich",0,AUTHORITY["EPSG","8901"]],UNIT["degree",0.0174532925199433,AUTHORITY["EPSG","9122"]]';
    const geo = c.datum === 'WGS84'
      ? `GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563,AUTHORITY["EPSG","7030"]],AUTHORITY["EPSG","6326"]],${unidad},AUTHORITY["EPSG","4326"]]`
      : `GEOGCS["PSAD56",DATUM["Provisional_South_American_Datum_1956",SPHEROID["International 1924",6378388,297,AUTHORITY["EPSG","7022"]],AUTHORITY["EPSG","6248"]],${unidad},AUTHORITY["EPSG","4248"]]`;
    if (c.sistema === 'geo') return geo;
    return `PROJCS["${c.datum === 'WGS84' ? 'WGS 84' : 'PSAD56'} / UTM zone ${c.zona}S",${geo},PROJECTION["Transverse_Mercator"],PARAMETER["latitude_of_origin",0],PARAMETER["central_meridian",${c.zona * 6 - 183}],PARAMETER["scale_factor",0.9996],PARAMETER["false_easting",500000],PARAMETER["false_northing",10000000],UNIT["metre",1,AUTHORITY["EPSG","9001"]],AXIS["Easting",EAST],AXIS["Northing",NORTH],AUTHORITY["EPSG","${codigo(c)}"]]`;
  }

  return {EPSG, desdeEPSG, desdeWKT, codigo, nombre, prjESRI, wktOGC};
})();
if (typeof module !== 'undefined') module.exports = CRS;
