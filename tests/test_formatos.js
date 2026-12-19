/* Pruebas de lectura y escritura de formatos. Uso: node tests/test_formatos.js
   Las capas de tests/datos se generaron con GDAL (tests/generar_capas.py). */
const fs = require('fs'), path = require('path');
const Motor = require('../js/motor.js'), L = require('../js/lectores.js'), K = require('../js/capas.js'), Zip = require('../js/zip.js');
const D = f => ({nombre: f, datos: new Uint8Array(fs.readFileSync(path.join(__dirname, 'datos', f)))});
let ok = 0, fallos = 0;
const check = (n, c, info = '') => { if (c) ok++; else { fallos++; console.log('✗ ' + n + ' ' + info); } };

(async () => {
  const fuentes = {
    shp: await L.abrir(['pol.shp', 'pol.shx', 'pol.dbf', 'pol.prj', 'pol.cpg'].map(D)),
    gpkg: await L.abrir([D('pol.gpkg')]),
    geojson: await L.abrir([D('pol.geojson')])
  };
  const capas = {};
  for (const [k, r] of Object.entries(fuentes)) {
    capas[k] = r.tipo === 'gpkg' ? L.capaGPKG(r.db, r.capas[0]) : r.capa;
    const c = capas[k];
    check(`${k}: CRS detectado`, c.crs.sistema === 'utm' && c.crs.datum === 'PSAD56' && c.crs.zona === 18, JSON.stringify(c.crs));
    check(`${k}: 2 entidades`, c.entidades.length === 2);
    check(`${k}: atributos UTF-8`, c.entidades[0].atributos.nombre === 'Predio Ñaña', c.entidades[0].atributos.nombre);
    check(`${k}: 14 vértices`, c.entidades.reduce((s, e) => s + K.vertices(e.geom).length, 0) === 14);
    check(`${k}: hueco del polígono`, (c.entidades[0].geom.type === 'Polygon' ? c.entidades[0].geom.coordinates : c.entidades[0].geom.coordinates[0]).length === 2);
  }
  const lin = (await L.abrir(['lin.shp', 'lin.dbf', 'lin.prj', 'lin.cpg'].map(D))).capa;
  check('lin: PSAD56 geográficas', lin.crs.sistema === 'geo' && lin.crs.datum === 'PSAD56');
  const pts = await L.abrir([D('pts.gpkg')]);
  check('pts: WGS84 geográficas', L.capaGPKG(pts.db, pts.capas[0]).crs.datum === 'WGS84');

  // Conversión y escritura: se vuelve a leer cada salida con los propios lectores
  const capa = capas.shp, ent = capa.crs, sal = {sistema: 'utm', datum: 'WGS84', zona: null};
  const conv = K.convertir(capa, ent, sal, {campoId: 'nombre'});
  check('convertir: zona 18', conv.zona === 18);
  const esperado = capa.entidades.map(e => K.vertices(e.geom).map(([x, y]) => { const r = Motor.convertir({sistema: 'utm', datum: 'PSAD56', E: x, N: y, zona: 18}); return [r.utm.WGS84.E, r.utm.WGS84.N]; }));
  const comparar = (n, c2, tol) => {
    check(`${n}: CRS de salida`, c2.crs.sistema === 'utm' && c2.crs.datum === 'WGS84' && c2.crs.zona === 18, JSON.stringify(c2.crs));
    const obt = c2.entidades.map(e => K.vertices(e.geom));
    let max = 0, mismo = true;
    obt.forEach((vs, i) => {
      const conj = esperado[i];
      if (vs.length !== conj.length) mismo = false;
      vs.forEach(p => { max = Math.max(max, Math.min(...conj.map(q => Math.hypot(p[0] - q[0], p[1] - q[1])))); });
    });
    check(`${n}: vértices`, mismo && max < tol, `máx ${max}`);
    check(`${n}: atributos`, c2.entidades[1].atributos.nombre === 'Área José' && Math.abs(c2.entidades[0].atributos.area_m2 - 1234.5678) < 1e-9);
  };
  const shpZip = K.aSHP(conv, 'salida');
  comparar('SHP', (await L.abrir([{nombre: 'salida.zip', datos: shpZip.datos}])).capa, 1e-6);
  const gp = await K.aGPKG(conv, 'salida', 'prueba');
  const rg = await L.abrir([{nombre: 'salida.gpkg', datos: gp.datos}]);
  comparar('GPKG', L.capaGPKG(rg.db, rg.capas[0]), 1e-6);
  comparar('GeoJSON', L.leerGeoJSON(K.aGeoJSON(conv, 'salida'), 'salida.geojson'), 1e-4);
  const kml = K.aKML(K.convertir(capa, ent, {sistema: 'geo', datum: 'WGS84'}, {}), 'x');
  check('KML: 2 placemarks', (kml.match(/<Placemark>/g) || []).length === 2);
  const csv = K.aCSV(conv, ent, {...sal, decUtm: 3}, ',');
  check('CSV: 14 filas + encabezado', csv.trim().split(/\r?\n/).length === 15);
  // ZIP con deflate
  const z = Zip.escribir([{nombre: 'a.txt', datos: new TextEncoder().encode('hola ñ')}]);
  check('ZIP ida y vuelta', new TextDecoder().decode((await Zip.leer(z))[0].datos) === 'hola ñ');
  // CRS desde WKT
  const CRS = require('../js/crs.js');
  check('WKT ESRI PSAD56 18S', JSON.stringify(CRS.desdeWKT(CRS.prjESRI({sistema: 'utm', datum: 'PSAD56', zona: 18}))).includes('"zona":18'));
  check('WKT Peru west zone rechazado', !!CRS.desdeWKT('PROJCS["PSAD56 / Peru west zone",GEOGCS["PSAD56",DATUM["Provisional_South_American_Datum_1956"]],PROJECTION["Transverse_Mercator"],PARAMETER["central_meridian",-80.5],PARAMETER["scale_factor",0.99983008],PARAMETER["false_easting",222000],PARAMETER["false_northing",1426834.743]]').error);
  // CSV con encabezado
  const cs = L.leerCSV('Codigo;Este;Norte;Uso\nA;279180,45;8667941,47;Vivienda\nB;279200;8667950;Comercio');
  check('CSV encabezado: UTM y atributos', cs.crs.sistema === 'utm' && cs.entidades.length === 2 && cs.entidades[1].atributos.Uso === 'Comercio');
  console.log(`\n${ok} pruebas de formatos correctas, ${fallos} fallidas.`);
  process.exit(fallos ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
