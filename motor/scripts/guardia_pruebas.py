#!/usr/bin/env python3
"""Guardia de pruebas: un test que pega texto, toca audio o escribe datos NO corre contra la sesión real.

Casos que la motivan (2026-12-09): un test de dictado pegó texto en la ventana real y escribió en el history.db real de Handy;
otros levantaron PipeWire/WirePlumber con XDG_RUNTIME_DIR=/run/user/<uid> y dejaron 20 procesos vivos.

Uso:
  python3 "$PA_GUARDIA" -- <comando de test...>   corre el comando en un entorno aislado (HOME y XDG_RUNTIME_DIR temporales)
  python3 "$PA_GUARDIA" --systemd-propio -- <comando...>   además, un systemd de usuario propio y vacío para esa prueba (ver systemd_propio)
  python3 "$PA_GUARDIA"                           sale 97 si el entorno es el real (para un .sh: `python3 "$G" || exit`)
  desde un test de Python:                        sys.path.insert(0, os.path.dirname(G)); import guardia_pruebas; guardia_pruebas.exigir()
                                                  (corriendo adentro de la guardia alcanza con el import: ya está en PYTHONPATH)
La carpeta de ejecución (XDG_RUNTIME_DIR) va afuera de /tmp y es corta. Se borra al terminar, también con Ctrl-C, SIGTERM o SIGHUP; si a la
guardia la matan con SIGKILL, la borra la próxima que arranque. Antes de borrar baja lo que siga corriendo con ese XDG_RUNTIME_DIR.
En Windows no hace nada.
"""
import contextlib
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time

SALIDA = 97
SALIDA_SIN_SYSTEMD = 98

# Dónde va la carpeta de ejecución: en memoria, como la de verdad, y no en /tmp (hay pruebas que controlan justo eso). Los otros dos son
# por si /dev/shm no está. La ruta del socket de Hyprland, con la firma, tiene que entrar en 107 bytes: por eso nada más hondo.
CARPETAS_RUN = ("/dev/shm", "/var/tmp", "/tmp")
MARCA = ".guardia"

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
                         f"Corré la prueba con: python3 {os.path.realpath(__file__)} -- <comando>\n")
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


def entorno_aislado(base, env=None, run=None):
    """Una copia del entorno con HOME y XDG_* adentro de `base` y sin ningún camino a la sesión real. `run`: la carpeta de ejecución,
    si va en otro lado."""
    e = dict(os.environ if env is None else env)
    real_home = e.get("HOME", "")
    for k in list(e):
        if k.startswith(("PIPEWIRE_", "PULSE_", "HYPRLAND_")) or k in ("WAYLAND_DISPLAY", "WAYLAND_SOCKET", "DISPLAY", "SWAYSOCK",
                                                                       "NOTIFY_SOCKET"):
            del e[k]
    home, run = os.path.join(base, "home"), run or os.path.join(base, "run")
    os.makedirs(home, exist_ok=True)
    os.makedirs(run, mode=0o700, exist_ok=True)
    os.makedirs(os.path.join(run, "hypr"), mode=0o700, exist_ok=True)
    tapar_portales(run, os.path.join(home, ".local", "share"))
    # `import guardia_pruebas` anda sin tocar PYTHONPATH a mano. Un enlace y no la carpeta del motor, para que nada de ahí tape otro módulo.
    modulos = os.path.join(base, "py")
    os.makedirs(modulos, exist_ok=True)
    with contextlib.suppress(FileExistsError):
        os.symlink(os.path.realpath(__file__), os.path.join(modulos, "guardia_pruebas.py"))
    e["PYTHONPATH"] = os.pathsep.join(p for p in (modulos, e.get("PYTHONPATH")) if p)
    # las herramientas de compilar siguen encontrando lo suyo
    for var, rel in (("CARGO_HOME", ".cargo"), ("RUSTUP_HOME", ".rustup"), ("GIT_CONFIG_GLOBAL", ".gitconfig")):
        if real_home and not e.get(var) and os.path.exists(os.path.join(real_home, rel)):
            e[var] = os.path.join(real_home, rel)
    e.update(HOME=home, XDG_RUNTIME_DIR=run, DBUS_SESSION_BUS_ADDRESS=f"unix:path={run}/sin-bus",
             XDG_CONFIG_HOME=os.path.join(home, ".config"), XDG_DATA_HOME=os.path.join(home, ".local", "share"),
             XDG_STATE_HOME=os.path.join(home, ".local", "state"), XDG_CACHE_HOME=os.path.join(home, ".cache"))
    return e


