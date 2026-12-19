/* Pruebas del motor. Uso: node tests/test.js
   Las referencias (tests/referencias.json) se generaron con PROJ mediante tests/generar_referencias.py. */
const Motor = require('../js/motor.js');
const ref = require('./referencias.json');

let ok = 0, fallos = 0;
function cerca(nombre, obtenido, esperado, tol) {
  const d = Math.abs(obtenido - esperado);
  if (d <= tol) ok++;
  else { fallos++; console.log(`✗ ${nombre}: obtenido ${obtenido}, esperado ${esperado}, dif ${d}`); }
}
function igual(nombre, obtenido, esperado) {
  if (obtenido === esperado) ok++;
  else { fallos++; console.log(`✗ ${nombre}: obtenido ${JSON.stringify(obtenido)}, esperado ${JSON.stringify(esperado)}`); }
}
const MM = 0.001, GRADO_MM = 1e-8; // 1e-8° ≈ 1 mm

let maxUtm = 0, maxGeo = 0;
for (const p of ref.puntos) {
  const n = `${p.nombre} (${p.zona}S)`;
  for (const [dat, k] of [['WGS84', 'wgs84'], ['PSAD56', 'psad56']]) {
    const u = Motor.geoAUtm(p[k].lat, p[k].lon, dat, p.zona);
    cerca(`${n} ${dat} E`, u.E, p[k].E, MM); cerca(`${n} ${dat} N`, u.N, p[k].N, MM);
    maxUtm = Math.max(maxUtm, Math.abs(u.E - p[k].E), Math.abs(u.N - p[k].N));
    const g = Motor.utmAGeo(p[k].E, p[k].N, p.zona, dat);
    cerca(`${n} ${dat} lat inv`, g.lat, p[k].lat, GRADO_MM); cerca(`${n} ${dat} lon inv`, g.lon, p[k].lon, GRADO_MM);
    maxGeo = Math.max(maxGeo, Math.abs(g.lat - p[k].lat), Math.abs(g.lon - p[k].lon));
  }
  // Cambio de datum en ambos sentidos
  const a = Motor.cambiarDatum(p.psad56.lat, p.psad56.lon, 'PSAD56', 'WGS84');
  cerca(`${n} PSAD56→WGS84 lat`, a.lat, p.wgs84_directo.lat, GRADO_MM / 100); cerca(`${n} PSAD56→WGS84 lon`, a.lon, p.wgs84_directo.lon, GRADO_MM / 100);
  const b = Motor.cambiarDatum(p.wgs84.lat, p.wgs84.lon, 'WGS84', 'PSAD56');
  cerca(`${n} WGS84→PSAD56 lat`, b.lat, p.psad56.lat, GRADO_MM / 100); cerca(`${n} WGS84→PSAD56 lon`, b.lon, p.psad56.lon, GRADO_MM / 100);
  // Factor de escala y convergencia
  const u = Motor.geoAUtm(p.wgs84.lat, p.wgs84.lon, 'WGS84', p.zona);
  cerca(`${n} escala`, u.escala, p.escala, 1e-9);
  cerca(`${n} convergencia`, u.convergencia, p.convergencia, 1e-7);
  // Conversión completa UTM PSAD56 → UTM WGS84
  const r = Motor.convertir({sistema: 'utm', datum: 'PSAD56', E: p.psad56.E, N: p.psad56.N, zona: p.zona});
  const ud = Motor.geoAUtm(p.wgs84_directo.lat, p.wgs84_directo.lon, 'WGS84', p.zona);
  cerca(`${n} convertir E`, r.utm.WGS84.E, ud.E, MM); cerca(`${n} convertir N`, r.utm.WGS84.N, ud.N, MM);
}

