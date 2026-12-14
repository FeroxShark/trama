// Tests puros de la lógica del acomodo de paneles acoplables (`src/barra/acople-logica.ts`).
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  CLAVE_ACOPLE,
  PANELES,
  ZONAS,
  abrir,
  acopleClasico,
  acopleDeFabrica,
  alternarPlegado,
  cerrar,
  desdeViejo,
  destino,
  mover,
  normalizar,
  panelesDeTira,
  redimensionar,
  repartir,
  rielEnmarcaChats,
  zonaDe,
  type Acople,
  type GeoDestino,
  type PanelId,
} from "../src/barra/acople-logica.ts";

function congelarProfundo<T>(valor: T): T {
  if (valor && typeof valor === "object") {
    Object.freeze(valor);
    for (const k of Object.keys(valor as Record<string, unknown>)) {
      congelarProfundo((valor as Record<string, unknown>)[k]);
    }
  }
  return valor;
}

function esAcomodoValido(a: Acople): void {
  const vistos = new Map<PanelId, number>();
  for (const p of PANELES) vistos.set(p, 0);

  for (const z of ZONAS) {
    for (const p of a.zonas[z]) {
      assert.ok(PANELES.includes(p), `panel desconocido en zona ${z}: ${String(p)}`);
      vistos.set(p, (vistos.get(p) ?? 0) + 1);
    }
  }

  for (const [k, z] of Object.entries(a.cerrados)) {
    const p = k as PanelId;
    assert.ok(PANELES.includes(p), `panel desconocido en cerrados: ${k}`);
    assert.ok(z !== undefined && ZONAS.includes(z), `zona inválida en cerrados.${k}: ${String(z)}`);
    vistos.set(p, (vistos.get(p) ?? 0) + 1);
  }

  for (const p of PANELES) {
    assert.equal(vistos.get(p), 1, `el panel ${p} debe aparecer exactamente una vez (apareció ${vistos.get(p)})`);
  }

  assert.ok(Number.isFinite(a.tam.izq) && a.tam.izq >= 240 && a.tam.izq <= 520);
  assert.ok(Number.isFinite(a.tam.der) && a.tam.der >= 240 && a.tam.der <= 520);
  assert.ok(Number.isFinite(a.tam.abajo) && a.tam.abajo >= 160);
  assert.equal(new Set(a.plegados).size, a.plegados.length);
  for (const p of a.plegados) {
    assert.ok(PANELES.includes(p));
  }
}

