// Comparativas de Vértice ERP (/comparar/<slug>): búsquedas de "cambio" (dejar Excel, dejar el portal de SUNAT).
// Criterio: solo funciones públicas y conocidas de la otra opción; reconocer cuándo conviene la otra.
// No comparar contra Nubefact: es el proveedor de facturación electrónica de Vértice ERP.
import type { Support } from './compare-data';

export type ErpCompareRow = { label: string; us: Support; them: Support; note?: string };

export type ErpComparison = {
  slug: string;
  /** Nombre corto de la otra opción. */
  name: string;
  /** Anchor text para enlaces internos. */
  linkLabel: string;
  title: string;
  description: string;
  h1Lead: string;
  h1Highlight: string;
  intro: string;
  rows: ErpCompareRow[];
  chooseThem: string[];
  chooseUs: string[];
  faqs: { q: string; a: string }[];
};

export const ERP_COMPARE_UPDATED = 'noviembre de 2026';

export const ERP_COMPARISONS: ErpComparison[] = [
  {
    slug: 'excel',
    name: 'Excel',
    linkLabel: 'Vértice ERP vs Excel',
    title: 'Excel vs sistema ERP para inventario y ventas | Vértice ERP',
    description: '¿Sigues con Excel? Compara llevar inventario, ventas y cobranzas en hojas de cálculo frente a un ERP con facturación SUNAT. Planes desde S/ 69 al mes.',
    h1Lead: 'Excel o un ERP:',
    h1Highlight: '¿cuándo dar el salto?',
    intro: 'Excel es perfecto para empezar, pero cuando facturas todos los días, vendes al crédito y tienes stock que mover, las hojas dejan de cuadrar. Así se compara con Vértice ERP.',
    rows: [
      { label: 'Emite facturas y boletas electrónicas SUNAT', us: 'yes', them: 'no' },
      { label: 'Stock que se actualiza con cada venta y compra', us: 'yes', them: 'partial', note: 'A mano' },
      { label: 'Kardex valorizado a costo promedio', us: 'yes', them: 'partial', note: 'Con fórmulas' },
      { label: 'Ventas al crédito con cuotas y vencimientos', us: 'yes', them: 'partial', note: 'A mano' },
      { label: 'Cotizaciones que se convierten en factura', us: 'yes', them: 'no' },
      { label: 'Compras con aprobación y órdenes de compra', us: 'yes', them: 'no' },
      { label: 'Varios usuarios con roles y permisos', us: 'yes', them: 'partial', note: 'Archivo compartido' },
      { label: 'Registro de quién cambió qué (auditoría)', us: 'yes', them: 'no' },
      { label: 'Acceso desde cualquier navegador', us: 'yes', them: 'partial', note: 'Con Excel online' },
    ],
    chooseThem: ['Emites pocos comprobantes al mes y no manejas inventario.', 'Una sola persona lleva todos los registros y no necesitas permisos.'],
    chooseUs: ['Facturas a diario y quieres que cada venta descuente el stock sola.', 'Vendes al crédito y necesitas saber quién te debe sin revisar varias hojas.', 'Varias personas trabajan con los mismos datos y cada una debe ver solo lo suyo.'],
    faqs: [
      { q: '¿Puedo pasar mi Excel de productos y clientes a Vértice ERP?', a: 'Sí. En la puesta en marcha te ayudamos a cargar tus productos y clientes desde tus hojas de cálculo.' },
      { q: '¿Cuándo conviene dejar Excel?', a: 'Cuando el stock deja de cuadrar, cuando más de una persona edita el archivo o cuando pierdes el control de las cobranzas al crédito.' },
      { q: '¿Cuánto cuesta Vértice ERP?', a: 'Hay tres planes con IGV incluido: Emprendedor S/ 69, Pyme S/ 99 y Full S/ 199 al mes. La facturación electrónica SUNAT viene en el Plan Full.' },
    ],
  },
  {
    slug: 'facturador-sunat',
    name: 'Facturador gratuito de SUNAT',
    linkLabel: 'Vértice ERP vs facturador SUNAT',
    title: 'Facturador gratuito SUNAT vs sistema ERP | Vértice ERP',
    description: 'Portal gratuito de SUNAT o un ERP que factura, descuenta stock y controla cobranzas: cuándo conviene cada uno. Vértice Full: S/ 199/mes.',
    h1Lead: 'Facturador de SUNAT o un ERP:',
    h1Highlight: 'qué te conviene.',
    intro: 'El sistema de emisión gratuito de SUNAT (SEE - SOL) sirve para emitir comprobantes. Un ERP como Vértice además conecta cada comprobante con tu inventario, tus cobranzas y tus compras.',
    rows: [
      { label: 'Emite facturas y boletas electrónicas', us: 'yes', them: 'yes' },
      { label: 'Notas de crédito y débito', us: 'yes', them: 'yes' },
      { label: 'Guía de remisión electrónica remitente', us: 'yes', them: 'yes' },
      { label: 'Descuenta el stock al facturar', us: 'yes', them: 'no' },
      { label: 'Kardex y costo promedio ponderado', us: 'yes', them: 'no' },
      { label: 'Cuentas por cobrar con cuotas y abonos', us: 'yes', them: 'no' },
      { label: 'Cotizaciones y CRM de ventas', us: 'yes', them: 'no' },
      { label: 'Compras, proveedores y cuentas por pagar', us: 'yes', them: 'no' },
      { label: 'Reportes de ventas por cliente y producto', us: 'yes', them: 'partial', note: 'Consultas básicas' },
      { label: 'Costo', us: 'partial', them: 'yes', note: 'SUNAT es gratis · Vértice con facturación: S/ 199/mes' },
    ],
    chooseThem: ['Emites pocos comprobantes y no llevas inventario ni ventas al crédito.', 'Solo necesitas cumplir con la emisión electrónica, sin más control.'],
    chooseUs: ['Quieres que la factura descuente el stock y quede en cuentas por cobrar sin volver a digitar.', 'Tienes vendedores, almacén y compras que deben trabajar con los mismos datos.', 'Necesitas saber cuánto vendes, cuánto te deben y cuánto te cuesta cada producto.'],
    faqs: [
      { q: '¿Los comprobantes de Vértice ERP son igual de válidos que los del portal de SUNAT?', a: 'Sí. Vértice ERP envía los comprobantes a SUNAT a través de Nubefact, proveedor de servicios electrónicos, y conserva el XML, el CDR y el PDF.' },
      { q: '¿Puedo seguir usando el portal de SUNAT?', a: 'Puedes, pero lo recomendable es emitir desde un solo sistema para que el inventario y las cobranzas cuadren.' },
      { q: '¿Cuánto cuesta Vértice ERP?', a: 'Hay tres planes con IGV incluido: Emprendedor S/ 69, Pyme S/ 99 y Full S/ 199 al mes. La facturación electrónica SUNAT viene en el Plan Full.' },
    ],
  },
];
