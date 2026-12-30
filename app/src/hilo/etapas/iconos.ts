// El dibujo de cada lugar: el mismo en la franja y en la lista de chats.
import { Check, CircleHelp, CirclePause, CircleX, Clock, Eye, FlaskConical, Lightbulb, Pencil, Search, type LucideIcon } from "lucide-react";
import type { Lugar } from "./etapas-logica";

export const ICONO_LUGAR: Record<Lugar, LucideIcon> = {
  busca: Search,
  escribe: Pencil,
  prueba: FlaskConical,
  revisa: Eye,
  listo: Check,
  piensa: Lightbulb,
  cola: Clock,
  pregunta: CircleHelp,
  frenado: CirclePause,
  fallo: CircleX,
};
