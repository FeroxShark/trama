"""Corre DENTRO de la caja de sandbox.sh: arma un home de juguete, abre la Trama real y ejecuta una escena (escena-<nombre>.py).
Las escenas usan: js(expr), P(*args de pantalla), shot(nombre), leader(proyecto, texto), worker(proyecto, tarea, jefe), click_text(t), typ(texto)."""
import json, os, subprocess, sys, threading, time
H = "/home/dev"; APP = "/opt/trama/app"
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
json.dump({"version": 1, "bienvenida": True, "effort": {}, "novedades": "0.3.75"}, open(f"{H}/.local/state/hilos/preferencias.json", "w"))
for b in ("claude", "pa"): os.symlink(f"/opt/bin/{b}", f"{H}/.local/bin/{b}")
env = dict(os.environ, HILOS_PANTALLA="/tmp/pant/demo", TRAMA_PANTALLA_DIR="/tmp/pant", HILOS_FIXTURES="0", HILOS_IDIOMA="en",
           HILOS_TAM=os.environ["TAM"], HILOS_ESCALA=os.environ.get("ESCALA", "1.4"), HILOS_PERFIL=f"{H}/perfil", HILOS_PA="/opt/bin/pa", HILOS_CLAUDE="/opt/bin/claude",
           HILOS_TEMA="oscuro")
os.makedirs("/tmp/pant/demo", exist_ok=True)
log = open("/out/electron.log", "w")
app = subprocess.Popen([f"{APP}/node_modules/electron/dist/electron", APP, "--no-sandbox", "--disable-gpu", "--ozone-platform=wayland"], env=env, stdout=log, stderr=log)
for _ in range(300):
    if os.path.exists("/tmp/pant/demo/sesion.json"): break
    if app.poll() is not None: sys.exit("electron exited %s" % app.returncode)
    time.sleep(0.1)

def P(*a):
    r = subprocess.run(["node", f"{APP}/dist-electron/cli/pantalla.js", *a, "--sesion", "demo"], env=env, capture_output=True, text=True)
    if r.returncode: print("pantalla", a[:1], r.stderr[-400:])
    return r.stdout.strip()
def js(x): return P("js", x)
import http.client
_ses = json.load(open("/tmp/pant/demo/sesion.json"))
def pedido(orden, cuerpo=None):
    """Pedido directo por HTTP a la ventana de `pantalla` (sin lanzar node en cada uno: eso da ~3 cuadros por segundo)."""
    c = http.client.HTTPConnection("127.0.0.1", _ses["puerto"], timeout=30)
    c.request("POST", "/" + orden, json.dumps(cuerpo or {}), {"x-trama-pantalla": _ses["token"], "content-type": "application/json"})
    r = c.getresponse(); d = r.read(); c.close()
    return r.status, d
def cap(ruta):
    st, d = pedido("captura")
    if st == 200: open(ruta, "wb").write(d)
def shot(name): P("captura", "-o", f"/out/{name}.png")
workers = []
def worker(proj, task, jefe):
    e = dict(os.environ, PA_JEFE_ID=jefe, PA_JEFE="lead")
    workers.append(subprocess.Popen(["pa", proj, "-m", "sonnet", task], env=e, stdout=open(f"/out/pa-{len(workers)}.log", "w"), stderr=subprocess.STDOUT))
def leader(proj, text):
    # modo "default": permisos normales, el ícono no sale rojo ni ámbar (el default de Trama es bypass).
    return js('window.hilos.lider.nuevo(%s)' % json.dumps({"modelo": "sonnet", "effort": "high", "modo": "default", "texto": text, "carpeta": f"{H}/code/{proj}"})).strip('"')
def click_text(t):
    return js("(()=>{const e=[...document.querySelectorAll('button,span,div,a')].reverse().find(e=>e.textContent.trim().includes(%s)&&e.textContent.trim().length<%d); if(!e) return 'no'; e.click(); return 'ok'})()" % (json.dumps(t), len(t) + 30))
def typ(s, trozo=9, pausa=0.0):
    P("clic", "--sel", "textarea")
    for i in range(0, len(s), trozo):
        pedido("escribir", {"texto": s[i:i + trozo]}); time.sleep(pausa)
    pedido("tecla", {"tecla": "Enter"})
time.sleep(2)
try:
    exec(open(f"/opt/portada/escena-{sys.argv[1]}.py").read())
finally:
    try: P("cerrar")
    except Exception: pass
    try: app.wait(5)
    except subprocess.TimeoutExpired: app.kill()
