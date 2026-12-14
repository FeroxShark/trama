// Tests de los ayudantes puros de Acople (src/barra/acople-logica.ts) y sus textos i18n.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { cambiarIdioma, t } from "../src/i18n/index.ts";
import {
  CLAVE_ACOPLE,
  PANELES,
  acopleClasico,
  acopleDeFabrica,
  alternarPlegado,
  barraInsercion,
  cajasSoltar,
  cerrar,
  divisorPanelInerte,
  leerAcople,
  mover,
  panelesEnZona,
  redimensionar,
  renglonesMenuPanel,
  renglonesMenuPaneles,
  repartir,
  restablecerPartes,
  restablecerZona,
  rielEnmarcaChats,
  ANCHO_CENTRO_MIN,
  ANCHO_DIVISOR,
  ANCHO_MIN,
  ANCHO_TIRA,
  disposicionAcople,
  disposicionConRiel,
  ANCHO_RIEL,
  disposicionCostados,
  zonaTodoPlegado,
  type Acople,
  type GeoDestino,
  type Rect,
} from "../src/barra/acople-logica.ts";

describe("renglonesMenuPanel y renglonesMenuPaneles", () => {
  test("renglonesMenuPanel deshabilita sólo la zona donde está el panel", () => {
    const base = acopleClasico();
    assert.deepEqual(renglonesMenuPanel(base, "chats"), [
      { zona: "izq", deshabilitada: true },
      { zona: "der", deshabilitada: false },
      { zona: "abajo", deshabilitada: false },
    ]);
    assert.deepEqual(renglonesMenuPanel(base, "contexto"), [
      { zona: "izq", deshabilitada: false },
      { zona: "der", deshabilitada: true },
      { zona: "abajo", deshabilitada: false },
    ]);

    const movido = mover(base, "cupo", "abajo");
    assert.deepEqual(renglonesMenuPanel(movido, "cupo"), [
      { zona: "izq", deshabilitada: false },
      { zona: "der", deshabilitada: false },
      { zona: "abajo", deshabilitada: true },
    ]);
  });

  test("renglonesMenuPanel habilita las tres zonas si el panel está cerrado", () => {
    const cerrado = cerrar(acopleClasico(), "chats");
    assert.deepEqual(renglonesMenuPanel(cerrado, "chats"), [
      { zona: "izq", deshabilitada: false },
      { zona: "der", deshabilitada: false },
      { zona: "abajo", deshabilitada: false },
    ]);
  });

  test("renglonesMenuPaneles respeta vivos, deduplica y marca abierto y zona", () => {
    let a = acopleClasico();
    a = cerrar(a, "contexto");
    a = mover(a, "cupo", "abajo");
    assert.deepEqual(renglonesMenuPaneles(a, ["chats", "contexto", "chats"]), [
      { panel: "chats", abierto: true, zona: "izq" },
      { panel: "contexto", abierto: false, zona: null },
    ]);
    assert.deepEqual(renglonesMenuPaneles(a, ["cupo"]), [
      { panel: "cupo", abierto: true, zona: "abajo" },
    ]);
  });
});

describe("visibilidad y estado de plegado por zona", () => {
  test("panelesEnZona filtra por vivos conservando el orden", () => {
    const a = mover(acopleClasico(), "chats", "der", 0);
    assert.deepEqual(panelesEnZona(a, "der", ["chats", "cupo"]), ["chats", "cupo"]);
    assert.deepEqual(panelesEnZona(a, "izq", ["chats", "cupo"]), []);
  });

  test("zonaTodoPlegado considera sólo paneles en vivos", () => {
    const base = acopleClasico();
    assert.equal(zonaTodoPlegado(base, "der", ["chats", "contexto", "cupo"]), false);
    assert.equal(zonaTodoPlegado(base, "der", ["chats", "cupo"]), true);
    assert.equal(zonaTodoPlegado(base, "abajo", ["chats", "contexto", "cupo"]), false);

    const abajoPlegado = mover(base, "cupo", "abajo");
    assert.equal(zonaTodoPlegado(abajoPlegado, "abajo", ["chats", "contexto", "cupo"]), true);
    const abajoAbierto = alternarPlegado(abajoPlegado, "cupo");
    assert.equal(zonaTodoPlegado(abajoAbierto, "abajo", ["chats", "contexto", "cupo"]), false);
  });

  test("divisorPanelInerte queda inerte si cualquiera de los dos está plegado", () => {
    const base = acopleClasico();
    assert.equal(divisorPanelInerte(base, "contexto", "cupo"), true);
    const desplegado = alternarPlegado(base, "cupo");
    assert.equal(divisorPanelInerte(desplegado, "contexto", "cupo"), false);
  });
});

