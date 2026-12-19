/* Ficha PDF A4 con jsPDF (texto vectorial, sin capturas de pantalla).
   Solo se usan caracteres de la fuente Helvetica estándar (WinAnsi). */
const Ficha = (() => {
  const TINTA = [36, 61, 53], GRIS = [104, 119, 110], LINEA = [214, 221, 210], SALVIA = [230, 236, 224], CLAVE = [238, 247, 201];
  const FIRMA = 'Aplicativo desarrollado por MSc. Arq. Carlos Morales Dávila';
  const W = 210, H = 297, M = 16;
  const limpio = s => String(s ?? '').replace(/[−–]/g, '-').replace(/→/g, '->').replace(/⇄/g, '<->').replace(/≈/g, '~').replace(/[″]/g, '"').replace(/[′]/g, "'");
  const fecha = () => new Date().toLocaleDateString('es-PE', {day: '2-digit', month: '2-digit', year: 'numeric'});
  const fm = (v, d) => v.toFixed(d).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

  function nuevo(titulo, subtitulo) {
    const {jsPDF} = window.jspdf;
    const doc = new jsPDF({unit: 'mm', format: 'a4'});
    doc.setProperties({title: limpio(titulo), creator: 'coord · conversor de coordenadas', author: 'MSc. Arq. Carlos Morales Dávila'});
    const enc = () => {
      doc.setFillColor(...TINTA); doc.rect(0, 0, W, 24, 'F');
      doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(15);
      doc.text(limpio(titulo), M, 12);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
      doc.text(limpio(subtitulo), M, 18.5);
      doc.text('Fecha: ' + fecha(), W - M, 18.5, {align: 'right'});
      doc.setTextColor(...TINTA);
    };
    enc();
    return {doc, y: 32, enc};
  }
  function pie(doc) {
    const n = doc.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
      doc.setPage(i);
      doc.setDrawColor(...LINEA); doc.line(M, H - 16, W - M, H - 16);
      doc.setFontSize(8); doc.setTextColor(...GRIS); doc.setFont('helvetica', 'normal');
      doc.text(limpio('Resultados orientativos. Verifique las coordenadas oficiales con la fuente que corresponda (SUNARP, IGN, INGEMMET o levantamiento de campo).'), M, H - 11.5);
      doc.setFont('helvetica', 'bold'); doc.setTextColor(...TINTA);
      doc.text(FIRMA, M, H - 7);
      doc.setFont('helvetica', 'normal'); doc.setTextColor(...GRIS);
      doc.text(`Página ${i} de ${n}`, W - M, H - 7, {align: 'right'});
    }
  }
  function titulo(c, t) {
    c.y += 3;
    if (c.y > H - 40) { c.doc.addPage(); c.enc(); c.y = 32; }
    c.doc.setFillColor(...SALVIA); c.doc.rect(M, c.y - 4.5, W - 2 * M, 7, 'F');
    c.doc.setFont('helvetica', 'bold'); c.doc.setFontSize(10.5); c.doc.setTextColor(...TINTA);
    c.doc.text(limpio(t), M + 2, c.y);
    c.y += 8;
  }
  function parrafo(c, t, tam = 9, color = TINTA) {
    c.doc.setFont('helvetica', 'normal'); c.doc.setFontSize(tam); c.doc.setTextColor(...color);
    const lineas = c.doc.splitTextToSize(limpio(t), W - 2 * M - 4);
    for (const l of lineas) {
      if (c.y > H - 22) { c.doc.addPage(); c.enc(); c.y = 32; }
      c.doc.text(l, M + 2, c.y); c.y += tam * 0.45;
    }
    c.y += 1.5;
  }
  // Tabla simple: anchos en mm, alineación por columna ('l' | 'r'); resaltar: (fila, col) => bool
  function tabla(c, cab, filas, anchos, alin, resaltar) {
    const {doc} = c, alto = 6.2;
    const dibCab = () => {
      doc.setFillColor(...TINTA); doc.rect(M, c.y - 4.3, anchos.reduce((a, b) => a + b, 0), alto, 'F');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(255);
      let x = M; cab.forEach((t, j) => { doc.text(limpio(t), alin[j] === 'r' ? x + anchos[j] - 1.5 : x + 1.5, c.y, {align: alin[j] === 'r' ? 'right' : 'left'}); x += anchos[j]; });
      c.y += alto;
    };
    dibCab();
    filas.forEach((f, i) => {
      if (c.y > H - 24) { doc.addPage(); c.enc(); c.y = 32; dibCab(); }
      let x = M;
      f.forEach((t, j) => {
        if (resaltar && resaltar(i, j)) { doc.setFillColor(...CLAVE); doc.rect(x, c.y - 4.3, anchos[j], alto, 'F'); }
        x += anchos[j];
      });
      doc.setDrawColor(...LINEA); doc.line(M, c.y + 1.9, M + anchos.reduce((a, b) => a + b, 0), c.y + 1.9);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...TINTA);
      x = M;
      f.forEach((t, j) => {
        const s = doc.splitTextToSize(limpio(t), anchos[j] - 3)[0] || '';
        doc.text(s, alin[j] === 'r' ? x + anchos[j] - 1.5 : x + 1.5, c.y, {align: alin[j] === 'r' ? 'right' : 'left'});
        x += anchos[j];
      });
      c.y += alto;
    });
    c.y += 3;
  }
  function textoParametros(p) {
    const base = `${p.id}${p.nombre ? ' - ' + p.nombre : ''}. Método: ${p.metodo}. dX ${p.tx} m, dY ${p.ty} m, dZ ${p.tz} m`;
    const rot = (p.rx || p.ry || p.rz || p.ds) ? `, rX ${p.rx}", rY ${p.ry}", rZ ${p.rz}", escala ${p.ds} ppm (convención ${p.convencion === 'marco' ? 'marco de coordenadas, EPSG 9607' : 'vector de posición, EPSG 9606'})` : '';
    return `${base}${rot}. Fuente: ${String(p.fuente).replace(/\.\s*$/, '')}.`;
  }
  function notaExactitud(p) {
    return p.exactitud_m
      ? `Exactitud del cambio de datum: ± ${p.exactitud_m} m aprox. (${p.exactitud_ejes}). La conversión UTM <-> geográficas dentro de un mismo datum tiene error menor a 1 mm. Este nivel no es suficiente para fines catastrales o registrales; para ello use parámetros locales derivados de puntos comunes en ambos datums.`
      : 'Exactitud del cambio de datum: depende de los parámetros personalizados ingresados. La conversión UTM <-> geográficas dentro de un mismo datum tiene error menor a 1 mm.';
  }
  const nombreArchivo = s => (s || 'ficha').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '_').slice(0, 60);

  function punto(p) {
    const {ent, r, ref, decs: d} = p;
    const c = nuevo('Ficha de conversión de coordenadas', ref ? 'Punto: ' + ref : 'Conversión UTM / geográficas · WGS84 y PSAD56');
    titulo(c, 'Datos de entrada');
    const entTxt = ent.sistema === 'utm'
      ? `UTM ${ent.datum}, zona ${ent.zona}S: Este ${fm(ent.E, d.decUtm)} m, Norte ${fm(ent.N, d.decUtm)} m.`
      : `Geográficas ${ent.datum}: latitud ${Motor.aGMS(ent.lat, 'lat', d.decSeg)} (${ent.lat.toFixed(d.decGeo)}), longitud ${Motor.aGMS(ent.lon, 'lon', d.decSeg)} (${ent.lon.toFixed(d.decGeo)}).`;
    parrafo(c, entTxt, 9.5);
    titulo(c, 'Resultados');
    const g = r.geo, u = r.utm, z = r.zona;
    const filas = [
      ['Latitud (GMS)', Motor.aGMS(g.WGS84.lat, 'lat', d.decSeg), Motor.aGMS(g.PSAD56.lat, 'lat', d.decSeg)],
      ['Longitud (GMS)', Motor.aGMS(g.WGS84.lon, 'lon', d.decSeg), Motor.aGMS(g.PSAD56.lon, 'lon', d.decSeg)],
      ['Latitud (grados decimales)', g.WGS84.lat.toFixed(d.decGeo), g.PSAD56.lat.toFixed(d.decGeo)],
      ['Longitud (grados decimales)', g.WGS84.lon.toFixed(d.decGeo), g.PSAD56.lon.toFixed(d.decGeo)],
      [`Este UTM zona ${z}S (m)`, fm(u.WGS84.E, d.decUtm), fm(u.PSAD56.E, d.decUtm)],
      [`Norte UTM zona ${z}S (m)`, fm(u.WGS84.N, d.decUtm), fm(u.PSAD56.N, d.decUtm)],
      ['Factor de escala UTM', u.WGS84.escala.toFixed(8), u.PSAD56.escala.toFixed(8)],
      ['Convergencia de meridianos', (u.WGS84.convergencia < 0 ? '-' : '+') + Motor.aGMS(Math.abs(u.WGS84.convergencia), 'lat', 1).slice(0, -1), (u.PSAD56.convergencia < 0 ? '-' : '+') + Motor.aGMS(Math.abs(u.PSAD56.convergencia), 'lat', 1).slice(0, -1)]
    ];
    const filaClave = ent.sistema === 'utm' ? [4, 5] : [0, 1], colClave = ent.datum === 'WGS84' ? 1 : 2;
    tabla(c, ['', 'WGS84', 'PSAD56'], filas, [70, 54, 54], ['l', 'r', 'r'], (i, j) => filaClave.includes(i) && j === colClave);
    parrafo(c, `Desplazamiento PSAD56 -> WGS84 en UTM: dE ${fm(r.desplazamiento.dE, 2)} m, dN ${fm(r.desplazamiento.dN, 2)} m. Resaltado: dato de entrada.`, 8.5, GRIS);
    if (r.avisos.length) { titulo(c, 'Observaciones'); r.avisos.forEach(a => parrafo(c, '- ' + a, 9)); }
    titulo(c, 'Parámetros y exactitud');
    parrafo(c, `Proyección: UTM (transversa de Mercator, k0 = 0.9996, falso este 500 000 m, falso norte 10 000 000 m), series de Krüger de orden 6. WGS84: elipsoide WGS 84 (EPSG 4326 / ${DATOS_GEODESICOS.datums.WGS84.epsg_utm[z]}). PSAD56: elipsoide Internacional 1924 (EPSG 4248 / ${DATOS_GEODESICOS.datums.PSAD56.epsg_utm[z]}).`, 8.5);
    parrafo(c, 'Transformación de datum: ' + textoParametros(r.params), 8.5);
    parrafo(c, notaExactitud(r.params), 8.5);
    parrafo(c, 'Ubicación (WGS84): ' + Motor.enlaceMapa(g.WGS84.lat, g.WGS84.lon), 8.5, GRIS);
    pie(c.doc);
    c.doc.save(`ficha_coordenadas_${nombreArchivo(ref)}.pdf`);
  }

  function lote(L) {
    const {ent, res, salida: s, params} = L;
    const c = nuevo('Ficha de conversión de coordenadas por lote', L.nombre);
    const ok = res.filter(x => !x.r.error);
    titulo(c, 'Resumen');
    const desc = s.sistema === 'utm' ? `UTM ${s.datum}` : `geográficas ${s.datum} (${s.formatoGeo === 'gms' ? 'GMS' : 'grados decimales'})`;
    if (L.origen) parrafo(c, `Archivo: ${L.origen}`, 9.5);
    parrafo(c, `Entrada: ${ent.sistema === 'utm' ? 'UTM' : 'geográficas'} ${ent.datum}${ent.sistema === 'utm' ? `, zona ${ent.zona}S por defecto` : ''}. Salida: ${desc}. Vértices convertidos: ${ok.length} de ${res.length}${L.errores.length ? `; ${L.errores.length} filas no se pudieron leer` : ''}.`, 9.5);
    titulo(c, 'Coordenadas');
    const cols = Motor.columnasSalida(s).map(x => x.replace(/_/g, ' '));
    const cabEnt = ent.sistema === 'utm' ? ['E entrada', 'N entrada', 'Zona'] : ['Lat entrada', 'Lon entrada'];
    const fEnt = x => ent.sistema === 'utm' ? [fm(x.a, s.decUtm), fm(x.b, s.decUtm), (x.zona || ent.zona) + 'S'] : [Motor.aGMS(x.a, 'lat', s.decSeg), Motor.aGMS(x.b, 'lon', s.decSeg)];
    const MAXF = 1500, recorte = res.length > MAXF;
    const filas = res.slice(0, MAXF).map(x => [x.id, ...fEnt(x), ...(x.r.error ? cols.map(() => '-') : Motor.valoresSalida(x.r, s)), x.r.error ? 'Error' : (x.r.avisos.length ? 'Ver nota' : '')]);
    const nCol = 1 + cabEnt.length + cols.length + 1, util = W - 2 * M;
    const anchos = [22, ...Array(nCol - 2).fill((util - 22 - 18) / (nCol - 2)), 18];
    tabla(c, [res.every(x => x.atributos !== null) ? 'Punto' : 'Vértice', ...cabEnt, ...cols, 'Obs.'], filas, anchos, ['l', ...Array(nCol - 2).fill('r'), 'l']);
    if (recorte) parrafo(c, `La ficha muestra los primeros ${MAXF} de ${res.length} vértices; el archivo exportado los incluye todos.`, 8.5, GRIS);
    const notas = res.filter(x => x.r.error || x.r.avisos.length).slice(0, 200);
    if (notas.length || L.errores.length) {
      titulo(c, 'Observaciones');
      notas.forEach(x => parrafo(c, `${x.id}: ${x.r.error || x.r.avisos.join(' ')}`, 8.5));
      L.errores.forEach(e => parrafo(c, `Fila ${e.n} no leída (${e.error}): ${e.linea}`, 8.5));
    }
    titulo(c, 'Parámetros y exactitud');
    parrafo(c, 'Proyección: UTM (transversa de Mercator, k0 = 0.9996, falso norte 10 000 000 m), series de Krüger de orden 6. WGS84: elipsoide WGS 84. PSAD56: elipsoide Internacional 1924.', 8.5);
    parrafo(c, 'Transformación de datum: ' + textoParametros(params), 8.5);
    parrafo(c, notaExactitud(params), 8.5);
    pie(c.doc);
    c.doc.save(`ficha_lote_${nombreArchivo(L.nombre)}.pdf`);
  }
  return {punto, lote};
})();