describe("drag.mjs: los 19 casos traducidos a funciones puras", () => {
  const VENTANA = { left: 0, top: 0, right: 1920, bottom: 1080 };

  test("recorrido completo equivalente a los 19 casos de drag.mjs", () => {
    let e = congelarProfundo(acopleClasico());

    // 1. Arranque: chats izq, contexto+cupo der
    assert.deepEqual(e.zonas, { izq: ["chats"], der: ["contexto", "cupo", "tablero"], abajo: [] });
    assert.deepEqual(e.tam, { izq: 320, der: 400, abajo: 340 });
    assert.deepEqual(e.plegados, ["cupo", "tablero"]);
    assert.deepEqual(e.cerrados, { mision: "der" });

    // El recorrido sigue con los tres paneles de siempre: «Tablero» se cierra (y se reabre al final).
    e = congelarProfundo(cerrar(e, "tablero"));
    assert.deepEqual(e.zonas, { izq: ["chats"], der: ["contexto", "cupo"], abajo: [] });
    assert.equal(e.cerrados.tablero, "der");

    // 2. El arrastre calcula un destino válido sobre derecha (equivale al estado 'moviendo' durante el gesto)
    const geo1: GeoDestino = {
      ventana: VENTANA,
      zonas: {
        izq: { left: 0, top: 0, right: 320, bottom: 1080 },
        der: { left: 1520, top: 0, right: 1920, bottom: 1080 },
        abajo: null,
      },
      paneles: {
        izq: [{ left: 0, top: 0, right: 320, bottom: 1080 }],
        der: [
          { left: 1520, top: 0, right: 1920, bottom: 800 },
          { left: 1520, top: 808, right: 1920, bottom: 1080 },
        ],
        abajo: [],
      },
    };
    const d1 = destino(congelarProfundo(geo1), 1700, 120);
    assert.deepEqual(d1, { zona: "der", indice: 0 });

    // 3. Chats a la derecha, antes de contexto
    e = congelarProfundo(mover(e, "chats", d1!.zona, d1!.indice));
    assert.deepEqual(e.zonas, { izq: [], der: ["chats", "contexto", "cupo"], abajo: [] });

    // 4. Contexto a la izquierda (zona vacía, franja de 96 px)
    const geo2: GeoDestino = {
      ventana: VENTANA,
      zonas: {
        izq: null,
        der: { left: 1520, top: 0, right: 1920, bottom: 1080 },
        abajo: null,
      },
      paneles: {
        izq: [],
        der: [
          { left: 1520, top: 0, right: 1920, bottom: 450 },
          { left: 1520, top: 458, right: 1920, bottom: 900 },
          { left: 1520, top: 908, right: 1920, bottom: 1080 },
        ],
        abajo: [],
      },
    };
    const d2 = destino(congelarProfundo(geo2), 48, 500);
    assert.deepEqual(d2, { zona: "izq", indice: 0 });
    e = congelarProfundo(mover(e, "contexto", d2!.zona, d2!.indice));
    assert.deepEqual(e.zonas, { izq: ["contexto"], der: ["chats", "cupo"], abajo: [] });

    // 5. Cupo abajo (zona vacía, franja inferior de 96 px)
    const geo3: GeoDestino = {
      ventana: VENTANA,
      zonas: {
        izq: { left: 0, top: 0, right: 320, bottom: 1080 },
        der: { left: 1520, top: 0, right: 1920, bottom: 1080 },
        abajo: null,
      },
      paneles: {
        izq: [{ left: 0, top: 0, right: 320, bottom: 1080 }],
        der: [
          { left: 1520, top: 0, right: 1920, bottom: 800 },
          { left: 1520, top: 808, right: 1920, bottom: 1080 },
        ],
        abajo: [],
      },
    };
    const d3 = destino(congelarProfundo(geo3), 1000, 1020);
    assert.deepEqual(d3, { zona: "abajo", indice: 0 });
    e = congelarProfundo(mover(e, "cupo", d3!.zona, d3!.indice));
    assert.deepEqual(e.zonas, { izq: ["contexto"], der: ["chats"], abajo: ["cupo"] });

    // 6. Reordenar: chats a la izquierda, debajo de contexto (mitad inferior)
    const geo4: GeoDestino = {
      ventana: VENTANA,
      zonas: {
        izq: { left: 0, top: 0, right: 320, bottom: 1080 },
        der: { left: 1520, top: 0, right: 1920, bottom: 1080 },
        abajo: { left: 328, top: 1000, right: 1512, bottom: 1080 },
      },
      paneles: {
        izq: [{ left: 0, top: 0, right: 320, bottom: 1080 }],
        der: [{ left: 1520, top: 0, right: 1920, bottom: 1080 }],
        abajo: [{ left: 328, top: 1000, right: 1512, bottom: 1080 }],
      },
    };
    const d4 = destino(congelarProfundo(geo4), 160, 1050);
    assert.deepEqual(d4, { zona: "izq", indice: 1 });
    e = congelarProfundo(mover(e, "chats", d4!.zona, d4!.indice));
    assert.deepEqual(e.zonas, { izq: ["contexto", "chats"], der: [], abajo: ["cupo"] });

    // 7. Zona derecha quedó vacía
    assert.equal(e.zonas.der.length, 0);

    // 8. Divisor de ancho izquierdo (+120 px)
    const w0 = e.tam.izq;
    e = congelarProfundo(redimensionar(e, "izq", w0 + 120));
    assert.equal(e.tam.izq, w0 + 120);

    // 9. Divisor entre paneles apilados: Contexto se achica 150 px (largoZona = 1000)
    e = congelarProfundo(repartir(e, "izq", "contexto", -150, 1000));
    assert.equal(e.partes.contexto, 350);
    assert.equal(e.partes.chats, 650);

    // 10. Zona de abajo con todo plegado: cupo sigue plegado
    assert.ok(e.plegados.includes("cupo"));

    // 11. Divisor inerte mientras está plegado; al desplegar la zona mantiene su alto guardado (340 px)
    const eRedimAbajo = redimensionar(e, "abajo", 340, 820);
    assert.equal(eRedimAbajo.tam.abajo, 340);
    e = congelarProfundo(alternarPlegado(e, "cupo"));
    assert.ok(!e.plegados.includes("cupo"));
    assert.equal(e.tam.abajo, 340);

    // 12. Menú de panel: zonas disponibles y zona actual de cupo
    assert.equal(zonaDe(e, "cupo"), "abajo");
    assert.deepEqual(
      ZONAS.filter((z) => z !== zonaDe(e, "cupo")),
      ["izq", "der"],
    );

    // 13. Menú: mover Cupo a la derecha (al final, sin índice)
    e = congelarProfundo(mover(e, "cupo", "der"));
    assert.deepEqual(e.zonas, { izq: ["contexto", "chats"], der: ["cupo"], abajo: [] });

    // 14. Cerrar Chats
    e = congelarProfundo(cerrar(e, "chats"));
    assert.deepEqual(e.zonas, { izq: ["contexto"], der: ["cupo"], abajo: [] });
    assert.equal(e.cerrados.chats, "izq");

    // 15. Reabrir Chats desde Paneles (vuelve a su zona al final)
    e = congelarProfundo(abrir(e, "chats"));
    assert.deepEqual(e.zonas, { izq: ["contexto", "chats"], der: ["cupo"], abajo: [] });
    assert.deepEqual(e.cerrados, { mision: "der", tablero: "der" });

    // 16. Esc cancela el arrastre: sin aplicar `mover`, el estado previo queda intacto
    const antesEsc = e;
    assert.deepEqual(antesEsc.zonas, { izq: ["contexto", "chats"], der: ["cupo"], abajo: [] });

    // 17. Persistencia: serializar y normalizar conserva el acomodo guardado
    const persistido = normalizar(JSON.parse(JSON.stringify(e)));
    assert.deepEqual(persistido.zonas, { izq: ["contexto", "chats"], der: ["cupo"], abajo: [] });
    assert.equal(persistido.tam.izq, 440);

    // 18. Restablecer vuelve al acomodo de fábrica
    const fab = congelarProfundo(acopleClasico());
    assert.deepEqual(fab.zonas, { izq: ["chats"], der: ["contexto", "cupo", "tablero"], abajo: [] });

    // 19. Soltar sobre el chat (centro, fuera de zonas) devuelve null y no mueve nada
    const geoCentro: GeoDestino = {
      ventana: VENTANA,
      zonas: {
        izq: { left: 0, top: 0, right: 320, bottom: 1080 },
        der: { left: 1520, top: 0, right: 1920, bottom: 1080 },
        abajo: null,
      },
      paneles: {
        izq: [{ left: 0, top: 0, right: 320, bottom: 1080 }],
        der: [
          { left: 1520, top: 0, right: 1920, bottom: 800 },
          { left: 1520, top: 808, right: 1920, bottom: 1080 },
        ],
        abajo: [],
      },
    };
    assert.equal(destino(congelarProfundo(geoCentro), 1000, 400), null);
    assert.deepEqual(fab.zonas, { izq: ["chats"], der: ["contexto", "cupo", "tablero"], abajo: [] });
  });
});

