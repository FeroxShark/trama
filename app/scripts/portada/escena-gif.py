# flujo.gif: capturas seguidas mientras se escribe, se responde, aparece la nota, se compacta y arranca la tarea siguiente.
# La app sólo da ~5 capturas por segundo, así que el guion corre en cámara lenta (FAKE_PACE) y el gif lo acelera (ACELERAR):
# todos los cuadros del gif son distintos. Se recorta la barra lateral: queda el chat y el panel de contexto (con la ventana angosta la app cambia de diseño, por eso no se achica).
# Deja /out/gif/lista.txt (concat de ffmpeg con la duración real de cada cuadro) y medidas.env.
PACE = float(os.environ.get("FAKE_PACE", "1")); OBJETIVO = 17.0   # segundos del gif terminado
def s(x): time.sleep(x * PACE)
TITLE = "Add rate limiting to the invoices API"
js("1"); time.sleep(1)
bi = leader("billing-api", TITLE)
worker("billing-api", "Load test the invoices endpoint", bi)
time.sleep(7 * PACE); print("abre", click_text("rate limit")); time.sleep(2)
P("clic", "--sel", '[aria-label="Show context"]'); time.sleep(3)
P("clic", "--sel", '[aria-label="Refresh"]'); time.sleep(2)
os.makedirs("/out/gif", exist_ok=True)
frames = []; stop = [False]; marks = {}; lock = threading.Lock()
def rec(par):
    time.sleep(0.1 * par)
    while not stop[0]:
        t = time.time(); p = f"/out/gif/{par}-{int(t * 1000)}.png"
        cap(p)
        if os.path.exists(p):
            with lock: frames.append((p, t))
ths = [threading.Thread(target=rec, args=(i,)) for i in range(2)]
for th in ths: th.start()
def mark(n): marks[n] = time.time()
s(0.6); typ("Add tests and wrap up", 2, 0.12); mark("sent1")
s(3.5); P("clic", "--sel", '[aria-label="Refresh"]'); s(1.5)
s(3.5); mark("compacted"); print("nota", click_text("View note")); s(1.0); mark("noteshown")
typ("Now the same for webhooks", 2, 0.12); s(0.8)
P("clic", "--sel", '[aria-label="Refresh"]'); mark("next")
for _ in range(120):   # hasta que termina la respuesta (con cámara lenta tarda ~20 s)
    if "Webhooks use the same limiter" in js("document.body.innerText"): break
    time.sleep(0.5)
s(0.5); P("clic", "--sel", '[aria-label="Refresh"]'); s(0.8); mark("end")
stop[0] = True
texto = js("document.body.innerText")
bien = "Webhooks use the same limiter" in texto and "compacted" in texto and "Resume" not in texto
print("guion completo:", bien)
for th in ths: th.join()
frames.sort(key=lambda f: f[1])
with open("/out/gif/lista.txt", "w") as f:
    for (p, a), (_, b) in zip(frames, frames[1:]): f.write(f"file '{os.path.basename(p)}'\nduration {b - a:.3f}\n")
    f.write(f"file '{os.path.basename(frames[-1][0])}'\nduration {1.5 * PACE}\nfile '{os.path.basename(frames[-1][0])}'\n")
if not bien: sys.exit("el guion no se completó (el líder se cayó o no compactó)")
t0 = frames[0][1]; total = frames[-1][1] - t0 + 1.5 * PACE
print("cuadros", len(frames), "seg", round(total, 1), {k: round(v - t0, 1) for k, v in marks.items()})
# CROP: el chat y el panel de contexto (sin la barra lateral). ACELERAR < 1 acorta el tiempo real hasta el objetivo.
open("/out/gif/medidas.env", "w").write(f"CROP=1190:1120:602:0\nACELERAR={min(1.0, OBJETIVO / total):.3f}\n")
