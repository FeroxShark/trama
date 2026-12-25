// El logo de un proveedor en Uso y su panel: el de su entrada en datos/proveedores.ts; sin dibujo propio, su inicial; fuera de la lista, un chip.
import { Cpu } from "lucide-react";
import { entradaDe, marcaDe } from "../datos/proveedores";
import { Logo, LogoSuscripcion } from "../hilo/Logos";

export function LogoUso({ id }: { id: string }) {
  const { logo, marca } = entradaDe(id);
  if (logo) return <Logo empresa={logo} />;
  return marca ? <LogoSuscripcion id={id} nombre={marcaDe(id)} /> : <Cpu strokeWidth={1.8} aria-hidden="true" />;
}