describe("normalizar: total ante cualquier entrada rota", () => {
  const entradasRotas: Array<[string, unknown]> = [
    ["null", null],
    ["undefined", undefined],
    ["primitivo texto", "chats"],
    ["arreglo suelto", ["chats", "contexto"]],
    ["objeto vacío", {}],
    ["JSON viejo sin partes ni cerrados ni plegados", { zonas: { izq: ["chats"], der: ["contexto", "cupo"], abajo: [] }, tam: { izq: 360, der: 380 } }],
    ["panel desconocido en zona y plegados", { zonas: { izq: ["chats", "inventado"], der: ["contexto"], abajo: ["cupo", 42] }, plegados: ["cupo", "otro", "cupo"] }],
    ["panel repetido en dos zonas", { zonas: { izq: ["chats", "contexto"], der: ["contexto", "cupo"], abajo: ["chats"] } }],
    ["panel repetido en la misma zona", { zonas: { izq: ["chats", "chats", "chats"], der: ["contexto"], abajo: [] } }],
    ["panel en zona y en cerrados a la vez", { zonas: { izq: ["chats"], der: ["contexto"], abajo: [] }, cerrados: { chats: "der", cupo: "der" } }],
    ["paneles ausentes de zonas y cerrados", { zonas: { izq: [], der: [], abajo: ["cupo"] }, cerrados: {} }],
    ["números de tam fuera de rango", { tam: { izq: 10, der: 9999, abajo: 20 } }],
    ["tam con NaN e Infinity", { tam: { izq: Number.NaN, der: Number.POSITIVE_INFINITY, abajo: Number.NEGATIVE_INFINITY } }],
    ["partes con NaN, 0 y negativos", { partes: { chats: Number.NaN, contexto: 0, cupo: -50 } }],
    ["cerrados con zona inválida y tipos basura en zonas", { zonas: { izq: "no-array", der: null }, cerrados: { chats: "arriba", contexto: null, cupo: "abajo" } }],
  ];

  test("hay al menos 12 entradas rotas y todas producen un Acople válido", () => {
    assert.ok(entradasRotas.length >= 12);
    for (const [nombre, entrada] of entradasRotas) {
      const res = normalizar(congelarProfundo(entrada));
      esAcomodoValido(res);
      assert.equal(typeof res.tam.abajo, "number", nombre);
    }
  });

  test("normalizar acota tam y limpia partes/plegados/cerrados inválidos", () => {
    const res = normalizar({
      zonas: { izq: ["chats", "fantasma"], der: ["chats", "contexto"], abajo: [] },
      tam: { izq: 50, der: 900, abajo: 90 },
      partes: { chats: 200, contexto: Number.NaN, cupo: 100 },
      plegados: ["cupo", "cupo", "nada"],
      cerrados: { chats: "abajo", cupo: "arriba" },
    });
    // Guardado de antes de «Misión»: toma el lugar de «Contexto», y «Cupo» y «Tablero» quedan cerrados.
    assert.deepEqual(res.zonas, { izq: ["chats"], der: ["mision"], abajo: [] });
    assert.deepEqual(res.cerrados, { contexto: "der", cupo: "der", tablero: "der" });
    assert.deepEqual(res.tam, { izq: 240, der: 520, abajo: 160 });
    assert.deepEqual(res.partes, { chats: 200 });
    assert.deepEqual(res.plegados, ["cupo", "tablero"]);
  });
});