def borrar(ruta):
    """Borra una carpeta nuestra aunque adentro haya otras sin permisos (las deja systemd)."""
    if os.path.islink(ruta):  # la prueba la cambió por un enlace: se saca el enlace y lo de atrás no se toca
        with contextlib.suppress(OSError):
            os.unlink(ruta)
        return
    for raiz, carpetas, _ in os.walk(ruta):
        for d in carpetas:
            d = os.path.join(raiz, d)
            if not os.path.islink(d):
                with contextlib.suppress(OSError):
                    os.chmod(d, 0o700)
    shutil.rmtree(ruta, ignore_errors=True)


def los_de(run):
    """Pids nuestros cuyo XDG_RUNTIME_DIR es `run`, sin contar la guardia ni sus padres (sólo Linux). Nunca por nombre."""
    if not sys.platform.startswith("linux"):
        return []
    marca, fuera, p = os.fsencode(f"XDG_RUNTIME_DIR={run}"), set(), os.getpid()
    while p > 1:
        fuera.add(p)
        try:
            with open(f"/proc/{p}/stat", "rb") as f:
                p = int(f.read().rsplit(b")", 1)[1].split()[1])
        except OSError:
            break
    r = []
    for n in os.listdir("/proc"):
        if n.isdigit() and int(n) not in fuera:
            with contextlib.suppress(OSError):
                if os.stat(f"/proc/{n}").st_uid == os.getuid():
                    with open(f"/proc/{n}/environ", "rb") as f:
                        if marca in f.read().split(b"\0"):
                            r.append(int(n))
    return r


def bajar_los_de(run, gracia=2):
    """Baja a hijos, nietos y sueltos de una prueba: SIGTERM y, a los que sigan, SIGKILL."""
    for senal, espera in ((signal.SIGTERM, gracia), (signal.SIGKILL, 1)):
        pids = los_de(run)
        if not pids:
            return
        for pid in pids:
            with contextlib.suppress(OSError):
                os.kill(pid, senal)
        tope = time.monotonic() + espera
        while los_de(run) and time.monotonic() < tope:
            time.sleep(0.05)


@contextlib.contextmanager
def sin_cortes():
    """Demora Ctrl-C, SIGTERM y SIGHUP hasta salir del bloque: ni crear las carpetas ni limpiar queda a medias."""
    antes = signal.pthread_sigmask(signal.SIG_BLOCK, (signal.SIGINT, signal.SIGTERM, signal.SIGHUP))
    try:
        yield
    finally:
        signal.pthread_sigmask(signal.SIG_SETMASK, antes)


def barrer(tmp="/tmp"):
    """Borra lo que dejó una guardia muerta con SIGKILL: su marca ya no tiene quién la trabe. Lo que no tiene marca no es nuestro."""
    import fcntl
    for n in os.listdir(tmp):
        base = os.path.join(tmp, n)
        if not n.startswith("pa-") or os.path.islink(base):
            continue
        # ValueError: una marca que no es UTF-8 no es nuestra y no tiene que romper la guardia
        with contextlib.suppress(OSError, ValueError), open(os.path.join(base, MARCA), encoding="utf-8") as f:
            if os.fstat(f.fileno()).st_uid != os.getuid():
                continue
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
            run = f.read()
            if os.path.dirname(run) in CARPETAS_RUN and re.fullmatch(r"pa-\w{8}", os.path.basename(run)) and not os.path.islink(run):
                bajar_los_de(run)
                borrar(run)
            borrar(base)


@contextlib.contextmanager
def carpetas():
    """(base, run): la carpeta de la prueba y la de ejecución. Las borra al salir."""
    import fcntl
    base = run = marca = None
    try:
        with sin_cortes():
            barrer()
            base = tempfile.mkdtemp(dir="/tmp", prefix="pa-")
            for d in CARPETAS_RUN:
                with contextlib.suppress(OSError):
                    run = tempfile.mkdtemp(dir=d, prefix="pa-")
                    break
            if not run:
                raise OSError(f"no pude crear la carpeta de ejecución en {', '.join(CARPETAS_RUN)}")
            # Se traba antes de darle el nombre que mira barrer(): nunca se ve una marca suelta de una guardia viva.
            marca = open(os.path.join(base, f"{MARCA}.nueva"), "w", encoding="utf-8")
            fcntl.flock(marca, fcntl.LOCK_EX)
            marca.write(run)
            marca.flush()
            os.rename(marca.name, os.path.join(base, MARCA))
        yield base, run
    finally:
        with sin_cortes():
            if run:
                bajar_los_de(run)
                borrar(run)
            if base:
                borrar(base)
            if marca:
                marca.close()


