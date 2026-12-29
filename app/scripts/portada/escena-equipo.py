# El reparto: tres ayudantes, cada uno con su logo cambiando según lo que hace (la escena del líder mientras los espera).
lider("billing-api", TXT["previo"]); time.sleep(3)
abrir(TXT["abrePrevio"]); time.sleep(2)
escribir(TXT["equipoPedido"], trozo=20, pausa=0)
esperar(TXT["equipoTareas"][2], 30); time.sleep(5)
r = recorte(".lt", ".compo textarea", margen=10)
grabar(); marca("ini"); time.sleep(8.6); marca("fin"); cortar()
anotar(ancho=800, recorte=r, quieta="ini", quieta_mas=4, quieto_al_final=0)