describe("destino: los cinco lugares", () => {
  const ventana = { left: 0, top: 0, right: 1200, bottom: 800 };

  test("sobre zona izquierda y derecha con paneles (mitad superior e inferior)", () => {
    const geo = congelarProfundo<GeoDestino>({
      ventana,
      zonas: {
        izq: { left: 0, top: 0, right: 320, bottom: 800 },
        der: { left: 800, top: 0, right: 1200, bottom: 800 },
        abajo: null,
      },
      paneles: {
        izq: [{ left: 0, top: 0, right: 320, bottom: 800 }],
        der: [
          { left: 800, top: 0, right: 1200, bottom: 396 },
          { left: 800, top: 404, right: 1200, bottom: 800 },
        ],
        abajo: [],
      },
    });

    assert.deepEqual(destino(geo, 160, 200), { zona: "izq", indice: 0 });
    assert.deepEqual(destino(geo, 160, 600), { zona: "izq", indice: 1 });

    assert.deepEqual(destino(geo, 1000, 100), { zona: "der", indice: 0 });
    assert.deepEqual(destino(geo, 1000, 300), { zona: "der", indice: 1 });
    assert.deepEqual(destino(geo, 1000, 500), { zona: "der", indice: 1 });
    assert.deepEqual(destino(geo, 1000, 700), { zona: "der", indice: 2 });
  });

  test("sobre zona abajo con paneles (mitad izquierda y derecha)", () => {
    const geo = congelarProfundo<GeoDestino>({
      ventana,
      zonas: {
        izq: null,
        der: null,
        abajo: { left: 0, top: 500, right: 1200, bottom: 800 },
      },
      paneles: {
        izq: [],
        der: [],
        abajo: [
          { left: 0, top: 500, right: 596, bottom: 800 },
          { left: 604, top: 500, right: 1200, bottom: 800 },
        ],
      },
    });

    assert.deepEqual(destino(geo, 200, 650), { zona: "abajo", indice: 0 });
    assert.deepEqual(destino(geo, 400, 650), { zona: "abajo", indice: 1 });
    assert.deepEqual(destino(geo, 800, 650), { zona: "abajo", indice: 1 });
    assert.deepEqual(destino(geo, 1000, 650), { zona: "abajo", indice: 2 });
  });

  test("zonas vacías se alcanzan por franja de 96 px pegada al borde y no más allá", () => {
    const geo = congelarProfundo<GeoDestino>({
      ventana,
      zonas: { izq: null, der: null, abajo: null },
      paneles: { izq: [], der: [], abajo: [] },
    });

    assert.deepEqual(destino(geo, 96, 400), { zona: "izq", indice: 0 });
    assert.equal(destino(geo, 97, 400), null);

    assert.deepEqual(destino(geo, 1200 - 96, 400), { zona: "der", indice: 0 });
    assert.equal(destino(geo, 1200 - 97, 400), null);

    assert.deepEqual(destino(geo, 600, 800 - 96), { zona: "abajo", indice: 0 });
    assert.equal(destino(geo, 600, 800 - 97), null);
  });

  test("sobre el centro (el chat) y fuera de la ventana devuelve null", () => {
    const geo = congelarProfundo<GeoDestino>({
      ventana,
      zonas: {
        izq: { left: 0, top: 0, right: 300, bottom: 800 },
        der: { left: 850, top: 0, right: 1200, bottom: 800 },
        abajo: { left: 308, top: 550, right: 842, bottom: 800 },
      },
      paneles: {
        izq: [{ left: 0, top: 0, right: 300, bottom: 800 }],
        der: [{ left: 850, top: 0, right: 1200, bottom: 800 }],
        abajo: [{ left: 308, top: 550, right: 842, bottom: 800 }],
      },
    });

    assert.equal(destino(geo, 550, 300), null);
    assert.equal(destino(geo, -10, 300), null);
    assert.equal(destino(geo, 1250, 300), null);
  });
});

