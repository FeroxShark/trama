# La pantalla de un ayudante, con su línea de tiempo.
bi = lider("billing-api", TXT["previo"]); time.sleep(3)
abrir(TXT["abrePrevio"]); time.sleep(2)
escribir(TXT["equipoPedido"], trozo=20, pausa=0)
esperar(TXT["equipoTareas"][2], 30); time.sleep(32)
abrir(TXT["equipoTareas"][0]); time.sleep(6)
foto()
anotar(foto=True, ancho=1200)
