// Lo que corre en el navegador cuando trama se abre por red (electron/remoto.ts) y no adentro de
// Electron: arma el mismo `window.hilos` del preload, pero con `fetch` (los pedidos) y Server-Sent
// Events (lo que avisa el main) en vez de IPC. No repite la lista de canales: ejecuta el preload
// de verdad con un `electron` de mentira, así lo que se agregue al preload ya anda por red.
// OJO: `cliente` viaja como texto (`cliente.toString()`): no puede usar nada de afuera de su
// cuerpo (ni imports ni constantes del módulo).

export type ConfigCliente = {
  /** La query que el main le pasa a la ventana (modo, idioma, letra…): el frontend la lee al cargar. */
  query: string;
  /** Lo que abre "ver cambios" del aviso de Claude Code: acá se abre en este navegador, no en la PC. */
  changelog: string;
  /** Cada cuántos ms late el servidor: sin latidos (2,5 veces esto), la conexión se da por caída y se reintenta. */
  latido: number;
};

type Oyente = (e: unknown, dato: unknown) => void;

export function cliente(cfg: ConfigCliente, preload: (require: (m: string) => unknown, exports: object) => void): void {
  const g = globalThis as any;
  if (g.hilos) return;
  g.history.replaceState(null, "", `${g.location.pathname}?${cfg.query}`);

  const azar = (n: number): string => Array.from(g.crypto.getRandomValues(new Uint8Array(n)), (b: number) => b.toString(16).padStart(2, "0")).join("");
  // Por http pelado (sin `tailscale serve`) no es contexto seguro y esto no existe.
  if (!g.crypto.randomUUID) {
    g.crypto.randomUUID = () => {
      const h = azar(16);
      return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
    };
  }

  const id = azar(12);
  const oyentes = new Map<string, Set<Oyente>>();
  let es: { close(): void; readyState: number } | null = null;
  let ultimo = "";
  let guardia = 0;

  // La conexión con la PC: si se cae (trama se relanzó, la PC se reinició, el celular cambió de red)
  // se reintenta sola, sin recargar la página, y la vista lo dice (canal `remoto:conexion`, que no
  // viene del servidor: lo arma este puente; `true` = conectado).
  let caida = false;
  let fallos = 0;
  const avisar = (c: boolean) => {
    if (c === caida) return;
    caida = c;
    oyentes.get("remoto:conexion")?.forEach((f) => f(null, !c));
  };
  const vigilar = (ms: number, callada = false) => {
    g.clearTimeout(guardia);
    guardia = g.setTimeout(() => perdida(!callada), ms);
  };
  // Un corte suelto se reintenta enseguida y sin decir nada; si sigue, se avisa y se insiste cada vez
  // más espaciado (hasta 5 s). El silencio (ni latidos ni respuesta) se avisa de una.
  function perdida(silencio: boolean) {
    es?.close();
    es = null;
    fallos++;
    if (silencio || fallos > 1) avisar(true);
    g.clearTimeout(guardia);
    guardia = g.setTimeout(() => conectar(), fallos === 1 ? 300 : Math.min(fallos - 1, 5) * 1000);
  }
  function conectar(tope = 8000) {
    es?.close();
    const s = new g.EventSource(`eventos?c=${id}${ultimo ? `&desde=${ultimo}` : ""}`);
    es = s;
    // Hasta el `hola` se espera poco: un intento colgado (sin red) no se queda ahí.
    vigilar(Math.min(tope, cfg.latido * 2.5), tope < 8000);
    const visto = (ev: { lastEventId?: string }) => {
      if (ev.lastEventId) ultimo = ev.lastEventId;
      vigilar(cfg.latido * 2.5);
    };
    s.addEventListener("hola", (ev: { lastEventId?: string }) => {
      visto(ev);
      fallos = 0;
      avisar(false);
    });
    s.addEventListener("latido", visto);
    // Un 502 (trama no está: lo contesta `tailscale serve`) cierra el EventSource para siempre, y un
    // error de red lo deja reintentando a su ritmo: en los dos casos se lo cierra y se reintenta acá.
    s.onerror = () => {
      if (es === s) perdida(false);
    };
    // Se perdió algo que ya no se puede reponer (o trama se reinició): se empieza de nuevo.
    s.addEventListener("resinc", () => g.location.reload());
    s.onmessage = (ev: { data: string; lastEventId?: string }) => {
      visto(ev);
      let m: { c: string; d: unknown };
      try {
        m = JSON.parse(ev.data);
      } catch {
        return;
      }
      oyentes.get(m.c)?.forEach((f) => f(null, m.d));
    };
  }
  conectar();
  // Al volver a la pestaña (el celular la durmió) no se espera al próximo latido. La conexión pudo morir sin que nadie avise
  // (`readyState` sigue en 1), así que se cambia por una nueva que sigue desde lo último visto: si la de antes estaba sana no se
  // pierde ni se repite nada, y no se avisa nada salvo que la nueva tampoco conteste.
  g.document.addEventListener("visibilitychange", () => {
    if (g.document.visibilityState === "visible") conectar(3000);
  });
  // Un pedido que no llegó a trama: los avisos tampoco están llegando, aunque todavía no se note.
  const sospechar = () => {
    if (es && !caida && !fallos) perdida(false);
  };

  const b64 = (u: Uint8Array) => {
    let s = "";
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000) as unknown as number[]);
    return g.btoa(s);
  };
  // Los bytes de un adjunto no entran en JSON: van en base64 y el servidor los vuelve a armar.
  const binarios = (_k: string, v: unknown) =>
    v instanceof Uint8Array ? { $bin: b64(v) } : v instanceof ArrayBuffer ? { $bin: b64(new Uint8Array(v)) } : v;

  // Lo que se puede pedir dos veces: sólo lecturas, nombradas una por una. Uno que escribe no va nunca acá: el pedido que se cortó pudo haber llegado.
  const RELEER = new Set([
    "ajustes:leer",
    "compactando:leer",
    "contexto:desglose",
    "contexto:subagentes",
    "hilos:leer",
    "imagen:leer",
    "leidos:leer",
    "lider:colas",
    "lider:conversacion",
    "lider:marcas",
    "lider:pendientes",
    "lider:foto",
    "modelos:config",
    "modelos:leer",
    "nombres:leer",
    "orquestacion:estado",
    "pa:hilo",
    "pendientes:leer",
    "preferencias:leer",
    "programados:leer",
    "proyectos:lista",
    "salud:eventos",
    "sesion:leer",
    "statusline:leer",
    "subagentes:leer",
    "tablero:esperan",
    "tablero:leer",
  ]);
  const RELEER_MS = 300;

  // Lo que avisa la carcasa de Windows (espera:abrir) no viene del SSE: se suscribe a su preload, y el off lo suelta.
  const porCarcasa = new Map<Oyente, () => void>();
  // Subir un archivo va con `XMLHttpRequest`, que dice cuánto va (`fetch` no): se corta por quedarse quieto, nunca por tardar.
  const SIN_AVANCE_MS = 60_000;
  /** Ya subido entero, la PC lo guarda (o lo pasa a otra máquina) sin decir nada: se la espera más. */
  const RESPUESTA_MS = 180_000;
  const subir = (body: string) =>
    new Promise<{ r: { status: number }; j: any }>((ok, mal) => {
      const x = new g.XMLHttpRequest();
      let reloj = 0;
      let quieto = false;
      const esperar = (ms: number) => {
        g.clearTimeout(reloj);
        reloj = g.setTimeout(() => {
          quieto = true;
          x.abort();
        }, ms);
      };
      const fin = (f: () => void) => () => {
        g.clearTimeout(reloj);
        f();
      };
      x.open("POST", "rpc");
      x.setRequestHeader("content-type", "application/json");
      x.setRequestHeader("x-trama-cliente", id);
      x.upload.onprogress = x.onprogress = () => esperar(SIN_AVANCE_MS);
      x.upload.onload = () => esperar(RESPUESTA_MS);
      x.onload = fin(() => {
        let j: unknown = null;
        try {
          j = JSON.parse(x.responseText);
        } catch {}
        ok({ r: { status: x.status }, j });
      });
      x.onerror = fin(() => mal(new TypeError("Failed to fetch")));
      x.onabort = fin(() => mal(new Error(quieto ? "subida-sin-avance" : "Failed to fetch")));
      esperar(SIN_AVANCE_MS);
      x.send(body);
    });

  const ipcRenderer = {
    async invoke(canal: string, ...args: unknown[]): Promise<unknown> {
      // La carcasa de Windows (windows/src/preload.js) atiende lo de la pantalla de la PC: el motor lo rechaza por red.
      if (g.carcasa?.ventana?.canales?.includes(canal)) return g.carcasa.ventana.llamar(canal, ...args);
      // Lo que es de la ventana de la PC no se pide: salir de trama, el bench y abrir el navegador de allá.
      if (canal === "app:salir") return 0;
      if (canal === "bench:modo") return false;
      if (canal.startsWith("bench:")) return null;
      if (canal === "claude:changelog") return void g.open(cfg.changelog, "_blank", "noopener");
      // Las notas de Trama: en el navegador se abren acá (la URL, sólo de github.com: igual que notasDeGithub en enlace.ts, que acá no se puede importar).
      if (canal === "trama:notas") return void (typeof args[0] === "string" && args[0].startsWith("https://github.com/") && g.open(args[0], "_blank", "noopener"));
      // No se espera a estar oyendo: lo que cambie desde el primer pedido lo trae el flujo al conectarse (remoto.ts, `desde`).
      const body = JSON.stringify({ canal, args }, binarios);
      const pedir = async () => {
        if (canal === "lider:archivo" && g.XMLHttpRequest) return subir(body);
        const r = await g.fetch("rpc", { method: "POST", headers: { "content-type": "application/json", "x-trama-cliente": id }, body });
        return { r, j: await r.json().catch(() => null) };
      };
      // Un corte suelto (sin red, o el 502 del proxy): `null` si hay que pedirlo otra vez.
      const cortado = (x: { r: { status: number }; j: unknown }) => !x.j && x.r.status >= 502 && x.r.status <= 504;
      let x = RELEER.has(canal) ? await pedir().then((y) => (cortado(y) ? null : y), () => null) : undefined;
      if (x === null) await new Promise((ok) => g.setTimeout(ok, RELEER_MS));
      x ??= await pedir().catch((e: unknown) => {
        sospechar();
        throw e;
      });
      const { r, j } = x;
      if (cortado(x)) sospechar();
      if (!j) throw new Error(`HTTP ${r.status}`);
      if (!j.ok) throw new Error(String(j.error));
      return j.valor;
    },
    on(canal: string, f: Oyente) {
      if (g.carcasa?.ventana?.avisa?.includes(canal)) return void porCarcasa.set(f, g.carcasa.ventana.alRecibir(canal, (d: unknown) => f(null, d)));
      let s = oyentes.get(canal);
      if (!s) oyentes.set(canal, (s = new Set()));
      s.add(f);
      // El que llega tarde (la vista monta después) se entera de que ya estaba caída.
      if (canal === "remoto:conexion" && caida) f(null, false);
    },
    off(canal: string, f: Oyente) {
      const quitar = porCarcasa.get(f);
      if (quitar) return void (quitar(), porCarcasa.delete(f));
      oyentes.get(canal)?.delete(f);
    },
    // De los avisos de la ventana sólo importa «la página dibujó», y sólo dentro de la carcasa de Windows (Actualizar seguro).
    send(canal: string) {
      if (canal === "pagina:dibujada") g.carcasa?.paginaDibujada?.();
    },
  };
  const contextBridge = { exposeInMainWorld: (clave: string, api: unknown) => void (g[clave] = api) };
  preload(() => ({ contextBridge, ipcRenderer }), {});
}