describe("restablecerZona y restablecerPartes", () => {
  test("restablecerZona vuelve una sola zona al tamaño de fábrica sin mutar", () => {
    let a = redimensionar(acopleClasico(), "izq", 480);
    a = redimensionar(a, "der", 260);
    a = redimensionar(a, "abajo", 420);

    const rIzq = restablecerZona(a, "izq");
    assert.equal(rIzq.tam.izq, 416);
    assert.equal(rIzq.tam.der, 260);
    assert.equal(rIzq.tam.abajo, 420);
    assert.equal(a.tam.izq, 480);

    assert.equal(restablecerZona(a, "der").tam.der, 400);
    assert.equal(restablecerZona(a, "abajo").tam.abajo, 340);
  });

  test("restablecerPartes limpia sólo las proporciones de la zona pedida", () => {
    let a = alternarPlegado(acopleClasico(), "cupo");
    a = repartir(a, "der", "contexto", 80, 600);
    assert.ok(a.partes.contexto !== undefined && a.partes.cupo !== undefined);

    const limpio = restablecerPartes(a, "der");
    assert.equal(limpio.partes.contexto, undefined);
    assert.equal(limpio.partes.cupo, undefined);
    assert.ok(a.partes.contexto !== undefined);
  });
});

describe("leerAcople", () => {
  test("al migrar un acomodo anterior a Misión conserva hasta el antiguo ancho de fábrica", () => {
    const zonas = { izq: ["chats"], der: ["contexto", "cupo"], abajo: [] };
    for (const izq of [320, 378, undefined]) {
      const viejo = JSON.stringify({ zonas, tam: { izq, der: 360 } });
      const a = leerAcople((clave) => (clave === CLAVE_ACOPLE ? viejo : null));
      assert.deepEqual(a.zonas.der, ["mision"]);
      assert.equal(a.tam.izq, izq ?? 416);
      assert.equal(restablecerZona(a, "izq").tam.izq, 416);
    }
  });

  test("lee y normaliza CLAVE_ACOPLE cuando existe", () => {
    const guardado = mover(acopleClasico(), "chats", "abajo");
    const mapa = new Map<string, string>([
      [CLAVE_ACOPLE, JSON.stringify(guardado)],
      ["hilos:barra:ancho", "450"],
      ["hilos:barra:abierta", "0"],
    ]);
    const leido = leerAcople((k) => mapa.get(k) ?? null);
    assert.deepEqual(leido.zonas, guardado.zonas);
  });

  test("vuelve al acomodo de fábrica si CLAVE_ACOPLE tiene JSON roto", () => {
    const mapa = new Map<string, string>([[CLAVE_ACOPLE, "{roto"]]);
    assert.deepEqual(leerAcople((k) => mapa.get(k) ?? null), acopleDeFabrica());
  });

  test("migra desde hilos:barra:ancho y hilos:barra:abierta si falta CLAVE_ACOPLE", () => {
    const mapa = new Map<string, string>([
      ["hilos:barra:ancho", "390"],
      ["hilos:barra:abierta", "0"],
    ]);
    const migrado = leerAcople((k) => mapa.get(k) ?? null);
    assert.equal(migrado.tam.izq, 390);
    assert.deepEqual(migrado.zonas.izq, []);
    assert.equal(migrado.cerrados.chats, "izq");

    const vacio = leerAcople(() => null);
    assert.deepEqual(vacio, acopleDeFabrica());
  });
});

describe("cajasSoltar y barraInsercion", () => {
  const ventana: Rect = { left: 100, top: 50, right: 1300, bottom: 850 };

  test("cajasSoltar usa zonas ocupadas y franja de 96 px para las vacías", () => {
    const geo: GeoDestino = {
      ventana,
      zonas: {
        izq: { left: 100, top: 50, right: 420, bottom: 850 },
        der: null,
        abajo: null,
      },
      paneles: { izq: [], der: [], abajo: [] },
    };
    const cajas = cajasSoltar(geo);
    assert.deepEqual(cajas.izq, { left: 0, top: 0, width: 320, height: 800 });
    assert.deepEqual(cajas.der, { left: 1200 - 96, top: 0, width: 96, height: 800 });
    assert.deepEqual(cajas.abajo, { left: 320, top: 800 - 96, width: 1200 - 320, height: 96 });
  });

  test("barraInsercion dibuja barra horizontal en der y vertical en abajo", () => {
    const geo: GeoDestino = {
      ventana,
      zonas: {
        izq: null,
        der: { left: 900, top: 50, right: 1300, bottom: 850 },
        abajo: { left: 100, top: 600, right: 900, bottom: 850 },
      },
      paneles: {
        izq: [],
        der: [
          { left: 900, top: 50, right: 1300, bottom: 440 },
          { left: 900, top: 448, right: 1300, bottom: 850 },
        ],
        abajo: [{ left: 100, top: 600, right: 500, bottom: 850 }],
      },
    };

    assert.equal(barraInsercion(geo, { zona: "izq", indice: 0 }), null);
    assert.deepEqual(barraInsercion(geo, { zona: "der", indice: 0 }), {
      left: 800,
      top: -5,
      width: 400,
      height: 3,
    });
    assert.deepEqual(barraInsercion(geo, { zona: "der", indice: 2 }), {
      left: 800,
      top: 802,
      width: 400,
      height: 3,
    });
    assert.deepEqual(barraInsercion(geo, { zona: "abajo", indice: 1 }), {
      left: 402,
      top: 550,
      width: 3,
      height: 250,
    });
  });
});

