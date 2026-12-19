/* Interfaz del conversor. */
(() => {
  const $ = id => document.getElementById(id);
  const val = id => $(id).value;
  const DAT = DATOS_GEODESICOS;
  let ultimoPunto = null, ultimoLote = null;

  /* ---------- Opciones comunes ---------- */
  function parametros() {
    if (val('trf') !== 'pers') return Motor.parametrosPorDefecto();
    const n = id => { const v = parseFloat(val(id)); return Number.isFinite(v) ? v : 0; };
    const p = {tx: n('tx'), ty: n('ty'), tz: n('tz'), rx: n('rx'), ry: n('ry'), rz: n('rz'), ds: n('ds'), convencion: val('conv')};
    const siete = p.rx || p.ry || p.rz || p.ds;
    return {...p, id: 'Personalizada', nombre: 'Parámetros personalizados', metodo: siete ? 'Helmert de 7 parámetros' : 'Traslación geocéntrica (3 parámetros)',
      fuente: val('fuente').trim() || 'Ingresados por el usuario', exactitud_m: null};
  }
  const opciones = () => ({params: parametros(), zonaSalida: +val('zsal') || null});
  const decs = () => ({decUtm: +val('dUtm'), decSeg: +val('dSeg'), decGeo: +val('dGeo')});
  const entradaBase = () => ({sistema: val('sis'), datum: val('dat'), zona: +val('zona')});

  /* ---------- Formato ---------- */
  const fm = (v, d) => v.toLocaleString('en-US', {minimumFractionDigits: d, maximumFractionDigits: d}).replace(/,/g, ' ');
  function tablaResultado(r, ent) {
    const d = decs(), z = r.zona;
    const k = (dat, sis) => (ent.datum === dat && ent.sistema === sis) ? ' class="k"' : '';
    const g = r.geo, u = r.utm;
    const fila = (t, w, p, cw = '', cp = '') => `<tr><th scope="row">${t}</th><td${cw}>${w}</td><td${cp}>${p}</td></tr>`;
    return `<table class="res"><thead><tr><th></th><th>WGS84</th><th>PSAD56</th></tr></thead><tbody>
      ${fila('Latitud (GMS)', Motor.aGMS(g.WGS84.lat, 'lat', d.decSeg), Motor.aGMS(g.PSAD56.lat, 'lat', d.decSeg), k('WGS84', 'geo'), k('PSAD56', 'geo'))}
      ${fila('Longitud (GMS)', Motor.aGMS(g.WGS84.lon, 'lon', d.decSeg), Motor.aGMS(g.PSAD56.lon, 'lon', d.decSeg), k('WGS84', 'geo'), k('PSAD56', 'geo'))}
      ${fila('Latitud (°)', g.WGS84.lat.toFixed(d.decGeo), g.PSAD56.lat.toFixed(d.decGeo))}
      ${fila('Longitud (°)', g.WGS84.lon.toFixed(d.decGeo), g.PSAD56.lon.toFixed(d.decGeo))}
      ${fila(`Este, zona ${z}S (m)`, fm(u.WGS84.E, d.decUtm), fm(u.PSAD56.E, d.decUtm), k('WGS84', 'utm'), k('PSAD56', 'utm'))}
      ${fila(`Norte, zona ${z}S (m)`, fm(u.WGS84.N, d.decUtm), fm(u.PSAD56.N, d.decUtm), k('WGS84', 'utm'), k('PSAD56', 'utm'))}
      ${fila('Factor de escala UTM', u.WGS84.escala.toFixed(8), u.PSAD56.escala.toFixed(8))}
      ${fila('Convergencia de meridianos', angSigno(u.WGS84.convergencia), angSigno(u.PSAD56.convergencia))}
      </tbody></table>
      <p class="sub">Desplazamiento PSAD56 → WGS84 en UTM: ΔE ${fm(r.desplazamiento.dE, 2)} m · ΔN ${fm(r.desplazamiento.dN, 2)} m · Transformación: ${r.params.id}${r.params.exactitud_m ? ` (± ${r.params.exactitud_m} m)` : ''}.</p>`;
  }
  const angSigno = v => (v < 0 ? '−' : '+') + Motor.aGMS(Math.abs(v), 'lat', 1).slice(0, -1);
  const listaAvisos = (el, arr, cls = '') => { el.innerHTML = arr.map(a => `<li class="${cls}">${a}</li>`).join(''); };

  /* ---------- Un punto ---------- */
  function leerPunto() {
    const ent = entradaBase();
    if (ent.sistema === 'utm') {
      const E = Motor.leerNumero(val('E')), N = Motor.leerNumero(val('N'));
      if (val('E').trim() === '' && val('N').trim() === '') return {vacio: true};
      if (E == null || N == null) return {error: 'Este y Norte deben ser números (punto o coma decimal).'};
      return {...ent, E, N};
    }
    if (val('lat').trim() === '' && val('lon').trim() === '') return {vacio: true};
    const a = Motor.leerAngulo(val('lat'), 'lat', $('asumir').checked), b = Motor.leerAngulo(val('lon'), 'lon', $('asumir').checked);
    if (a.error || b.error) return {error: [a.error && 'Latitud: ' + a.error, b.error && 'Longitud: ' + b.error].filter(Boolean).join(' · ')};
    return {...ent, lat: a.valor, lon: b.valor};
  }
  function calcularPunto() {
    const ent = leerPunto();
    ultimoPunto = null;
    $('accPunto').hidden = true;
    if (ent.vacio) { $('res').innerHTML = '<p class="sub">Ingresa las coordenadas para ver el resultado.</p>'; listaAvisos($('avisos'), []); return; }
    if (ent.error) { $('res').innerHTML = ''; listaAvisos($('avisos'), [ent.error], 'err'); return; }
    const r = Motor.convertir(ent, opciones());
    if (r.error) { $('res').innerHTML = ''; listaAvisos($('avisos'), [r.error], 'err'); return; }
    $('res').innerHTML = tablaResultado(r, ent);
    listaAvisos($('avisos'), r.avisos);
    $('aMapa').href = Motor.enlaceMapa(r.geo.WGS84.lat, r.geo.WGS84.lon);
    $('accPunto').hidden = false;
    ultimoPunto = {ent, r, ref: val('ref').trim(), decs: decs()};
  }
  function textoPunto(p) {
    const {r, decs: d} = p, g = r.geo, u = r.utm;
    return [p.ref && `Punto: ${p.ref}`,
      `WGS84  Lat ${Motor.aGMS(g.WGS84.lat, 'lat', d.decSeg)}  Lon ${Motor.aGMS(g.WGS84.lon, 'lon', d.decSeg)}  (${g.WGS84.lat.toFixed(d.decGeo)}, ${g.WGS84.lon.toFixed(d.decGeo)})`,
      `WGS84  UTM ${r.zona}S  E ${u.WGS84.E.toFixed(d.decUtm)}  N ${u.WGS84.N.toFixed(d.decUtm)}`,
      `PSAD56 Lat ${Motor.aGMS(g.PSAD56.lat, 'lat', d.decSeg)}  Lon ${Motor.aGMS(g.PSAD56.lon, 'lon', d.decSeg)}  (${g.PSAD56.lat.toFixed(d.decGeo)}, ${g.PSAD56.lon.toFixed(d.decGeo)})`,
      `PSAD56 UTM ${r.zona}S  E ${u.PSAD56.E.toFixed(d.decUtm)}  N ${u.PSAD56.N.toFixed(d.decUtm)}`,
      `Transformación: ${r.params.id}`].filter(Boolean).join('\n');
  }

  /* ---------- Lote y archivos ---------- */
  const EJ_UTM = 'Punto,Este,Norte\nV1,279180.450,8667941.467\nV2,279260.120,8667985.300\nV3,279301.880,8667902.410\nV4,279215.040,8667860.950';
  const EJ_GEO = `Punto;Latitud;Longitud\nV1;12°02'44.6"S;77°01'49.7"W\nV2;-12.0461;-77.0298\nV3;12 02 50 S;77 01 45 O`;
  let archivo = null; // {nombre, capa, gpkg?: {db, capas}}
  function ayudaLote() {
    const u = val('sis') === 'utm';
    $('loteAyuda').innerHTML = archivo ? 'Revisa lo detectado; si algo no coincide, corrígelo en «Entrada y parámetros» antes de convertir.' : (u
      ? `Pega una fila por punto: <b>Punto, Este, Norte</b> y, opcionalmente, <b>Zona</b>, o carga un archivo <b>CSV, GeoJSON, SHP</b> (o su .zip) o <b>GPKG</b>. También puedes arrastrarlo aquí. Datum de entrada: <b>${val('dat')}</b>.`
      : `Pega una fila por punto: <b>Punto, Latitud, Longitud</b> (decimal o GMS), o carga un archivo <b>CSV, GeoJSON, SHP</b> (o su .zip) o <b>GPKG</b>. Si usas GMS con espacios, separa con punto y coma. Datum de entrada: <b>${val('dat')}</b>.`);
    $('rFmt').hidden = !(val('sSis') === 'geo' && val('fmt') === 'csv');
    $('rSep').hidden = val('fmt') !== 'csv';
  }
  function salida() { return {sistema: val('sSis'), datum: val('sDat'), formatoGeo: val('sFmt'), zona: +val('zsal') || null, ...decs()}; }
  const TIPOS = {Point: 'puntos', MultiPoint: 'multipuntos', LineString: 'líneas', MultiLineString: 'líneas', Polygon: 'polígonos', MultiPolygon: 'polígonos'};
  function aplicarDeteccion(capa) {
    const c = capa.crs || {};
    if (c.sistema) $('sis').value = c.sistema;
    if (c.datum) $('dat').value = c.datum;
    if (c.zona) $('zona').value = String(c.zona);
    const faltan = [!c.datum && 'el datum', c.sistema === 'utm' && !c.zona && !capa.entidades.some(e => e.zona) && 'la zona'].filter(Boolean);
    const aviso = faltan.length ? `<li>No se detectó ${faltan.join(' ni ')}: se usará lo seleccionado en «Entrada y parámetros» (${val('dat')}${val('sis') === 'utm' ? ', zona ' + val('zona') + 'S' : ''}). Verifícalo.</li>` : '';
    $('detNota').innerHTML = `<li class="ok">Detectado: ${esc(capa.deteccion)}</li>${aviso}${(capa.avisos || []).map(a => `<li>${esc(a)}</li>`).join('')}`;
    sincronizar(true);
  }
  function mostrarArchivo() {
    const tiene = !!archivo;
    $('archivoInfo').hidden = !tiene; $('txtLote').hidden = tiene;
    if (!tiene) { $('detNota').innerHTML = ''; ayudaLote(); return; }
    const capa = archivo.capa;
    const tipos = [...new Set(capa.entidades.filter(e => e.geom).map(e => TIPOS[e.geom.type]))].join(', ') || 'sin geometría';
    const nv = capa.entidades.reduce((s, e) => s + Capas.vertices(e.geom).length, 0);
    $('archNombre').textContent = archivo.nombre;
    $('archResumen').textContent = `${capa.entidades.length} ${capa.entidades.length === 1 ? 'entidad' : 'entidades'} (${tipos}) · ${nv} vértices · ${capa.campos.length} ${capa.campos.length === 1 ? 'campo' : 'campos'}`;
    $('rCapa').hidden = !archivo.gpkg;
    if (archivo.gpkg) $('selCapa').innerHTML = archivo.gpkg.capas.map((c, i) => `<option value="${i}"${c.tabla === capa.nombre ? ' selected' : ''}>${esc(c.tabla)} (${esc(c.tipo)})</option>`).join('');
    const ids = capa.campos.map(c => c.nombre);
    const pref = capa.campoId || ids.find(n => /^(id|punto|nombre|name|codigo|cod|vertice)$/i.test(n)) || '';
    $('selId').innerHTML = `<option value="">Número de entidad</option>` + ids.map(n => `<option${n === pref ? ' selected' : ''}>${esc(n)}</option>`).join('');
    if (!$('nomLote').value.trim()) $('nomLote').value = archivo.nombre;
    aplicarDeteccion(capa);
    ayudaLote();
  }
  async function cargarArchivos(files) {
    if (!files.length) return;
    $('loteMsg').textContent = 'Leyendo…';
    try {
      const lista = await Promise.all([...files].map(async f => ({nombre: f.name, datos: new Uint8Array(await f.arrayBuffer())})));
      const r = await Lectores.abrir(lista);
      if (r.error) throw new Error(r.error);
      if (r.tipo === 'csv') { archivo = null; $('txtLote').value = r.texto; if (!$('nomLote').value.trim()) $('nomLote').value = r.nombre; mostrarArchivo(); $('loteMsg').textContent = 'CSV cargado. Pulsa Convertir.'; return; }
      if (r.tipo === 'gpkg') {
        const capa = Lectores.capaGPKG(r.db, r.capas[0]);
        if (capa.error) throw new Error(capa.error);
        archivo = {nombre: r.nombre, capa, gpkg: r};
      } else archivo = {nombre: r.capa.nombre, capa: r.capa};
      mostrarArchivo();
      limpiarResultado();
      $('loteMsg').textContent = 'Archivo leído. Revisa lo detectado y pulsa Convertir.';
    } catch (e) {
      $('loteMsg').textContent = '';
      listaAvisos($('errLote'), ['No se pudo leer el archivo: ' + esc(e.message || e)], 'err');
    }
  }
  function limpiarResultado() {
    ultimoLote = null;
    $('tablaLote').hidden = true; listaAvisos($('errLote'), []);
    ['bDesc', 'bPdfLote'].forEach(id => { $(id).disabled = true; });
  }
  function convertirLote() {
    listaAvisos($('errLote'), []);
    let capa;
    if (archivo) capa = archivo.capa;
    else {
      if (!val('txtLote').trim()) { $('loteMsg').textContent = 'No hay puntos para convertir.'; return; }
      capa = Lectores.leerCSV(val('txtLote'), {asumirSurOeste: $('asumir').checked, nombre: val('nomLote').trim() || 'puntos'});
      if (capa.error) { listaAvisos($('errLote'), [capa.error], 'err'); return; }
      // En el texto pegado solo se aplica el sistema detectado; el datum lo indica el usuario
      if (capa.crs.sistema && capa.crs.sistema !== val('sis')) { $('sis').value = capa.crs.sistema; sincronizar(true); }
      if (capa.crs.zona) $('zona').value = String(capa.crs.zona);
      $('detNota').innerHTML = `<li class="ok">Detectado: ${esc(capa.deteccion)}</li>`;
    }
    const ent = entradaBase(), s = salida();
    const conv = Capas.convertir(capa, ent, s, {params: parametros(), campoId: archivo ? val('selId') : capa.campoId});
    if (conv.error) { listaAvisos($('errLote'), [conv.error], 'err'); return; }
    const errores = capa.errores || [];
    ultimoLote = {capa, conv, ent, res: conv.filas, errores, salida: s, nombre: val('nomLote').trim() || capa.nombre || 'coordenadas', params: parametros(),
      origen: archivo ? `${archivo.nombre}. ${capa.deteccion}` : null};
    const cols = Motor.columnasSalida(s);
    const MAX = 500;
    const filasHtml = conv.filas.slice(0, MAX).map(x => {
      const v = x.r.error ? cols.map(() => '') : Motor.valoresSalida(x.r, s);
      const ent0 = ent.sistema === 'utm' ? [fm(x.a, d3()), fm(x.b, d3()), x.zona + 'S'] : [x.a.toFixed(7), x.b.toFixed(7)];
      return `<tr class="${x.r.error ? 'e' : ''}"><td>${esc(x.id)}</td>${ent0.map(c => `<td>${c}</td>`).join('')}${v.map(c => `<td>${c}</td>`).join('')}<td class="o">${esc(x.r.error || x.r.avisos.join(' '))}</td></tr>`;
    }).join('');
    const cabEnt = ent.sistema === 'utm' ? ['E entrada', 'N entrada', 'Zona'] : ['Lat entrada', 'Lon entrada'];
    $('tablaLote').innerHTML = `<table><thead><tr><th>${conv.filas.every(f => f.atributos) ? 'Punto' : 'Vértice'}</th>${cabEnt.map(c => `<th>${c}</th>`).join('')}${cols.map(c => `<th>${c.replace(/_/g, ' ')}</th>`).join('')}<th>Observaciones</th></tr></thead><tbody>${filasHtml}</tbody></table>`;
    $('tablaLote').hidden = !conv.filas.length;
    listaAvisos($('errLote'), [...conv.avisos.map(esc), ...errores.map(e => `Fila ${e.n} no leída (${esc(e.error)}): ${esc(e.linea)}`)], errores.length ? 'err' : '');
    const ok = conv.filas.filter(x => !x.r.error).length, ne = capa.entidades.length;
    const soloPuntos = conv.filas.every(f => f.atributos);
    $('loteMsg').textContent = `${soloPuntos ? `${ok} ${ok === 1 ? 'punto convertido' : 'puntos convertidos'}` : `${ok} ${ok === 1 ? 'vértice convertido' : 'vértices convertidos'} en ${ne} ${ne === 1 ? 'entidad' : 'entidades'}`}${s.sistema === 'utm' ? `, zona de salida ${conv.zona}S` : ''}${errores.length ? `; ${errores.length} ${errores.length === 1 ? 'fila' : 'filas'} con error` : ''}${conv.filas.length > MAX ? `. Vista previa de los primeros ${MAX}` : ''}.`;
    ['bDesc', 'bPdfLote'].forEach(id => { $(id).disabled = !ok; });
  }
  const d3 = () => +val('dUtm');
  const esc = s => String(s ?? '').replace(/[<>&"]/g, c => ({'<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;'}[c]));
  function descargar(nombre, contenido, tipo) {
    const url = URL.createObjectURL(new Blob([contenido], {type: tipo}));
    const a = document.createElement('a'); a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  const archivoBase = () => {
    const s = ultimoLote.salida, c = ultimoLote.conv.crs;
    const suf = s.sistema === 'utm' ? `${s.datum}_UTM${c.zona}S` : `${s.datum}_geo`;
    return ((ultimoLote.nombre || 'coordenadas').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '_').slice(0, 50) + '_' + suf);
  };
  async function guardar() {
    if (!ultimoLote) return;
    const L = ultimoLote, f = val('fmt'), b = archivoBase();
    const desc = `Convertido de ${Capas.etiquetaCRS(L.ent)} a ${Capas.etiquetaCRS(L.conv.crs)}. Transformación: ${L.ent.datum === L.conv.crs.datum ? 'ninguna' : L.params.id}. ${FIRMA}`;
    try {
      $('loteMsg').textContent = 'Generando archivo…';
      if (f === 'csv') descargar(b + '.csv', Capas.aCSV(L.conv, L.ent, {...L.salida, formatoGeo: val('sFmt')}, val('sSep')), 'text/csv;charset=utf-8');
      else if (f === 'kml') {
        const w = Capas.convertir(L.capa, L.ent, {sistema: 'geo', datum: 'WGS84', zona: null}, {params: L.params, campoId: archivo ? val('selId') : L.capa.campoId});
        descargar(b.replace(/_[^_]+_(UTM\d+S|geo)$/, '') + '_WGS84.kml', Capas.aKML(w, L.nombre), 'application/vnd.google-earth.kml+xml');
      } else if (f === 'geojson') descargar(b + '.geojson', Capas.aGeoJSON(L.conv, L.nombre), 'application/geo+json');
      else if (f === 'shp') {
        const r = Capas.aSHP(L.conv, b);
        if (r.error) throw new Error(r.error);
        descargar(b + '_shp.zip', r.datos, 'application/zip');
        if (r.avisos.length) listaAvisos($('errLote'), r.avisos.map(esc));
      } else if (f === 'gpkg') { const r = await Capas.aGPKG(L.conv, L.nombre, desc); descargar(b + '.gpkg', r.datos, 'application/geopackage+sqlite3'); }
      $('loteMsg').textContent = 'Archivo generado.';
    } catch (e) {
      $('loteMsg').textContent = '';
      listaAvisos($('errLote'), ['No se pudo generar el archivo: ' + esc(e.message || e)], 'err');
    }
  }
  const FIRMA = 'Aplicativo desarrollado por MSc. Arq. Carlos Morales Dávila.';

  /* ---------- Eventos ---------- */
  function sincronizar(sinLote) {
    const u = val('sis') === 'utm';
    $('rZona').hidden = !u; $('inUtm').hidden = !u; $('inGeo').hidden = u; $('rAsumir').hidden = u;
    $('pers').hidden = val('trf') !== 'pers'; $('trfNota').hidden = val('trf') === 'pers';
    ayudaLote();
    calcularPunto();
    if (!sinLote && ultimoLote) convertirLote();
  }
  function pestaña(lote) {
    $('tabPunto').setAttribute('aria-selected', !lote); $('tabLote').setAttribute('aria-selected', lote);
    $('panPunto').hidden = lote; $('panLote').hidden = !lote;
  }
  $('tabPunto').onclick = () => pestaña(false);
  $('tabLote').onclick = () => pestaña(true);
  document.querySelectorAll('#f input, #f select').forEach(el => el.addEventListener('input', sincronizar));
  ['E', 'N', 'lat', 'lon', 'ref'].forEach(id => $(id).addEventListener('input', calcularPunto));
  ['sSis', 'sDat'].forEach(id => $(id).addEventListener('input', () => { ayudaLote(); if (ultimoLote) convertirLote(); }));
  ['sFmt', 'fmt'].forEach(id => $(id).addEventListener('input', ayudaLote));
  $('bEj').onclick = () => {
    if (val('sis') === 'utm') { $('E').value = '279180.450'; $('N').value = '8667941.467'; $('zona').value = '18'; }
    else { $('lat').value = `12°02'44.6"S`; $('lon').value = `77°01'49.7"W`; }
    $('ref').value = 'Plaza Mayor de Lima (ejemplo)';
    sincronizar();
  };
  $('bClr').onclick = () => { ['E', 'N', 'lat', 'lon', 'ref'].forEach(id => { $(id).value = ''; }); calcularPunto(); };
  $('bCopy').onclick = async () => {
    if (!ultimoPunto) return;
    try { await navigator.clipboard.writeText(textoPunto(ultimoPunto)); $('copyMsg').textContent = 'Copiado.'; }
    catch { $('copyMsg').textContent = 'No se pudo copiar.'; }
    setTimeout(() => { $('copyMsg').textContent = ''; }, 2500);
  };
  $('bPdf').onclick = () => { if (ultimoPunto) Ficha.punto(ultimoPunto); };
  $('bEjLote').onclick = () => { archivo = null; mostrarArchivo(); limpiarResultado(); $('txtLote').value = val('sis') === 'utm' ? EJ_UTM : EJ_GEO; };
  $('bClrLote').onclick = () => { archivo = null; $('txtLote').value = ''; $('nomLote').value = ''; $('loteMsg').textContent = ''; mostrarArchivo(); limpiarResultado(); };
  $('bQuitar').onclick = () => { archivo = null; $('nomLote').value = ''; mostrarArchivo(); limpiarResultado(); $('loteMsg').textContent = ''; };
  $('archivo').onchange = e => { cargarArchivos(e.target.files); e.target.value = ''; };
  $('selCapa').onchange = () => {
    const capa = Lectores.capaGPKG(archivo.gpkg.db, archivo.gpkg.capas[+val('selCapa')]);
    if (capa.error) { listaAvisos($('errLote'), [esc(capa.error)], 'err'); return; }
    archivo.capa = capa; $('nomLote').value = capa.nombre; mostrarArchivo(); limpiarResultado();
  };
  $('selId').onchange = () => { if (ultimoLote) convertirLote(); };
  const zonaArrastre = $('panLote');
  zonaArrastre.addEventListener('dragover', e => { e.preventDefault(); zonaArrastre.classList.add('arrastre'); });
  zonaArrastre.addEventListener('dragleave', () => zonaArrastre.classList.remove('arrastre'));
  zonaArrastre.addEventListener('drop', e => { e.preventDefault(); zonaArrastre.classList.remove('arrastre'); cargarArchivos(e.dataTransfer.files); });
  $('bConv').onclick = convertirLote;
  $('bDesc').onclick = guardar;
  $('bPdfLote').onclick = () => { if (ultimoLote) { ultimoLote.salida = salida(); Ficha.lote(ultimoLote); } };
  sincronizar();
})();
