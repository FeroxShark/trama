// Privado: la red del encierro. Lo puro (sin `fs` ni procesos): la usan el guardián, la bóveda y los tests.
//
// El namespace de red del guardián sigue siendo propio. `pasta` (passt) le da salida a internet desde afuera con una red
// inventada (198.18.0.0/24, el rango de pruebas de la RFC 2544, que no choca con ninguna LAN): sin mapear el loopback del
// host (`--map-host-loopback none`), sin reenviar puertos en ningún sentido y sólo IPv4. Adentro, el guardián marca como
// prohibidas las redes privadas, el enlace local, el CGNAT (Tailscale) y el multicast: la LAN no se alcanza aunque pasta
// abra el socket del lado del host. El DNS va a una dirección que pasta traduce al resolvedor del host (sólo los puertos
// 53 y 853). Al llama-server se sigue llegando sólo por el relevo (loopback del namespace → socket unix).

/** La dirección del encierro, su puerta de enlace y el DNS que pasta traduce al del host. */
export const RED = { direccion: "198.18.0.2", prefijo: 24, puerta: "198.18.0.1", dns: "198.18.0.53" } as const;

/** Lo que el encierro nunca alcanza: LAN, enlace local, CGNAT (Tailscale), «esta red», reservadas y multicast. */
export const REDES_CORTADAS = [
  "0.0.0.0/8",
  "10.0.0.0/8",
  "100.64.0.0/10",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.0.0.0/24",
  "192.168.0.0/16",
  "224.0.0.0/4",
  "240.0.0.0/4",
] as const;

/** Los `ip` que corre el guardián (root de su namespace) antes de avisar LISTO: el loopback arriba y las redes cortadas. */
export function comandosRedAdentro(): string[][] {
  return [["link", "set", "lo", "up"], ...REDES_CORTADAS.map((red) => ["route", "add", "prohibit", red])];
}

/**
 * El argv de `pasta` para darle internet al namespace del guardián. Sin `-f`: pasta vuelve recién con la red armada y
 * queda en segundo plano hasta que el namespace desaparece (al morir el guardián).
 */
export function argvPasta(pidGuardian: number): string[] {
  if (!Number.isSafeInteger(pidGuardian) || pidGuardian <= 0) throw new Error("pid del guardián raro");
  return [
    "--quiet",
    "--ipv4-only",
    "--config-net",
    "--address", RED.direccion,
    "--netmask", String(RED.prefijo),
    "--gateway", RED.puerta,
    "--dns-forward", RED.dns,
    "--map-host-loopback", "none",
    "--tcp-ports", "none",
    "--udp-ports", "none",
    "--tcp-ns", "none",
    "--udp-ns", "none",
    String(pidGuardian),
  ];
}

/** El `resolv.conf` que ve el encierro: sólo el DNS traducido por pasta (el del host suele ser un loopback). */
export const RESOLV_ENCIERRO = `nameserver ${RED.dns}\noptions edns0\n`;
