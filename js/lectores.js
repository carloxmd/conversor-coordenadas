/* Lectura de capas: CSV, GeoJSON, Shapefile y GeoPackage. Sin DOM.
   Capa = {nombre, campos:[{nombre, tipo:'texto'|'entero'|'real'}], entidades:[{atributos, geom:{type, coordinates}|null, zona?}],
           crs:{sistema, datum, zona}|null (campos null = no detectado), deteccion:'texto', avisos:[]}
   Coordenadas [x, y]: geográficas = [lon, lat]; UTM = [E, N]. */
const Lectores = (() => {
  const M = typeof Motor !== 'undefined' ? Motor : require('./motor.js');
  const C = typeof CRS !== 'undefined' ? CRS : require('./crs.js');
  const Z = typeof Zip !== 'undefined' ? Zip : require('./zip.js');

  const ext = n => (n.match(/\.([^.\/\\]+)$/) || [])[1]?.toLowerCase() || '';
  const base = n => n.replace(/^.*[\/\\]/, '').replace(/\.[^.]+$/, '');

  function tiposCampos(entidades, nombres) {
    return nombres.map(nombre => {
      let tipo = null;
      for (const e of entidades) {
        const v = e.atributos[nombre];
        if (v == null || v === '') continue;
        const t = typeof v === 'number' ? (Number.isInteger(v) ? 'entero' : 'real') : 'texto';
        if (t === 'texto') { tipo = 'texto'; break; }
        tipo = tipo === 'real' || t === 'real' ? 'real' : 'entero';
      }
      return {nombre, tipo: tipo || 'texto'};
    });
  }
  // Sistema probable a partir de los valores (no permite deducir el datum)
  function sistemaPorRango(coords) {
    if (!coords.length) return null;
    return coords.every(([x, y]) => Math.abs(x) <= 180 && Math.abs(y) <= 90) ? 'geo' : 'utm';
  }
  function* recorrer(c) {
    if (typeof c[0] === 'number') yield c; else for (const x of c) yield* recorrer(x);
  }
  const coordsDe = entidades => { const out = []; for (const e of entidades) if (e.geom) for (const p of recorrer(e.geom.coordinates)) out.push(p); return out; };

  /* ---------------- CSV ---------------- */
  const PAT = {
    id: /^(id|punto|pto|pt|vertice|v[eé]rtice|nombre|name|codigo|c[oó]digo|cod|label|etiqueta)$/i,
    x: /^(este|east|easting|x|e|coord_?x|utm_?e|utm_?x|x_utm|este_utm)$/i,
    y: /^(norte|north|northing|y|n|coord_?y|utm_?n|utm_?y|y_utm|norte_utm)$/i,
    lat: /^(lat|latitud|latitude|lat_dd|latitud_dd|y_geo)$/i,
    lon: /^(lon|long|lng|longitud|longitude|lon_dd|longitud_dd|x_geo)$/i,
    zona: /^(zona|zone|huso|zona_utm|utm_zone)$/i
  };
  const limpiaCab = s => String(s).trim().replace(/^"|"$/g, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '_');

  function leerCSV(texto, opts = {}) {
    const lineas = String(texto || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim());
    if (!lineas.length) return {error: 'No hay datos.'};
    const sep = M.detectarSeparador(lineas);
    const cab = M.dividir(lineas[0], sep).map(limpiaCab);
    const idx = {};
    for (const k of Object.keys(PAT)) idx[k] = cab.findIndex(c => PAT[k].test(c));
    const conCab = (idx.lat >= 0 && idx.lon >= 0) || (idx.x >= 0 && idx.y >= 0);
    if (!conCab) return leerCSVPosicional(texto, opts);

    const filas = lineas.slice(1).map((l, i) => ({n: i + 2, linea: l, c: M.dividir(l, sep)}));
    let sistema, ix, iy;
    if (idx.lat >= 0 && idx.lon >= 0) { sistema = 'geo'; ix = idx.lon; iy = idx.lat; }
    else {
      ix = idx.x; iy = idx.y;
      const muestra = filas.map(f => [M.leerNumero(f.c[ix]), M.leerNumero(f.c[iy])]).filter(p => p[0] != null && p[1] != null);
      sistema = sistemaPorRango(muestra) || 'utm';
    }
    const entidades = [], errores = [], zonas = new Set();
    for (const f of filas) {
      let x, y, zona = null, err = null;
      if (sistema === 'utm') {
        x = M.leerNumero(f.c[ix]); y = M.leerNumero(f.c[iy]);
        if (x == null || y == null) err = 'Este o Norte no numérico';
        if (idx.zona >= 0 && f.c[idx.zona] != null && f.c[idx.zona] !== '') {
          zona = M.leerNumero(String(f.c[idx.zona]).replace(/[sS]$/, ''));
          if (![17, 18, 19].includes(zona)) err = 'zona no válida';
          else zonas.add(zona);
        }
      } else {
        const a = M.leerAngulo(f.c[iy], 'lat', opts.asumirSurOeste), b = M.leerAngulo(f.c[ix], 'lon', opts.asumirSurOeste);
        if (a.error || b.error) err = 'latitud: ' + (a.error || 'ok') + ' · longitud: ' + (b.error || 'ok');
        else { y = a.valor; x = b.valor; }
      }
      if (err) { errores.push({n: f.n, linea: f.linea, error: err}); continue; }
      const atributos = {};
      cab.forEach((nombre, j) => {
        if (j === ix || j === iy || j === idx.zona) return;
        const v = f.c[j] ?? '', num = M.leerNumero(v);
        atributos[nombre || 'campo' + (j + 1)] = num != null && !/^0\d/.test(String(v).trim()) ? num : v;
      });
      entidades.push({atributos, geom: {type: 'Point', coordinates: [x, y]}, zona, n: f.n, entradaTxt: [f.c[ix], f.c[iy]]});
    }
    const nombres = cab.map((c, j) => (j === ix || j === iy || j === idx.zona) ? null : (c || 'campo' + (j + 1))).filter(Boolean);
    const campos = tiposCampos(entidades, nombres);
    const desc = sistema === 'geo' ? `columnas ${cab[iy]} / ${cab[ix]}` : `columnas ${cab[ix]} / ${cab[iy]}${idx.zona >= 0 ? ' / ' + cab[idx.zona] : ''}`;
    return {
      nombre: opts.nombre || 'puntos', campos, entidades, errores, campoId: idx.id >= 0 ? cab[idx.id] : null,
      crs: {sistema, datum: null, zona: zonas.size === 1 ? [...zonas][0] : null},
      deteccion: `${sistema === 'geo' ? 'Geográficas' : 'UTM'} por encabezado (${desc}). El CSV no indica el datum: confírmalo.`
    };
  }

  function leerCSVPosicional(texto, opts) {
    const lineas = String(texto || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim());
    const sep = M.detectarSeparador(lineas);
    // Sistema según la primera fila con datos
    let sistema = 'utm';
    for (const l of lineas.slice(0, 3)) {
      const c = M.dividir(l, sep);
      const par = c.length === 2 ? c : c.slice(c.length === 3 && M.leerNumero(c[0]) != null && [17, 18, 19].includes(M.leerNumero(String(c[2]).replace(/[sS]$/, ''))) && M.leerNumero(c[0]) > 1000 ? 0 : 1);
      if (par.length < 2) continue;
      const a = M.leerNumero(par[0]), b = M.leerNumero(par[1]);
      if (a != null && b != null) { sistema = Math.abs(a) <= 90 && Math.abs(b) <= 180 ? 'geo' : 'utm'; break; }
      if (!M.leerAngulo(par[0], 'lat', true).error && !M.leerAngulo(par[1], 'lon', true).error) { sistema = 'geo'; break; }
    }
    const {filas, errores} = M.leerLote(texto, sistema, opts);
    const zonas = new Set(filas.map(f => f.zona).filter(Boolean));
    const entidades = filas.map(f => ({
      atributos: {Punto: f.id}, n: f.n, zona: f.zona || null,
      geom: {type: 'Point', coordinates: sistema === 'geo' ? [f.b, f.a] : [f.a, f.b]},
      entradaTxt: sistema === 'geo' ? [f.a, f.b] : [f.a, f.b]
    }));
    return {
      nombre: opts.nombre || 'puntos', campos: [{nombre: 'Punto', tipo: 'texto'}], entidades, errores, campoId: 'Punto',
      crs: {sistema, datum: null, zona: zonas.size === 1 ? [...zonas][0] : null},
      deteccion: `${sistema === 'geo' ? 'Geográficas' : 'UTM'} por el rango de los valores (sin encabezado reconocible). Confirma el datum.`
    };
  }

  /* ---------------- GeoJSON ---------------- */
  function leerGeoJSON(texto, nombre) {
    let obj;
    try { obj = JSON.parse(texto); } catch (e) { return {error: 'El archivo no es un JSON válido.'}; }
    let feats;
    if (obj.type === 'FeatureCollection') feats = obj.features || [];
    else if (obj.type === 'Feature') feats = [obj];
    else if (obj.type && obj.coordinates) feats = [{type: 'Feature', properties: {}, geometry: obj}];
    else return {error: 'El JSON no es GeoJSON (FeatureCollection, Feature o geometría).'};
    const avisos = [];
    const entidades = [];
    for (const f of feats) {
      const g = f.geometry;
      if (g && g.type === 'GeometryCollection') { avisos.push('Se omitió una GeometryCollection (no soportada).'); continue; }
      entidades.push({atributos: {...(f.properties || {})}, geom: g ? {type: g.type, coordinates: g.coordinates} : null});
    }
    for (const e of entidades) for (const k of Object.keys(e.atributos)) {
      const v = e.atributos[k];
      if (v != null && typeof v === 'object') e.atributos[k] = JSON.stringify(v);
      if (typeof v === 'boolean') e.atributos[k] = v ? 1 : 0;
    }
    const nombres = [...new Set(entidades.flatMap(e => Object.keys(e.atributos)))];
    let crs = null, deteccion;
    const nomCrs = obj.crs?.properties?.name;
    if (nomCrs) {
      const m = String(nomCrs).match(/EPSG:{1,2}(\d+)/i) || (/CRS84$/i.test(nomCrs) ? [0, 4326] : null);
      const r = m ? C.desdeEPSG(m[1]) : {error: `Sistema de referencia no reconocido: ${nomCrs}`};
      if (r.error) return {error: r.error};
      crs = {sistema: r.sistema, datum: r.datum, zona: r.zona}; deteccion = `${C.nombre(crs)} según el campo crs del GeoJSON (EPSG:${r.epsg})${r.nota ? '; ' + r.nota : ''}.`;
    } else {
      const sis = sistemaPorRango(coordsDe(entidades));
      if (sis === 'utm') { crs = {sistema: 'utm', datum: null, zona: null}; deteccion = 'Coordenadas UTM por el rango de los valores; el GeoJSON no indica datum ni zona: confírmalos.'; }
      else { crs = {sistema: 'geo', datum: 'WGS84', zona: null}; deteccion = 'WGS84 geográficas: es lo que establece el estándar GeoJSON cuando no hay campo crs.'; }
    }
    return {nombre: base(nombre || 'capa'), campos: tiposCampos(entidades, nombres), entidades, crs, deteccion, avisos};
  }

  /* ---------------- Shapefile ---------------- */
  function areaFirmada(anillo) {
    let s = 0;
    for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) s += (anillo[i][0] - anillo[j][0]) * (anillo[i][1] + anillo[j][1]);
    return s / 2; // > 0: sentido horario
  }
  function puntoEnAnillo([x, y], anillo) {
    let dentro = false;
    for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
      const [xi, yi] = anillo[i], [xj, yj] = anillo[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) dentro = !dentro;
    }
    return dentro;
  }
  function leerSHP(buf) {
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    if (dv.getInt32(0, false) !== 9994) throw new Error('El .shp no tiene un encabezado válido.');
    const largo = Math.min(buf.byteLength, dv.getInt32(24, false) * 2);
    const geoms = [];
    let p = 100;
    while (p + 8 <= largo) {
      const lc = dv.getInt32(p + 4, false) * 2;
      const r = p + 8;
      p = r + lc;
      const tipo = dv.getInt32(r, true);
      const pt = i => [dv.getFloat64(i, true), dv.getFloat64(i + 8, true)];
      if (tipo === 0) { geoms.push(null); continue; }
      if (tipo === 1 || tipo === 11 || tipo === 21) { geoms.push({type: 'Point', coordinates: pt(r + 4)}); continue; }
      if (tipo === 8 || tipo === 18 || tipo === 28) {
        const n = dv.getInt32(r + 36, true), pts = [];
        for (let k = 0; k < n; k++) pts.push(pt(r + 40 + 16 * k));
        geoms.push({type: 'MultiPoint', coordinates: pts}); continue;
      }
      if ([3, 13, 23, 5, 15, 25].includes(tipo)) {
        const np = dv.getInt32(r + 36, true), n = dv.getInt32(r + 40, true);
        const partes = []; for (let k = 0; k < np; k++) partes.push(dv.getInt32(r + 44 + 4 * k, true));
        const ini = r + 44 + 4 * np;
        const anillos = partes.map((s, k) => { const e = k + 1 < np ? partes[k + 1] : n, a = []; for (let q = s; q < e; q++) a.push(pt(ini + 16 * q)); return a; });
        if ([3, 13, 23].includes(tipo)) { geoms.push(anillos.length === 1 ? {type: 'LineString', coordinates: anillos[0]} : {type: 'MultiLineString', coordinates: anillos}); continue; }
        // Polígonos: anillos horarios = exteriores; antihorarios = huecos del exterior que los contiene
        const pols = [], huecos = [];
        for (const a of anillos) (areaFirmada(a) >= 0 ? pols.push([a]) : huecos.push(a));
        if (!pols.length) { huecos.forEach(h => pols.push([h])); huecos.length = 0; }
        for (const h of huecos) {
          const dueño = pols.find(pl => puntoEnAnillo(h[0], pl[0])) || pols[pols.length - 1];
          dueño.push(h);
        }
        geoms.push(pols.length === 1 ? {type: 'Polygon', coordinates: pols[0]} : {type: 'MultiPolygon', coordinates: pols}); continue;
      }
      throw new Error(`Tipo de geometría de shapefile no soportado (${tipo}).`);
    }
    return geoms;
  }
  function leerDBF(buf, cpg) {
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const n = dv.getUint32(4, true), lh = dv.getUint16(8, true), lr = dv.getUint16(10, true), ldid = buf[29];
    const campos = [];
    for (let p = 32; p < lh - 1 && buf[p] !== 0x0D; p += 32) {
      let nombre = ''; for (let k = 0; k < 11 && buf[p + k]; k++) nombre += String.fromCharCode(buf[p + k]);
      campos.push({nombre: nombre.trim(), tipo: String.fromCharCode(buf[p + 11]), largo: buf[p + 16], dec: buf[p + 17]});
    }
    let cod = (cpg || '').trim().toLowerCase();
    if (/utf-?8|65001/.test(cod)) cod = 'utf-8';
    else if (/1252|ansi|latin/.test(cod) || ldid === 0x57) cod = 'windows-1252';
    else cod = null;
    const decUtf = new TextDecoder('utf-8', {fatal: true}), decAnsi = new TextDecoder('windows-1252');
    const texto = b => {
      if (cod === 'windows-1252') return decAnsi.decode(b);
      try { return decUtf.decode(b); } catch { return decAnsi.decode(b); }
    };
    const filas = [];
    for (let i = 0; i < n; i++) {
      const r = lh + i * lr;
      if (r + lr > buf.byteLength) break;
      const borrado = buf[r] === 0x2A;
      let p = r + 1; const at = {};
      for (const c of campos) {
        const s = texto(buf.subarray(p, p + c.largo)).replace(/\0/g, '').trim();
        p += c.largo;
        if (c.tipo === 'N' || c.tipo === 'F') at[c.nombre] = s === '' || isNaN(+s) ? null : +s;
        else if (c.tipo === 'L') at[c.nombre] = /^[YyTt]/.test(s) ? 1 : /^[NnFf]/.test(s) ? 0 : null;
        else at[c.nombre] = s;
      }
      filas.push({at, borrado});
    }
    const camposCapa = campos.map(c => ({nombre: c.nombre, tipo: (c.tipo === 'N' || c.tipo === 'F') ? (c.dec > 0 ? 'real' : 'entero') : c.tipo === 'L' ? 'entero' : 'texto'}));
    return {filas, campos: camposCapa};
  }
  function capaShapefile(partes, nombre) {
    if (!partes.shp) return {error: `Falta el archivo .shp de "${nombre}".`};
    const geoms = leerSHP(partes.shp);
    const avisos = [];
    let filas = [], campos = [];
    if (partes.dbf) ({filas, campos} = leerDBF(partes.dbf, partes.cpg));
    else avisos.push('Falta el .dbf: la capa se leyó sin atributos.');
    const entidades = geoms.map((g, i) => ({atributos: filas[i] ? filas[i].at : {}, geom: g, borrado: filas[i]?.borrado}))
      .filter(e => !e.borrado).map(({borrado, ...e}) => e);
    let crs, deteccion;
    if (partes.prj) {
      const r = C.desdeWKT(partes.prj);
      if (r.error) return {error: r.error + ' (según el .prj)'};
      crs = {sistema: r.sistema, datum: r.datum, zona: r.zona};
      deteccion = `${C.nombre(crs)} según el .prj${r.nota ? '; ' + r.nota : ''}.`;
    } else {
      const sis = sistemaPorRango(coordsDe(entidades));
      crs = {sistema: sis || 'utm', datum: null, zona: null};
      deteccion = `${sis === 'geo' ? 'Geográficas' : 'UTM'} por el rango de los valores. Falta el .prj: confirma el datum${sis === 'geo' ? '' : ' y la zona'}.`;
    }
    return {nombre, campos, entidades, crs, deteccion, avisos};
  }

  /* ---------------- GeoPackage ---------------- */
  let promesaSql = null;
  function cargarSqlJs() {
    if (promesaSql) return promesaSql;
    promesaSql = (async () => {
      if (typeof initSqlJs === 'undefined') {
        if (typeof document === 'undefined') { globalThis.initSqlJs = require('./vendor/sql-wasm-inline-1.17.0.js'); }
        else await new Promise((ok, mal) => {
          const s = document.createElement('script');
          s.src = 'js/vendor/sql-wasm-inline-1.17.0.js';
          s.onload = ok; s.onerror = () => mal(new Error('No se pudo cargar el lector de GeoPackage (js/vendor/sql-wasm-inline-1.17.0.js).'));
          document.head.appendChild(s);
        });
      }
      return initSqlJs();
    })();
    promesaSql.catch(() => { promesaSql = null; });
    return promesaSql;
  }
  function leerWKB(u8, off = 0) {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let p = off;
    function geom() {
      const le = u8[p] === 1; p += 1;
      let t = dv.getUint32(p, le); p += 4;
      let dims = 2;
      if (t & 0x80000000) dims++;
      if (t & 0x40000000) dims++;
      if (t & 0x20000000) p += 4; // SRID de EWKB
      t &= 0x0FFFFFFF;
      const fam = t % 1000, iso = Math.floor(t / 1000);
      if (iso === 1 || iso === 2) dims = 3; else if (iso === 3) dims = 4;
      const u32 = () => { const v = dv.getUint32(p, le); p += 4; return v; };
      const punto = () => { const c = [dv.getFloat64(p, le), dv.getFloat64(p + 8, le)]; p += 8 * dims; return c; };
      const serie = () => { const n = u32(), a = []; for (let i = 0; i < n; i++) a.push(punto()); return a; };
      switch (fam) {
        case 1: { const c = punto(); return Number.isNaN(c[0]) ? null : {type: 'Point', coordinates: c}; }
        case 2: return {type: 'LineString', coordinates: serie()};
        case 3: { const n = u32(), r = []; for (let i = 0; i < n; i++) r.push(serie()); return {type: 'Polygon', coordinates: r}; }
        case 4: case 5: case 6: {
          const n = u32(), hijos = []; for (let i = 0; i < n; i++) hijos.push(geom());
          return {type: {4: 'MultiPoint', 5: 'MultiLineString', 6: 'MultiPolygon'}[fam], coordinates: hijos.filter(Boolean).map(h => h.coordinates)};
        }
        case 7: throw new Error('GeometryCollection no soportada');
        default: throw new Error('geometría curva o no soportada (tipo WKB ' + t + ')');
      }
    }
    return geom();
  }
  function leerBlobGPKG(b) {
    if (!b || b.length < 8) return null;
    if (b[0] !== 0x47 || b[1] !== 0x50) return leerWKB(b, 0); // WKB sin encabezado GP
    const flags = b[3];
    if (flags & 0x10) return null; // geometría vacía
    const env = [0, 32, 48, 48, 64][(flags >> 1) & 7] ?? 0;
    return leerWKB(b, 8 + env);
  }
  async function capasGPKG(u8) {
    const SQL = await cargarSqlJs();
    const db = new SQL.Database(u8);
    const res = db.exec(`SELECT c.table_name, g.column_name, g.geometry_type_name, g.srs_id FROM gpkg_contents c JOIN gpkg_geometry_columns g ON g.table_name = c.table_name WHERE c.data_type = 'features' ORDER BY c.table_name`);
    const capas = (res[0]?.values || []).map(([tabla, col, tipo, srs]) => ({tabla, col, tipo, srs}));
    return {db, capas};
  }
  function capaGPKG(db, info) {
    const avisos = [];
    const srs = db.exec(`SELECT organization, organization_coordsys_id, definition FROM gpkg_spatial_ref_sys WHERE srs_id = ${+info.srs}`)[0]?.values[0];
    let r;
    if (!srs) r = {error: `El sistema de referencia ${info.srs} no está definido en el GeoPackage.`};
    else if (String(srs[0]).toUpperCase() === 'EPSG') { r = C.desdeEPSG(srs[1]); if (r.error) { const w = C.desdeWKT(srs[2]); if (w && !w.error) r = w; } }
    else r = C.desdeWKT(srs[2]) || {error: 'Sistema de referencia sin definición.'};
    if (r.error) return {error: r.error};
    const crs = {sistema: r.sistema, datum: r.datum, zona: r.zona};
    const info2 = db.exec(`PRAGMA table_info("${info.tabla.replace(/"/g, '""')}")`)[0].values; // cid, name, type, notnull, dflt, pk
    const pk = info2.filter(c => c[5]).map(c => c[1]);
    const cols = info2.map(c => c[1]).filter(n => n !== info.col && !(pk.length === 1 && pk[0] === n));
    const st = db.prepare(`SELECT ${[info.col, ...cols].map(n => `"${n.replace(/"/g, '""')}"`).join(',')} FROM "${info.tabla.replace(/"/g, '""')}"`);
    const entidades = [];
    let fallidas = 0;
    while (st.step()) {
      const v = st.get();
      let geom = null;
      try { geom = leerBlobGPKG(v[0]); } catch (e) { fallidas++; if (fallidas === 1) avisos.push('Algunas geometrías no se pudieron leer: ' + e.message + '.'); }
      const atributos = {};
      cols.forEach((n, j) => { const x = v[j + 1]; atributos[n] = x instanceof Uint8Array ? '(binario)' : x; });
      entidades.push({atributos, geom});
    }
    st.free();
    if (fallidas > 1) avisos[avisos.length - 1] += ` (${fallidas} entidades sin geometría)`;
    return {nombre: info.tabla, campos: tiposCampos(entidades, cols), entidades, crs, avisos,
      deteccion: `${C.nombre(crs)} según el GeoPackage${String(srs[0]).toUpperCase() === 'EPSG' ? ' (EPSG:' + srs[1] + ')' : ''}${r.nota ? '; ' + r.nota : ''}.`};
  }

  /* ---------------- Entrada de archivos ---------------- */
  // archivos: [{nombre, datos: Uint8Array}] -> {tipo:'csv', texto, nombre} | {tipo:'capa', capa} | {tipo:'gpkg', db, capas, nombre} | {error}
  async function abrir(archivos) {
    let lista = [];
    for (const a of archivos) {
      if (ext(a.nombre) === 'zip') lista.push(...(await Z.leer(a.datos)).filter(x => !/(^|\/)__MACOSX\//.test(x.nombre)));
      else lista.push(a);
    }
    const porExt = e => lista.filter(a => ext(a.nombre) === e);
    if (porExt('gpkg').length) {
      const a = porExt('gpkg')[0];
      const {db, capas} = await capasGPKG(a.datos);
      if (!capas.length) return {error: 'El GeoPackage no tiene capas vectoriales.'};
      return {tipo: 'gpkg', db, capas, nombre: base(a.nombre)};
    }
    if (porExt('shp').length) {
      const s = porExt('shp')[0], b = base(s.nombre).toLowerCase();
      const de = e => lista.find(a => ext(a.nombre) === e && base(a.nombre).toLowerCase() === b);
      const txt = x => x ? new TextDecoder('utf-8').decode(x.datos).replace(/^\uFEFF/, '') : null;
      const capa = capaShapefile({shp: s.datos, dbf: de('dbf')?.datos, prj: txt(de('prj')), cpg: txt(de('cpg'))}, base(s.nombre));
      if (capa.error) return capa;
      if (porExt('shp').length > 1) (capa.avisos ||= []).push(`El archivo trae ${porExt('shp').length} shapefiles; se leyó "${base(s.nombre)}".`);
      return {tipo: 'capa', capa};
    }
    if (porExt('dbf').length || porExt('prj').length) return {error: 'Falta el archivo .shp. Selecciona juntos el .shp, .dbf, .prj (y .cpg), o sube el .zip.'};
    const js = lista.find(a => ['geojson', 'json'].includes(ext(a.nombre)));
    if (js) { const capa = leerGeoJSON(new TextDecoder('utf-8').decode(js.datos), js.nombre); return capa.error ? capa : {tipo: 'capa', capa}; }
    const csv = lista.find(a => ['csv', 'txt', 'tsv'].includes(ext(a.nombre)));
    if (csv) {
      let texto;
      try { texto = new TextDecoder('utf-8', {fatal: true}).decode(csv.datos); } catch { texto = new TextDecoder('windows-1252').decode(csv.datos); }
      return {tipo: 'csv', texto, nombre: base(csv.nombre)};
    }
    return {error: 'Formato no reconocido. Usa CSV, GeoJSON, SHP (o .zip con el shapefile) o GPKG.'};
  }

  return {abrir, leerCSV, leerGeoJSON, leerSHP, leerDBF, capaShapefile, capasGPKG, capaGPKG, leerWKB, leerBlobGPKG, cargarSqlJs, sistemaPorRango, coordsDe, recorrer, tiposCampos, areaFirmada};
})();
if (typeof module !== 'undefined') module.exports = Lectores;
