// Las dos apps de Vértice: Agency (ERP para agencias) y ERP (para empresas).
// Vértice ERP aún no tiene registro público: sus botones llevan a "Solicitar demo".

/** Número de WhatsApp para las demos de Vértice ERP (solo dígitos, con código de país). Se define en front/.env. */
const whatsapp = String(import.meta.env.VITE_WHATSAPP_NUMBER ?? '').replace(/\D/g, '');

/** Enlace de "Solicitar demo" de Vértice ERP: WhatsApp si hay número; si no, el bloque de contacto del ERP en la landing. */
export const ERP_DEMO_HREF = whatsapp
  ? `https://wa.me/${whatsapp}?text=${encodeURIComponent('Hola, quiero una demo de Vértice ERP')}`
  : '/#erp-demo';
export const ERP_DEMO_EXTERNAL = whatsapp !== '';

export const AGENCY_SIGNUP_HREF = '/app/register';

/* ------------------------------------------------------------------ */
/* Planes de Vértice ERP (fuente: gerencia, 27-11-2026)                 */
/* Precios en soles al mes, IGV incluido. Permanencia mínima 3 meses.   */
/* NO publicar (pendiente de gerencia o no soportado por el ERP):       */
/* sucursales/almacenes (el ERP lleva un solo inventario), opción de    */
/* Nubefact en planes sin facturación, comprobantes/usuarios            */
/* adicionales, costo de implementación, medios de pago.                */
/* ------------------------------------------------------------------ */
export type PlanValue = boolean | string;
export type ErpPlan = {
  id: 'emprendedor' | 'pyme' | 'full';
  name: string;
  monthly: number;
  annual: number;
  tagline: string;
  users: string;
  invoicing: boolean;
  support: string;
  highlight?: boolean;
};

export const ERP_PLANS: ErpPlan[] = [
  { id: 'emprendedor', name: 'Emprendedor', monthly: 69, annual: 759, tagline: 'Ordena ventas, stock y cobranzas.', users: '1 usuario', invoicing: false, support: 'Soporte por correo' },
  { id: 'pyme', name: 'Pyme', monthly: 99, annual: 1089, tagline: 'Para equipos con compras y ventas.', users: '3 usuarios', invoicing: false, support: 'Soporte por correo y WhatsApp' },
  { id: 'full', name: 'Full', monthly: 199, annual: 2189, tagline: 'ERP con facturación electrónica SUNAT integrada.', users: '3 a 10 usuarios', invoicing: true, support: 'Soporte prioritario (WhatsApp y llamada)', highlight: true },
];

/** Tabla de módulos por plan, en el orden de los planes de ERP_PLANS. */
export const ERP_PLAN_FEATURES: { label: string; values: [PlanValue, PlanValue, PlanValue] }[] = [
  { label: 'Clientes', values: [true, true, true] },
  { label: 'Cotizaciones', values: [true, true, true] },
  { label: 'Productos, stock y kardex', values: [true, true, true] },
  { label: 'Registro de compras a proveedores', values: [true, true, true] },
  { label: 'Cuentas por cobrar y por pagar', values: [true, true, true] },
  { label: 'Reportes', values: [true, true, true] },
  { label: 'Solicitudes de compra con aprobación y órdenes de compra', values: [false, true, true] },
  { label: 'CRM de ventas', values: [false, true, true] },
  { label: 'Colaboradores y control de asistencia', values: [false, true, true] },
  { label: 'Contratos laborales', values: [false, true, true] },
  { label: 'Drive', values: [false, true, true] },
  { label: 'Facturas y boletas electrónicas (Nubefact)', values: [false, false, true] },
  { label: 'Notas de crédito y débito (Nubefact)', values: [false, false, true] },
  { label: 'Guías de remisión electrónicas', values: [false, false, true] },
  { label: 'Comprobantes electrónicos al mes', values: ['—', '—', 'Ilimitados'] },
  { label: 'Usuarios', values: ['1', '3', '3 a 10'] },
  { label: 'Capacitación inicial', values: [false, '1 sesión', '2 sesiones'] },
  { label: 'Respaldo de información', values: ['Semanal', 'Diario', 'Diario'] },
  { label: 'Soporte', values: ['Correo', 'Correo y WhatsApp', 'Prioritario: WhatsApp y llamada'] },
];

export const ERP_PLAN_RULES = [
  'Precios en soles por mes, IGV incluido.',
  'Permanencia mínima de 3 meses en todos los planes. Después, renovación mensual automática con aviso de 15 días.',
  'Pago anual: pagas 11 meses y el mes 12 es gratis.',
  'Puedes subir de plan en cualquier momento sin reiniciar la permanencia. Bajar de plan, después de los 3 primeros meses.',
];

