# El gráfico «Qué modelo conviene» (Ajustes > Modelos), con los datos de ejemplo de la app.
esperar("js:!!document.querySelector('svg circle')", 30); time.sleep(4)
foto()
anotar(foto=True, ancho=1200, recorte=[0, 0, 1200, 1420])   # sin las fichas de modelos cortadas al pie