describe("textos i18n de acople", () => {
  test("resuelve rótulos de menú y soltar en es y en", () => {
    cambiarIdioma("es");
    assert.equal(t("acople.moverIzq"), "Mover a la izquierda");
    assert.equal(t("acople.yaEstaAca"), "ya está acá");
    assert.equal(t("acople.soltarAbajo"), "Soltar abajo");
    cambiarIdioma("en");
    assert.equal(t("acople.moverIzq"), "Move to the left");
    assert.equal(t("acople.yaEstaAca"), "already here");
    assert.equal(t("acople.soltarAbajo"), "Drop at the bottom");
    cambiarIdioma("es");
  });
});

describe("disposición con el riel incluido en la medida", () => {
  const riel = 64;
  const centroYDivisores = ANCHO_CENTRO_MIN + 2 * ANCHO_DIVISOR;

  test("entran la columna única, los dos divisores, 26rem de centro y la derecha", () => {
    const a = acopleDeFabrica();
    assert.equal(ANCHO_CENTRO_MIN, 26 * 16);
    for (const izq of [416, 320]) {
      const conAncho = redimensionar(a, "izq", izq);
      const d = disposicionAcople(conAncho, PANELES, centroYDivisores + izq + 400, riel);
      assert.deepEqual(d.anchos, { izq, der: 400 });
      assert.equal(rielEnmarcaChats(conAncho, PANELES, d), true);
    }
  });

  test("al achicar, sólo la tira o el cajón de la izquierda quitan el marco y al agrandar vuelve", () => {
    const a = acopleDeFabrica();
    const medir = (ancho: number) => disposicionAcople(a, PANELES, ancho, riel);
    const ambas = centroYDivisores + 2 * ANCHO_MIN;
    assert.deepEqual(medir(ambas).anchos, { izq: ANCHO_MIN, der: ANCHO_MIN });
    assert.deepEqual(medir(ambas - 1).forzadas, { izq: false, der: true });
    const conTiraDer = centroYDivisores + ANCHO_MIN + ANCHO_TIRA;
    assert.deepEqual(medir(conTiraDer).anchos, { izq: ANCHO_MIN, der: null });
    assert.equal(rielEnmarcaChats(a, PANELES, medir(conTiraDer)), true);
    const angosta = medir(conTiraDer - 1);
    assert.deepEqual(angosta.forzadas, { izq: true, der: true });
    assert.equal(rielEnmarcaChats(a, PANELES, angosta), false);
    assert.equal(rielEnmarcaChats(a, PANELES, medir(ambas)), true);
    assert.deepEqual(a, acopleDeFabrica());
  });

  test("Chats plegado comparte el ancho del riel con su tira", () => {
    const a = alternarPlegado(acopleDeFabrica(), "chats");
    const justo = centroYDivisores + riel + ANCHO_MIN;
    assert.deepEqual(disposicionAcople(a, PANELES, justo, riel).anchos, { izq: null, der: ANCHO_MIN });
    assert.equal(disposicionAcople(a, PANELES, justo - 1, riel).forzadas.der, true);
  });

  test("con Chats cerrado, movido o acompañado se reserva el riel aparte", () => {
    const a = acopleDeFabrica();
    const sinIzq = ANCHO_CENTRO_MIN + ANCHO_DIVISOR + ANCHO_MIN;
    for (const otro of [cerrar(a, "chats"), mover(a, "chats", "der")]) {
      assert.equal(disposicionAcople(otro, PANELES, sinIzq + riel, riel).anchos.der, ANCHO_MIN);
      assert.equal(disposicionAcople(otro, PANELES, sinIzq + riel - 1, riel).forzadas.der, true);
    }
    const juntos = mover(a, "contexto", "izq");
    const justo = centroYDivisores + 2 * ANCHO_MIN + riel;
    assert.deepEqual(disposicionAcople(juntos, PANELES, justo, riel).anchos, { izq: ANCHO_MIN, der: ANCHO_MIN });
    assert.equal(disposicionAcople(juntos, PANELES, justo - 1, riel).forzadas.der, true);
  });
});