class Cortada(BaseException):
    """A la guardia le llegó una señal de corte."""


@contextlib.contextmanager
def cortes():
    """Convierte Ctrl-C, SIGTERM y SIGHUP en `Cortada`, una sola vez: los siguientes no interrumpen la limpieza. Respeta `nohup`."""
    recibida = []

    def cortar(n, _):
        if not recibida:
            recibida.append(n)
            raise Cortada(n)

    antes = {s: signal.getsignal(s) for s in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP)}
    for s, h in antes.items():
        if h != signal.SIG_IGN:
            signal.signal(s, cortar)
    try:
        yield
    finally:
        for s, h in antes.items():
            signal.signal(s, h)


def morir_con_la_guardia():
    """Para `preexec_fn`: si a la guardia la matan con SIGKILL, el hijo recibe SIGTERM (sólo Linux)."""
    if _PRCTL:
        _PRCTL(1, signal.SIGTERM, 0, 0, 0)  # PR_SET_PDEATHSIG


_PRCTL = None
if sys.platform.startswith("linux"):
    with contextlib.suppress(ImportError, OSError, AttributeError):
        import ctypes
        _PRCTL = ctypes.CDLL(None).prctl


def bajar(p, gracia=5):
    if p.poll() is None:
        p.terminate()
        try:
            p.wait(gracia)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()


def correr(cmd, env):
    p = subprocess.Popen(cmd, env=env, preexec_fn=morir_con_la_guardia)
    try:
        return p.wait()
    except Cortada as c:
        if c.args[0] == signal.SIGINT:  # desde la terminal ya le llegó también a la prueba
            with contextlib.suppress(subprocess.TimeoutExpired):
                p.wait(3)
        raise
    finally:
        with sin_cortes():
            bajar(p)


class SinSystemd(Exception):
    pass


UNIDADES = {
    "guardia.target": "[Unit]\nRequires=basic.target dbus.service\nAfter=basic.target dbus.service\nAllowIsolate=yes\n",
    "basic.target": "[Unit]\nRequires=dbus.socket\nAfter=dbus.socket\n",
    "shutdown.target": "[Unit]\nDefaultDependencies=no\nRefuseManualStart=yes\n",
    "exit.target": "[Unit]\nDefaultDependencies=no\nRequires=systemd-exit.service\nAfter=systemd-exit.service\nAllowIsolate=yes\n",
    "systemd-exit.service": "[Unit]\nDefaultDependencies=no\nRequires=shutdown.target\nAfter=shutdown.target\nSuccessAction=exit-force\n"
                            "[Service]\nSlice=-.slice\n",
    "dbus.socket": "[Unit]\nDefaultDependencies=no\n[Socket]\nListenStream=%t/bus\n",
    "dbus.service": "[Unit]\nDefaultDependencies=no\nRequires=dbus.socket\n[Service]\nType=notify\n"
                    "ExecStart=dbus-daemon --config-file={bus} --address=systemd: --nofork --nopidfile --systemd-activation\n",
}
# Sin <servicedir>: por este bus no se puede activar ningún programa instalado.
BUS = """<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN" "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">
<busconfig><type>session</type><listen>unix:path={run}/bus</listen><auth>EXTERNAL</auth>
<policy context="default"><allow send_destination="*" eavesdrop="true"/><allow eavesdrop="true"/><allow own="*"/></policy></busconfig>
"""


# El entorno llega por un archivo y no como argumentos: la línea de comandos la ve cualquiera en /proc y systemd-run la copia en la
# descripción del scope, que queda en el journal real.
LANZAR = ("import json, os, sys\n"
          "with open(sys.argv[1], encoding='utf-8') as f:\n"
          "    env = json.load(f)\n"
          "os.remove(sys.argv[1])\n"
          "os.execve(sys.argv[2], sys.argv[2:], env)\n")


