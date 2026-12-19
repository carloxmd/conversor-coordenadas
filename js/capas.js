/* Conversión de capas completas y escritura en CSV, KML, GeoJSON, Shapefile (.zip) y GeoPackage. Sin DOM. */
const Capas = (() => {
  const M = typeof Motor !== 'undefined' ? Motor : require('./motor.js');
  const C = typeof CRS !== 'undefined' ? CRS : require('./crs.js');
  const Z = typeof Zip !== 'undefined' ? Zip : require('./zip.js');
  const L = typeof Lectores !== 'undefined' ? Lectores : require('./lectores.js');

  const mapear = (c, f) => typeof c[0] === 'number' ? f(c) : c.map(x => mapear(x, f));
  const sinTildes = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const etiquetaCRS = c => c.sistema === 'geo' ? `${c.datum} geograficas` : `${c.datum} UTM ${c.zona}S`;

  // Vértices de una geometría, sin repetir el punto de cierre de los anillos
  function vertices(g) {
    if (!g) return [];
    switch (g.type) {
      case 'Point': return [g.coordinates];
      case 'MultiPoint': case 'LineString': return g.coordinates;
      case 'MultiLineString': return g.coordinates.flat();
      case 'Polygon': return g.coordinates.flatMap(r => r.slice(0, -1));
      case 'MultiPolygon': return g.coordinates.flatMap(p => p.flatMap(r => r.slice(0, -1)));
      default: return [];
    }
  }

  /* entrada: {sistema, datum, zona}; salida: {sistema, datum, zona|null}; opciones: {params, campoId} */
  function convertir(capa, entrada, salida, opciones = {}) {
    const avisos = [];
    const todos = L.coordsDe(capa.entidades);
    if (!todos.length) return {error: 'La capa no tiene coordenadas.'};
    // Zona de salida única para toda la capa
    let zona = salida.zona || null;
    if (!zona) {
      const zonasEnt = new Set(capa.entidades.map(e => e.zona || entrada.zona));
      if (entrada.sistema === 'utm' && zonasEnt.size === 1) zona = [...zonasEnt][0];
      else {
        let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
        for (const [x, y] of todos) { xmin = Math.min(xmin, x); xmax = Math.max(xmax, x); ymin = Math.min(ymin, y); ymax = Math.max(ymax, y); }
        const cx = (xmin + xmax) / 2, cy = (ymin + ymax) / 2;
        const e0 = entrada.sistema === 'utm' ? {sistema: 'utm', datum: entrada.datum, E: cx, N: cy, zona: entrada.zona} : {sistema: 'geo', datum: entrada.datum, lat: cy, lon: cx};
        const r0 = M.convertir(e0, {params: opciones.params});
        zona = r0.error ? 18 : M.zonaDeLon(r0.geo.WGS84.lon);
        if (zona < 17 || zona > 19) zona = Math.min(19, Math.max(17, zona));
      }
    }
    const cache = new Map(), filas = [];
    let errores = 0;
    const conv = (x, y, zEnt) => {
      const k = x + ',' + y + ',' + zEnt;
      if (cache.has(k)) return cache.get(k);
      const e = entrada.sistema === 'utm' ? {sistema: 'utm', datum: entrada.datum, E: x, N: y, zona: zEnt} : {sistema: 'geo', datum: entrada.datum, lat: y, lon: x};
      const r = M.convertir(e, {params: opciones.params, zonaSalida: zona});
      cache.set(k, r);
      return r;
    };
    const xy = r => salida.sistema === 'utm' ? [r.utm[salida.datum].E, r.utm[salida.datum].N] : [r.geo[salida.datum].lon, r.geo[salida.datum].lat];
    const esPunto = capa.entidades.every(e => !e.geom || e.geom.type === 'Point');
    const entidades = capa.entidades.map((e, i) => {
      const zEnt = e.zona || entrada.zona;
      const idTxt = String((opciones.campoId && e.atributos[opciones.campoId] != null && e.atributos[opciones.campoId] !== '') ? e.atributos[opciones.campoId] : i + 1);
      let geom = null, fallo = null;
      if (e.geom) {
        geom = {type: e.geom.type, coordinates: mapear(e.geom.coordinates, ([x, y]) => {
          const r = conv(x, y, zEnt);
          if (r.error) { fallo = r.error; return [NaN, NaN]; }
          return xy(r);
        })};
        if (fallo) { errores++; geom = null; }
        vertices(e.geom).forEach((c, k) => {
          const r = conv(c[0], c[1], zEnt);
          const a = entrada.sistema === 'utm' ? c[0] : c[1], b = entrada.sistema === 'utm' ? c[1] : c[0];
          filas.push({id: esPunto ? idTxt : `${idTxt}-v${k + 1}`, entidad: idTxt, vertice: k + 1, a, b, zona: zEnt, r, atributos: esPunto ? e.atributos : null,
            entradaTxt: entrada.sistema === 'utm' ? [c[0], c[1], zEnt + 'S'] : [c[1].toFixed(9), c[0].toFixed(9)]});
        });
      }
      return {atributos: {...e.atributos}, geom, idTxt};
    });
    if (errores) avisos.push(`${errores} ${errores === 1 ? 'entidad no se pudo convertir y quedó' : 'entidades no se pudieron convertir y quedaron'} sin geometría.`);
    const crsSalida = {sistema: salida.sistema, datum: salida.datum, zona: salida.sistema === 'utm' ? zona : null};
    // Campos añadidos
    const campos = capa.campos.map(c => ({...c}));
    const nombres = new Set(campos.map(c => c.nombre.toUpperCase()));
    const nuevo = (n, tipo, dec) => { let s = n, k = 1; while (nombres.has(s.toUpperCase())) s = n.slice(0, 8) + '_' + k++; nombres.add(s.toUpperCase()); campos.push({nombre: s, tipo, dec, añadido: true}); return s; };
    const tr = entrada.datum === salida.datum ? 'Ninguna' : (opciones.params?.id || 'EPSG:1208');
    if (esPunto) {
      const [nx, ny] = salida.sistema === 'utm' ? [`E_${salida.datum}`, `N_${salida.datum}`] : [`LON_${salida.datum}`, `LAT_${salida.datum}`];
      const fx = nuevo(nx, 'real', salida.sistema === 'utm' ? 3 : 9), fy = nuevo(ny, 'real', salida.sistema === 'utm' ? 3 : 9);
      entidades.forEach(e => { e.atributos[fx] = e.geom ? e.geom.coordinates[0] : null; e.atributos[fy] = e.geom ? e.geom.coordinates[1] : null; });
    }
    const fo = nuevo('CRS_ORIG', 'texto'), ft = nuevo('TRANSF', 'texto');
    const orig = etiquetaCRS(entrada.sistema === 'utm' && new Set(capa.entidades.map(e => e.zona || entrada.zona)).size > 1 ? {...entrada, zona: 'var.'} : entrada);
    entidades.forEach(e => { e.atributos[fo] = orig; e.atributos[ft] = tr; });
    if (zona !== null && salida.sistema === 'utm') {
      const fuera = filas.filter(f => !f.r.error && M.zonaDeLon(f.r.geo.WGS84.lon) !== zona).length;
      if (fuera) avisos.push(`${fuera} ${fuera === 1 ? 'vértice está' : 'vértices están'} fuera de la zona ${zona}S y se ${fuera === 1 ? 'calculó' : 'calcularon'} en zona extendida.`);
    }
    return {capa: {nombre: capa.nombre, campos, entidades}, crs: crsSalida, filas, avisos, zona};
  }

  /* ---------------- CSV ---------------- */
  const celda = (v, sep) => { const s = v == null ? '' : String(v); return /["\r\n]/.test(s) || s.includes(sep) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  function aCSV(conv, entrada, salida, sep = ',') {
    const {filas} = conv;
    const esPunto = filas.every(f => f.atributos);
    const camposAt = esPunto ? [...new Set(filas.flatMap(f => Object.keys(f.atributos || {})))] : [];
    const entCols = entrada.sistema === 'utm' ? [`Este_${entrada.datum}_entrada`, `Norte_${entrada.datum}_entrada`, 'Zona_entrada'] : [`Latitud_${entrada.datum}_entrada`, `Longitud_${entrada.datum}_entrada`];
    const s = {...salida};
    const cab = esPunto ? ['Punto', ...camposAt, ...entCols, ...M.columnasSalida(s), 'Observaciones']
      : ['Entidad', 'Vertice', ...entCols, ...M.columnasSalida(s), 'Observaciones'];
    const out = filas.map(f => {
      const sal = f.r.error ? M.columnasSalida(s).map(() => '') : M.valoresSalida({...f.r, zona: conv.zona}, s);
      const obs = f.r.error || f.r.avisos.join(' | ');
      return esPunto ? [f.entidad, ...camposAt.map(k => f.atributos[k]), ...f.entradaTxt, ...sal, obs] : [f.entidad, f.vertice, ...f.entradaTxt, ...sal, obs];
    });
    return '\uFEFF' + [cab, ...out].map(r => r.map(v => celda(v, sep)).join(sep)).join('\r\n') + '\r\n';
  }

  /* ---------------- KML (siempre WGS84 geográficas) ---------------- */
  const esc = s => String(s ?? '').replace(/[<>&"']/g, c => ({'<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;'}[c]));
  function aKML(convWGS, nombre) {
    const cs = a => a.map(c => `${c[0].toFixed(9)},${c[1].toFixed(9)},0`).join(' ');
    const pol = p => `<Polygon><outerBoundaryIs><LinearRing><coordinates>${cs(p[0])}</coordinates></LinearRing></outerBoundaryIs>${p.slice(1).map(h => `<innerBoundaryIs><LinearRing><coordinates>${cs(h)}</coordinates></LinearRing></innerBoundaryIs>`).join('')}</Polygon>`;
    const geo = g => {
      switch (g.type) {
        case 'Point': return `<Point><coordinates>${cs([g.coordinates])}</coordinates></Point>`;
        case 'MultiPoint': return `<MultiGeometry>${g.coordinates.map(c => `<Point><coordinates>${cs([c])}</coordinates></Point>`).join('')}</MultiGeometry>`;
        case 'LineString': return `<LineString><coordinates>${cs(g.coordinates)}</coordinates></LineString>`;
        case 'MultiLineString': return `<MultiGeometry>${g.coordinates.map(l => `<LineString><coordinates>${cs(l)}</coordinates></LineString>`).join('')}</MultiGeometry>`;
        case 'Polygon': return pol(g.coordinates);
        case 'MultiPolygon': return `<MultiGeometry>${g.coordinates.map(pol).join('')}</MultiGeometry>`;
      }
      return '';
    };
    const pm = convWGS.capa.entidades.filter(e => e.geom).map(e => {
      const datos = Object.entries(e.atributos).map(([k, v]) => `<Data name="${esc(k)}"><value>${esc(v)}</value></Data>`).join('');
      return `<Placemark><name>${esc(e.idTxt)}</name><styleUrl>#s</styleUrl><ExtendedData>${datos}</ExtendedData>${geo(e.geom)}</Placemark>`;
    }).join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${esc(nombre)}</name>\n<Style id="s"><LineStyle><color>ff1f3dd8</color><width>2</width></LineStyle><PolyStyle><color>401f3dd8</color></PolyStyle></Style>\n${pm}\n</Document></kml>\n`;
  }

  /* ---------------- GeoJSON ---------------- */
  function aGeoJSON(conv, nombre) {
    const cod = C.codigo(conv.crs);
    const fc = {type: 'FeatureCollection', name: nombre};
    if (cod !== 4326) fc.crs = {type: 'name', properties: {name: `urn:ogc:def:crs:EPSG::${cod}`}};
    const r = x => conv.crs.sistema === 'utm' ? Math.round(x * 1e4) / 1e4 : Math.round(x * 1e10) / 1e10;
    fc.features = conv.capa.entidades.map(e => ({type: 'Feature', properties: e.atributos,
      geometry: e.geom ? {type: e.geom.type, coordinates: mapear(e.geom.coordinates, ([x, y]) => [r(x), r(y)])} : null}));
    return JSON.stringify(fc);
  }

  /* ---------------- Shapefile ---------------- */
  const familia = t => ({Point: 'punto', MultiPoint: 'multipunto', LineString: 'linea', MultiLineString: 'linea', Polygon: 'poligono', MultiPolygon: 'poligono'}[t]);
  function nombresDBF(campos) {
    const usados = new Set();
    return campos.map(c => {
      let n = sinTildes(c.nombre).replace(/[^A-Za-z0-9_]/g, '_').slice(0, 10) || 'CAMPO';
      let s = n, k = 1;
      while (usados.has(s.toUpperCase())) { const suf = '_' + k++; s = n.slice(0, 10 - suf.length) + suf; }
      usados.add(s.toUpperCase());
      return s;
    });
  }
  function bytesUtf8Cortados(s, max) {
    const b = new TextEncoder().encode(s);
    if (b.length <= max) return b;
    let n = max; while (n > 0 && (b[n] & 0xC0) === 0x80) n--;
    return b.subarray(0, n);
  }
  function aSHP(conv, nombre) {
    const ents = conv.capa.entidades;
    const fams = new Set(ents.filter(e => e.geom).map(e => familia(e.geom.type)));
    if (fams.size > 1) return {error: 'La capa mezcla tipos de geometría (puntos, líneas o polígonos); el shapefile admite uno solo. Usa GPKG o GeoJSON.'};
    const fam = [...fams][0] || 'punto';
    const tipo = {punto: 1, multipunto: 8, linea: 3, poligono: 5}[fam];
    // Geometrías como listas de partes
    const partesDe = g => {
      if (!g) return null;
      if (fam === 'punto') return [[g.coordinates]];
      if (fam === 'multipunto') return [g.type === 'Point' ? [g.coordinates] : g.coordinates];
      if (fam === 'linea') return g.type === 'LineString' ? [g.coordinates] : g.coordinates;
      const pols = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
      return pols.flatMap(p => p.map((r, k) => {
        const horario = L.areaFirmada(r) > 0;
        return (k === 0) === horario ? r : r.slice().reverse(); // exterior horario, huecos antihorarios
      }));
    };
    const regs = ents.map(e => partesDe(e.geom));
    const bboxDe = pts => pts.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
    const todos = regs.filter(Boolean).flatMap(p => p.flat());
    const bb = todos.length ? bboxDe(todos) : [0, 0, 0, 0];
    const contenido = regs.map(p => {
      if (!p) return 4;
      if (tipo === 1) return 20;
      const n = p.reduce((s, a) => s + a.length, 0);
      return tipo === 8 ? 40 + 16 * n : 44 + 4 * p.length + 16 * n;
    });
    const largoShp = 100 + contenido.reduce((s, c) => s + 8 + c, 0);
    const shp = new DataView(new ArrayBuffer(largoShp)), shx = new DataView(new ArrayBuffer(100 + 8 * regs.length));
    const encabezado = (dv, largo) => {
      dv.setInt32(0, 9994, false); dv.setInt32(24, largo / 2, false); dv.setInt32(28, 1000, true); dv.setInt32(32, tipo, true);
      [bb[0], bb[1], bb[2], bb[3], 0, 0, 0, 0].forEach((v, k) => dv.setFloat64(36 + 8 * k, v, true));
    };
    encabezado(shp, largoShp); encabezado(shx, 100 + 8 * regs.length);
    let p = 100;
    regs.forEach((partes, i) => {
      shx.setInt32(100 + 8 * i, p / 2, false); shx.setInt32(104 + 8 * i, contenido[i] / 2, false);
      shp.setInt32(p, i + 1, false); shp.setInt32(p + 4, contenido[i] / 2, false);
      let q = p + 8;
      if (!partes) shp.setInt32(q, 0, true);
      else if (tipo === 1) { shp.setInt32(q, 1, true); shp.setFloat64(q + 4, partes[0][0][0], true); shp.setFloat64(q + 12, partes[0][0][1], true); }
      else {
        const pts = partes.flat(), b = bboxDe(pts);
        shp.setInt32(q, tipo, true); b.forEach((v, k) => shp.setFloat64(q + 4 + 8 * k, v, true));
        if (tipo === 8) {
          shp.setInt32(q + 36, pts.length, true);
          pts.forEach(([x, y], k) => { shp.setFloat64(q + 40 + 16 * k, x, true); shp.setFloat64(q + 48 + 16 * k, y, true); });
        } else {
          shp.setInt32(q + 36, partes.length, true); shp.setInt32(q + 40, pts.length, true);
          let acc = 0; partes.forEach((a, k) => { shp.setInt32(q + 44 + 4 * k, acc, true); acc += a.length; });
          const ini = q + 44 + 4 * partes.length;
          pts.forEach(([x, y], k) => { shp.setFloat64(ini + 16 * k, x, true); shp.setFloat64(ini + 8 + 16 * k, y, true); });
        }
      }
      p += 8 + contenido[i];
    });
    // DBF
    const campos = conv.capa.campos, nomb = nombresDBF(campos);
    const fmtNum = (v, c) => v == null || v === '' || !Number.isFinite(+v) ? '' : c.tipo === 'entero' ? String(Math.round(+v)) : (+v).toFixed(c.decUsado);
    const defs = campos.map((c, j) => {
      if (c.tipo === 'texto') {
        const w = Math.min(254, Math.max(1, ...ents.map(e => new TextEncoder().encode(String(e.atributos[c.nombre] ?? '')).length)));
        return {n: nomb[j], t: 'C', w, d: 0, c};
      }
      const dec = c.tipo === 'entero' ? 0 : (c.dec ?? Math.min(10, Math.max(0, ...ents.map(e => { const s = String(e.atributos[c.nombre] ?? ''); const m = s.match(/\.(\d+)/); return m ? m[1].length : 0; }))));
      const cc = {...c, decUsado: dec};
      const w = Math.min(24, Math.max(dec ? dec + 2 : 1, ...ents.map(e => fmtNum(e.atributos[c.nombre], cc).length)));
      return {n: nomb[j], t: 'N', w, d: dec, c: cc};
    });
    const lh = 32 + 32 * defs.length + 1, lr = 1 + defs.reduce((s, d) => s + d.w, 0);
    const dbf = new Uint8Array(lh + lr * ents.length + 1);
    const ddv = new DataView(dbf.buffer);
    const hoy = new Date();
    dbf[0] = 0x03; dbf[1] = hoy.getFullYear() - 1900; dbf[2] = hoy.getMonth() + 1; dbf[3] = hoy.getDate();
    ddv.setUint32(4, ents.length, true); ddv.setUint16(8, lh, true); ddv.setUint16(10, lr, true);
    defs.forEach((d, k) => {
      const o = 32 + 32 * k;
      for (let i = 0; i < d.n.length; i++) dbf[o + i] = d.n.charCodeAt(i);
      dbf[o + 11] = d.t.charCodeAt(0); dbf[o + 16] = d.w; dbf[o + 17] = d.d;
    });
    dbf[lh - 1] = 0x0D;
    ents.forEach((e, i) => {
      let o = lh + i * lr;
      dbf[o++] = 0x20;
      for (const d of defs) {
        dbf.fill(0x20, o, o + d.w);
        const v = e.atributos[d.c.nombre];
        if (d.t === 'C') dbf.set(bytesUtf8Cortados(String(v ?? ''), d.w), o);
        else { let s = fmtNum(v, d.c); if (s.length > d.w) s = (+v).toPrecision(Math.max(1, d.w - 6)); for (let k = 0; k < s.length && k < d.w; k++) dbf[o + d.w - s.length + k] = s.charCodeAt(k); }
        o += d.w;
      }
    });
    dbf[dbf.length - 1] = 0x1A;
    const enc = new TextEncoder(), b = sinTildes(nombre).replace(/[^\w-]+/g, '_') || 'capa';
    const renombrados = defs.filter(d => d.n !== d.c.nombre).map(d => `${d.c.nombre} → ${d.n}`);
    return {
      datos: Z.escribir([
        {nombre: b + '.shp', datos: new Uint8Array(shp.buffer)}, {nombre: b + '.shx', datos: new Uint8Array(shx.buffer)},
        {nombre: b + '.dbf', datos: dbf}, {nombre: b + '.prj', datos: enc.encode(C.prjESRI(conv.crs))}, {nombre: b + '.cpg', datos: enc.encode('UTF-8')}
      ]),
      avisos: renombrados.length ? [`Nombres de campo acortados a 10 caracteres para el shapefile: ${renombrados.join(', ')}.`] : []
    };
  }

  /* ---------------- GeoPackage ---------------- */
  function wkb(g) {
    const partes = [];
    const u8 = v => partes.push(Uint8Array.of(v));
    const u32 = v => { const b = new DataView(new ArrayBuffer(4)); b.setUint32(0, v, true); partes.push(new Uint8Array(b.buffer)); };
    const pts = a => { const b = new DataView(new ArrayBuffer(16 * a.length)); a.forEach(([x, y], k) => { b.setFloat64(16 * k, x, true); b.setFloat64(16 * k + 8, y, true); }); partes.push(new Uint8Array(b.buffer)); };
    const esc = (t, f) => { u8(1); u32(t); f(); };
    const punto = c => esc(1, () => pts([c]));
    const linea = c => esc(2, () => { u32(c.length); pts(c); });
    const poli = c => esc(3, () => { u32(c.length); c.forEach(r => { u32(r.length); pts(r); }); });
    switch (g.type) {
      case 'Point': punto(g.coordinates); break;
      case 'LineString': linea(g.coordinates); break;
      case 'Polygon': poli(g.coordinates); break;
      case 'MultiPoint': esc(4, () => { u32(g.coordinates.length); g.coordinates.forEach(punto); }); break;
      case 'MultiLineString': esc(5, () => { u32(g.coordinates.length); g.coordinates.forEach(linea); }); break;
      case 'MultiPolygon': esc(6, () => { u32(g.coordinates.length); g.coordinates.forEach(poli); }); break;
    }
    const out = new Uint8Array(partes.reduce((s, x) => s + x.length, 0));
    let o = 0; for (const x of partes) { out.set(x, o); o += x.length; }
    return out;
  }
  function blobGPKG(g, srs) {
    const cuerpo = wkb(g);
    let xmin = Infinity, ymin = Infinity, xmax = -Infinity, ymax = -Infinity;
    for (const [x, y] of L.recorrer(g.coordinates)) { xmin = Math.min(xmin, x); xmax = Math.max(xmax, x); ymin = Math.min(ymin, y); ymax = Math.max(ymax, y); }
    const h = new DataView(new ArrayBuffer(40));
    h.setUint8(0, 0x47); h.setUint8(1, 0x50); h.setUint8(2, 0); h.setUint8(3, 0x03); h.setInt32(4, srs, true);
    [xmin, xmax, ymin, ymax].forEach((v, k) => h.setFloat64(8 + 8 * k, v, true));
    const out = new Uint8Array(40 + cuerpo.length); out.set(new Uint8Array(h.buffer)); out.set(cuerpo, 40);
    return {blob: out, bb: [xmin, ymin, xmax, ymax]};
  }
  async function aGPKG(conv, nombre, descripcion) {
    const SQL = await L.cargarSqlJs();
    const db = new SQL.Database();
    const srs = C.codigo(conv.crs);
    const tabla = sinTildes(nombre).replace(/[^\w]+/g, '_').replace(/^(\d)/, '_$1').toLowerCase() || 'capa';
    const q = s => '"' + String(s).replace(/"/g, '""') + '"';
    const tipos = new Set(conv.capa.entidades.filter(e => e.geom).map(e => e.geom.type.toUpperCase()));
    let tipoGeom = tipos.size === 1 ? [...tipos][0] : 'GEOMETRY';
    // Simple + múltiple de la misma familia: se guarda todo como múltiple
    const fam = [...tipos].map(t => t.replace(/^MULTI/, ''));
    if (tipos.size === 2 && fam[0] === fam[1]) tipoGeom = 'MULTI' + fam[0];
    const comoMulti = g => (tipoGeom.startsWith('MULTI') && !g.type.startsWith('Multi')) ? {type: 'Multi' + g.type, coordinates: [g.coordinates]} : g;
    const campos = conv.capa.campos.filter(c => !/^(fid|geom)$/i.test(c.nombre));
    const sqlTipo = t => ({texto: 'TEXT', entero: 'INTEGER', real: 'REAL'}[t] || 'TEXT');
    db.run(`PRAGMA application_id = 1196444487; PRAGMA user_version = 10400;
      CREATE TABLE gpkg_spatial_ref_sys (srs_name TEXT NOT NULL, srs_id INTEGER NOT NULL PRIMARY KEY, organization TEXT NOT NULL, organization_coordsys_id INTEGER NOT NULL, definition TEXT NOT NULL, description TEXT);
      CREATE TABLE gpkg_contents (table_name TEXT NOT NULL PRIMARY KEY, data_type TEXT NOT NULL, identifier TEXT UNIQUE, description TEXT DEFAULT '', last_change DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), min_x DOUBLE, min_y DOUBLE, max_x DOUBLE, max_y DOUBLE, srs_id INTEGER, CONSTRAINT fk_gc_r_srs_id FOREIGN KEY (srs_id) REFERENCES gpkg_spatial_ref_sys(srs_id));
      CREATE TABLE gpkg_geometry_columns (table_name TEXT NOT NULL, column_name TEXT NOT NULL, geometry_type_name TEXT NOT NULL, srs_id INTEGER NOT NULL, z TINYINT NOT NULL, m TINYINT NOT NULL, CONSTRAINT pk_geom_cols PRIMARY KEY (table_name, column_name), CONSTRAINT uk_gc_table_name UNIQUE (table_name), CONSTRAINT fk_gc_tn FOREIGN KEY (table_name) REFERENCES gpkg_contents(table_name), CONSTRAINT fk_gc_srs FOREIGN KEY (srs_id) REFERENCES gpkg_spatial_ref_sys (srs_id));`);
    const insSrs = db.prepare('INSERT INTO gpkg_spatial_ref_sys VALUES (?,?,?,?,?,?)');
    insSrs.run(['Undefined cartesian SRS', -1, 'NONE', -1, 'undefined', 'undefined cartesian coordinate reference system']);
    insSrs.run(['Undefined geographic SRS', 0, 'NONE', 0, 'undefined', 'undefined geographic coordinate reference system']);
    insSrs.run(['WGS 84 geodetic', 4326, 'EPSG', 4326, C.wktOGC({sistema: 'geo', datum: 'WGS84'}), 'longitude/latitude coordinates in decimal degrees on the WGS 84 spheroid']);
    if (srs !== 4326) insSrs.run([C.nombre(conv.crs), srs, 'EPSG', srs, C.wktOGC(conv.crs), null]);
    insSrs.free();
    db.run(`CREATE TABLE ${q(tabla)} (fid INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, geom ${tipoGeom}${campos.map(c => `, ${q(c.nombre)} ${sqlTipo(c.tipo)}`).join('')})`);
    const ins = db.prepare(`INSERT INTO ${q(tabla)} (geom${campos.map(c => ', ' + q(c.nombre)).join('')}) VALUES (?${campos.map(() => ',?').join('')})`);
    let bb = [Infinity, Infinity, -Infinity, -Infinity];
    db.run('BEGIN');
    for (const e of conv.capa.entidades) {
      let blob = null;
      if (e.geom) { const r = blobGPKG(comoMulti(e.geom), srs); blob = r.blob; bb = [Math.min(bb[0], r.bb[0]), Math.min(bb[1], r.bb[1]), Math.max(bb[2], r.bb[2]), Math.max(bb[3], r.bb[3])]; }
      ins.run([blob, ...campos.map(c => { const v = e.atributos[c.nombre]; return v === undefined || v === '' && c.tipo !== 'texto' ? null : v; })]);
    }
    db.run('COMMIT');
    ins.free();
    if (!Number.isFinite(bb[0])) bb = [null, null, null, null];
    db.run('INSERT INTO gpkg_contents (table_name, data_type, identifier, description, min_x, min_y, max_x, max_y, srs_id) VALUES (?,?,?,?,?,?,?,?,?)', [tabla, 'features', nombre, descripcion || '', ...bb, srs]);
    db.run('INSERT INTO gpkg_geometry_columns VALUES (?,?,?,?,0,0)', [tabla, 'geom', tipoGeom, srs]);
    const datos = db.export();
    db.close();
    return {datos, avisos: []};
  }

  return {convertir, vertices, aCSV, aKML, aGeoJSON, aSHP, aGPKG, wkb, etiquetaCRS};
})();
if (typeof module !== 'undefined') module.exports = Capas;