// 7 parámetros: ida y vuelta (en 2D se descarta la altura, por eso la tolerancia es ~1 cm)
const p7 = {tx: -280, ty: 170, tz: -380, rx: 1.5, ry: -0.8, rz: 2.1, ds: 3.2, convencion: 'vector'};
const ida = Motor.cambiarDatum(-12, -77, 'PSAD56', 'WGS84', p7);
const vuelta = Motor.cambiarDatum(ida.lat, ida.lon, 'WGS84', 'PSAD56', p7);
cerca('7p ida y vuelta lat', vuelta.lat, -12, 1e-7); cerca('7p ida y vuelta lon', vuelta.lon, -77, 1e-7);

// 7 parámetros contra PROJ, en ambas convenciones
const P7 = ref.siete_parametros.parametros;
for (const c of ref.siete_parametros.casos) {
  const prm = {tx: P7.x, ty: P7.y, tz: P7.z, rx: P7.rx, ry: P7.ry, rz: P7.rz, ds: P7.s, convencion: c.convencion};
  const g = Motor.cambiarDatum(c.lat, c.lon, 'PSAD56', 'WGS84', prm);
  cerca(`7p ${c.convencion} ${c.lat} lat`, g.lat, c.lat_wgs, 1e-10); cerca(`7p ${c.convencion} ${c.lat} lon`, g.lon, c.lon_wgs, 1e-10);
}

// Lectura de ángulos
const L = (t, tipo, asumir = false) => Motor.leerAngulo(t, tipo, asumir).valor;
cerca('GMS con símbolos', L(`12°03'15.5"S`, 'lat'), -(12 + 3 / 60 + 15.5 / 3600), 1e-12);
cerca('GMS con espacios y O', L('77 2 30 O', 'lon'), -(77 + 2 / 60 + 30 / 3600), 1e-12);
cerca('GMS coma decimal', L('12 3 15,5 S', 'lat'), -(12 + 3 / 60 + 15.5 / 3600), 1e-12);
cerca('Decimal con signo', L('-12.5', 'lat'), -12.5, 0);
cerca('Asumir sur', L('12.5', 'lat', true), -12.5, 0);
cerca('Hemisferio al inicio', L('W 77.25', 'lon'), -77.25, 0);
igual('Minutos ≥ 60', !!Motor.leerAngulo('12 61 0', 'lat').error, true);
igual('Lat con E', !!Motor.leerAngulo('12 E', 'lat').error, true);
igual('Formato GMS', Motor.aGMS(-(12 + 3 / 60 + 15.5 / 3600), 'lat', 3), `12°03'15.500"S`);
igual('Formato GMS sin 60"', Motor.aGMS(-(12 + 59.99999999 / 60), 'lat', 2), `13°00'00.00"S`);

// Lote
const gmsSinComillas = Motor.leerLote(`P;12°02'44.6"S;77°01'49.7"W`, 'geo');
igual('GMS con comillas dentro del campo', gmsSinComillas.filas.length, 1);
const lote = Motor.leerLote('Punto;Este;Norte\nP1;279180,45;8667941,47\nP2;280000;8668000;18S\nP3;abc;1', 'utm');
igual('Lote filas', lote.filas.length, 2);
igual('Lote errores', lote.errores.length, 1);
igual('Lote zona', lote.filas[1].zona, 18);
cerca('Lote coma decimal', lote.filas[0].a, 279180.45, 1e-9);
const loteG = Motor.leerLote(`A,"12°03'15""S","77°01'49""W"\nB,-12.1,-77.0`, 'geo');
igual('Lote geo filas', loteG.filas.length, 2);
const loteSin = Motor.leerLote('279180 8667941\n280000 8668000 18', 'utm');
igual('Lote sin id', loteSin.filas.length, 2);
igual('Lote sin id zona', loteSin.filas[1].zona, 18);

console.log(`\n${ok} pruebas correctas, ${fallos} fallidas. Máx. dif. UTM: ${(maxUtm * 1000).toFixed(4)} mm; máx. dif. geo: ${(maxGeo * 3600).toExponential(2)}"`);
process.exit(fallos ? 1 : 0);
