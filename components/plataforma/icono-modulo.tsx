import {
  ArrowLeftRight,
  CarFront,
  ClipboardCheck,
  CloudUpload,
  Database,
  FileCheck,
  FileDown,
  FilePlus,
  FileText,
  History,
  KeyRound,
  KeySquare,
  Landmark,
  ListChecks,
  MapPinned,
  Radar,
  Receipt,
  ScrollText,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Truck,
  UserCog,
  UserPlus,
  Users,
  Boxes,
  type LucideIcon,
} from "lucide-react";
import type { IconoModulo as Nombre } from "@/lib/modulos";

/**
 * Los nodos de lib/modulos.ts guardan el ícono por nombre (no el componente)
 * para poder pasarlos de un Server Component a un Client Component.
 */
const ICONOS: Record<Nombre, LucideIcon> = {
  despacho: Truck,
  manifiesto: FileText,
  cumplido: FileCheck,
  expedir: Send,
  subir: CloudUpload,
  trafico: Radar,
  monitoreo: MapPinned,
  financiero: Landmark,
  factura: Receipt,
  transferencia: ArrowLeftRight,
  anticipo: CloudUpload,
  maestros: Database,
  vehiculo: CarFront,
  ficha: FileDown,
  basicos: Boxes,
  usuario: UserCog,
  "crear-usuario": UserPlus,
  estudios: ShieldCheck,
  solicitar: FilePlus,
  solicitudes: ListChecks,
  verificar: ClipboardCheck,
  historial: History,
  auditoria: ScrollText,
  logs: Search,
  configuracion: Settings,
  roles: KeyRound,
  usuarios: Users,
  "cuenta-silogtran": KeySquare,
};

export function IconoModulo({
  nombre,
  className,
}: {
  nombre: Nombre;
  className?: string;
}) {
  const Icono = ICONOS[nombre];
  return <Icono className={className} aria-hidden />;
}
