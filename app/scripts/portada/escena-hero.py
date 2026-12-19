# hero.png: tres líderes con sus workers (uno murió), y el de billing-api abierto con el encargo, la nota, /compact y la tarea siguiente.
TITLE = "Add rate limiting to the invoices API"
js("1"); time.sleep(1)
bi = leader("billing-api", TITLE)
worker("billing-api", "Load test the invoices endpoint", bi)
time.sleep(5)
lp = leader("landing-site", "Pricing section for the home page"); time.sleep(1)
mo = leader("mobile-app", "Offline mode for the sync queue"); time.sleep(1)
for proj, task, j in [("landing-site", "Rebuild the footer navigation", lp), ("mobile-app", "Upgrade the navigation library", mo),
                      ("mobile-app", "Write end-to-end tests for offline sync", mo), ("billing-api", "Audit the webhook signatures", bi)]:
    worker(proj, task, j); time.sleep(1.5)
time.sleep(4); print("abre", click_text("rate limit")); time.sleep(2)
typ("Add tests and wrap up"); time.sleep(11)
typ("Now the same for webhooks"); time.sleep(9)
shot("hero")
for i in range(len(workers)):
    if "sin RAM" in open(f"/out/pa-{i}.log").read(): print("pa", i, "sin RAM")
