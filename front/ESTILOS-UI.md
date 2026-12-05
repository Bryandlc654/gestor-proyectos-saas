# Línea de estilos UI · "Limpio"

Guía visual para el panel de Vértice (`/app`). Piloto: **/app/users**. Los componentes viven en
`front/src/components/clean.tsx`; cuando un módulo se migre, debe usar esos componentes en lugar de
clases sueltas.

## 1. Qué tomamos de las referencias

| Referencia | Qué aplicamos |
|---|---|
| **Editor de imagen (estilo Shopify)** | Base neutra (blanco + grises) y **un solo color de acento**. Acción principal en **tinta oscura** (botón negro "Save"), secundaria en blanco con borde fino. Botones en **píldora**. **Control segmentado** (Portrait / Landscape). Listas de opciones con **✓ a la derecha** en vez de radios. Paneles separados por **líneas finas**, no por cajas. Títulos de sección con **icono + texto**. Mucho aire. |
| **Lista de empleados** | **Pestañas subrayadas con contador** ("Activos (72)") en lugar de filtros desplegables. Buscador **ancho, dentro de la tarjeta** de la tabla. Tabla sin cebra, con **divisores finos** y filas altas. **Avatares redondos sobre fondo pastel**. Encabezados de columna cortos y discretos. |
| **Dashboard (estilo Buk)** | **Etiquetas de estado pastel** (fondo suave + texto del mismo tono, sin borde) para resultados y roles. Tarjetas blancas con **sombra casi invisible** sobre un lienzo gris-azulado muy claro. Títulos de bloque cortos y en peso medio. |

**No tomamos:** el sidebar morado saturado de la referencia 2 ni las mayúsculas en menús y botones (se leen
como gritos), ni el exceso de colores distintos en un mismo bloque.

## 2. Principios

1. **Neutro primero, color con intención.** El 90 % de la pantalla es blanco y gris. El azul de marca
   marca *dónde estás* (pestaña activa, foco, enlaces, selección). El color de estado solo informa.
2. **Una acción principal por vista**, en tinta oscura. Todo lo demás es secundario o fantasma.
3. **Líneas, no cajas.** Separar con divisores de 1 px antes que anidar tarjetas dentro de tarjetas.
4. **Elegir, no escribir.** Opciones cortas → control segmentado o lista con ✓; nada de `<select>` con
   descripciones largas.
5. **Texto en frase.** "Nuevo usuario", nunca "Nuevo Usuario" ni "NUEVO USUARIO".
6. **Aire.** Ante la duda, más espacio y menos bordes.

## 3. Color

| Token | Valor (Tailwind) | Uso |
|---|---|---|
| Lienzo | `slate-50` (`#F8FAFC`) | Fondo de la página (lo pone el layout). |
| Superficie | `white` | Tarjetas, paneles, modales. |
| Línea | `slate-200/70` | Bordes de tarjeta y divisores. Divisores internos: `slate-100`. |
| Tinta | `slate-900` | Títulos y **botón principal**. |
| Texto | `slate-600` | Texto normal. |
| Texto suave | `slate-500` / `slate-400` | Metadatos, ayudas, encabezados de tabla. |
| Acento | `brand-600` (`#0E66FF`) | Pestaña activa, foco, enlaces, selección (✓), contador activo. |
| Acento suave | `brand-50` | Fondo de elemento seleccionado. |

**Etiquetas pastel** (fondo `-50`, texto `-700`, sin borde, `rounded-full`):

| Tono | Uso general | Roles |
|---|---|---|
| `violet` | Máximo nivel / especial | Administrador |
| `brand` | Gestión / en curso | Project manager |
| `emerald` | Positivo / operativo | Colaborador |
| `amber` | Externo / en espera | Cliente |
| `rose` | Error / peligro | — |
| `slate` | Neutro / inactivo | — |