describe("disposición angosta de costados", () => {
  test("mantiene tamaños guardados en pantalla ancha", () => {
    const d = disposicionAcople(acopleClasico(), ["chats", "contexto", "cupo"], 1196);
    assert.deepEqual(d, {
      forzadas: { izq: false, der: false },
      anchos: { izq: 320, der: 400 },
    });
  });

  test("achica costados proporcionalmente antes de forzar tira", () => {
    const d = disposicionCostados(1000, {
      izq: { visible: true, todoPlegado: false, tam: 320 },
      der: { visible: true, todoPlegado: false, tam: 400 },
    });
    assert.deepEqual(d.forzadas, { izq: false, der: false });
    assert.ok((d.anchos.izq ?? 0) >= ANCHO_MIN && (d.anchos.izq ?? 0) < 320);
    assert.ok((d.anchos.der ?? 0) >= ANCHO_MIN && (d.anchos.der ?? 0) < 400);
    assert.ok((d.anchos.izq ?? 0) + (d.anchos.der ?? 0) <= 1000 - ANCHO_CENTRO_MIN - 16);
  });

  test("en ~950 px fuerza primero la derecha a tira y deja izquierda abierta y centro >= 26rem", () => {
    const d = disposicionAcople(acopleClasico(), ["chats", "contexto", "cupo"], 850);
    assert.deepEqual(d, {
      forzadas: { izq: false, der: true },
      anchos: { izq: 320, der: null },
    });
  });

  test("cuando tampoco entra izquierda al mínimo, fuerza ambas zonas a tira", () => {
    const d = disposicionAcople(acopleClasico(), ["chats", "contexto", "cupo"], 650);
    assert.deepEqual(d, {
      forzadas: { izq: true, der: true },
      anchos: { izq: null, der: null },
    });
  });

  test("cuenta una zona ya todo-plegada como tira sin forzar el otro costado", () => {
    const base = acopleClasico();
    const conDerPlegada: Acople = { ...base, plegados: ["contexto", "cupo"] };
    const d = disposicionAcople(conDerPlegada, ["chats", "contexto", "cupo"], 850);
    assert.deepEqual(d, {
      forzadas: { izq: false, der: false },
      anchos: { izq: 320, der: null },
    });
  });

  test("devuelve tamaños base si el ancho no es finito", () => {
    const d = disposicionCostados(Number.NaN, {
      izq: { visible: true, todoPlegado: false, tam: 320 },
      der: { visible: false, todoPlegado: false, tam: 400 },
    });
    assert.deepEqual(d, {
      forzadas: { izq: false, der: false },
      anchos: { izq: 320, der: null },
    });
  });
});

describe("cómo va el riel según la columna", () => {
  const fabrica = acopleDeFabrica();
  const ver = (a: Acople, total: number | null, plegado = false) => disposicionConRiel(a, PANELES, total, ANCHO_RIEL.ancho, plegado);

  test("de fábrica enmarca a Chats y la columna mide 416, también antes de medir", () => {
    assert.equal(ver(fabrica, null).estado, "marco");
    assert.deepEqual(ver(fabrica, 1900).disposicion?.anchos, { izq: 416, der: 400 });
  });

  test("Ctrl+B pliega a monogramas: Chats no ocupa lugar y la derecha conserva su ancho", () => {
    const r = ver(fabrica, 1000, true);
    assert.equal(r.estado, "plegado");
    assert.deepEqual(r.disposicion?.anchos, { izq: null, der: 400 });
  });

  test("con Chats movido, plegado, cerrado o acompañado vuelve el riel clásico, achicado o no", () => {
    for (const a of [mover(fabrica, "chats", "der"), alternarPlegado(fabrica, "chats"), cerrar(fabrica, "chats"), mover(fabrica, "contexto", "izq")]) {
      assert.equal(ver(a, 1900).estado, "clasico");
      assert.equal(ver(a, 1900, true).estado, "clasico");
    }
  });

  test("sin lugar para la columna el riel va aparte y su ancho se descuenta", () => {
    const total = ANCHO_CENTRO_MIN + ANCHO_MIN + ANCHO_DIVISOR - 1;
    const r = ver(fabrica, total);
    assert.equal(r.estado, "clasico");
    assert.equal(r.disposicion?.forzadas.izq, true);
  });
});