describe("el riel como marco de Chats", () => {
  test("de fábrica Chats ocupa 416 px y es el único panel desplegado a la izquierda", () => {
    const a = congelarProfundo(acopleDeFabrica());
    assert.deepEqual(a.tam, { izq: 416, der: 400, abajo: 340 });
    assert.equal(rielEnmarcaChats(a, PANELES), true);
    assert.equal(rielEnmarcaChats(a, ["mision"]), false);
    assert.equal(rielEnmarcaChats(alternarPlegado(a, "chats"), PANELES), false);
    assert.equal(rielEnmarcaChats(cerrar(a, "chats"), PANELES), false);
    assert.equal(rielEnmarcaChats(mover(a, "chats", "der"), PANELES), false);
    assert.equal(rielEnmarcaChats(mover(a, "chats", "abajo"), PANELES), false);
  });

  test("compartir la izquierda desactiva el marco aunque el otro panel esté plegado", () => {
    const juntos = mover(acopleDeFabrica(), "cupo", "izq");
    assert.equal(rielEnmarcaChats(juntos, PANELES), false);
    assert.equal(rielEnmarcaChats(alternarPlegado(juntos, "cupo"), PANELES), false);
    assert.equal(rielEnmarcaChats(juntos, ["chats", "mision"]), true);
    assert.equal(rielEnmarcaChats(cerrar(juntos, "cupo"), PANELES), true);
  });
});

