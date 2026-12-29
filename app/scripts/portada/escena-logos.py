# El mismo logo en sus estados: piensa, lee, escribe, corre un comando y compacta (la prensa), cada uno con su palabra.
lider("billing-api", TXT["previo"]); time.sleep(3)
abrir(TXT["abrePrevio"]); time.sleep(2)
escribir(TXT["logosPedido"], trozo=40, pausa=0)
esperar("js:!!document.querySelector('.lt')", 20); time.sleep(0.5)
r = recorte(".lt", ".lt", margen=10)
grabar(); marca("ini"); time.sleep(10.2); marca("fin"); cortar()
anotar(ancho=800, recorte=r, quieta="ini", quieta_mas=0.8, quieto_al_final=0.6)
