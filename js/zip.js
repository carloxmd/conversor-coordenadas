/* ZIP mínimo: lectura (sin compresión o deflate, vía DecompressionStream) y escritura sin compresión.
   Suficiente para los .zip de shapefile. Sin dependencias. */
const Zip = (() => {
  const TABLA = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = TABLA[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  async function inflar(datos) {
    if (typeof DecompressionStream === 'undefined') throw new Error('Este navegador no puede descomprimir el .zip; descomprímelo y sube los archivos sueltos.');
    const ds = new DecompressionStream('deflate-raw');
    const flujo = new Blob([datos]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(flujo).arrayBuffer());
  }

  // Devuelve [{nombre, datos: Uint8Array}] (solo archivos, sin carpetas).
  async function leer(buffer) {
    const u8 = new Uint8Array(buffer), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('El archivo no es un .zip válido.');
    const total = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const out = [];
    for (let k = 0; k < total; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Directorio del .zip dañado.');
      const flags = dv.getUint16(p + 8, true), metodo = dv.getUint16(p + 10, true);
      const comp = dv.getUint32(p + 20, true);
      const ln = dv.getUint16(p + 28, true), le = dv.getUint16(p + 30, true), lc = dv.getUint16(p + 32, true);
      const local = dv.getUint32(p + 42, true);
      const nb = u8.subarray(p + 46, p + 46 + ln);
      const nombre = (flags & 0x800) ? new TextDecoder('utf-8').decode(nb) : new TextDecoder('windows-1252').decode(nb);
      p += 46 + ln + le + lc;
      if (nombre.endsWith('/')) continue;
      const lnl = dv.getUint16(local + 26, true), lel = dv.getUint16(local + 28, true);
      const ini = local + 30 + lnl + lel;
      const crudo = u8.subarray(ini, ini + comp);
      let datos;
      if (metodo === 0) datos = crudo.slice();
      else if (metodo === 8) datos = await inflar(crudo);
      else throw new Error(`Método de compresión no soportado (${metodo}) en ${nombre}.`);
      out.push({nombre, datos});
    }
    return out;
  }

  // archivos: [{nombre, datos: Uint8Array}] -> Uint8Array del .zip (sin compresión)
  function escribir(archivos) {
    const enc = new TextEncoder(), partes = [], central = [];
    let off = 0;
    const d = new Date();
    const hora = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const fecha = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    for (const a of archivos) {
      const nb = enc.encode(a.nombre), crc = crc32(a.datos), n = a.datos.length;
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x800, true); lh.setUint16(8, 0, true);
      lh.setUint16(10, hora, true); lh.setUint16(12, fecha, true); lh.setUint32(14, crc, true);
      lh.setUint32(18, n, true); lh.setUint32(22, n, true); lh.setUint16(26, nb.length, true); lh.setUint16(28, 0, true);
      partes.push(new Uint8Array(lh.buffer), nb, a.datos);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x800, true);
      ch.setUint16(10, 0, true); ch.setUint16(12, hora, true); ch.setUint16(14, fecha, true); ch.setUint32(16, crc, true);
      ch.setUint32(20, n, true); ch.setUint32(24, n, true); ch.setUint16(28, nb.length, true);
      ch.setUint32(42, off, true);
      central.push(new Uint8Array(ch.buffer), nb);
      off += 30 + nb.length + n;
    }
    const tamCentral = central.reduce((s, x) => s + x.length, 0);
    const fin = new DataView(new ArrayBuffer(22));
    fin.setUint32(0, 0x06054b50, true); fin.setUint16(8, archivos.length, true); fin.setUint16(10, archivos.length, true);
    fin.setUint32(12, tamCentral, true); fin.setUint32(16, off, true);
    const todo = [...partes, ...central, new Uint8Array(fin.buffer)];
    const res = new Uint8Array(todo.reduce((s, x) => s + x.length, 0));
    let q = 0; for (const x of todo) { res.set(x, q); q += x.length; }
    return res;
  }
  return {leer, escribir, crc32};
})();
if (typeof module !== 'undefined') module.exports = Zip;
