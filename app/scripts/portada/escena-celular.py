# El mismo chat en el teléfono (412x892 a escala 2), con el logo trabajando.
lider("billing-api", TXT["previo"]); time.sleep(3)
grabadora("celu 412 892 2"); time.sleep(2)
abrir(TXT["abrePrevio"]); time.sleep(3)
grabar(); marca("ini"); time.sleep(0.4)
escribir(TXT["logosPedido"], trozo=3, pausa=0.03); time.sleep(9); marca("fin"); cortar()
anotar(ancho=824, quieta="ini", quieta_mas=4, quieto_al_final=0.8)
