#!/usr/bin/env python3
"""De lo que dejó una escena saca los archivos de la portada.   exportar.py <carpeta de la corrida> <salida> <pieza> <idioma>

Lo que se mueve: <pieza>-<idioma>.webm (VP9), .mp4 (H.264), .gif (hasta 4 MB; el recorrido hasta 8), -quieta.webp y
hoja-<pieza>-<idioma>.png (12 cuadros para mirar). Las fotos: .png y .webp. medidas.json (lo escribe la escena) dice el ancho final,
el recorte en px de la captura, el tramo (marcas) y el cuadro quieto."""
import json, os, subprocess, sys, tempfile
o, salida, pieza, idioma = sys.argv[1:5]
m = json.load(open(f"{o}/medidas.json"))
base = f"{salida}/{pieza}-{idioma}"
def ff(*a): subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *a], check=True)
def filtros(ancho):
    f = []
    if m.get("recorte"):
        x, y, w, h = (int(v) // 2 * 2 for v in m["recorte"]); f.append(f"crop={w}:{h}:{x}:{y}")
    if ancho: f.append(f"scale={ancho}:-2:flags=lanczos")
    return f

if m.get("foto"):
    ff("-i", f"{o}/foto.png", "-vf", ",".join(filtros(m.get("ancho")) or ["null"]), "-frames:v", "1", "-update", "1", f"{base}.png")
    subprocess.run(["magick", f"{base}.png", "-strip", "-define", "png:compression-level=9", f"{base}.png"], check=True)
    subprocess.run(["magick", f"{base}.png", "-quality", "90", f"{base}.webp"], check=True)
    sys.exit()

marcas = json.load(open(f"{o}/cuadros/marcas.json"))
tmp = tempfile.mkdtemp(prefix="trama-exportar-")
maestro = f"{tmp}/maestro.mkv"
desde = marcas[m["desde"]] if m.get("desde") else 0
hasta = marcas[m["hasta"]] if m.get("hasta") else None
# Cada pieza con su tope del contrato (recorrido 22 s; logos y celular 10 s): si salió más larga, se acelera apenas.
largo = (hasta or marcas.get("fin", 0)) - desde + m.get("quieto_al_final", 1)
tope_s = {"recorrido": 21.0, "logos": 9.5, "celular": 9.5}.get(pieza)
ritmo = min(1.0, tope_s / largo) if tope_s and largo > 0 else 1.0
f = [f"trim=start={desde}" + (f":end={hasta}" if hasta else ""), f"setpts=(PTS-STARTPTS)*{ritmo:.4f}", "fps=30", *filtros(m["ancho"]),
     f"tpad=stop_mode=clone:stop_duration={m.get('quieto_al_final', 1)}"]
ff("-f", "concat", "-safe", "0", "-i", f"{o}/cuadros/lista.txt", "-vf", ",".join(f), "-c:v", "ffv1", maestro)
ff("-i", maestro, "-c:v", "libx264", "-preset", "slow", "-crf", "19", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", f"{base}.mp4")
ff("-i", maestro, "-c:v", "libvpx-vp9", "-crf", "31", "-b:v", "0", "-row-mt", "1", "-pix_fmt", "yuv420p", "-an", f"{base}.webm")
tope = (8 if pieza == "recorrido" else 4) * 1000 * 1000
for fps, colores in ((20, 192), (20, 128), (15, 128), (15, 96), (12, 96), (12, 64), (10, 64)):
    ff("-i", maestro, "-vf", f"fps={fps},split[a][b];[a]palettegen=max_colors={colores}:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle",
       "-loop", "0", f"{base}.gif")
    if os.path.getsize(f"{base}.gif") <= tope: break
t = max(0, (marcas[m["quieta"]] - desde + m.get("quieta_mas", 0)) * ritmo)
ff("-ss", f"{t:.2f}", "-i", maestro, "-frames:v", "1", "-c:v", "libwebp", "-quality", "90", "-update", "1", f"{base}-quieta.webp")
dur = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f"{base}.mp4"]))
ancho, alto = map(int, subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0", f"{base}.mp4"]).decode().strip().split(","))
col = 3 if ancho > alto else 6
for i in range(12):
    ff("-ss", f"{dur * (i + 0.5) / 12:.2f}", "-i", f"{base}.gif", "-frames:v", "1", "-update", "1", f"{tmp}/{i:02d}.png")
subprocess.run(["magick", "montage", *[f"{tmp}/{i:02d}.png" for i in range(12)], "-tile", f"{col}x", "-geometry", f"{min(ancho, 600 if ancho > alto else 330)}x+6+6",
                "-background", "#777", f"{salida}/hoja-{pieza}-{idioma}.png"], check=True)
for n in os.listdir(tmp): os.remove(f"{tmp}/{n}")
os.rmdir(tmp)
print(f"{pieza}-{idioma}: {dur:.1f} s {ancho}x{alto}, gif {os.path.getsize(base + '.gif') / 1e6:.1f} MB a {fps} fps")
