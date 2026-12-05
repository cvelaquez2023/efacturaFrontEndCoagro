# Endpoints que faltan en el backend

Fecha de la revisión: 2026-12-03. Se revisó el backend en la rama `develop`, que es igual a `origin/develop`. Se buscó lo mismo en `origin/main` y `origin/mergeMain`.

## Cómo se hizo

1. Se cargó el router de Express y se listaron las **329 rutas** que existen (método + ruta).
2. Se cruzaron contra **todas las llamadas HTTP del frontend**: unas 285 llamadas en 81 servicios.
3. Se revisaron todas las pantallas que todavía usan datos de ejemplo o dicen "pendiente backend".

Resultado por módulo del menú:

| Módulo del menú | Estado |
|---|---|
| Clientes-DTEs | Completo: todas sus llamadas existen en el backend. |
| Proveedores-DTEs | Completo. |
| Metas | Completo. |
| Usuarios | Falta **editar usuario** (cambiar rol, nombre, activo, contraseña). Ver §1.1. |
| Facturación de Rutas | Faltan **2 aprobaciones**, **1 escritura** y varios reportes o pantallas que hoy muestran datos de ejemplo. Ver §1 y §2. |
| Contingencia | El menú tiene una sola opción que no abre ninguna pantalla. El backend sí tiene `POST /envioMH/contingencia`, así que lo que falta es la pantalla. Ver §3. |

---

## 1. Prioridad alta: botones que ya existen en la web y no funcionan