/** Precio de entrada de Vértice ERP (soles al mes, IGV incluido). Se usa en /precios, la home, las FAQ y el schema Offer. */
export const ERP_PRICE_FROM = ERP_PLANS[0].monthly;
export const ERP_PRICE_LABEL = `Desde S/ ${ERP_PRICE_FROM} al mes`;
/** Plan con facturación electrónica SUNAT (Nubefact) incluida. */
export const ERP_INVOICING_PLAN = ERP_PLANS.find((p) => p.invoicing)!;
export const ERP_INVOICING_PRICE = ERP_INVOICING_PLAN.monthly;
/** Texto estándar para "¿cuánto cuesta?" en FAQ. */
export const ERP_PRICE_ANSWER = `Hay tres planes, con IGV incluido: Emprendedor a S/ ${ERP_PLANS[0].monthly} al mes, Pyme a S/ ${ERP_PLANS[1].monthly} y Full a S/ ${ERP_PLANS[2].monthly}. La facturación electrónica SUNAT (facturas, boletas, notas y guías vía Nubefact) viene incluida en el Plan Full. Permanencia mínima de 3 meses.`;
export const PRICING_PATH = '/precios';
/** Teléfono comercial público (WhatsApp y llamadas). */
export const ERP_PHONE = '+51962469836';
export const ERP_PHONE_LABEL = '+51 962 469 836';

export type ErpModule = { key: string; name: string; text: string };
export type ErpGroup = { id: string; title: string; text: string; modules: ErpModule[] };

export const ERP_GROUPS: ErpGroup[] = [
  {
    id: 'ventas',
    title: 'Ventas y facturación',
    text: 'Cotiza, factura electrónicamente ante SUNAT y cobra.',
    modules: [
      { key: 'clientes', name: 'Clientes', text: 'Ficha por cliente con RUC/DNI, contactos e historial de ventas.' },
      { key: 'crm', name: 'CRM de ventas', text: 'Embudo de oportunidades, seguimientos y ventas por vendedor.' },
      { key: 'cotizaciones', name: 'Cotizaciones', text: 'Propuestas en PDF que se convierten en comprobantes.' },
      { key: 'facturacion', name: 'Facturación electrónica', text: 'Facturas y boletas a SUNAT vía Nubefact, con consulta de RUC/DNI y detracciones.' },
      { key: 'notas', name: 'Notas de crédito y débito', text: 'Anula, corrige o ajusta comprobantes ya emitidos.' },
      { key: 'guias', name: 'Guías de remisión', text: 'Guías de remisión electrónicas (remitente) para trasladar mercadería.' },
      { key: 'cxc', name: 'Cuentas por cobrar', text: 'Ventas al crédito en cuotas, saldos, vencimientos y abonos.' },
    ],
  },
  {
    id: 'operaciones',
    title: 'Compras e inventario',
    text: 'Controla qué compras, qué tienes y cuánto vale.',
    modules: [
      { key: 'productos', name: 'Productos', text: 'Catálogo de productos y servicios con precios y unidades.' },
      { key: 'inventario', name: 'Inventario', text: 'Stock actualizado con cada compra y cada venta.' },
      { key: 'kardex', name: 'Kardex', text: 'Entradas, salidas y saldo valorizado a costo promedio ponderado.' },
      { key: 'ordenes', name: 'Solicitudes y órdenes de compra', text: 'Solicitud, aprobación, cotización de proveedores y orden de compra.' },
      { key: 'compras', name: 'Compras', text: 'Registra compras y alimenta el inventario automáticamente.' },
      { key: 'proveedores', name: 'Proveedores', text: 'Directorio de proveedores con su historial de compras.' },
      { key: 'cxp', name: 'Cuentas por pagar', text: 'Deudas con proveedores, vencimientos y pagos.' },
    ],
  },
  {
    id: 'personas',
    title: 'Personas y control',
    text: 'Tu equipo y los números de tu empresa a la vista.',
    modules: [
      { key: 'colaboradores', name: 'Colaboradores', text: 'Datos, cargos y accesos de cada colaborador.' },
      { key: 'asistencias', name: 'Asistencias', text: 'Marcaciones de entrada y salida, tardanzas y faltas.' },
      { key: 'contratos', name: 'Contratos laborales', text: 'Contratos en Word a partir de modelos, con su vigencia.' },
      { key: 'drive', name: 'Drive', text: 'Carpetas y archivos de la empresa con enlaces para compartir.' },
      { key: 'reportes', name: 'Reportes y auditoría', text: 'Ventas, compras, inventario y cobranzas, y registro de quién hizo qué.' },
    ],
  },
];

export const ERP_MODULE_NAMES = ERP_GROUPS.flatMap((g) => g.modules.map((m) => m.name));
