"""Corre DENTRO de la caja de sandbox.sh: arma un home de juguete, abre la Trama real y ejecuta una escena (escena-<pieza>.py).
Las escenas usan: js, P (órdenes de `pantalla`), foto, grabar/marca/cortar, lider, abrir, mandar, escribir, esperar, caja, worker,
TXT (textos en el idioma de la corrida) y anotar (medidas para exportar.py)."""
import json, os, subprocess, sys, time, http.client
H = "/home/dev"; APP = "/opt/trama/app"; IDIOMA = os.environ.get("PORTADA_IDIOMA", "en"); PIEZA = sys.argv[1]
TXT = json.load(open("/opt/portada/textos.json"))[IDIOMA]
PROYECTOS = ("billing-api", "landing-site", "mobile-app")   # inventados
def sh(*a): return subprocess.run(a, check=True, capture_output=True, text=True).stdout
sh("git", "config", "--global", "user.name", "dev"); sh("git", "config", "--global", "user.email", "dev@example.com")
for p in PROYECTOS:
    d = f"{H}/code/{p}"; os.makedirs(f"{d}/src", exist_ok=True)
    open(f"{d}/README.md", "w").write(f"# {p}\n")
    for c in (["init", "-qb", "main"], ["add", "README.md"], ["commit", "-qm", "init"]): sh("git", "-C", d, *c)
for d in (".config/proyectos", ".config/trama", ".claude", ".local/bin", ".local/state/hilos"): os.makedirs(f"{H}/{d}", exist_ok=True)
json.dump({"projects": [{"name": p, "path": f"{H}/code/{p}"} for p in PROYECTOS]}, open(f"{H}/.config/proyectos/registry.json", "w"))
json.dump({"autoCompactWindow": 200000}, open(f"{H}/.claude/settings.json", "w"))
# Con la bienvenida, las novedades y «Qué cambió» ya vistas y las guías apagadas: ningún cartel ajeno encima de lo que se graba.
VERSION = json.load(open(f"{APP}/package.json"))["version"]
json.dump({"version": 1, "bienvenida": True, "effort": {}, "novedades": "99.0.0", "queCambio": "99.0.0", "guias": {"off": True},
           "limpieza": {"auto": False, "dias": 7, "comprimir": False, "contestado": True}}, open(f"{H}/.local/state/hilos/preferencias.json", "w"))
for b in ("claude", "pa"): os.symlink(f"/opt/bin/{b}", f"{H}/.local/bin/{b}")
if PIEZA == "equipo":   # ayudantes de otras empresas: sólo en esta pieza, las demás no cambian
    for b in ("codex", "agy"):
        with open(f"{H}/.local/bin/{b}", "w") as f: f.write(f'#!/bin/sh\nexec node /opt/portada/motores-demo.mjs {b} "$@"\n')
        os.chmod(f"{H}/.local/bin/{b}", 0o755)
    os.environ["PATH"] = f"{H}/.local/bin:" + os.environ["PATH"]

# Cada pieza pide su ventana: tamaño en px y zoom (el ancho CSS es tamaño/zoom). Las fotos de paneles usan los datos de ejemplo.
VENTANA = {"hero": ("1920 1200", 1.25), "recorrido": ("1800 1125", 1.5), "equipo": ("840 1300", 2), "logos": ("840 1300", 2),
           "pregunta": ("840 1300", 2), "ayudante": ("1800 1200", 1.5), "modelos": ("1200 1500", 2.2), "celular": ("824 1784", 2)}
TAM, ESCALA = VENTANA.get(PIEZA, ("1800 1125", 1.5))
env = dict(os.environ, HILOS_PANTALLA="/tmp/pant/demo", TRAMA_PANTALLA_DIR="/tmp/pant", HILOS_FIXTURES="0", HILOS_IDIOMA=IDIOMA,
           HILOS_TAM=TAM, HILOS_ESCALA=str(ESCALA), HILOS_PERFIL=f"{H}/perfil", HILOS_PA="/opt/bin/pa", HILOS_CLAUDE="/opt/bin/claude",
           HILOS_TEMA="oscuro")
if PIEZA == "modelos": env.update(HILOS_FIXTURES="1", HILOS_CAPTURA="ajustes", HILOS_VARIANTE="mdl-comparar-hoja")
os.makedirs("/tmp/pant/demo", exist_ok=True)
log = open(f"/out/electron.log", "w")
PUERTO_CDP = 9333
app = subprocess.Popen([f"{APP}/node_modules/electron/dist/electron", APP, "--no-sandbox", "--disable-gpu", "--ozone-platform=wayland",
                        f"--remote-debugging-port={PUERTO_CDP}"], env=env, stdout=log, stderr=log)
for _ in range(300):
    if os.path.exists("/tmp/pant/demo/sesion.json"): break
    if app.poll() is not None: sys.exit("electron exited %s" % app.returncode)
    time.sleep(0.1)
_ses = json.load(open("/tmp/pant/demo/sesion.json"))
def pedido(orden, cuerpo=None):
    """Pedido directo por HTTP a la ventana de `pantalla` (sin lanzar node en cada uno)."""
    c = http.client.HTTPConnection("127.0.0.1", _ses["puerto"], timeout=30)
    c.request("POST", "/" + orden, json.dumps(cuerpo or {}), {"x-trama-pantalla": _ses["token"], "content-type": "application/json"})
    r = c.getresponse(); d = r.read(); c.close()
    return r.status, d