> **Actualización:** §1.1, §1.2 y §1.3 ya están en `develop` y `main` (PR #42 y #43), y la web ya los usa.
>
> - Las columnas `APROBADO` ya existen en `alCXC_ENC_DEP` y `alFAC_ENC_DEV`.
> - **Falta reiniciar o publicar el backend en 192.168.7.3:** `PUT /auth/usuario/:id` todavía responde "Cannot PUT".
> - En la web, solo el usuario 6 ve el módulo Usuarios (`USUARIOS_ADMINISTRAN_ROLES` en `src/app/config/roles-usuario.ts`). El backend sigue aceptando a cualquier Admin. Si se quiere que también lo valide el servidor, hay que agregar esa misma regla en `controllers/usuarioWeb.js`.

En estos casos la pantalla está terminada y solo espera el endpoint. Cuando esté publicado, se activa sin más cambios en el frontend, o cambiando un interruptor.

### 1.1 Editar usuario y asignar rol: `PUT /auth/usuario/:id`

- **Para qué:** en Usuarios → Listar Usuarios, el lápiz cambia el rol (Admin / Supervisor / FAC), el nombre, si está activo y, opcionalmente, la contraseña. Hoy solo se puede listar y crear usuarios, así que a un usuario existente no se le puede cambiar el rol.
- **Quién lo usa:** solo Admin, y solo sobre usuarios de su misma empresa.
- **Detalle y código listo para pegar:** [`docs/fr/backend-editar-usuario.md`](fr/backend-editar-usuario.md).
- **Frontend:** ya llama a esta ruta, no hay que cambiar nada.

### 1.2 Aprobar cobro: `PUT /fr/deposito/:consecDep/aprobar`

- **Para qué:** en Facturación de Rutas → Documentos → Cobros, el botón ✔ marca el cobro como aprobado por el supervisor.
- **Cuerpo:** `{ "aprobado": "S" }`. Es idempotente.
- **Detalle, SQL y código:** [`docs/fr/backend-aprobacion-cobros-devoluciones.md`](fr/backend-aprobacion-cobros-devoluciones.md), §1, §2.1 y §2.2. Lleva una tabla nueva de aprobaciones; no se tocan `alCXC_ENC_DEP` ni las vistas del ERP.
- **Frontend:** poner `APROBACION_DISPONIBLE = true` en `src/app/modules/fr/documentos/cobros/cobros-api.service.ts`.

### 1.3 Aprobar devolución: `PUT /fr/notaCredito/:cia/:ruta/:notaCredito/aprobar`

- **Para qué:** en Facturación de Rutas → Documentos → Devoluciones, el botón ✔ aprueba la nota de crédito.
- **Cuerpo:** `{ "aprobado": "S" }`. Es idempotente.
- **Detalle:** el mismo documento, §2.3 y §2.4. El §3 trae el endpoint de sincronización para que la app vea qué quedó aprobado.
- **Frontend:** poner `APROBACION_DISPONIBLE = true` en `src/app/modules/fr/documentos/devoluciones/service/nota-credito-api.service.ts`.

### 1.4 Guardar o corregir coordenadas de clientes: `POST /fr/clienteUbicacion` y `PUT /fr/clienteUbicacion/:ruta/:cliente`

- **Para qué:** Procesos → Carga Ubicaciones de Clientes, y corregir coordenadas mal tomadas. Hoy hay clientes con la coordenada a 14 km o 30 km de su ubicación real (por ejemplo 05052 y 07818). Hoy solo existen los `GET`; la app escribe las coordenadas por la sincronización, pero desde la web no se puede.
- **Cuerpo:** `{ ruta, cliente, latitud, longitud, altitud? }`. Para una carga masiva conviene aceptar también un arreglo.
- **Recomendado:** agregar a `CLIENTE_UBICACION` una columna `FECHA_ACT` (datetime, `DEFAULT GETDATE()`) y actualizarla en cada escritura, también en la sincronización. Así el reporte puede mostrar **cuándo** se tomó cada coordenada; es lo que pidió Jenny para saber si está actualizando.
- **Frontend:** hoy el botón Procesar solo simula. Cuando exista el endpoint se conecta.

---

## 2. Prioridad media: pantallas de Facturación de Rutas con datos de ejemplo

Estas pantallas están en el menú pero muestran **datos inventados**. Para cada una:
- Hay que decidir si de verdad se va a usar.
- Si no, conviene **quitarla del menú** para no confundir; eso es un cambio de frontend.

Todas son de solo lectura (`GET`), salvo donde se indica.

| # | Pantalla (menú) | Endpoint propuesto | Qué debe devolver | Notas |
|---|---|---|---|---|
| 2.1 | Reportes → **Documentos No Cargados** | `GET /fr/reporte/documentosNoCargados?desde&hasta&ruta` | Documentos que la app envió pero que **no** se cargaron al ERP (`DOC_PRO <> 'S'`): pedidos, devoluciones, cobros y depósitos. Campos: tipoDocumento, ruta, rutero, consecutivo, cliente, fechaDocumento, fechaSincronizacion. | Muy útil para soporte diario. |
| 2.2 | Reportes → **Documentos Generados en FR** | `GET /fr/reporte/documentosGenerados?desde&hasta&ruta` | Todos los documentos generados por la app en el rango: tipoDocumento, consecutivo, cliente, fecha, monto. | Se puede armar con UNION de pedidos, notas de crédito, recibos y depósitos. |
| 2.3 | Reportes → **Liquidación de Agentes** | `GET /fr/reporte/liquidacionAgente?fecha&ruta` | Por agente y día: ventas de contado, crédito, cobros, depósitos y diferencia por liquidar; además el detalle por documento (tipo, consecutivo, cliente, monto). | Es el cuadre diario del vendedor. |
| 2.4 | Administración → **Dashboard General** | `GET /fr/dashboard?desde&hasta` | KPIs (ventas, pedidos, visitas, efectividad, cobros) y ranking por ruta (ruta, agente, visitas, vendido). | Se puede calcular con tablas existentes. |
| 2.5 | Procesos → **Cierre de Jornada** | `GET /fr/jornada?fecha` y `POST /fr/jornada/:ruta/cerrar` | Por ruta: visitas realizadas, total vendido y total cobrado; el `POST` marca la jornada como cerrada. | Requiere definir qué significa "cerrar" para la operación, por ejemplo bloquear documentos de ese día. |
| 2.6 | Administración → **Metas de Venta y Cobro** | `GET /fr/metaVentaCobro?mes` | Por agente y ruta: meta de venta, venta actual, meta de cobro, cobro actual. | El módulo **Metas** ya cubre metas de venta. Opción: quitar esta pantalla y usar Metas. |
| 2.7 | Administración → **Sugeridos de Venta** y **Asignación de Sugeridos** | CRUD `/fr/sugeridoVenta` y `/fr/sugeridoVentaCliente`, más `GET /fr/sync/sugeridos` | Listas de productos sugeridos y a qué cliente se asignan. | Necesita tablas nuevas, y la app tiene que mostrarlos. Hoy la sincronización no los envía. Solo si se van a usar. |
| 2.8 | Reportes → **Ventas en Consignación** y Monitoreo → pestañas **Consignaciones**, **Garantías**, **Traspasos** | `GET /fr/consignacion`, `GET /fr/garantia`, `GET /fr/traspaso` | Los documentos de ese tipo. | **Solo si la app genera esos documentos.** Hoy la sincronización no recibe ninguno de los tres. Si no se usan, se quitan del menú. |
| 2.9 | Procesos → **Carga ERP** y **Carga Handheld** (sección "programar carga automática") | `GET /fr/cargaProgramada` y `PUT /fr/cargaProgramada` | Hora o frecuencia de la carga automática por tipo. | Necesita un job en `cron/`. La carga manual **sí** funciona hoy. |
| 2.10 | Procesos → cargas (historial) | `GET /fr/carga/bitacora?desde&hasta` | Historial de cargas ejecutadas: tipo, usuario, fecha, resultado y registros. | Hoy el historial solo dura mientras la página está abierta. |
| 2.11 | Rutas → **Asignación de Rutas** (selector de Compañía) | `GET /fr/compania` | Lista de compañías: código y nombre, por ejemplo CINCOH y COAGRO. | Hoy la lista está fija en el código. Es un catálogo pequeño. |

---

## 3. Se puede resolver solo con frontend (no requiere backend)

Lo dejo anotado para que nadie lo pida al backend por error.

- **Procesos → ConfiguracionHH** (copiar la configuración de una handheld a otras): el backend ya tiene CRUD completo en `/fr/configHh`. Falta conectar la pantalla, que hoy solo simula.
- **Rutas → Detalle de Ruta → Consecutivos por compañía:** el backend ya tiene CRUD en `/fr/rutaConsecutRt`. Falta conectar la pantalla, que hoy guarda solo en memoria. *Los correlativos quedaron en pausa por decisión del negocio.*
- **Contingencia:** el backend tiene `POST /envioMH/contingencia` (Admin y Supervisor). Falta construir la pantalla; la opción del menú hoy no abre nada.

---

## 4. Módulos viejos, fuera del menú: no hacer nada

Hay unas 120 llamadas del frontend a rutas `/AS/*`, `/CI/*`, `/CG/*` y `/ERPADMIN/*` que **no existen** en este backend. Son módulos antiguos (tablas generales, inventario, contabilidad) que apuntaban a otra API y **no aparecen en el menú**, así que no afectan a los usuarios.

No hace falta crear esos endpoints. Más adelante se puede limpiar ese código del frontend.

---

## Resumen para priorizar

1. **Esta semana:** §1.1 editar usuario, §1.2 aprobar cobro, §1.3 aprobar devolución. Ya tienen documento con código; las pantallas están listas.
2. **Siguiente:** §1.4 coordenadas, §2.1 Documentos No Cargados y §2.3 Liquidación de Agentes, que son los de más uso diario.
3. **Decidir con negocio si se usan**, y si no, quitarlos del menú: §2.4 a §2.11.