describe("desdeViejo y CLAVE_ACOPLE", () => {
  test("exporta CLAVE_ACOPLE", () => {
    assert.equal(CLAVE_ACOPLE, "hilos:acople");
  });

  test("conserva ancho acotado y cierra Chats si abierta === false", () => {
    const a1 = desdeViejo({ ancho: 380, abierta: true });
    assert.equal(a1.tam.izq, 380);
    assert.deepEqual(a1.zonas.izq, ["chats"]);

    const a2 = desdeViejo({ ancho: 120, abierta: true });
    assert.equal(a2.tam.izq, 240);

    const a3 = desdeViejo({ ancho: 900 });
    assert.equal(a3.tam.izq, 520);

    const a4 = desdeViejo({ ancho: 350, abierta: false });
    assert.equal(a4.tam.izq, 350);
    assert.deepEqual(a4.zonas.izq, []);
    assert.equal(a4.cerrados.chats, "izq");

    assert.deepEqual(desdeViejo({}), acopleDeFabrica());
  });
});

describe("inmutabilidad y casos límite de funciones puras", () => {
  test("ninguna función muta su entrada congelada con Object.freeze", () => {
    const base = congelarProfundo(acopleClasico());

    const m = mover(base, "cupo", "izq", 0);
    assert.notEqual(m, base);
    assert.deepEqual(base.zonas, { izq: ["chats"], der: ["contexto", "cupo", "tablero"], abajo: [] });

    const c = cerrar(base, "chats");
    assert.notEqual(c, base);
    assert.deepEqual(base.cerrados, { mision: "der" });

    const cCongelado = congelarProfundo(c);
    const ab = abrir(cCongelado, "chats");
    assert.notEqual(ab, cCongelado);
    assert.equal(cCongelado.cerrados.chats, "izq");

    const movCerrado = mover(cCongelado, "chats", "abajo");
    assert.deepEqual(movCerrado.zonas.abajo, ["chats"]);
    assert.equal(movCerrado.cerrados.chats, undefined);

    const pl = alternarPlegado(base, "cupo");
    assert.deepEqual(pl.plegados, ["tablero"]);
    assert.deepEqual(base.plegados, ["cupo", "tablero"]);

    const rd = redimensionar(base, "abajo", 999, 450);
    assert.equal(rd.tam.abajo, 450);
    assert.equal(base.tam.abajo, 340);

    const apilado = congelarProfundo(alternarPlegado(base, "cupo"));
    const rp = repartir(apilado, "der", "contexto", -500, 600);
    assert.equal(rp.partes.contexto, 120);
    assert.equal(rp.partes.cupo, 480);
    assert.deepEqual(apilado.partes, {});
  });

  test("repartir es inerte si algún panel del par está plegado y respeta el mínimo de 120 px", () => {
    const base = congelarProfundo(acopleClasico());
    const inerte = repartir(base, "der", "contexto", 100, 600);
    assert.deepEqual(inerte.partes, {});

    const desplegado = congelarProfundo(alternarPlegado(base, "cupo"));
    const topeMax = repartir(desplegado, "der", "contexto", 1000, 500);
    assert.equal(topeMax.partes.contexto, 380);
    assert.equal(topeMax.partes.cupo, 120);

    const topeMin = repartir(desplegado, "der", "contexto", -1000, 500);
    assert.equal(topeMin.partes.contexto, 120);
    assert.equal(topeMin.partes.cupo, 380);
  });

  test("mover reordena dentro de la misma zona", () => {
    const base = congelarProfundo(acopleClasico());
    const reordenado = mover(base, "cupo", "der", 0);
    assert.deepEqual(reordenado.zonas.der, ["cupo", "contexto", "tablero"]);
    const alFinal = mover(congelarProfundo(reordenado), "cupo", "der", 1);
    assert.deepEqual(alFinal.zonas.der, ["contexto", "cupo", "tablero"]);
  });

  test("redimensionar abajo con límite menor a 160 acota a 160", () => {
    const base = congelarProfundo(acopleClasico());
    assert.equal(redimensionar(base, "abajo", 300, 100).tam.abajo, 160);
  });
});

