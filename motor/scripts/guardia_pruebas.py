#!/usr/bin/env python3
"""Guardia de pruebas: un test que pega texto, toca audio o escribe datos NO corre contra la sesión real.

Casos que la motivan (2026-12-09): un test de dictado pegó texto en la ventana real y escribió en el history.db real de Handy;
otros levantaron PipeWire/WirePlumber con XDG_RUNTIME_DIR=/run/user/<uid> y dejaron 20 procesos vivos.

Uso:
  python3 "$PA_GUARDIA" -- <comando de test...>   corre el comando en un entorno aislado (HOME y XDG_RUNTIME_DIR temporales)
  python3 "$PA_GUARDIA"                           sale 97 si el entorno es el real (para un .sh: `python3 "$G" || exit`)
  desde un test de Python:                        sys.path.insert(0, os.path.dirname(G)); import guardia_pruebas; guardia_pruebas.exigir()
En Windows no hace nada.
"""
import os
import subprocess
import sys
import tempfile

SALIDA = 97

# Servicios de D-Bus que ninguna prueba necesita: con un `dbus-daemon` propio y un Hyprland anidado, el portal se activaba en ese bus y
# caía con SIGSEGV al cerrarse el compositor. Igual que PORTALES_TAPADOS de app/electron/sesion-prueba.ts.
PORTALES_TAPADOS = ("org.freedesktop.portal.Desktop", "org.freedesktop.impl.portal.desktop.hyprland")


def motivos(env=None, real_home=None, real_run=None):
    """Por qué ese entorno toca la sesión real (lista vacía: está aislado)."""
    if os.name != "posix":
        return []
    env = os.environ if env is None else env
    if real_home is None:
        import pwd
        real_home = pwd.getpwuid(os.getuid()).pw_dir
    real_run = real_run or f"/run/user/{os.getuid()}"

    def dentro(ruta, base):
        r, b = os.path.realpath(ruta), os.path.realpath(base)
        return r == b or r.startswith(b + os.sep)

    m = []
    home = env.get("HOME", "")
    if not home or os.path.realpath(home) == os.path.realpath(real_home):
        m.append("HOME es el real")
    run = env.get("XDG_RUNTIME_DIR", "")
    if run and dentro(run, real_run):
        m.append("XDG_RUNTIME_DIR es el real")
    if env.get("HYPRLAND_INSTANCE_SIGNATURE"):
        sig = env["HYPRLAND_INSTANCE_SIGNATURE"]
        if os.path.isdir(os.path.join(real_run, "hypr", sig)) or (run and dentro(run, real_run)):
            m.append("HYPRLAND_INSTANCE_SIGNATURE es el de la sesión real")
    wayland = env.get("WAYLAND_DISPLAY", "")
    if wayland.startswith("/") and dentro(wayland, real_run):
        m.append("WAYLAND_DISPLAY es el socket real")
    pw_dir = env.get("PIPEWIRE_RUNTIME_DIR") or run
    pw = os.path.join(pw_dir, env.get("PIPEWIRE_REMOTE") or "pipewire-0")
    if (pw_dir or pw.startswith("/")) and dentro(pw, real_run):
        m.append("el socket de PipeWire es el real")
    if real_run in env.get("PULSE_SERVER", ""):
        m.append("PULSE_SERVER es el real")
    if f"{real_run}/bus" in env.get("DBUS_SESSION_BUS_ADDRESS", ""):
        m.append("el bus DBus de la sesión es el real")
    return m


def exigir():
    """Corta (sale 97) si la prueba ve algo de la sesión real."""
    m = motivos()
    if m:
        sys.stderr.write(f"guardia de pruebas: NO corro contra la sesión real ({'; '.join(m)}). "
                         f"Corré la prueba con: python3 {os.path.abspath(__file__)} -- <comando>\n")
        sys.exit(SALIDA)


def tapar_portales(*bases):
    """Tapa los portales para todo `dbus-daemon --session` que arranque con ese XDG_RUNTIME_DIR o ese XDG_DATA_HOME: busca los
    servicios ahí antes que en /usr/share y se queda con el primero de cada nombre."""
    for base in bases:
        d = os.path.join(base, "dbus-1", "services")
        os.makedirs(d, exist_ok=True)
        for n in PORTALES_TAPADOS:
            with open(os.path.join(d, f"{n}.service"), "w", encoding="utf-8") as f:
                f.write(f"[D-BUS Service]\nName={n}\nExec=/bin/false\n")


def entorno_aislado(base, env=None):
    """Una copia del entorno con HOME y XDG_* adentro de `base` y sin ningún camino a la sesión real."""
    e = dict(os.environ if env is None else env)
    real_home = e.get("HOME", "")
    for k in list(e):
        if k.startswith(("PIPEWIRE_", "PULSE_", "HYPRLAND_")) or k in ("WAYLAND_DISPLAY", "WAYLAND_SOCKET", "DISPLAY", "SWAYSOCK"):
            del e[k]
    home, run = os.path.join(base, "home"), os.path.join(base, "run")
    os.makedirs(home, exist_ok=True)
    os.makedirs(run, mode=0o700, exist_ok=True)
    os.makedirs(os.path.join(run, "hypr"), mode=0o700, exist_ok=True)
    tapar_portales(run, os.path.join(home, ".local", "share"))
    # las herramientas de compilar siguen encontrando lo suyo
    for var, rel in (("CARGO_HOME", ".cargo"), ("RUSTUP_HOME", ".rustup"), ("GIT_CONFIG_GLOBAL", ".gitconfig")):
        if real_home and not e.get(var) and os.path.exists(os.path.join(real_home, rel)):
            e[var] = os.path.join(real_home, rel)
    e.update(HOME=home, XDG_RUNTIME_DIR=run, DBUS_SESSION_BUS_ADDRESS=f"unix:path={run}/sin-bus",
             XDG_CONFIG_HOME=os.path.join(home, ".config"), XDG_DATA_HOME=os.path.join(home, ".local", "share"),
             XDG_STATE_HOME=os.path.join(home, ".local", "state"), XDG_CACHE_HOME=os.path.join(home, ".cache"))
    return e


def main(argv):
    if argv[:1] != ["--"]:
        if argv:
            sys.stderr.write("uso: guardia_pruebas.py [-- comando...]\n")
            return 2
        exigir()
        return 0
    if os.name != "posix":
        return subprocess.call(argv[1:])
    # La ruta completa del socket de Hyprland, incluida la firma, tiene que entrar en 107 bytes.
    with tempfile.TemporaryDirectory(dir="/tmp", prefix="pa-", ignore_cleanup_errors=True) as base:
        return subprocess.call(argv[1:], env=entorno_aislado(base))


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
