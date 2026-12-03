// Guías (/guias/<slug>): contenido informativo para dueños y contadores de pymes (cluster 5 de la estrategia SEO).
// Cada guía ataca una keyword informativa, enlaza a UNA página de solución y termina con CTA de demo.
// Regla: nada de cifras normativas (UIT, plazos, montos) sin verificarlas en SUNAT el día que se publican.

export type GuideSection = {
  h2: string;
  paras?: string[];
  list?: string[];
  table?: { caption: string; head: string[]; rows: string[][] };
};

export type Guide = {
  slug: string;
  title: string;
  description: string;
  h1: string;
  intro: string;
  /** Fecha de publicación / revisión (ISO). */
  published: string;
  readMinutes: number;
  sections: GuideSection[];
  /** Página de solución a la que empuja la guía. */
  solution: string;
  ctaText: string;
  /** Recurso descargable (lead magnet), servido desde front/public. */
  download?: { href: string; label: string; note: string };
  /** Fuentes oficiales citadas (obligatorio en guías normativas). */
  sources?: { label: string; href: string }[];
  faqs: { q: string; a: string }[];
};

export const GUIDES_TITLE = 'Guías para pymes: inventario y facturación | Vértice ERP';
export const GUIDES_DESCRIPTION = 'Guías prácticas para pymes en Perú: kardex, costo promedio, inventario, cobranzas y cómo ordenar tu empresa con un sistema ERP.';