describe("Misión: el panel de fábrica", () => {
  test("de fábrica está sola a la derecha; los tres de antes se abren desde el menú", () => {
    const f = acopleDeFabrica();
    esAcomodoValido(f);
    assert.deepEqual(f.zonas.der, ["mision"]);
    assert.deepEqual(abrir(f, "contexto").zonas.der, ["mision", "contexto"]);
  });

  test("en un acomodo guardado de antes toma el lugar de Contexto, plegado incluido", () => {
    const a = normalizar({ zonas: { izq: ["chats", "contexto"], der: ["cupo", "tablero"], abajo: [] }, plegados: ["contexto"] });
    esAcomodoValido(a);
    assert.deepEqual(a.zonas, { izq: ["chats", "mision"], der: [], abajo: [] });
    assert.equal(a.cerrados.contexto, "izq");
    assert.deepEqual(a.plegados, ["mision"]);
  });

  test("hereda el tamaño de Contexto: con las otras partes en px no queda aplastada", () => {
    const a = normalizar({ zonas: { izq: ["chats"], der: ["contexto", "cupo", "tablero"], abajo: [] }, partes: { contexto: 420, cupo: 180, tablero: 260 }, plegados: [] });
    esAcomodoValido(a);
    // «Cupo» y «Tablero» salen de su columna y ella se queda con el alto: los pesos viejos no valen.
    assert.deepEqual(a.zonas.der, ["mision"]);
    assert.deepEqual(a.partes, {});
  });

  test("lo que ya había migrado con «Misión» abajo y apretada queda como de fábrica, igual en las dos máquinas", () => {
    const laptop = normalizar({ zonas: { izq: ["chats"], der: ["cupo", "tablero", "mision"], abajo: [] }, partes: { mision: 120 }, plegados: ["mision"], cerrados: { contexto: "der" } });
    const pc = normalizar({ zonas: { izq: ["chats"], der: ["mision", "tablero", "cupo"], abajo: [] }, plegados: [], cerrados: { contexto: "der" } });
    for (const a of [laptop, pc]) {
      esAcomodoValido(a);
      assert.deepEqual(a.zonas, acopleDeFabrica().zonas);
      assert.deepEqual(a.cerrados, acopleDeFabrica().cerrados);
      assert.deepEqual(a.plegados, []);
      assert.deepEqual(a.partes, {});
    }
    // Se abren a mano y quedan: lo que acomode la persona ya no se toca.
    const suyo = normalizar(JSON.parse(JSON.stringify(abrir(abrir(pc, "cupo"), "tablero"))));
    assert.deepEqual(suyo.zonas.der, ["mision", "cupo", "tablero"]);
  });

  test("quien tenía Contexto cerrado sigue sin panel; lo guardado con Misión no se toca", () => {
    const a = normalizar({ zonas: { izq: ["chats"], der: ["cupo", "tablero"], abajo: [] }, cerrados: { contexto: "der" } });
    esAcomodoValido(a);
    assert.equal(a.cerrados.mision, "der");
    const b = abrir(acopleDeFabrica(), "contexto");
    assert.deepEqual(normalizar(JSON.parse(JSON.stringify(b))).zonas, b.zonas);
  });

  test("la tira derecha plegada lleva «Misión» primero, aunque esté cerrada, y del resto sólo lo abierto", () => {
    const vivos = PANELES;
    const sueltos = cerrar(acopleClasico(), "contexto");
    assert.deepEqual(panelesDeTira(sueltos, vivos), ["mision", "cupo", "tablero"], "«Misión» cerrada vuelve a estar a mano");
    assert.deepEqual(panelesDeTira(mover(sueltos, "mision", "der"), vivos), ["mision", "cupo", "tablero"], "abierta al final, se muestra primera");
    assert.deepEqual(panelesDeTira(cerrar(sueltos, "cupo"), vivos), ["mision", "tablero"], "«Cupo» cerrado no está");
    assert.deepEqual(panelesDeTira(mover(sueltos, "mision", "izq"), vivos), ["cupo", "tablero"], "en otra zona no se repite");
    assert.deepEqual(panelesDeTira(cerrar(acopleDeFabrica(), "mision"), vivos), [], "sin nada abierto a la derecha no hay tira");
  });
});