**Avatares:** iniciales en `-700` sobre fondo `-100` de un tono pastel elegido por el nombre (siempre el
mismo para la misma persona). Tonos: sky, violet, emerald, amber, rose, teal.

## 4. Tipografía

Inter (ya cargada). Escala corta:

| Rol | Clases |
|---|---|
| Título de página | `text-xl font-semibold tracking-tight text-slate-900` |
| Subtítulo de página | `text-sm text-slate-500` |
| Título de bloque | `text-sm font-semibold text-slate-900` |
| Texto / celdas | `text-sm text-slate-600` (nombre en `font-medium text-slate-900`) |
| Metadato | `text-xs text-slate-500` |
| Encabezado de tabla | `text-xs font-medium text-slate-500` (sin mayúsculas) |
| Etiqueta de campo | `text-xs font-medium text-slate-700` |

Números (contadores, fechas en tablas): `tabular-nums`.

## 5. Forma, borde y sombra

- Radios: tarjeta `rounded-2xl`, campo `rounded-xl`, botón y etiqueta `rounded-full`.
- Tarjeta: `bg-white border border-slate-200/70 shadow-2xs`. Sin sombras grandes salvo modales (`shadow-2xl`).
- Altura de controles: **36 px** (`h-9`) normal, **32 px** (`h-8`) compacto. Campo y botón alineados.
- Foco siempre visible: `focus-visible:ring-2 focus-visible:ring-brand-500/25`.

## 6. Espaciado

Base 4 px. Página: `space-y-6`. Dentro de tarjetas: `p-5` / `px-5 py-4`. Filas de tabla: `py-3.5` (≈ 56 px
con avatar). Entre controles de una barra: `gap-2`.

## 7. Componentes (`components/clean.tsx`)

| Componente | Descripción |
|---|---|
| `CleanButton` | `variant`: `primary` (tinta oscura), `secondary` (blanco + borde), `ghost`, `danger-ghost`. Píldora, `h-9`. |
| `IconButton` | Botón cuadrado-redondo de 32 px solo con icono y `aria-label` obligatorio. |
| `UnderlineTabs` | Pestañas subrayadas con contador opcional. Activa: texto tinta + línea `brand-600`. |
| `Segmented` | Control segmentado gris con la opción activa en blanco elevado. |
| `CheckList` | Lista de opciones con título, descripción y ✓ a la derecha (elección única). |
| `Pill` | Etiqueta pastel por tono. |
| `Avatar` | Iniciales sobre pastel determinista por nombre. |
| `Panel` | Tarjeta con cabecera *icono + título + descripción* y botón de cerrar. |
| `SearchField` | Buscador con icono, ancho completo. |
| `PillSelect` | Select con aspecto de etiqueta pastel para cambiar un estado o rol en línea. |
| `CheckRow` | Fila de selección múltiple (casilla propia + título + detalle, opcionalmente en monoespaciada). |
| `Switch` | Interruptor encendido/apagado con etiqueta y descripción (activo = tinta oscura). |
| `CleanModal` | Modal estándar: cabecera icono + título, cuerpo con scroll, pie fijo con acciones. Escape y clic fuera cierran. |
| `Callout` | Aviso suave sin borde (`slate`, `amber`, `emerald`, `brand`) para información importante. |
| `CleanCard` | Tarjeta base: `rounded-2xl`, borde `slate-200/70` y `shadow-2xs`. |
| `CleanInput` | Campo de texto `h-9`, `rounded-xl`, con foco de marca. |
| `FieldLabel` | Etiqueta de campo `text-xs font-medium text-slate-700` con ayuda opcional. |
| `cleanButtonClass` | Clases del botón para aplicar a `<Link>` u otros elementos que deban parecer botón. |

## 8. Patrones

- **Cabecera de página:** título + subtítulo a la izquierda; acciones a la derecha (secundaria, luego principal).
- **Listado:** una sola tarjeta con *pestañas (filtro principal con contadores)* → *barra (buscador + filtros
  secundarios)* → *tabla*. Nada de tarjetas de KPI si los contadores ya están en las pestañas.
