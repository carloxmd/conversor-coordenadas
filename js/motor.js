/* Motor de conversión de coordenadas: funciones puras, sin DOM.
   - Transversa de Mercator con las series de Krüger de orden 6 (Karney 2011): error < 1 mm.
   - Cambio de datum por transformación de Helmert (3 o 7 parámetros) en coordenadas geocéntricas.
   Ángulos en grados decimales; latitud sur y longitud oeste negativas. */
const Motor = (() => {
  const D2R = Math.PI / 180, R2D = 180 / Math.PI, SEG2RAD = Math.PI / (180 * 3600);
  const UTM = {k0: 0.9996, FE: 500000, FN_SUR: 10000000};
  const datos = () => (typeof DATOS_GEODESICOS !== 'undefined' ? DATOS_GEODESICOS : require('../data/datums.js'));

  /* ---------- Elipsoide y coeficientes de Krüger ---------- */
  const cache = {};
  function elipsoide(clave) {
    if (cache[clave]) return cache[clave];
    const el = datos().elipsoides[clave];
    if (!el) throw new Error('Elipsoide desconocido: ' + clave);
    const a = el.a, f = 1 / el.f_inv, n = f / (2 - f), e2 = f * (2 - f);
    const n2 = n * n, n3 = n2 * n, n4 = n3 * n, n5 = n4 * n, n6 = n5 * n;
    const A = a / (1 + n) * (1 + n2 / 4 + n4 / 64 + n6 / 256);
    const alfa = [0,
      n / 2 - 2 * n2 / 3 + 5 * n3 / 16 + 41 * n4 / 180 - 127 * n5 / 288 + 7891 * n6 / 37800,
      13 * n2 / 48 - 3 * n3 / 5 + 557 * n4 / 1440 + 281 * n5 / 630 - 1983433 * n6 / 1935360,
      61 * n3 / 240 - 103 * n4 / 140 + 15061 * n5 / 26880 + 167603 * n6 / 181440,
      49561 * n4 / 161280 - 179 * n5 / 168 + 6601661 * n6 / 7257600,
      34729 * n5 / 80640 - 3418889 * n6 / 1995840,
      212378941 * n6 / 319334400];
    const beta = [0,
      n / 2 - 2 * n2 / 3 + 37 * n3 / 96 - n4 / 360 - 81 * n5 / 512 + 96199 * n6 / 604800,
      n2 / 48 + n3 / 15 - 437 * n4 / 1440 + 46 * n5 / 105 - 1118711 * n6 / 3870720,
      17 * n3 / 480 - 37 * n4 / 840 - 209 * n5 / 4480 + 5569 * n6 / 90720,
      4397 * n4 / 161280 - 11 * n5 / 504 - 830251 * n6 / 7257600,
      4583 * n5 / 161280 - 108847 * n6 / 3991680,
      20648693 * n6 / 638668800];
    return (cache[clave] = {clave, nombre: el.nombre, a, f, e2, e: Math.sqrt(e2), A, alfa, beta});
  }
  const elipsoideDe = datum => {
    const d = datos().datums[datum];
    if (!d) throw new Error('Datum desconocido: ' + datum);
    return elipsoide(d.elipsoide);
  };

  /* ---------- Zonas UTM ---------- */
  const zonaDeLon = lon => Math.min(60, Math.max(1, Math.floor((lon + 180) / 6) + 1));
  const meridianoCentral = zona => zona * 6 - 183;

  /* ---------- Geográficas -> UTM (sur) ---------- */
  function geoAUtm(lat, lon, datum, zonaForzada) {
    const el = elipsoideDe(datum);
    const zona = zonaForzada || zonaDeLon(lon);
    const lon0 = meridianoCentral(zona);
    const phi = lat * D2R, lam = (lon - lon0) * D2R;
    const {e, A, alfa} = el;
    const sphi = Math.sin(phi), clam = Math.cos(lam), slam = Math.sin(lam);
    const tau = Math.tan(phi);
    const t = Math.sinh(Math.atanh(sphi) - e * Math.atanh(e * sphi)); // tau'
    const xi1 = Math.atan2(t, clam);
    const eta1 = Math.asinh(slam / Math.sqrt(t * t + clam * clam));
    let xi = xi1, eta = eta1, p = 1, q = 0;
    for (let j = 1; j <= 6; j++) {
      const s = Math.sin(2 * j * xi1), c = Math.cos(2 * j * xi1);
      const sh = Math.sinh(2 * j * eta1), ch = Math.cosh(2 * j * eta1);
      xi += alfa[j] * s * ch;
      eta += alfa[j] * c * sh;
      p += 2 * j * alfa[j] * c * ch;
      q += 2 * j * alfa[j] * s * sh;
    }
    const E = UTM.FE + UTM.k0 * A * eta;
    const N = UTM.FN_SUR + UTM.k0 * A * xi;
    // Convergencia de meridianos y factor de escala del punto
    const gamma = (Math.atan(t / Math.sqrt(1 + t * t) * Math.tan(lam)) + Math.atan2(q, p)) * R2D;
    const k = UTM.k0 * Math.sqrt(1 - el.e2 * sphi * sphi) * Math.sqrt(1 + tau * tau) / Math.sqrt(t * t + clam * clam)
      * (A / el.a) * Math.sqrt(p * p + q * q);
    return {E, N, zona, hemisferio: 'S', convergencia: gamma, escala: k, dLonCM: lon - lon0};
  }

  /* ---------- UTM (sur) -> geográficas ---------- */
  function utmAGeo(E, N, zona, datum) {
    const el = elipsoideDe(datum);
    const {e, e2, A, beta} = el;
    const xi = (N - UTM.FN_SUR) / (UTM.k0 * A);
    const eta = (E - UTM.FE) / (UTM.k0 * A);
    let xi1 = xi, eta1 = eta;
    for (let j = 1; j <= 6; j++) {
      xi1 -= beta[j] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
      eta1 -= beta[j] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
    }
    const sheta = Math.sinh(eta1), sxi = Math.sin(xi1), cxi = Math.cos(xi1);
    const t1 = sxi / Math.sqrt(sheta * sheta + cxi * cxi); // tau'
    let tau = t1;
    for (let i = 0; i < 20; i++) {
      const sig = Math.sinh(e * Math.atanh(e * tau / Math.sqrt(1 + tau * tau)));
      const ti = tau * Math.sqrt(1 + sig * sig) - sig * Math.sqrt(1 + tau * tau);
      const d = (t1 - ti) / Math.sqrt(1 + ti * ti) * (1 + (1 - e2) * tau * tau) / ((1 - e2) * Math.sqrt(1 + tau * tau));
      tau += d;
      if (Math.abs(d) < 1e-14) break;
    }
    const lat = Math.atan(tau) * R2D;
    const lon = meridianoCentral(zona) + Math.atan2(sheta, cxi) * R2D;
    return {lat, lon};
  }

  /* ---------- Geodésicas <-> geocéntricas ---------- */
  function geoACart(lat, lon, h, el) {
    const phi = lat * D2R, lam = lon * D2R, s = Math.sin(phi), c = Math.cos(phi);
    const Nr = el.a / Math.sqrt(1 - el.e2 * s * s);
    return [(Nr + h) * c * Math.cos(lam), (Nr + h) * c * Math.sin(lam), (Nr * (1 - el.e2) + h) * s];
  }
  function cartAGeo(X, Y, Z, el) {
    const p = Math.hypot(X, Y), lon = Math.atan2(Y, X);
    let phi = Math.atan2(Z, p * (1 - el.e2)), h = 0;
    for (let i = 0; i < 10; i++) {
      const s = Math.sin(phi), Nr = el.a / Math.sqrt(1 - el.e2 * s * s);
      h = p / Math.cos(phi) - Nr;
      const nuevo = Math.atan2(Z, p * (1 - el.e2 * Nr / (Nr + h)));
      if (Math.abs(nuevo - phi) < 1e-13) { phi = nuevo; break; }
      phi = nuevo;
    }
    return {lat: phi * R2D, lon: lon * R2D, h};
  }

  /* ---------- Helmert ---------- */
  // Convención "vector de posición" (EPSG 9606). "Marco de coordenadas" (EPSG 9607) invierte el signo de las rotaciones.
  function helmert([X, Y, Z], p, inversa) {
    const sg = inversa ? -1 : 1, rs = (p.convencion === 'marco' ? -1 : 1) * sg * SEG2RAD;
    const tx = sg * (p.tx || 0), ty = sg * (p.ty || 0), tz = sg * (p.tz || 0);
    const rx = rs * (p.rx || 0), ry = rs * (p.ry || 0), rz = rs * (p.rz || 0);
    const m = 1 + sg * (p.ds || 0) * 1e-6;
    return [tx + m * (X - rz * Y + ry * Z), ty + m * (rz * X + Y - rx * Z), tz + m * (-ry * X + rx * Y + Z)];
  }
  function helmertInverso(xyz, p) {
    // Para 3 parámetros el cambio de signo es exacto; con rotaciones se afina por iteración.
    let g = helmert(xyz, p, true);
    if (p.rx || p.ry || p.rz || p.ds) {
      for (let i = 0; i < 5; i++) {
        const f = helmert(g, p, false);
        g = [g[0] + xyz[0] - f[0], g[1] + xyz[1] - f[1], g[2] + xyz[2] - f[2]];
      }
    }
    return g;
  }

  const parametrosPorDefecto = () => ({...datos().transformaciones['EPSG:1208'], convencion: 'vector', id: 'EPSG:1208'});

  // Cambio de datum en 2D (altura elipsoidal 0 a la entrada; la de salida se descarta).
  function cambiarDatum(lat, lon, desde, hacia, params) {
    if (desde === hacia) return {lat, lon};
    const p = params || parametrosPorDefecto();
    if (!((desde === 'PSAD56' && hacia === 'WGS84') || (desde === 'WGS84' && hacia === 'PSAD56')))
      throw new Error('Transformación no disponible: ' + desde + ' → ' + hacia);
    const elA = elipsoideDe(desde), elB = elipsoideDe(hacia);
    const xyz = geoACart(lat, lon, 0, elA);
    const r = desde === 'PSAD56' ? helmert(xyz, p, false) : helmertInverso(xyz, p);
    const g = cartAGeo(r[0], r[1], r[2], elB);
    return {lat: g.lat, lon: g.lon};
  }

  /* ---------- Lectura y formato de ángulos ---------- */
  // Acepta: -12.0543 | 12.0543 S | 12°03'15.5"S | 12 03 15.5 S | S 12 3 15,5 | 77°2'W | 77 2 O
  function leerAngulo(texto, tipo, asumirSurOeste) {
    if (texto == null) return {error: 'vacío'};
    let s = String(texto).trim().toUpperCase();
    if (!s) return {error: 'vacío'};
    let signo = 1, hemi = null;
    const mh = s.match(/[NSEWO]/g);
    if (mh) {
      if (mh.length > 1) return {error: 'hemisferio ambiguo'};
      hemi = mh[0];
      if (tipo === 'lat' && !'NS'.includes(hemi)) return {error: 'la latitud debe ser N o S'};
      if (tipo === 'lon' && !'EWO'.includes(hemi)) return {error: 'la longitud debe ser E, W u O'};
      s = s.replace(/[NSEWO]/g, ' ');
    }
    s = s.replace(/(\d),(\d)/g, '$1.$2').replace(/[°º˚d'’′"”″m:]/gi, ' ').trim();
    if (s.startsWith('-')) { signo = -1; s = s.slice(1).trim(); }
    else if (s.startsWith('+')) s = s.slice(1).trim();
    const partes = s.split(/\s+/).filter(Boolean);
    if (!partes.length || partes.length > 3 || partes.some(x => !/^\d+(\.\d+)?$/.test(x))) return {error: 'formato no reconocido'};
    const [g, m = 0, sg = 0] = partes.map(Number);
    if (partes.length > 1 && (m >= 60 || sg >= 60)) return {error: 'minutos o segundos ≥ 60'};
    if (partes.length > 1 && partes.slice(0, -1).some(x => x.includes('.'))) return {error: 'solo el último término puede tener decimales'};
    let v = g + m / 60 + sg / 3600;
    if (hemi) signo = (hemi === 'S' || hemi === 'W' || hemi === 'O') ? -1 : 1;
    else if (signo === 1 && asumirSurOeste) signo = -1;
    v *= signo;
    const lim = tipo === 'lat' ? 90 : 180;
    if (Math.abs(v) > lim) return {error: (tipo === 'lat' ? 'latitud' : 'longitud') + ' fuera de rango'};
    return {valor: v};
  }

  function aGMS(v, tipo, decs = 3) {
    const hemi = tipo === 'lat' ? (v < 0 ? 'S' : 'N') : (v < 0 ? 'W' : 'E');
    const f = 10 ** decs;
    let tot = Math.round(Math.abs(v) * 3600 * f); // en fracciones de segundo, evita 60.000"
    const g = Math.floor(tot / (3600 * f)); tot -= g * 3600 * f;
    const m = Math.floor(tot / (60 * f)); tot -= m * 60 * f;
    const sg = (tot / f).toFixed(decs);
    return `${g}°${String(m).padStart(2, '0')}'${sg.padStart(decs ? decs + 3 : 2, '0')}"${hemi}`;
  }

  const leerNumero = t => {
    if (t == null) return null;
    const s = String(t).trim().replace(/\s/g, '').replace(',', '.');
    return /^[-+]?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
  };

  /* ---------- Conversión completa de un punto ---------- */
  // entrada: {sistema:'geo'|'utm', datum, lat, lon | E, N, zona}; opciones: {params, zonaSalida}
  function convertir(entrada, opciones = {}) {
    const avisos = [];
    const {params, zonaSalida} = opciones;
    let lat, lon;
    if (entrada.sistema === 'utm') {
      const {E, N, zona} = entrada;
      if (![17, 18, 19].includes(zona)) return {error: 'Zona UTM no válida (17, 18 o 19).'};
      if (!(E > 0 && E < 1000000)) return {error: 'Este fuera de rango.'};
      if (!(N > 0 && N <= 10000000)) return {error: 'Norte fuera de rango (hemisferio sur: 0 a 10 000 000).'};
      ({lat, lon} = utmAGeo(E, N, zona, entrada.datum));
      if (E < 100000 || E > 900000) avisos.push('El Este está muy lejos del meridiano central; revisa la zona.');
    } else {
      lat = entrada.lat; lon = entrada.lon;
      if (lat > 0) avisos.push('Latitud norte: las coordenadas UTM se calculan igual con falso norte de hemisferio sur (10 000 000 m).');
    }
    const otro = entrada.datum === 'WGS84' ? 'PSAD56' : 'WGS84';
    const g2 = cambiarDatum(lat, lon, entrada.datum, otro, params);
    const geo = {[entrada.datum]: {lat, lon}, [otro]: g2};
    const zona = zonaSalida || (entrada.sistema === 'utm' && !opciones.rezonificar ? entrada.zona : zonaDeLon(geo.WGS84.lon));
    const utm = {WGS84: geoAUtm(geo.WGS84.lat, geo.WGS84.lon, 'WGS84', zona), PSAD56: geoAUtm(geo.PSAD56.lat, geo.PSAD56.lon, 'PSAD56', zona)};
    const zNat = zonaDeLon(geo.WGS84.lon);
    if (zona !== zNat) avisos.push(`El punto está en la zona natural ${zNat}S; se calculó en la zona ${zona}S (extendida).`);
    if (Math.abs(utm.WGS84.dLonCM) > 3.5) avisos.push('El punto está a más de 3.5° del meridiano central: la deformación crece y conviene usar la zona natural.');
    const bb = datos().datums.PSAD56.bbox, P = geo.PSAD56;
    if (P.lat < bb.lat_min || P.lat > bb.lat_max || P.lon < bb.lon_min || P.lon > bb.lon_max)
      avisos.push('El punto está fuera del ámbito de PSAD56 en el Perú; la transformación de datum no aplica allí.');
    return {
      geo, utm, zona, avisos,
      desplazamiento: {dE: utm.WGS84.E - utm.PSAD56.E, dN: utm.WGS84.N - utm.PSAD56.N},
      params: params || parametrosPorDefecto()
    };
  }

  /* ---------- Lote ---------- */
  function detectarSeparador(lineas) {
    const cand = ['\t', ';', ','];
    for (const c of cand) if (lineas.slice(0, 5).every(l => l.split(c).length > 1)) return c;
    return /\s/.test(lineas[0] || '') ? 'espacio' : ',';
  }
  function dividir(linea, sep) {
    if (sep === 'espacio') return linea.trim().split(/\s+/);
    const out = []; let cur = '', comillas = false, citado = false;
    for (let i = 0; i < linea.length; i++) {
      const ch = linea[i];
      // Las comillas solo delimitan si abren el campo; dentro de un campo sin comillas son texto (p. ej. 44.6"S)
      if (ch === '"' && (comillas || (!citado && cur.trim() === ''))) {
        if (comillas && linea[i + 1] === '"') { cur += '"'; i++; }
        else if (comillas) comillas = false;
        else { comillas = true; citado = true; cur = ''; }
      }
      else if (ch === sep && !comillas) { out.push(cur); cur = ''; citado = false; }
      else cur += ch;
    }
    out.push(cur);
    return out.map(x => x.trim());
  }
  // Devuelve filas {n, id, a, b, zona?} donde a,b = E,N (utm) o lat,lon (geo).
  function leerLote(texto, sistema, opts = {}) {
    const lineas = String(texto || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim());
    if (!lineas.length) return {filas: [], errores: []};
    const sep = detectarSeparador(lineas);
    const filas = [], errores = [];
    lineas.forEach((l, i) => {
      const c = dividir(l, sep);
      const esZona = x => { const z = leerNumero(String(x ?? '').replace(/[sS]$/, '')); return [17, 18, 19].includes(z); };
      let id = null, a, b, zona = null;
      if (c.length === 2) [a, b] = c;
      else if (c.length === 3) {
        if (sistema === 'utm' && esZona(c[2]) && leerNumero(c[0]) > 1000) [a, b, zona] = c;
        else [id, a, b] = c;
      } else if (c.length >= 4) [id, a, b, zona] = c;
      else { errores.push({n: i + 1, linea: l, error: 'faltan columnas'}); return; }
      if (sistema !== 'utm') zona = null;
      let va, vb, vz = null;
      if (sistema === 'utm') {
        va = leerNumero(a); vb = leerNumero(b);
        if (zona != null && zona !== '') { vz = leerNumero(String(zona).replace(/[sS]$/, '')); if (![17, 18, 19].includes(vz)) vz = NaN; }
        if (va == null || vb == null || Number.isNaN(vz)) {
          if (i === 0) return; // encabezado
          errores.push({n: i + 1, linea: l, error: Number.isNaN(vz) ? 'zona no válida' : 'Este o Norte no numérico'}); return;
        }
      } else {
        const ra = leerAngulo(a, 'lat', opts.asumirSurOeste), rb = leerAngulo(b, 'lon', opts.asumirSurOeste);
        if (ra.error || rb.error) {
          if (i === 0) return;
          errores.push({n: i + 1, linea: l, error: 'latitud: ' + (ra.error || 'ok') + ' · longitud: ' + (rb.error || 'ok')}); return;
        }
        va = ra.valor; vb = rb.valor;
      }
      filas.push({n: i + 1, id: id || String(filas.length + 1), a: va, b: vb, zona: vz});
    });
    return {filas, errores, separador: sep};
  }

  function convertirLote(filas, entrada, opciones = {}) {
    return filas.map(f => {
      const e = entrada.sistema === 'utm'
        ? {sistema: 'utm', datum: entrada.datum, E: f.a, N: f.b, zona: f.zona || entrada.zona}
        : {sistema: 'geo', datum: entrada.datum, lat: f.a, lon: f.b};
      const r = convertir(e, opciones);
      return {...f, r};
    });
  }

  /* ---------- Exportación ---------- */
  const celda = (v, sep) => { const s = String(v ?? ''); return (s.includes(sep) || s.includes('"') || s.includes('\n')) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  function columnasSalida(salida) {
    const {sistema, datum, formatoGeo} = salida;
    if (sistema === 'utm') return [`Este_${datum}`, `Norte_${datum}`, 'Zona'];
    return formatoGeo === 'gms' ? [`Latitud_${datum}`, `Longitud_${datum}`] : [`Latitud_${datum}`, `Longitud_${datum}`];
  }
  function valoresSalida(r, salida) {
    if (r.error) return [];
    const {sistema, datum, formatoGeo, decUtm = 3, decGeo = 8, decSeg = 3} = salida;
    if (sistema === 'utm') return [r.utm[datum].E.toFixed(decUtm), r.utm[datum].N.toFixed(decUtm), r.zona + 'S'];
    const g = r.geo[datum];
    return formatoGeo === 'gms' ? [aGMS(g.lat, 'lat', decSeg), aGMS(g.lon, 'lon', decSeg)] : [g.lat.toFixed(decGeo), g.lon.toFixed(decGeo)];
  }
  function aCSV(resultados, entradaCols, salida, sep = ',') {
    const cab = ['Punto', ...entradaCols, ...columnasSalida(salida), 'Observaciones'];
    const filas = resultados.map(x => [x.id, ...x.entradaTxt, ...(x.r.error ? ['', '', ...(salida.sistema === 'utm' ? [''] : [])] : valoresSalida(x.r, salida)),
      x.r.error || x.r.avisos.join(' | ')]);
    return '\uFEFF' + [cab, ...filas].map(f => f.map(v => celda(v, sep)).join(sep)).join('\r\n') + '\r\n';
  }
  const esc = s => String(s).replace(/[<>&"']/g, c => ({'<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;'}[c]));
  function aKML(resultados, nombre = 'Puntos convertidos') {
    const pm = resultados.filter(x => !x.r.error).map(x => {
      const g = x.r.geo.WGS84, u = x.r.utm;
      const desc = `WGS84 UTM ${x.r.zona}S: E ${u.WGS84.E.toFixed(3)} N ${u.WGS84.N.toFixed(3)}\nPSAD56 UTM ${x.r.zona}S: E ${u.PSAD56.E.toFixed(3)} N ${u.PSAD56.N.toFixed(3)}`;
      return `<Placemark><name>${esc(x.id)}</name><description>${esc(desc)}</description><Point><coordinates>${g.lon.toFixed(9)},${g.lat.toFixed(9)},0</coordinates></Point></Placemark>`;
    }).join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${esc(nombre)}</name>\n${pm}\n</Document></kml>\n`;
  }

  const enlaceMapa = (lat, lon) => `https://www.google.com/maps?q=${lat.toFixed(7)},${lon.toFixed(7)}`;

  return {
    UTM, elipsoide, zonaDeLon, meridianoCentral, geoAUtm, utmAGeo, geoACart, cartAGeo,
    helmert, cambiarDatum, parametrosPorDefecto, leerAngulo, aGMS, leerNumero,
    convertir, leerLote, convertirLote, detectarSeparador, dividir, columnasSalida, valoresSalida, aCSV, aKML, enlaceMapa
  };
})();
if (typeof module !== 'undefined') module.exports = Motor;
