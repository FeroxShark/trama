// El primer cuadro de un GIF, en Node puro, para mostrar algo enseguida mientras viaja la animación entera (imagen-miniatura.ts).
// `cuadroDeGif` viaja como texto al hilo que achica: no puede usar nada de afuera de su cuerpo.

/** El primer cuadro en RGBA sobre el tamaño entero, y si hay más de uno. `null`: no se entiende o está cortado. */
export function cuadroDeGif(b: Uint8Array, pixelesMax = 50_000_000): { ancho: number; alto: number; rgba: Uint8Array; opaco: boolean; seMueve: boolean } | null {
  const u16 = (p: number) => b[p]! | (b[p + 1]! << 8);
  if (b.length < 14 || String.fromCharCode(b[0]!, b[1]!, b[2]!) !== "GIF") return null;
  const ancho = u16(6), alto = u16(8);
  if (!ancho || !alto || ancho * alto > pixelesMax) return null;
  let p = 13;
  let global: Uint8Array | null = null;
  if (b[10]! & 0x80) {
    const n = 3 * 2 ** ((b[10]! & 7) + 1);
    global = b.subarray(p, p + n);
    p += n;
  }
  const saltar = () => {
    while (p < b.length && b[p]) p += b[p]! + 1;
    p++;
  };
  let transparente = -1;
  let rgba: Uint8Array | null = null;
  let opaco = true;
  while (p < b.length) {
    const que = b[p++]!;
    if (que === 0x3b) break;
    if (que === 0x21) {
      if (b[p] === 0xf9 && !rgba) transparente = b[p + 2]! & 1 ? b[p + 5]! : -1;
      p++;
      saltar();
      continue;
    }
    if (que !== 0x2c) break;
    // El segundo cuadro sólo se cuenta: no se lee.
    if (rgba) return { ancho, alto, rgba, opaco, seMueve: true };
    const x0 = u16(p), y0 = u16(p + 2), w = u16(p + 4), h = u16(p + 6), marcas = b[p + 8]!;
    p += 9;
    let paleta = global;
    if (marcas & 0x80) {
      const n = 3 * 2 ** ((marcas & 7) + 1);
      paleta = b.subarray(p, p + n);
      p += n;
    }
    if (!paleta || !w || !h || w * h > pixelesMax) return null;
    const minimo = b[p++]!;
    if (minimo < 1 || minimo > 11) return null;
    const indices = new Uint8Array(w * h);
    const limpiar = 1 << minimo, fin = limpiar + 1;
    const antes = new Uint16Array(4096), ultimo = new Uint8Array(4096), pila = new Uint8Array(4097);
    for (let i = 0; i < limpiar; i++) ultimo[i] = i;
    let largo = minimo + 1, sigue = fin + 1, previo = -1, primero = 0, bits = 0, nBits = 0, n = 0, resto = 0, listo = false;
    for (;;) {
      while (nBits < largo) {
        if (!resto) {
          resto = b[p++] ?? 0;
          if (!resto) {
            listo = true;
            break;
          }
        }
        bits |= (b[p++] ?? 0) << nBits;
        nBits += 8;
        resto--;
      }
      if (listo) break;
      const cod = bits & ((1 << largo) - 1);
      bits >>>= largo;
      nBits -= largo;
      if (cod === fin) break;
      if (cod === limpiar) {
        largo = minimo + 1;
        sigue = fin + 1;
        previo = -1;
        continue;
      }
      let c = cod, alto2 = 0;
      if (previo < 0) {
        if (cod >= limpiar) return null;
        primero = cod;
      } else if (cod >= sigue) {
        if (cod > sigue) return null;
        pila[alto2++] = primero;
        c = previo;
      }
      while (c >= limpiar) {
        pila[alto2++] = ultimo[c]!;
        c = antes[c]!;
      }
      primero = ultimo[c]!;
      pila[alto2++] = primero;
      if (previo >= 0 && sigue < 4096) {
        antes[sigue] = previo;
        ultimo[sigue++] = primero;
        if (sigue === 1 << largo && largo < 12) largo++;
      }
      previo = cod;
      while (alto2 && n < indices.length) indices[n++] = pila[--alto2]!;
      if (n >= indices.length) break;
    }
    if (n < indices.length) return null;
    // Lo que quede de los datos de este cuadro.
    if (!listo) {
      p += resto;
      saltar();
    }
    rgba = new Uint8Array(ancho * alto * 4);
    opaco = x0 === 0 && y0 === 0 && w >= ancho && h >= alto;
    const pasos = marcas & 0x40 ? [[0, 8], [4, 8], [2, 4], [1, 2]] : [[0, 1]];
    let fila = 0;
    for (const [desde, salto] of pasos)
      for (let y = desde!; y < h; y += salto!, fila++)
        for (let x = 0; x < w; x++) {
          const k = indices[fila * w + x]!, X = x0 + x, Y = y0 + y;
          if (X >= ancho || Y >= alto) continue;
          if (k === transparente) {
            opaco = false;
            continue;
          }
          const o = (Y * ancho + X) * 4;
          rgba[o] = paleta[k * 3] ?? 0;
          rgba[o + 1] = paleta[k * 3 + 1] ?? 0;
          rgba[o + 2] = paleta[k * 3 + 2] ?? 0;
          rgba[o + 3] = 255;
        }
  }
  return rgba && { ancho, alto, rgba, opaco, seMueve: false };
}
