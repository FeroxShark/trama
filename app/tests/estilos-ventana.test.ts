// Los tres estilos de ventana (src/estilos-ventana.css): dónde se importa la hoja, a quién le aplica y que el texto se lea sobre sus tintes.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const leer = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

type Regla = { camino: string[]; decls: Map<string, string> };
/** Las reglas de una hoja con su cadena de selectores (las anidadas con `&` incluidas). */
function reglas(css: string): Regla[] {
  const salida: Regla[] = [];
  const pila: Regla[] = [];
  let trozo = "";
  let comillas = "";
  let parentesis = 0;
  const declarar = () => {
    const i = trozo.indexOf(":");
    if (i > 0 && pila.length) pila.at(-1)!.decls.set(trozo.slice(0, i).trim(), trozo.slice(i + 1).trim());
    trozo = "";
  };
  for (const c of css) {
    if (comillas) {
      if (c === comillas) comillas = "";
    } else if (c === '"' || c === "'") comillas = c;
    else if (c === "(") parentesis++;
    else if (c === ")") parentesis--;
    else if (c === "{") {
      const r = { camino: [...(pila.at(-1)?.camino ?? []), trozo.trim().replace(/\s+/g, " ")], decls: new Map<string, string>() };
      salida.push(r);
      pila.push(r);
      trozo = "";
      continue;
    } else if (c === "}") {
      declarar();
      pila.pop();
      continue;
    } else if (c === ";" && !parentesis) {
      declarar();
      continue;
    }
    trozo += c;
  }
  return salida;
}

const ESTILOS = ["vidrio", "ventana", "islas"] as const;
const HOJA = reglas(leer("estilos-ventana.css"));

test("main.tsx importa la hoja antes que la del fondo del celular", () => {
  const main = leer("main.tsx");
  const hoja = main.indexOf('import "./estilos-ventana.css";');
  const celu = main.indexOf('import "./fondo-celular.css";');
  assert.ok(hoja >= 0, "falta el import de estilos-ventana.css");
  assert.ok(celu > hoja, "estilos-ventana.css va antes de fondo-celular.css");
});

