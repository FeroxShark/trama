<div align="center">
  <img src="app/public/icon-192.png" width="64" height="64" alt="Logo de Trama">
  <h1>Trama</h1>
  <p>Trabajá con varios agentes de IA en tu computadora: hablás con uno, reparte el trabajo en ramas de git y te pregunta sólo cuando hace falta.</p>
  <p>
    Descargar: <a href="https://github.com/FeroxShark/trama/releases/latest"><strong>Windows</strong></a> ·
    <a href="https://github.com/FeroxShark/trama/releases/latest"><strong>Linux</strong></a> ·
    <a href="README.en.md">English</a>
  </p>
</div>

![Recorrido de un pedido en Trama: se escribe una tarea, el logo piensa como cerebro, lee y escribe archivos, corre un comando en la consola, reparte el trabajo a tres ayudantes, hace una pregunta, se contesta y termina](docs/portada/recorrido-es.gif)

## Un equipo que no pisa tu código

Le pedís una tarea al chat y, si es grande, la reparte entre **ayudantes** (en la terminal se llaman `workers`). Cada uno trabaja en su propia rama de git con el logo de su modelo, y nada entra a tu rama hasta que lo aprobás.

![El chat reparte una tarea entre ayudantes: cada uno aparece con el logo de su modelo cambiando según lo que hace](docs/portada/equipo-es.gif)

## Ves qué hace sin abrir registros

El logo del modelo cambia según lo que hace: cerebro al pensar, lectura, escritura, consola al correr un comando y prensa al compactar. De un vistazo sabés si avanza o falló.

![El mismo logo pasando por sus estados con su etiqueta: pensando como cerebro, leyendo, escribiendo, corriendo un comando en consola y compactando como prensa](docs/portada/logos-es.gif)

## Si hace falta tu decisión, frena y pregunta

Cuando algo depende de vos, el logo frena y te trae la pregunta con sus opciones; tocás una y sigue. Si no estás, queda en el Tablero hasta que vuelvas.

![El logo frena su trabajo y acerca una pregunta con sus opciones; al elegir una, la respuesta vuela hacia el logo](docs/portada/pregunta-es.gif)

## Seguí desde el celular, por tu red privada

Abrís la misma app desde el teléfono por tu red de Tailscale: nunca se expone a internet y entran sólo tus equipos. Mirás avances, contestás preguntas, mandás fotos o cambiás de modelo desde cualquier lado.

<p align="center">
  <img src="docs/portada/celular-es.gif" width="320" alt="El chat de Trama en el celular, con el logo trabajando en vivo">
</p>

## Elegí modelos por calidad y gasto

Usa las suscripciones que ya tenés (Claude, ChatGPT, Gemini, Grok, OpenCode u Ollama). Un gráfico compara calidad contra gasto del plan, y podés asignar varios modelos a una tarea para que elija según tu cupo.

![Gráfico de modelos en Trama comparando cuánto rinde cada uno contra cuánto gasta del plan](docs/portada/modelos-es.png)

## Revisá cada paso antes de integrar

Tocás cualquier ayudante y ves qué le pidieron, qué está haciendo y cada paso en una línea de tiempo con sus cambios. Al terminar, integrás la rama con un toque o la descartás.

![Pantalla de un ayudante en Trama: arriba el pedido, en el medio el logo con lo que está haciendo y abajo la línea de tiempo con cada paso](docs/portada/ayudante-es.png)

## Instalar

Bajá el instalador de la [última versión](https://github.com/FeroxShark/trama/releases/latest):

- **Windows 11:** ejecutá `Trama-Nativo-Setup-<versión>.exe` (sin WSL).
- **Linux:** dale permiso de ejecución a `Trama-<versión>.AppImage` y abrilo:

  ```bash
  chmod +x Trama-<versión>.AppImage
  ./Trama-<versión>.AppImage
  ```

Si ya corre un motor instalado desde el código, la ventana se conecta sola; si no, arranca con uno propio adentro.

## Requisitos

- Una cuenta en Claude Code (`claude`), ChatGPT (`codex`), Gemini (`agy`) o Grok (`grok`), o modelos gratis y locales con [OpenCode](docs/manual.md#usar-trama-gratis-opencode--ollama) u [Ollama](https://ollama.com).
- **Git**, para el worktree y la rama de cada ayudante.
- **Opcional:** [Tailscale](https://tailscale.com) (celular), `opencode` (modelos gratis) y `dsh` (Ollama o DeepSeek).

## Manual completo

Uso desde la terminal (`pa`, `tablero`, briefs, verificación, lecciones y auditoría), `modelos.json`, uso gratis y compilación desde el código: [docs/manual.md](docs/manual.md).

## Licencia

Licencia MIT ([LICENSE](LICENSE)). Componentes de terceros en [app/THIRD_PARTY.md](app/THIRD_PARTY.md).
