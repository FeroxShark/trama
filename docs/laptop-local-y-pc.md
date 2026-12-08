# Trama en la laptop: local y la PC desde la misma app

Instalada el 2026-11-15 en `ferox-laptop-cachy` (CachyOS + Hyprland, Tailscale 100.77.225.62). Una sola app en la laptop muestra las
dos máquinas: sus filas (las de la laptop y las de la PC) en la misma barra, y el selector de máquina del chat nuevo
(`maquina.elegir`, `src/hilo/Lider.tsx`) deja elegir dónde arranca cada chat. No hay una segunda app: es el mecanismo de
`maquinas.json` (`electron/maquinas*.ts`, contrato en `electron/maquinas-contrato.ts`) más el acceso por la tailnet de `app/docs/remoto.md`.

- **Uso A (Trama local):** el motor de la laptop corre los líderes y workers de la laptop (dotfiles, config).
- **Uso B (la PC desde la laptop):** al elegir «PC» en el selector, el chat corre en la PC con sus proyectos, workers y tablero.
- **Uso C (la laptop desde la PC):** igual que B, al revés: en la PC el selector ofrece «Laptop» y el chat corre en el motor de la laptop.
- Los dos sentidos son independientes: cada máquina tiene su `maquinas.json` (con la otra) y su `remoto.json` (acepta a la otra por la tailnet).
  Cada una junta sólo lo propio de la otra (sin eco ni cascada: `tests/maquinas-eco.test.ts`).

## Instalación (sin sudo, el mismo camino que la PC)

Igual que la PC: clon fuente + `instalar-producto.sh`, así la app de la laptop se actualiza sola desde el cartel de versión nueva
(`~/.config/trama/checkout` apunta al clon, `electron/actualizacion-trama.ts`).

```bash
git clone https://github.com/FeroxShark/trama.git ~/.local/share/trama/fuente
cd ~/.local/share/trama/fuente && git checkout v0.2.95
# node con npm en ~/.local (el node de CachyOS no trae npm): tarball oficial LTS, enlazado en ~/.local/bin
bash motor/scripts/instalar-producto.sh --escritorio
```

Deja `claude`, `agy` y `dsh` (sin sudo), los enlaces `pa`, `tablero`, `reparto`… en `~/.local/bin`, los hooks en `~/.claude`,
la app compilada en `~/.local/share/trama/app`, `trama-motor.service` (habilitada, con `TRAMA_LOCAL=1`: interfaz sólo en
`127.0.0.1:8791`) y el lanzador `trama` + entrada del menú. Con `linger` activo el motor arranca con la máquina.
Para actualizar: la app (cartel «Actualizar») o `cd ~/.local/share/trama/fuente && git fetch --tags && git checkout <tag> && bash motor/scripts/instalar-producto.sh`.

## El camino hacia la PC

Dos sentidos, misma forma. Cada motor lee su `~/.local/state/hilos/maquinas.json` **sólo al arrancar** (`systemctl --user restart trama-motor`):

- **Laptop** (`ferox-laptop-cachy`, 100.77.225.62): `maquinas.json` con `"esta": "laptop"` y `{ "id": "pc", "url": "http://100.120.178.61:8791" }`.
  `remoto.json`: `"dispositivos": ["ferox-cachy"]`, puerto 8791 (sólo IPs de Tailscale; `TRAMA_LOCAL=1` suma el loopback, no la tailnet).
- **PC** (`ferox-cachy`, 100.120.178.61): `maquinas.json` con `"esta": "pc"` y `{ "id": "laptop", "nombre": "Laptop", "url": "http://100.77.225.62:8791" }`.
  `remoto.json`: `dispositivos` con `ferox-laptop-cachy`.

La identidad la da `tailscale whois` (mismo usuario, sin etiquetas, anotado en `dispositivos`). Las dos tienen que hablar el mismo
contrato (`huella` igual; si no, la otra se ve en sólo lectura): el build de la laptop (v0.3.38) y el de esta rama dan `46c6ea063ff4`.

Comprobación por red desde la PC (`maquina:saludo` por el `/rpc` de la laptop, con un cliente hexadecimal de 8–64 caracteres):

```bash
curl -s -X POST http://100.77.225.62:8791/rpc -H 'Origin: http://100.77.225.62:8791' -H 'Content-Type: application/json' \
  -H 'x-trama-cliente: aaaaaaaaaaaaaaaaaaaaaaaa' -d '{"canal":"maquina:saludo","args":[]}'
```

Contesta `{"ok":true,"valor":{"version":1,"protocolo":2,"huella":"46c6ea063ff4","maquina":"laptop"}}`. Y el estado visto por cada motor (`maquinas:leer`):
`otras: [{id: "laptop", fase: "conectada", acceso: "si"}]` en la PC y `otras: [{id: "pc", fase: "conectada", acceso: "si"}]` en la laptop.

## Límites conocidos

- En el chat nuevo, al elegir otra máquina el selector de carpeta muestra los proyectos de allá: `proyectos:lista` y
  `proyectos:carpetas` van a su motor con el selector `maquina` (`electron/maquinas.ts`, `proyectosDe` en `src/datos/proyectos.ts`).
  Si la otra máquina no contesta, queda la lista vacía y la ruta se escribe a mano. Sus logos no se ven (se muestra el genérico).
  Lanzar el chat allá exige el mismo contrato (`huella`) en las dos.
- La PC lee su `maquinas.json` al arrancar: tras agregar la laptop hay que reiniciar `trama-motor` en la PC para que aparezca el selector.
- Ajustes, programados, límites de cuenta y modelos son de cada máquina (`RUTAS` en `maquinas-contrato.ts`, «local»).
- Hay que iniciar sesión en `claude` en cada máquina (OAuth): nunca `ANTHROPIC_API_KEY`.
- Un `agy`/`dsh` sin sesión o sin claves en la laptop sólo afecta a workers que corran ahí.