@contextlib.contextmanager
def systemd_propio(base, env, real=None):
    """Un `systemd --user` aparte, para la prueba que necesita `systemd-run --user` o `systemctl --user` de verdad (se pide a propósito).

    La prueba NO recibe el bus real: habla con este, que arranca vacío (sólo UNIDADES), no lee /usr/lib/systemd/user ni /etc/systemd/user y
    no activa programas. Al real sólo le habla la guardia, y sólo para pedirle un scope transitorio con permiso de armar cgroups adentro.
    Al terminar se bajan todas las unidades que la prueba haya dejado. Sigue siendo el mismo usuario: una prueba que escriba a mano la ruta
    del bus real llega igual, como siempre pudo; esto no es una jaula."""
    real = dict(os.environ if real is None else real)
    systemd = next((b for b in ("/usr/lib/systemd/systemd", "/lib/systemd/systemd") if os.path.exists(b)), None)
    falta = [n for n in ("systemd-run", "systemctl", "dbus-daemon") if not shutil.which(n)]
    if not systemd or falta:
        raise SinSystemd(f"falta {', '.join(falta) or 'systemd'}")
    run, dir_u, vacia = env["XDG_RUNTIME_DIR"], os.path.join(base, "unidades"), os.path.join(base, "vacia")
    os.makedirs(dir_u)
    os.makedirs(vacia)
    bus = os.path.join(base, "bus.conf")
    with open(bus, "w", encoding="utf-8") as f:
        f.write(BUS.replace("{run}", run))
    for n, texto in UNIDADES.items():
        with open(os.path.join(dir_u, n), "w", encoding="utf-8") as f:
            f.write(texto.replace("{bus}", bus))
    env["DBUS_SESSION_BUS_ADDRESS"] = f"unix:path={run}/bus"
    suyo = {k: v for k, v in env.items() if k not in ("NOTIFY_SOCKET", "LISTEN_FDS", "LISTEN_PID", "MANAGERPID", "INVOCATION_ID")}
    suyo.update(SYSTEMD_UNIT_PATH=f"{dir_u}:{env['XDG_CONFIG_HOME']}/systemd/user", SYSTEMD_GENERATOR_PATH=vacia,
                SYSTEMD_ENVIRONMENT_GENERATOR_PATH=vacia)
    scope = f"{os.path.basename(run)}-{os.getpid()}.scope"
    archivo = os.path.join(base, "entorno.json")
    with open(os.open(archivo, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w", encoding="utf-8") as f:
        json.dump(suyo, f)
    # systemd-run habla con el bus real; recién LANZAR, adentro del scope, pasa al entorno aislado.
    registro = os.path.join(base, "systemd.log")
    with open(registro, "wb") as log:
        p = subprocess.Popen(["systemd-run", "--user", "--scope", "--quiet", "--collect", "-p", "Delegate=yes", f"--unit={scope}",
                              "--description=guardia de pruebas", "--", sys.executable, "-I", "-c", LANZAR, archivo,
                              systemd, "--user", "--unit=guardia.target", "--log-target=console"],
                             env=real, stdin=subprocess.DEVNULL, stdout=log, stderr=log, preexec_fn=morir_con_la_guardia)
    try:
        tope = time.monotonic() + 15
        while True:
            estado = subprocess.run(["systemctl", "--user", "is-system-running"], env=env, capture_output=True, text=True).stdout.strip()
            if estado == "running":
                break
            if p.poll() is not None or estado == "degraded" or time.monotonic() > tope:
                with open(registro, encoding="utf-8", errors="replace") as f:
                    raise SinSystemd(f"el systemd propio no arrancó ({estado or 'sin respuesta'}): {f.read()[-600:].strip()}")
            time.sleep(0.05)
        yield
    finally:
        with sin_cortes():
            bajar(p, 10)  # con SIGTERM baja sus unidades y sale
            subprocess.run(["systemctl", "--user", "stop", scope], env=real, capture_output=True)  # el scope que creamos, por si quedó algo


def main(argv):
    propio = argv[:1] == ["--systemd-propio"]
    if propio:
        argv = argv[1:]
    if argv[:1] != ["--"] or not argv[1:]:
        if argv or propio:
            sys.stderr.write("uso: guardia_pruebas.py [[--systemd-propio] -- comando...]\n")
            return 2
        exigir()
        return 0
    if os.name != "posix":
        return subprocess.call(argv[1:])
    try:
        with cortes(), carpetas() as (base, run):
            env = entorno_aislado(base, run=run)
            with systemd_propio(base, env) if propio else contextlib.nullcontext():
                return correr(argv[1:], env)
    except Cortada as c:
        return 128 + c.args[0]
    except SinSystemd as e:
        sys.stderr.write(f"guardia de pruebas: --systemd-propio no anda acá: {e}\n")
        return SALIDA_SIN_SYSTEMD


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