test("cada regla es de escritorio (más de 35rem) y no aplica con un fondo elegido", () => {
  assert.ok(HOJA.length > 30, `el lector encontró sólo ${HOJA.length} reglas`);
  for (const { camino } of HOJA) {
    const media = /^@media \(min-width: ([\d.]+)rem\)$/.exec(camino[0]!);
    assert.ok(media && Number(media[1]) > 35, `fuera del @media de escritorio: ${camino.join(" > ")}`);
    if (camino.length === 1) continue;
    assert.match(camino[1]!, /^:root.*\[data-estilo=.*:not\(\[data-fondo\]\)$/, `sin data-estilo o sin excluir data-fondo: ${camino.join(" > ")}`);
  }
});

test("existen los tres estilos", () => {
  for (const e of ESTILOS) {
    assert.ok(HOJA.some((r) => r.camino.length === 2 && r.camino[1]!.includes(`[data-estilo="${e}"]`)), `falta ${e}`);
  }
});

test("la pieza de abajo del chat no queda opaca en ningún estilo", () => {
  const marco = HOJA.find((r) => r.camino.at(-1) === "& .hilo .compo:has(> .techo, > .band-marco)::before");
  assert.equal(marco?.decls.get("background"), "var(--estilo-bloque)");
  for (const e of ESTILOS) {
    assert.ok(HOJA.some((r) => r.camino.length === 2 && r.camino[1]!.includes(`[data-estilo="${e}"]`) && r.decls.has("--estilo-bloque")), `${e} sin --estilo-bloque`);
  }
});

/* ---------- Contraste, con cuentas ---------- */

type Color = [number, number, number, number];
type Vars = Map<string, string>;

/** Parte por las comas de primer nivel. */
function partes(s: string): string[] {
  const salida = [""];
  let p = 0;
  for (const c of s) {
    if (c === "(") p++;
    if (c === ")") p--;
    if (c === "," && !p) salida.push("");
    else salida[salida.length - 1] += c;
  }
  return salida.map((x) => x.trim());
}

/** El color que da un valor CSS: hex, transparent, var() o color-mix en srgb (con alfa premultiplicado, como el navegador). */
function color(valor: string, vars: Vars): Color {
  if (valor === "transparent") return [0, 0, 0, 0];
  const hex = /^#([0-9a-f]{6})$/i.exec(valor);
  if (hex) return [...[0, 2, 4].map((i) => parseInt(hex[1]!.slice(i, i + 2), 16)), 1] as Color;
  const ref = /^var\((--[\w-]+)\)$/.exec(valor);
  if (ref) {
    const v = vars.get(ref[1]!);
    assert.ok(v, `falta ${ref[1]}`);
    return color(v, vars);
  }
  assert.match(valor, /^color-mix\(in srgb, .*\)$/, `valor sin leer: ${valor}`);
  const [, a, b] = partes(valor.slice(10, -1));
  const lado = (s: string) => {
    const m = /^(.*?)\s+([\d.]+)%$/.exec(s);
    return { c: color(m ? m[1]! : s, vars), p: m ? Number(m[2]) / 100 : null };
  };
  const x = lado(a!);
  const y = lado(b!);
  const p = x.p ?? (y.p === null ? 0.5 : 1 - y.p);
  const q = y.p ?? 1 - p;
  const alfa = x.c[3] * p + y.c[3] * q;
  const canal = (i: number) => (alfa ? (x.c[i]! * x.c[3] * p + y.c[i]! * y.c[3] * q) / alfa : 0);
  return [canal(0), canal(1), canal(2), alfa];
}

const sobre = (arriba: Color, abajo: Color): Color => [0, 1, 2].map((i) => arriba[i]! * arriba[3] + abajo[i]! * (1 - arriba[3])).concat(1) as Color;
const luz = (c: Color) => {
  const [r, g, b] = [c[0], c[1], c[2]].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contraste = (a: Color, b: Color) => (Math.max(luz(a), luz(b)) + 0.05) / (Math.min(luz(a), luz(b)) + 0.05);

/** Las variables que la hoja deja en `<html>` para un estilo, un tema y con o sin ventana translúcida (sin el acrílico de Windows). */
function deLaHoja(estilo: string, claro: boolean, vidrio: boolean): Vars {
  const sirve = HOJA.filter(({ camino }) => {
    const [, raiz, ...hijos] = camino;
    if (!raiz?.includes(`[data-estilo="${estilo}"]`) || hijos.length > 1) return false;
    const h = hijos[0];
    if (h === undefined) return true;
    if (!/^&[[:]/.test(h) || h.includes("acrilico")) return false;
    return (vidrio || !h.includes('[data-vidrio="si"]')) && (claro || !h.includes('[data-tema="claro"]'));
  });
  // Gana el selector más específico (`:is()` pesa lo que su argumento más pesado) y, a igualdad, el de más abajo.
  const peso = (r: Regla) => {
    const selector = r.camino.slice(1).join("").replace(/:is\(([^()]*)\)/g, (_, args: string) => partes(args).sort((a, b) => b.split("[").length - a.split("[").length)[0]!);
    return selector.split("[").length;
  };
  return new Map(sirve.sort((a, b) => peso(a) - peso(b)).flatMap((r) => [...r.decls]));
}

const TEMAS = [...leer("temas-colores.css").matchAll(/\[data-tema="(\w+)"\]\s*\{([^}]*)\}/g)].map(([, id, cuerpo]) => ({
  id: id!,
  claro: /color-scheme:\s*light/.test(cuerpo!),
  vars: new Map([...cuerpo!.matchAll(/(--(?:texto|vidrio|fondo|negro|acento)):\s*(#[0-9a-f]{6})\s*;/gi)].map((m) => [m[1]!, m[2]!])),
}));

test("texto normal y apagado llegan a 4,5 sobre los tintes, con blanco, negro o gris medio detrás", () => {
  assert.ok(TEMAS.some((t) => t.claro) && TEMAS.some((t) => !t.claro), "hacen falta temas claros y oscuros");
  const ATRAS: [string, Color][] = [
    ["blanco", [255, 255, 255, 1]],
    ["negro", [0, 0, 0, 1]],
    ["gris", [128, 128, 128, 1]],
  ];
  const fallas = new Map<string, number>();
  for (const tema of TEMAS) {
    for (const estilo of ESTILOS) {
      for (const vidrio of [true, false]) {
        const vars: Vars = new Map([["--negro", "#08080a"], ...tema.vars, ...deLaHoja(estilo, tema.claro, vidrio)]);
        const c = (v: string) => color(v.startsWith("--") ? `var(${v})` : v, vars);
        if (!vidrio) for (const v of ["--tinte-panel-centro", "--tinte-panel"]) if (!vars.has(v)) vars.set(v, "var(--vidrio)");
        const brillo = vidrio ? ["--estilo-velo-brillo"] : []; // lo más fuerte del velo de arriba
        // Cada superficie con texto: las capas, de abajo para arriba.
        const superficies: Record<string, string[]> = {
          costado: ["--tinte-panel", ...brillo],
          "costado, fila con velo": ["--tinte-panel", "--estilo-velo"],
          ...(estilo === "vidrio" ? { "costado, chat elegido": ["--tinte-panel", ...brillo, "--estilo-elegida"] } : {}),
          chat: ["--tinte-panel-centro"],
          "botón de la cabecera": ["--tinte-panel-centro", "--estilo-velo-suave"],
          "mensaje propio": ["--tinte-panel-centro", "--mensaje-propio"],
          "lo que corre": ["--tinte-panel-centro", "--estilo-bloque"],
          "lo que corre, botón": ["--tinte-panel-centro", "--estilo-bloque", "--estilo-velo"],
          caja: ["--tinte-panel-centro", "--estilo-caja"],
          "caja con lo que corre": ["--tinte-panel-centro", "--estilo-bloque", "--estilo-caja"],
        };
        for (const [donde, capas] of Object.entries(superficies)) {
          for (const [atras, detras] of ATRAS) {
            const fondo = capas.reduce((abajo, capa) => sobre(c(capa), abajo), detras);
            for (const [que, texto] of [["normal", "--texto"], ["apagado", "--estilo-tx2"]] as const) {
              const n = contraste(sobre(c(texto), fondo), fondo);
              const clave = `${estilo}${vidrio ? "" : " sólido"} · ${tema.claro ? "claro" : "oscuro"} · ${donde} · ${que} · ${atras}`;
              if (n < 4.5) fallas.set(clave, Math.min(n, fallas.get(clave) ?? 99));
            }
          }
        }
      }
    }
  }
  const lista = [...fallas].map(([k, n]) => `${k}: ${n.toFixed(2)}`);
  assert.ok(!lista.length, `por debajo de 4,5:\n${lista.join("\n")}`);
});

test("el elegidor de modelos no usa la clase de los mensajes: sus reglas quedan cargadas y pisaban las del chat", () => {
  assert.doesNotMatch(leer("paneles/orq/equipo.css"), /\.(?:el|yo|pregunta|sis)(?![\w-])/);
});