export const GUIDES: Guide[] = [
  {
    slug: 'kardex-y-costo-promedio-ponderado',
    title: 'Qué es el kardex + plantilla Excel gratis',
    description: 'Qué es el kardex, cómo calcular el costo promedio ponderado con un ejemplo resuelto y plantilla de kardex valorizado en Excel para descargar gratis.',
    h1: 'Qué es el kardex y cómo se calcula el costo promedio ponderado',
    intro: 'El kardex es la ficha donde se registra cada entrada y salida de un producto, con su cantidad y su costo. Bien llevado te dice cuánto stock tienes y cuánto te cuesta realmente lo que vendes. Aquí lo explicamos con un ejemplo completo.',
    published: '2026-11-27',
    readMinutes: 6,
    sections: [
      {
        h2: '¿Qué es el kardex?',
        paras: [
          'El kardex es un registro de control de inventario por producto. Cada fila es un movimiento: una compra (entrada), una venta (salida), una devolución o un ajuste. Después de cada movimiento se anota el saldo: cuántas unidades quedan y cuánto valen.',
          'Hay dos formas de llevarlo: en unidades (solo cantidades) o valorizado (cantidades y soles). El kardex valorizado es el que te permite conocer el costo de lo vendido y el margen real de cada venta.',
        ],
      },
      {
        h2: 'Qué columnas tiene un kardex valorizado',
        list: [
          'Fecha y documento que origina el movimiento (factura de compra, comprobante de venta, guía, ajuste).',
          'Entradas: cantidad, costo unitario y costo total.',
          'Salidas: cantidad, costo unitario y costo total.',
          'Saldo: cantidad, costo unitario y valor total del inventario.',
        ],
      },
      {
        h2: 'Cómo se calcula el costo promedio ponderado',
        paras: [
          'Con el método del costo promedio ponderado, cada vez que entra mercadería se recalcula el costo unitario del producto: se suma el valor del saldo anterior y el valor de la compra, y se divide entre la cantidad total.',
          'Fórmula: costo promedio = (valor del saldo anterior + valor de la compra) ÷ (unidades del saldo anterior + unidades compradas).',
          'Las salidas (ventas) se valorizan al costo promedio vigente en ese momento, así que no cambian el costo unitario: solo reducen las unidades y el valor del saldo.',
        ],
      },
      {
        h2: 'Ejemplo resuelto paso a paso',
        paras: ['Producto: un artículo que empieza el mes con 10 unidades a S/ 20.00 cada una.'],
        table: {
          caption: 'Kardex valorizado a costo promedio ponderado (montos en soles)',
          head: ['Movimiento', 'Entrada', 'Salida', 'Saldo (u.)', 'Costo unit.', 'Valor saldo'],
          rows: [
            ['Saldo inicial', '—', '—', '10', '20.00', '200.00'],
            ['Compra 20 u. a 23.00', '460.00', '—', '30', '22.00', '660.00'],
            ['Venta 12 u.', '—', '264.00', '18', '22.00', '396.00'],
            ['Compra 12 u. a 25.00', '300.00', '—', '30', '23.20', '696.00'],
            ['Venta 5 u.', '—', '116.00', '25', '23.20', '580.00'],
          ],
        },
      },
      {
        h2: 'Cómo leer el ejemplo',
        list: [
          'Primera compra: (200 + 460) ÷ (10 + 20) = 660 ÷ 30 = S/ 22.00 por unidad.',
          'Primera venta: salen 12 unidades a S/ 22.00 = S/ 264.00 de costo de venta. El costo unitario no cambia.',
          'Segunda compra: (396 + 300) ÷ (18 + 12) = 696 ÷ 30 = S/ 23.20 por unidad.',
          'Segunda venta: salen 5 unidades a S/ 23.20 = S/ 116.00. Quedan 25 unidades que valen S/ 580.00.',
        ],
      },
      {
        h2: 'Errores comunes al llevar el kardex en Excel',
        list: [
          'Registrar las ventas al final del día o de la semana: el saldo deja de reflejar lo que hay en almacén.',
          'Olvidar recalcular el costo promedio después de una compra, y seguir vendiendo con un costo viejo.',
          'Borrar filas para “corregir” en lugar de registrar un ajuste con su motivo.',
          'Tener un archivo por persona: cada uno con un saldo distinto.',
        ],
      },
      {
        h2: 'Plantilla de kardex en Excel gratis',
        paras: [
          'Descarga nuestra plantilla de kardex valorizado: llenas la fecha, el tipo de movimiento, el documento, las cantidades y el costo de cada compra, y las fórmulas calculan las salidas, el saldo y el costo promedio ponderado. Viene con el ejemplo de esta guía para que veas cómo funciona.',
          'Usa una hoja por producto y registra los movimientos en orden de fecha, sin dejar filas vacías.',
        ],
      },
      {
        h2: 'Kardex automático con un sistema',
        paras: [
          'En un ERP el kardex se genera solo: la compra registrada suma unidades y recalcula el costo promedio, y el comprobante de venta descuenta el stock. Los ajustes quedan con motivo y usuario, y nada se borra.',
          'Si tu empresa está obligada a llevar un registro de inventario permanente valorizado, confirma con tu contador el formato que te corresponde; un kardex bien llevado es la base para prepararlo.',
        ],
      },
    ],
    solution: 'software-de-inventario',
    download: { href: '/front/dist/descargas/plantilla-kardex-valorizado.xlsx', label: 'Descargar plantilla de kardex en Excel', note: 'Gratis, sin registro. Kardex valorizado a costo promedio ponderado con el ejemplo de esta guía.' },
    ctaText: 'Vértice ERP lleva el kardex valorizado y el costo promedio ponderado de cada producto de forma automática, con cada compra y cada venta.',
    faqs: [
      { q: '¿El costo promedio cambia cuando vendo?', a: 'No. Las ventas se valorizan al costo promedio vigente y solo reducen unidades y valor del saldo. El costo unitario cambia cuando entra mercadería a un costo distinto.' },
      { q: '¿Qué diferencia hay entre kardex en unidades y valorizado?', a: 'El kardex en unidades solo controla cantidades. El valorizado además registra el costo de cada movimiento, lo que permite conocer el costo de ventas y el margen.' },
      { q: '¿Puedo llevar el kardex en Excel?', a: 'Sí, pero exige registrar cada movimiento a tiempo y recalcular el costo en cada compra. Con muchos productos o varias personas, un sistema evita errores.' },
    ],
  },
  {
    slug: 'cuando-dejar-excel-y-pasar-a-un-erp',
    title: 'Cuándo dejar Excel y pasar a un ERP: 7 señales',
    description: '¿Tu empresa ya necesita un ERP? 7 señales de que Excel se quedó corto para controlar inventario, ventas y cobranzas, y cómo hacer el cambio sin parar.',
    h1: 'Cuándo dejar Excel y pasar a un sistema ERP: 7 señales',
    intro: 'Casi todas las pymes empiezan con Excel, y está bien. El problema llega cuando el negocio crece y las hojas siguen siendo las mismas. Estas son las señales de que ya es momento de un ERP.',
    published: '2026-11-27',
    readMinutes: 5,
    sections: [
      {
        h2: '1. El stock del Excel no coincide con el del almacén',
        paras: ['Si cada inventario físico trae sorpresas, el problema no es el almacén: es que las ventas y compras no se registran en el mismo momento en que ocurren.'],
      },
      {
        h2: '2. Facturas en un lugar y ventas en otro',
        paras: ['Emitir en un portal y luego copiar los mismos datos en una hoja duplica el trabajo y multiplica los errores. En un ERP la factura sale de la venta.'],
      },
      {
        h2: '3. No sabes con precisión quién te debe',
        paras: ['Si para saber qué cliente está vencido tienes que revisar varias hojas o preguntarle a alguien, las cobranzas al crédito ya necesitan un sistema.'],
      },
      {
        h2: '4. Varias personas editan el mismo archivo',
        paras: ['Versiones que se pisan, fórmulas rotas y nadie sabe quién cambió qué. Un ERP da a cada persona su usuario, sus permisos y deja registro de cada cambio.'],
      },
      {
        h2: '5. No sabes cuánto ganas por producto',
        paras: ['Sin un costo actualizado con cada compra, el margen es una estimación. Un kardex valorizado te dice cuánto te costó realmente lo que vendiste.'],
      },
      {
        h2: '6. Las compras se deciden por WhatsApp',
        paras: ['Cuando cualquiera puede comprar sin aprobación, las sorpresas llegan con la factura del proveedor. Un flujo de solicitud y aprobación ordena el gasto.'],
      },
      {
        h2: '7. El cierre de mes te toma días',
        paras: ['Si consolidar ventas, compras y cobranzas para tu contador es un trabajo de varios días, la información está demasiado dispersa.'],
      },
      {
        h2: 'Cómo hacer el cambio sin detener la operación',
        list: [
          'Empieza por lo más urgente: normalmente facturación e inventario.',
          'Limpia tus listas de productos y clientes en Excel antes de cargarlas.',
          'Define quién hace qué y qué permisos necesita cada persona.',
          'Elige una fecha de inicio y registra desde ese día todo en el sistema.',
        ],
      },
    ],
    solution: 'erp-para-empresas',
    ctaText: 'Vértice ERP une facturación electrónica SUNAT, inventario, compras y cobranzas. Te ayudamos a cargar tus productos y clientes desde Excel.',
    faqs: [
      { q: '¿Una pyme pequeña necesita un ERP?', a: 'Depende del volumen. Si facturas a diario, manejas stock o vendes al crédito, un ERP en la nube suele ahorrar más tiempo del que cuesta.' },
      { q: '¿Pierdo mi información de Excel al cambiar?', a: 'No. Productos y clientes se cargan al sistema al empezar, y tus hojas anteriores quedan como respaldo.' },
    ],
  },
  {
    slug: 'boleta-o-factura',
    title: 'Boleta o factura: cuál emitir y diferencias',
    description: 'Diferencias entre boleta y factura electrónica en Perú: a quién se emite cada una, cuándo pedir el DNI en una boleta (más de S/ 700) y cómo evitar errores.',
    h1: 'Boleta o factura: cuál emitir y en qué se diferencian',
    intro: 'Boleta y factura son comprobantes de pago, pero no son intercambiables. Elegir mal obliga a anular y volver a emitir, y le cuesta a tu cliente. Esta guía resume las diferencias prácticas para el día a día de una pyme.',
    published: '2026-11-27',
    readMinutes: 4,
    sections: [
      {
        h2: 'La diferencia principal: a quién le vendes',
        paras: [
          'La factura se emite cuando el comprador tiene RUC y la necesita para su negocio: le permite sustentar el gasto o costo y, en general, usar el IGV como crédito fiscal.',
          'La boleta de venta se emite a consumidores finales, es decir, personas que compran para sí mismas. En general no da derecho a crédito fiscal.',
        ],
      },
      {
        h2: 'Cuadro comparativo',
        table: {
          caption: 'Boleta vs factura (resumen práctico)',
          head: ['', 'Factura', 'Boleta de venta'],
          rows: [
            ['Se emite a', 'Empresas o personas con RUC', 'Consumidores finales'],
            ['Dato del cliente', 'RUC del comprador', 'DNI u otro documento si el total supera S/ 700 o si el cliente lo pide'],
            ['Uso para el comprador', 'Sustentar gasto o costo y crédito fiscal', 'Comprobante de su compra'],
            ['Corrección', 'Nota de crédito o débito', 'Nota de crédito o débito'],
          ],
        },
      },
      {
        h2: '¿Cuándo tengo que pedir el DNI en una boleta?',
        paras: [
          'Según las normas de SUNAT, el tipo y número de documento del comprador (y sus nombres y apellidos) se consignan cuando el importe total de la boleta supera S/ 700 o cuando el comprador lo solicita. Por debajo de ese monto, puedes emitirla sin identificar al cliente.',
        ],
      },
      {
        h2: 'Errores comunes',
        list: [
          'Emitir boleta a una empresa que necesitaba factura: habrá que corregirla con una nota de crédito y emitir la factura.',
          'Copiar mal el RUC o la razón social: usa un sistema que consulte el RUC y complete los datos automáticamente.',
          'No identificar al comprador en boletas de más de S/ 700.',
          'Llevar las notas de crédito por separado y que el saldo por cobrar no cuadre.',
        ],
      },
      {
        h2: 'Antes de decidir, confirma con tu contador',
        paras: [
          'Esta guía resume las reglas generales. Hay casos especiales según el régimen tributario y el tipo de operación; tu contador te dirá qué aplica a tu empresa.',
        ],
      },
    ],
    solution: 'facturacion-electronica-sunat',
    ctaText: 'Con Vértice ERP (Plan Full) emites facturas y boletas electrónicas ante SUNAT vía Nubefact: escribes el RUC o DNI y los datos del cliente se completan solos.',
    sources: [
      { label: 'SUNAT — Orientación: Boleta de venta', href: 'https://orientacion.sunat.gob.pe/03-boleta-de-venta' },
      { label: 'SUNAT — Comprobantes de pago electrónicos: boleta', href: 'https://cpe.sunat.gob.pe/tipos_de_comprobantes/boleta' },
    ],
    faqs: [
      { q: '¿Puedo emitir factura a una persona sin RUC?', a: 'No. La factura se emite a compradores con RUC. A una persona sin RUC le corresponde boleta de venta.' },
      { q: '¿Qué hago si emití boleta y el cliente necesitaba factura?', a: 'Se corrige con una nota de crédito sobre la boleta y se emite la factura. Consulta con tu contador el procedimiento para tu caso.' },
      { q: '¿Desde qué monto la boleta debe llevar el DNI del cliente?', a: 'Cuando el importe total supera S/ 700, o antes si el comprador lo solicita.' },
    ],
  },
];

export const guideHref = (slug: string) => `/guias/${slug}`;
