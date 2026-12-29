// JPEG en Node puro, para las miniaturas (imagen-miniatura.ts). Las dos funciones viajan como texto al hilo que achica: no pueden usar
// nada de afuera de su cuerpo.
// - `planosDeJpeg`: lee un JPEG (de corrido o progresivo) ya achicado: de cada bloque de 8×8 saca sólo los puntos que hacen falta.
// - `armarJpeg`: escribe uno con las tablas de siempre.

/** Luz y color por separado (0 a 255), ya en la medida final; `cAncho`×`cAlto`: la de los dos de color. */
export type Planos = { ancho: number; alto: number; cAncho: number; cAlto: number; y: Uint8Array; cb: Uint8Array; cr: Uint8Array };
export type JpegLeido = Planos & { /** Los pedazos que hay que copiar tal cual para que se vea igual: la orientación y el perfil de color. */ extra: Uint8Array };

/** `null`: no se entiende (CMYK, 12 bits, cortado) y conviene mandar el original. El color sale a la mitad (4:2:0). */
export function planosDeJpeg(b: Uint8Array, maxLado: number, pixelesMax = 50_000_000): JpegLeido | null {
  type Comp = { id: number; h: number; v: number; tq: number; bx: number; by: number; ancho: number; alto: number; coef: Int16Array; dc: Tabla | null; ac: Tabla | null; pred: number };
  type Tabla = { min: Int32Array; max: Int32Array; base: Int32Array; val: Uint8Array; rapida: Int16Array };
  const ZZ = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
  const u16 = (p: number) => (b[p]! << 8) | b[p + 1]!;
  const tablaDe = (cuentas: Uint8Array, val: Uint8Array): Tabla => {
    const min = new Int32Array(17), max = new Int32Array(18).fill(-1), base = new Int32Array(17), rapida = new Int16Array(256).fill(-1);
    for (let l = 1, cod = 0, k = 0; l <= 16; l++, cod <<= 1) {
      min[l] = cod;
      base[l] = k;
      for (let i = 0; i < cuentas[l - 1]!; i++, cod++, k++) if (l <= 8) for (let r = 0; r < 1 << (8 - l); r++) rapida[(cod << (8 - l)) | r] = (l << 8) | val[k]!;
      if (cuentas[l - 1]) max[l] = cod - 1;
    }
    return { min, max, base, val, rapida };
  };

  const qts: Uint16Array[] = [];
  const dcs: Tabla[] = [], acs: Tabla[] = [];
  const extra: Uint8Array[] = [];
  let comps: Comp[] = [];
  let ancho = 0, alto = 0, hMax = 1, vMax = 1, mx = 0, my = 0, progresivo = false, reinicio = 0, adobe = -1, vistos = 0;
  let p = 2;

  // Los bits del tramo, sin los 0 que siguen a un FF; al llegar a una marca dan ceros.
  let bits = 0, nBits = 0;
  const cargar = () => {
    while (nBits <= 16) {
      let x = 0;
      if (p < b.length) {
        x = b[p]!;
        if (x === 0xff) {
          if (b[p + 1] === 0) p += 2;
          else x = 0;
        } else p++;
      }
      bits = (bits << 8) | x;
      nBits += 8;
    }
  };
  const leer = (n: number): number => {
    if (!n) return 0;
    if (nBits < n) cargar();
    nBits -= n;
    return (bits >>> nBits) & ((1 << n) - 1);
  };
  const conSigno = (n: number): number => {
    const x = leer(n);
    return n && x < 1 << (n - 1) ? x - (1 << n) + 1 : x;
  };
  const simbolo = (t: Tabla): number => {
    if (nBits < 16) cargar();
    const r = t.rapida[(bits >>> (nBits - 8)) & 255]!;
    if (r >= 0) {
      nBits -= r >> 8;
      return r & 255;
    }
    for (let l = 9; l <= 16; l++) {
      const c = (bits >>> (nBits - l)) & ((1 << l) - 1);
      if (c <= t.max[l]!) {
        nBits -= l;
        return t.val[t.base[l]! + c - t.min[l]!]!;
      }
    }
    throw new Error("código");
  };

  const tramo = (cs: Comp[], ss: number, se: number, ah: number, al: number) => {
    let eob = 0;
    bits = nBits = 0;
    const bloque = (c: Comp, o: number) => {
      const f = c.coef;
      if (!progresivo) {
        const t = simbolo(c.dc!);
        f[o] = c.pred += conSigno(t);
        for (let k = 1; k < 64; k++) {
          const rs = simbolo(c.ac!), s = rs & 15, r = rs >> 4;
          if (!s) {
            if (r < 15) break;
            k += 15;
            continue;
          }
          k += r;
          if (k > 63) throw new Error("bloque");
          f[o + ZZ[k]!] = conSigno(s);
        }
      } else if (ss === 0) {
        if (ah === 0) f[o] = (c.pred += conSigno(simbolo(c.dc!))) * (1 << al);
        else if (leer(1)) f[o]! |= 1 << al;
      } else if (ah === 0) {
        if (eob > 0) return void eob--;
        for (let k = ss; k <= se; k++) {
          const rs = simbolo(c.ac!), s = rs & 15, r = rs >> 4;
          if (!s) {
            if (r < 15) {
              eob = (1 << r) - 1 + leer(r);
              break;
            }
            k += 15;
            continue;
          }
          k += r;
          if (k > 63) throw new Error("bloque");
          f[o + ZZ[k]!] = conSigno(s) * (1 << al);
        }
      } else {
        // Afinar lo que ya vino: un bit más para cada uno distinto de cero, y los nuevos en el medio.
        const uno = 1 << al;
        const afinar = (q: number) => {
          if (leer(1) && !(f[q]! & uno)) f[q]! += f[q]! > 0 ? uno : -uno;
        };
        let k = ss;
        if (!eob)
          for (; k <= se; k++) {
            const rs = simbolo(c.ac!), s = rs & 15;
            let r = rs >> 4, v = 0;
            if (s) v = leer(1) ? uno : -uno;
            else if (r < 15) {
              eob = (1 << r) + leer(r);
              break;
            }
            for (; k <= se; k++) {
              const q = o + ZZ[k]!;
              if (f[q]) afinar(q);
              else if (r-- === 0) {
                if (v) f[q] = v;
                break;
              }
            }
          }
        if (eob) {
          for (; k <= se; k++) {
            const q = o + ZZ[k]!;
            if (f[q]) afinar(q);
          }
          eob--;
        }
      }
    };
    const solo = cs.length === 1 ? cs[0]! : null;
    // Un componente solo va por sus propios bloques; varios juntos, por unidades.
    const nx = solo ? Math.ceil(Math.ceil((ancho * solo.h) / hMax) / 8) : mx;
    const ny = solo ? Math.ceil(Math.ceil((alto * solo.v) / vMax) / 8) : my;
    const total = nx * ny;
    for (const c of cs) c.pred = 0;
    for (let n = 0; n < total; n++) {
      if (reinicio && n && n % reinicio === 0) {
        bits = nBits = eob = 0;
        for (const c of cs) c.pred = 0;
        while (p + 1 < b.length && !(b[p] === 0xff && b[p + 1]! >= 0xd0 && b[p + 1]! <= 0xd7)) {
          if (b[p] === 0xff && b[p + 1]! >= 0xc0) return;
          p++;
        }
        p += 2;
      }
      const x = n % nx, y = (n / nx) | 0;
      if (solo) bloque(solo, (y * solo.bx + x) * 64);
      else for (const c of cs) for (let v = 0; v < c.v; v++) for (let h = 0; h < c.h; h++) bloque(c, ((y * c.v + v) * c.bx + x * c.h + h) * 64);
    }
  };

  try {
    if (u16(0) !== 0xffd8) return null;
    for (;;) {
      while (p < b.length && b[p] !== 0xff) p++;
      while (b[p] === 0xff) p++;
      if (p >= b.length) break;
      const m = b[p++]!;
      if (m === 0xd9) break;
      if (m === 0 || m === 1 || (m >= 0xd0 && m <= 0xd8)) continue;
      const largo = u16(p), fin = p + largo;
      if (largo < 2 || fin > b.length) return null;
      let q = p + 2;
      if (m === 0xdb) {
        while (q < fin) {
          const t = b[q++]!, tabla = new Uint16Array(64);
          for (let i = 0; i < 64; i++, q += t >> 4 ? 2 : 1) tabla[ZZ[i]!] = t >> 4 ? u16(q) : b[q]!;
          qts[t & 15] = tabla;
        }
      } else if (m === 0xc4) {
        while (q < fin) {
          const t = b[q]!, cuentas = b.subarray(q + 1, q + 17);
          const n = cuentas.reduce((a, x) => a + x, 0);
          (t >> 4 ? acs : dcs)[t & 15] = tablaDe(cuentas, b.subarray(q + 17, q + 17 + n));
          q += 17 + n;
        }
      } else if (m === 0xc0 || m === 0xc1 || m === 0xc2) {
        progresivo = m === 0xc2;
        alto = u16(q + 1);
        ancho = u16(q + 3);
        const n = b[q + 5]!;
        if (comps.length || b[q] !== 8 || !ancho || !alto || ancho * alto > pixelesMax || (n !== 1 && n !== 3)) return null;
        for (let i = 0; i < n; i++) {
          const hv = b[q + 7 + i * 3]!;
          comps.push({ id: b[q + 6 + i * 3]!, h: hv >> 4, v: hv & 15, tq: b[q + 8 + i * 3]!, bx: 0, by: 0, ancho: 0, alto: 0, coef: new Int16Array(0), dc: null, ac: null, pred: 0 });
        }
        if (comps.some((c) => c.h < 1 || c.h > 4 || c.v < 1 || c.v > 4)) return null;
        hMax = Math.max(...comps.map((c) => c.h));
        vMax = Math.max(...comps.map((c) => c.v));
        mx = Math.ceil(ancho / (8 * hMax));
        my = Math.ceil(alto / (8 * vMax));
        for (const c of comps) {
          c.bx = mx * c.h;
          c.by = my * c.v;
          c.ancho = Math.ceil((ancho * c.h) / hMax);
          c.alto = Math.ceil((alto * c.v) / vMax);
          c.coef = new Int16Array(c.bx * c.by * 64);
        }
      } else if (m > 0xc2 && m <= 0xcf && m !== 0xc8 && m !== 0xcc) return null;
      else if (m === 0xdd) reinicio = u16(q);
      else if (m === 0xe1 && String.fromCharCode(...b.subarray(q, q + 6)) === "Exif\0\0") {
        // Sólo la orientación: el resto (dónde se sacó, con qué) no hace falta en una miniatura.
        const t = q + 6, le = b[t] === 0x49;
        const n2 = (o: number) => (le ? b[o]! | (b[o + 1]! << 8) : u16(o));
        const ifd = t + (le ? n2(t + 4) + n2(t + 6) * 65536 : u16(t + 4) * 65536 + u16(t + 6));
        for (let k = 0, n = ifd + 2 < fin ? n2(ifd) : 0; k < n && ifd + 14 + k * 12 <= fin; k++) {
          const e = ifd + 2 + k * 12, valor = n2(e + 8);
          if (n2(e) === 0x0112 && valor > 1 && valor <= 8) extra.push(Uint8Array.from([0xff, 0xe1, 0, 34, 69, 120, 105, 102, 0, 0, 77, 77, 0, 42, 0, 0, 0, 8, 0, 1, 1, 18, 0, 3, 0, 0, 0, 1, 0, valor, 0, 0, 0, 0, 0, 0]));
        }
      } else if (m === 0xe2 && largo < 4096 && String.fromCharCode(...b.subarray(q, q + 11)) === "ICC_PROFILE") extra.push(b.slice(p - 2, fin));
      else if (m === 0xee && String.fromCharCode(...b.subarray(q, q + 5)) === "Adobe") adobe = b[q + 11]!;
      else if (m === 0xda) {
        const n = b[q]!;
        const cs: Comp[] = [];
        for (let i = 0; i < n; i++) {
          const c = comps.find((x) => x.id === b[q + 1 + i * 2]);
          const t = b[q + 2 + i * 2]!;
          if (!c) return null;
          c.dc = dcs[t >> 4] ?? null;
          c.ac = acs[t & 15] ?? null;
          cs.push(c);
        }
        const ss = b[q + 1 + n * 2]!, se = b[q + 2 + n * 2]!, a = b[q + 3 + n * 2]!;
        if (!cs.length || (progresivo && se > 63) || cs.some((c) => ((!progresivo || (ss === 0 && a >> 4 === 0)) && !c.dc) || ((!progresivo || ss > 0) && !c.ac))) return null;
        p = fin;
        tramo(cs, ss, se, a >> 4, a & 15);
        vistos++;
        continue;
      }
      p = fin;
    }
  } catch {
    return null;
  }
  // RGB guardado tal cual (Adobe 0) es rarísimo: va el original.
  if (!comps.length || !vistos || (comps.length === 3 && (adobe === 0 || (comps[0]!.id === 82 && comps[1]!.id === 71)))) return null;

  const escala = Math.min(1, maxLado / Math.max(ancho, alto));
  const W = Math.max(1, Math.round(ancho * escala)), H = Math.max(1, Math.round(alto * escala));
  const cAncho = Math.ceil(W / 2), cAlto = Math.ceil(H / 2);

  /** El plano de `c` en `w`×`h`: cada bloque sale de N×N puntos (los justos) y lo que sobra se promedia. */
  const plano = (c: Comp, w: number, h: number): Uint8Array | null => {
    const qt = qts[c.tq];
    if (!qt) return null;
    let N = 8;
    while (N > 1 && (c.ancho * N) / 16 >= w && (c.alto * N) / 16 >= h) N /= 2;
    const M = new Float32Array(N * N);
    for (let x = 0; x < N; x++) for (let u = 0; u < N; u++) M[x * N + u] = Math.sqrt((u ? 2 : 1) / N) * Math.sqrt(N / 8) * Math.cos(((2 * x + 1) * u * Math.PI) / (2 * N));
    const pw = c.bx * N, ph = c.by * N;
    const pts = new Uint8ClampedArray(pw * ph);
    const tmp = new Float32Array(N * N);
    const f = c.coef;
    for (let by = 0; by < c.by; by++)
      for (let bx = 0; bx < c.bx; bx++) {
        const o = (by * c.bx + bx) * 64, sale = by * N * pw + bx * N;
        for (let v = 0; v < N; v++)
          for (let x = 0; x < N; x++) {
            let s = 0;
            for (let u = 0; u < N; u++) {
              const k = f[o + v * 8 + u]!;
              if (k) s += k * qt[v * 8 + u]! * M[x * N + u]!;
            }
            tmp[v * N + x] = s;
          }
        for (let x = 0; x < N; x++)
          for (let y = 0; y < N; y++) {
            let s = 128;
            for (let v = 0; v < N; v++) s += tmp[v * N + x]! * M[y * N + v]!;
            pts[sale + y * pw + x] = s;
          }
      }
    const uw = Math.max(1, Math.min(pw, Math.round((c.ancho * N) / 8))), uh = Math.max(1, Math.min(ph, Math.round((c.alto * N) / 8)));
    const sal = new Uint8Array(w * h);
    for (let Y = 0; Y < h; Y++) {
      const y0 = Math.min(uh - 1, Math.floor((Y * uh) / h)), y1 = Math.max(y0 + 1, Math.floor(((Y + 1) * uh) / h));
      for (let X = 0; X < w; X++) {
        const x0 = Math.min(uw - 1, Math.floor((X * uw) / w)), x1 = Math.max(x0 + 1, Math.floor(((X + 1) * uw) / w));
        let s = 0;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) s += pts[y * pw + x]!;
        const n = (y1 - y0) * (x1 - x0);
        sal[Y * w + X] = (s + (n >> 1)) / n;
      }
    }
    return sal;
  };
  const gris = () => new Uint8Array(cAncho * cAlto).fill(128);
  const y = plano(comps[0]!, W, H);
  const cb = comps[1] ? plano(comps[1], cAncho, cAlto) : gris();
  const cr = comps[2] ? plano(comps[2], cAncho, cAlto) : gris();
  if (!y || !cb || !cr) return null;
  const todo = new Uint8Array(extra.reduce((a, x) => a + x.length, 0));
  let o = 0;
  for (const x of extra) todo.set(x, o), (o += x.length);
  return { ancho: W, alto: H, cAncho, cAlto, y, cb, cr, extra: todo };
}