- **Tabla:** sin cebra; hover `bg-slate-50/60`; acciones de fila como `IconButton` fantasma alineadas a la
  derecha; en móvil, filas como lista (avatar, nombre, etiqueta).
- **Crear = modal.** Las altas (usuario, invitación, token…) se hacen en `CleanModal`, no en paneles
  dentro de la página. Campos en rejilla de 2 columnas; elección con `CheckList`, `Segmented` o `CheckRow`;
  pie con *Cancelar* (fantasma) y acción principal (tinta). El foco va al primer campo (`data-autofocus`).
- **Secretos que se muestran una vez** (enlaces de invitación, tokens): se enseñan en el propio modal tras
  crearlos, con botón *Copiar* y confirmación si se intenta cerrar sin copiar.
- **Errores en modales largos:** desplazar el error a la vista al aparecer.
- **Detalle de una fila:** botón fantasma con chevron que despliega un bloque bajo la fila (p. ej. webhook
  y entregas de un token), en lugar de `<details>` o enlaces de texto.
- **Estados vacíos:** icono en círculo `slate-100`, una frase y una acción.
- **Destructivo:** el botón de borrar es fantasma gris y se vuelve `rose` al pasar el ratón; siempre con
  confirmación.

## 9. Accesibilidad

- Contraste mínimo AA: no usar `slate-400` para texto que haya que leer (solo metadatos secundarios).
- Todo botón solo-icono lleva `aria-label`.
- Pestañas con `role="tablist"` / `aria-selected`; segmentados y listas con ✓ como `radiogroup`.
- El color nunca es la única señal: las etiquetas siempre llevan texto.

## 10. Migración

1. Piloto: `/app/users` ✅
2. `/app/connections` ✅ · `/app/api-tokens` ✅
3. Proyectos ✅ (listado, cabecera y pestañas del proyecto, modales del módulo). Las piezas propias del módulo
   (`ModalShell`, `ModalActions`, `FieldLabel`, `Avatar`, `PriorityBadge`, `SegmentedControl` en
   `features/projects/project/shared.tsx`) ya siguen esta guía; el cronograma (Gantt) conserva su densidad.
4. Tareas ✅ (`/tasks`: pestañas rápidas con contador, filtros en la tarjeta, tablero, lista, barra de
   selección múltiple; detalle de tarea y modal de nueva tarea).
5. CRM ✅ (`/crm`: KPI con icono neutro, pestañas con contador, buscador y barra del pipeline en la tarjeta,
   tablero, lista, previsión, modales de oportunidad/empresa/contacto/actividad; ficha de empresa).
6. Cotizaciones ✅ (listado con pipeline y tabla, detalle y formulario).
7. Finanzas ✅ (`/finance`: cobros y pagos, pestañas con contador, filtros en tarjeta, modales de cuentas y pagos).
8. Caja ✅ (`/cash`: movimientos, categorías, cuentas y automatización; modales de alta).
9. Dashboard ✅ (`/app`: cabecera con fecha, KPIs neutros, franja de finanzas, proyectos con etiquetas pastel y gráficas; sin mayúsculas ni colores sueltos).
10. Resto del panel ✅: Calendario, Facturación, Rentabilidad, Reportes, Contratos recurrentes, Bóveda, Wiki, Briefs, NPS, Soporte, Plantillas, Papelera, Configuración y la ficha de empresa del CRM. También las piezas internas de tareas (checklists, adjuntos, selector de responsable) y el visor de actas.
11. Páginas públicas ✅ (brief y NPS: misma base neutra, tarjetas de borde fino, etiquetas pastel y acción principal en tinta).
12. No quedan páginas del panel sin migrar. Siguiente paso: unificar los componentes compartidos antiguos
   (`components/ui.tsx`) cuando ningún módulo dependa de ellos.