def js(x):
    st, d = pedido("js", {"codigo": x})
    try: j = json.loads(d)
    except Exception: return d.decode(errors="replace")
    return j.get("valor", j) if isinstance(j, dict) else j
def foto(nombre="foto"):
    st, d = pedido("captura")
    if st != 200: raise SystemExit(f"captura {st}")
    open(f"/out/{nombre}.png", "wb").write(d)

_gr = subprocess.Popen(["node", "/opt/portada/grabadora.mjs", str(PUERTO_CDP)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
def grabadora(o):
    _gr.stdin.write(o + "\n"); _gr.stdin.flush()
    r = _gr.stdout.readline().strip()
    if not r.startswith("ok"): raise SystemExit(f"grabadora {o}: {r}")
    return r
def grabar(): grabadora("ini /out/cuadros")
def marca(n): grabadora("marca " + n)
def cortar(): print(grabadora("fin"))

def texto(): return str(js("document.body.innerText"))
def esperar(que, seg=40):
    """Espera un texto en la página (o una expresión JS con `js:`)."""
    fin = time.time() + seg
    while time.time() < fin:
        if js(que[3:]) is True if que.startswith("js:") else que in texto(): return True
        time.sleep(0.15)
    print(texto()[-1500:])
    raise SystemExit(f"no apareció: {que}")
def clic(selector):
    c = caja(selector)
    if not c: raise SystemExit(f"no está: {selector}")
    pedido("clic", {"x": c[0] + c[2] / 2, "y": c[1] + c[3] / 2})
def clic_texto(t, donde="button"):
    ok = js("(()=>{const e=[...document.querySelectorAll(%s)].find(e=>e.textContent.includes(%s)); if(!e) return false; e.click(); return true})()" % (json.dumps(donde), json.dumps(t)))
    if ok is not True: print("sin botón:", t, ok)
    return ok is True
def caja(selector):
    """El rectángulo del elemento en px de la captura."""
    r = js("(()=>{const e=document.querySelector(%s); if(!e) return null; const r=e.getBoundingClientRect(), z=devicePixelRatio; return [r.left*z, r.top*z, r.width*z, r.height*z]})()" % json.dumps(selector))
    return r if isinstance(r, list) else None
def escribir(s, trozo=2, pausa=0.045, enviar=True):
    js("document.querySelector('textarea').focus()")   # sin ratón: en la pantalla de teléfono el clic de CDP no vuelve
    for i in range(0, len(s), trozo):
        pedido("escribir", {"texto": s[i:i + trozo]}); time.sleep(pausa)
    if enviar:
        time.sleep(0.25); pedido("tecla", {"tecla": "Enter"}); time.sleep(0.2)
        # Con el dedo (teléfono) Enter baja de renglón: se toca el botón de enviar.
        js("(()=>{const t=document.querySelector('textarea'); if(!t || !t.value.trim()) return false; const b=[...document.querySelectorAll('button.prim[data-tip=Enter]')].at(-1); b?.click(); return !!b})()")
def lider(proj, mensaje):
    # El modo de fábrica de Trama: sin la franja de «Preguntar todo · volver a…» arriba de la caja.
    r = js('window.hilos.lider.nuevo(%s)' % json.dumps({"modelo": "sonnet", "effort": "high", "modo": "bypassPermissions", "texto": mensaje, "carpeta": f"{H}/code/{proj}"}))
    return str(r).strip('"')
def worker(proj, tarea, jefe, modelo="sonnet"):
    e = dict(os.environ, PA_JEFE_ID=jefe, PA_JEFE="lead")
    return subprocess.Popen(["pa", proj, "--tipo", "codigo-acotado", "-m", modelo, tarea], env=e, stdout=open(f"/out/pa-{time.time():.3f}.log", "w"), stderr=subprocess.STDOUT)
def abrir(titulo):
    """Abre un chat desde la barra: el renglón más chico que dice (parte de) ese título; el clic sube hasta quien lo escucha."""
    ok = js("(()=>{const q=%s.toLowerCase(); const l=[...document.querySelectorAll('*')].filter(e=>e.getClientRects().length && e.textContent.toLowerCase().includes(q) && e.getBoundingClientRect().left<innerWidth/3 && e.getBoundingClientRect().height<90); if(!l.length) return false; l.at(-1).click(); return true})()" % json.dumps(titulo))
    if ok is not True: raise SystemExit(f"no está en la barra: {titulo}")
def recorte(arriba, abajo, margen=0):
    """El recorte en px: el ancho de `arriba` y desde su borde hasta el de abajo de `abajo` (o hasta donde empieza, si es la caja)."""
    a, b = caja(arriba), caja(abajo)
    if not a or not b: raise SystemExit(f"no está: {arriba} / {abajo}")
    fondo = b[1] + b[3] if arriba == abajo else b[1]
    z = margen * float(js("devicePixelRatio"))
    return [max(0, a[0] - z), max(0, a[1] - z), a[2] + 2 * z, fondo - a[1] + (2 * z if arriba == abajo else z)]
def anotar(**k):
    try: m = json.load(open("/out/medidas.json"))
    except Exception: m = {}
    m.update(k); json.dump(m, open("/out/medidas.json", "w"))

time.sleep(2)
try:
    exec(open(f"/opt/portada/escena-{PIEZA}.py").read())
    anotar(bien=True)
finally:
    try: foto("ultima")
    except BaseException: pass
    try:
        _gr.stdin.write("salir\n"); _gr.stdin.flush()
    except Exception: pass
    try: pedido("cerrar")
    except Exception: pass
    try: app.wait(5)
    except subprocess.TimeoutExpired: app.kill()