/** `calidad` de 1 a 100. El color va entero o a la mitad, según lo que midan sus planos. */
export function armarJpeg(m: Planos, calidad: number, extra: Uint8Array = new Uint8Array(0)): Uint8Array {
  const ZZ = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
  const QL = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];
  const QC = [17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99];
  // Las cuatro tablas de códigos del estándar (anexo K): cuántos hay de cada largo y qué valor es cada uno.
  const DCL = [[0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]];
  const DCC = [[0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]];
  const hex = (s: string) => s.match(/../g)!.map((x) => parseInt(x, 16));
  const ACL = [[0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 125], hex("01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a434445464748494a535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9fa")];
  const ACC = [[0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 119], hex("0001020311040521310612415107617113223281081442 91a1b1c109233352f0156272d10a162434e125f11718191a262728292a35363738393a434445464748494a535455565758595a636465666768696a737475767778797a82838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae2e3e4e5e6e7e8e9eaf2f3f4f5f6f7f8f9fa".replace(" ", ""))];
  const codigos = ([cuentas, val]: number[][]) => {
    const cod = new Uint16Array(256), lar = new Uint8Array(256);
    for (let l = 1, c = 0, k = 0; l <= 16; l++, c <<= 1) for (let i = 0; i < cuentas![l - 1]!; i++, c++, k++) (cod[val![k]!] = c), (lar[val![k]!] = l);
    return { cod, lar };
  };
  const q = Math.max(1, Math.min(100, calidad)), factor = q < 50 ? 5000 / q : 200 - q * 2;
  const tablaQ = (t: number[]) => Uint8Array.from({ length: 64 }, (_, i) => Math.max(1, Math.min(255, Math.floor(((t[i] ?? 99) * factor + 50) / 100))));
  const ql = tablaQ(QL), qc = tablaQ(QC);

  let sal = new Uint8Array(64 * 1024), n = 0;
  const lugar = (cuanto: number) => {
    if (n + cuanto <= sal.length) return;
    const otra = new Uint8Array(Math.max(sal.length * 2, n + cuanto));
    otra.set(sal);
    sal = otra;
  };
  const poner = (...x: number[]) => {
    lugar(x.length);
    for (const v of x) sal[n++] = v;
  };
  const doble = m.cAncho < m.ancho || m.cAlto < m.alto;
  const s = doble ? 2 : 1;
  poner(0xff, 0xd8);
  // La orientación va antes que nada: hay quien sólo la busca ahí.
  lugar(extra.length);
  sal.set(extra, n);
  n += extra.length;
  for (const [id, t] of [[0, ql], [1, qc]] as const) poner(0xff, 0xdb, 0, 67, id, ...ZZ.map((z) => t[z]!));
  poner(0xff, 0xc0, 0, 17, 8, m.alto >> 8, m.alto & 255, m.ancho >> 8, m.ancho & 255, 3, 1, (s << 4) | s, 0, 2, 0x11, 1, 3, 0x11, 1);
  for (const [id, t] of [[0, DCL], [0x10, ACL], [1, DCC], [0x11, ACC]] as const) poner(0xff, 0xc4, (19 + t[1]!.length) >> 8, (19 + t[1]!.length) & 255, id, ...t[0]!, ...t[1]!);
  poner(0xff, 0xda, 0, 12, 3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0);

  let bits = 0, nBits = 0;
  const escribir = (v: number, l: number) => {
    bits = (bits << l) | v;
    nBits += l;
    while (nBits >= 8) {
      const x = (bits >>> (nBits - 8)) & 255;
      sal[n++] = x;
      if (x === 255) sal[n++] = 0;
      nBits -= 8;
    }
    bits &= (1 << nBits) - 1;
  };
  const M = new Float32Array(64);
  for (let u = 0; u < 8; u++) for (let x = 0; x < 8; x++) M[u * 8 + x] = Math.sqrt((u ? 2 : 1) / 8) * Math.cos(((2 * x + 1) * u * Math.PI) / 16);
  const pts = new Float32Array(64), tmp = new Float32Array(64), z = new Int32Array(64);
  const dcl = codigos(DCL), dcc = codigos(DCC), acl = codigos(ACL), acc = codigos(ACC);
  const largoDe = (v: number) => 32 - Math.clz32(v < 0 ? -v : v);
  const bloque = (pl: Uint8Array, w: number, h: number, bx: number, by: number, qt: Uint8Array, dc: typeof dcl, ac: typeof dcl, antes: number): number => {
    for (let y = 0; y < 8; y++) {
      const fila = Math.min(h - 1, by + y) * w;
      for (let x = 0; x < 8; x++) pts[y * 8 + x] = pl[fila + Math.min(w - 1, bx + x)]! - 128;
    }
    for (let y = 0; y < 8; y++)
      for (let u = 0; u < 8; u++) {
        let a = 0;
        for (let x = 0; x < 8; x++) a += pts[y * 8 + x]! * M[u * 8 + x]!;
        tmp[y * 8 + u] = a;
      }
    for (let i = 0; i < 64; i++) {
      const u = ZZ[i]! & 7, v = ZZ[i]! >> 3;
      let a = 0;
      for (let y = 0; y < 8; y++) a += tmp[y * 8 + u]! * M[v * 8 + y]!;
      z[i] = Math.round(a / qt[ZZ[i]!]!);
    }
    // Un bloque ocupa a lo sumo ~430 bytes.
    lugar(1024);
    const valor = (v: number, l: number) => escribir(v < 0 ? v + (1 << l) - 1 : v, l);
    const d = z[0]! - antes, ld = largoDe(d);
    escribir(dc.cod[ld]!, dc.lar[ld]!);
    if (ld) valor(d, ld);
    let ceros = 0;
    for (let i = 1; i < 64; i++) {
      const v = z[i]!;
      if (!v) {
        ceros++;
        continue;
      }
      for (; ceros > 15; ceros -= 16) escribir(ac.cod[0xf0]!, ac.lar[0xf0]!);
      const l = largoDe(v);
      escribir(ac.cod[(ceros << 4) | l]!, ac.lar[(ceros << 4) | l]!);
      valor(v, l);
      ceros = 0;
    }
    if (ceros) escribir(ac.cod[0]!, ac.lar[0]!);
    return z[0]!;
  };
  let py = 0, pb = 0, pr = 0;
  const lado = 8 * s;
  for (let y = 0; y < m.alto; y += lado)
    for (let x = 0; x < m.ancho; x += lado) {
      for (let v = 0; v < s; v++) for (let h = 0; h < s; h++) py = bloque(m.y, m.ancho, m.alto, x + h * 8, y + v * 8, ql, dcl, acl, py);
      pb = bloque(m.cb, m.cAncho, m.cAlto, x / s, y / s, qc, dcc, acc, pb);
      pr = bloque(m.cr, m.cAncho, m.cAlto, x / s, y / s, qc, dcc, acc, pr);
    }
  if (nBits) escribir((1 << (8 - nBits)) - 1, 8 - nBits);
  poner(0xff, 0xd9);
  return sal.slice(0, n);
}
