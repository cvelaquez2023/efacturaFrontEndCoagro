# Backend: aprobar Cobros y Devoluciones desde la web

**Para:** quien mantiene `efacturaBackendCoagro` (y la app móvil, parte 4).
**Objetivo:** que en la web (Documentos → Cobros y Documentos → Devoluciones) se pueda **aprobar** un recibo de cobro
o una nota de crédito, y que el vendedor vea el cambio de estado en la app al sincronizar.

La web ya está lista: llama a los endpoints de la parte 2 con este formato exacto. Cuando esto esté en el servidor,
en el frontend se cambia `APROBACION_DISPONIBLE = true` en `cobros-api.service.ts` y `nota-credito-api.service.ts`.

> Decisión de diseño: **no** se agregan columnas a `alCXC_ENC_DEP` ni a `alFAC_ENC_DEV`. Las usan las vistas
> `V_LIQUIDACION_AGENTE` y `ReporteVisitas`, y los procesos de carga al ERP. Además `DOC_PRO` ya significa
> "aplicado en el ERP" y no debe reutilizarse. La aprobación va en una tabla nueva y se une con `OUTER APPLY`.

---

## 1. SQL (correr una vez en COAGRO2)

```sql
/* Aprobaciones desde la web de recibos de cobro (R) y notas de credito (N). */
CREATE TABLE COAGRO2.erpadmin.FR_APROBACION_DOC (
  ID               int IDENTITY(1,1) NOT NULL CONSTRAINT PK_FR_APROBACION_DOC PRIMARY KEY,
  TIPO             char(1)      NOT NULL CONSTRAINT CK_FR_APROBACION_DOC_TIPO CHECK (TIPO IN ('R', 'N')),
  -- R: recibo (alCXC_ENC_DEP).  CONSEC_DEP es la llave; NUM_DEP solo para leerlo facil.
  CONSEC_DEP       int          NULL,
  -- N: nota de credito (alFAC_ENC_DEV), llave COD_CIA + COD_ZON + NUM_DEV.
  COD_CIA          varchar(10)  NULL,
  COD_ZON          varchar(4)   NULL,
  NUM_DOC          varchar(50)  NOT NULL,   -- NUM_DEP (R) o NUM_DEV (N)
  APROBADO_POR     varchar(50)  NOT NULL,
  FECHA_APROBACION datetime     NOT NULL CONSTRAINT DF_FR_APROBACION_DOC_FECHA DEFAULT (GETDATE()),
  CONSTRAINT CK_FR_APROBACION_DOC_LLAVE CHECK (
    (TIPO = 'R' AND CONSEC_DEP IS NOT NULL) OR
    (TIPO = 'N' AND COD_CIA IS NOT NULL AND COD_ZON IS NOT NULL))
);

-- Un documento se aprueba una sola vez.
CREATE UNIQUE INDEX UX_FR_APROBACION_DOC_RECIBO ON COAGRO2.erpadmin.FR_APROBACION_DOC (CONSEC_DEP)
  WHERE TIPO = 'R';
CREATE UNIQUE INDEX UX_FR_APROBACION_DOC_NC ON COAGRO2.erpadmin.FR_APROBACION_DOC (COD_CIA, COD_ZON, NUM_DOC)
  WHERE TIPO = 'N';
```

---

## 2. Endpoints web

### 2.1 `controllers/fr/deposito.js`

**a) Reemplazar la constante `SELECT_ENCABEZADO` completa** (agrega la aprobación al listado y al detalle):

```js
const SELECT_ENCABEZADO = `
  SELECT E.CONSEC_DEP, LTRIM(RTRIM(E.NUM_DEP)) AS NUM_DEP,
         LTRIM(RTRIM(E.COD_CIA)) AS COD_CIA, LTRIM(RTRIM(E.COD_BCO)) AS COD_BCO,
         LTRIM(RTRIM(E.CTA_BCO)) AS CTA_BCO, LTRIM(RTRIM(C.NOM_CTA)) AS NOM_CTA,
         ISNULL(E.MON_DEP, 0) AS MON_DEP, CONVERT(varchar(19), E.FEC_DEP, 120) AS FEC_DEP,
         LTRIM(RTRIM(E.IND_MON)) AS IND_MON, LTRIM(RTRIM(E.NOTAS)) AS NOTAS,
         ISNULL(LTRIM(RTRIM(E.DOC_PRO)), 'N') AS DOC_PRO, LTRIM(RTRIM(E.HandHeld)) AS HANDHELD,
         ISNULL(T.LINEAS, 0) AS LINEAS,
         ISNULL(T.TOTAL_EFE, 0) AS TOTAL_EFE, ISNULL(T.TOTAL_CHE, 0) AS TOTAL_CHE,
         ISNULL(T.TOTAL_DEP, 0) AS TOTAL_DEP, ISNULL(T.TOTAL_TRA, 0) AS TOTAL_TRA,
         CASE WHEN AP.FECHA_APROBACION IS NULL THEN 'N' ELSE 'S' END AS APROBADO,
         AP.APROBADO_POR, CONVERT(varchar(19), AP.FECHA_APROBACION, 120) AS FECHA_APROBACION
    FROM COAGRO2.erpadmin.alCXC_ENC_DEP E
    LEFT JOIN COAGRO2.erpadmin.alCXC_CTA_BCO C
      ON C.COD_CIA = E.COD_CIA AND C.COD_BCO = E.COD_BCO AND C.CTA_BCO = E.CTA_BCO
    OUTER APPLY (SELECT COUNT(*) AS LINEAS,
                        SUM(ISNULL(D.MON_EFE, 0)) AS TOTAL_EFE, SUM(ISNULL(D.MON_CHE, 0)) AS TOTAL_CHE,
                        SUM(ISNULL(D.MON_DEP, 0)) AS TOTAL_DEP, SUM(ISNULL(D.MON_TRA, 0)) AS TOTAL_TRA
                   FROM COAGRO2.erpadmin.alCXC_DET_DEP D
                  WHERE D.NUM_DEP = E.NUM_DEP AND D.CTA_BCO = E.CTA_BCO) T
    ${APROBACION_RECIBO}`;
```

y **antes** de ella agregar:

```js
// Aprobacion desde la web (erpadmin.FR_APROBACION_DOC, TIPO 'R'), alias AP.
const APROBACION_RECIBO = `
  OUTER APPLY (SELECT TOP 1 A.APROBADO_POR, A.FECHA_APROBACION
                 FROM COAGRO2.erpadmin.FR_APROBACION_DOC A
                WHERE A.TIPO = 'R' AND A.CONSEC_DEP = E.CONSEC_DEP) AP`;
```

**b) En `FROM_DOCUMENTOS`** agregar `${APROBACION_RECIBO}` al final:

```js
const FROM_DOCUMENTOS = `
  FROM COAGRO2.erpadmin.alCXC_DET_DEP D
  JOIN COAGRO2.erpadmin.alCXC_ENC_DEP E ON E.NUM_DEP = D.NUM_DEP AND E.CTA_BCO = D.CTA_BCO
  LEFT JOIN COAGRO2.erpadmin.alCXC_CTA_BCO C
    ON C.COD_CIA = E.COD_CIA AND C.COD_BCO = E.COD_BCO AND C.CTA_BCO = E.CTA_BCO
  ${datosDelDocumento("E.COD_CIA")}
  ${APROBACION_RECIBO}`;
```

y en el `SELECT` de `getDocumentosPagados`, después de `... AS MONTO_PAGADO`, agregar:

```js
                ,CASE WHEN AP.FECHA_APROBACION IS NULL THEN 'N' ELSE 'S' END AS APROBADO,
                AP.APROBADO_POR, CONVERT(varchar(19), AP.FECHA_APROBACION, 120) AS FECHA_APROBACION
```

**c) Nuevo handler** (y exportarlo en `module.exports`):

```js
const { usuarioActual } = require("../../utils/alcanceFr");

// PUT /fr/deposito/:consecDep/aprobar   body { aprobado: "S" }
// Aprueba el recibo completo. Idempotente: si ya estaba aprobado, responde success con la aprobacion existente.
const aprobarDeposito = async (req, res) => {
  try {
    const consecDep = texto(req.params.consecDep);
    if (!/^\d+$/.test(consecDep)) {
      return res.send({ result: {}, success: false, errors: ["consecDep debe ser un numero"] });
    }
    if (texto(req.body && req.body.aprobado).toUpperCase() !== "S") {
      return res.send({ result: {}, success: false, errors: ['Envie { "aprobado": "S" }'] });
    }
    const [recibo] = await sequelize.query(
      `SELECT CONSEC_DEP, LTRIM(RTRIM(NUM_DEP)) AS NUM_DEP FROM COAGRO2.erpadmin.alCXC_ENC_DEP WHERE CONSEC_DEP = :consecDep`,
      { replacements: { consecDep: Number(consecDep) }, type: QueryTypes.SELECT }
    );
    if (!recibo) {
      return res.send({ result: {}, success: false, errors: [`No existe el deposito ${consecDep}`] });
    }
    await sequelize.query(
      `IF NOT EXISTS (SELECT 1 FROM COAGRO2.erpadmin.FR_APROBACION_DOC WHERE TIPO = 'R' AND CONSEC_DEP = :consecDep)
         INSERT INTO COAGRO2.erpadmin.FR_APROBACION_DOC (TIPO, CONSEC_DEP, NUM_DOC, APROBADO_POR)
         VALUES ('R', :consecDep, :numDep, :usuario)`,
      { replacements: { consecDep: recibo.CONSEC_DEP, numDep: recibo.NUM_DEP, usuario: usuarioActual(req) } }
    );
    const [encabezado] = await sequelize.query(`${SELECT_ENCABEZADO} WHERE E.CONSEC_DEP = :consecDep`, {
      replacements: { consecDep: recibo.CONSEC_DEP },
      type: QueryTypes.SELECT,
    });
    res.send({ result: encabezado, success: true, errors: [] });
  } catch (error) {
    console.log(error);
    res.send({ result: {}, success: false, errors: ["Error al aprobar el deposito"] });
  }
};
```

### 2.2 `routes/fr/deposito.js`

```js
const { getDepositos, getDeposito, getDocumentosPagados, aprobarDeposito } = require("../../controllers/fr/deposito");
// ...
router.put("/:consecDep/aprobar", authMiddleware, checkRol(["Admin", "Fr", "Supervisor"]), aprobarDeposito);
```

### 2.3 `controllers/fr/notaCredito.js`

**a) Reemplazar `SELECT_ENC`:**

```js
const SELECT_ENC = `
  SELECT ${COLUMNAS_SELECT}, C.NOM_CLT AS CLIENTE_NOMBRE, R.DESCRIPCION AS RUTA_DESCRIPCION,
         CASE WHEN AP.FECHA_APROBACION IS NULL THEN 'N' ELSE 'S' END AS APROBADO,
         AP.APROBADO_POR, CONVERT(varchar(19), AP.FECHA_APROBACION, 120) AS FECHA_APROBACION
    FROM COAGRO2.erpadmin.alFAC_ENC_DEV E
    OUTER APPLY (SELECT TOP 1 NOM_CLT FROM COAGRO2.erpadmin.cliente WHERE COD_CLT = E.COD_CLT) C
    OUTER APPLY (SELECT TOP 1 DESCRIPCION FROM COAGRO2.erpadmin.RUTA_RT WHERE RUTA = E.COD_ZON) R
    OUTER APPLY (SELECT TOP 1 A.APROBADO_POR, A.FECHA_APROBACION
                   FROM COAGRO2.erpadmin.FR_APROBACION_DOC A
                  WHERE A.TIPO = 'N' AND A.COD_CIA = E.COD_CIA AND A.COD_ZON = E.COD_ZON
                    AND A.NUM_DOC = E.NUM_DEV) AP`;
```

**b) Nuevo handler** (y exportarlo):

```js
const { usuarioActual } = require("../../utils/alcanceFr");

// PUT /fr/notaCredito/:cia/:ruta/:notaCredito/aprobar   body { aprobado: "S" }   (idempotente)
const aprobarNotaCredito = async (req, res) => {
  try {
    const { cia, ruta, notaCredito } = req.params;
    if (String((req.body && req.body.aprobado) || "").trim().toUpperCase() !== "S") {
      return res.send({ result: {}, success: false, errors: ['Envie { "aprobado": "S" }'] });
    }
    const replacements = { cia, ruta, notaCredito };
    const [existe] = await sequelize.query(
      `SELECT 1 AS X FROM COAGRO2.erpadmin.alFAC_ENC_DEV
        WHERE COD_CIA = :cia AND COD_ZON = :ruta AND NUM_DEV = :notaCredito`,
      { replacements, type: QueryTypes.SELECT }
    );
    if (!existe) {
      return res.send({ result: {}, success: false, errors: ["La nota de credito no existe"] });
    }
    await sequelize.query(
      `IF NOT EXISTS (SELECT 1 FROM COAGRO2.erpadmin.FR_APROBACION_DOC
                       WHERE TIPO = 'N' AND COD_CIA = :cia AND COD_ZON = :ruta AND NUM_DOC = :notaCredito)
         INSERT INTO COAGRO2.erpadmin.FR_APROBACION_DOC (TIPO, COD_CIA, COD_ZON, NUM_DOC, APROBADO_POR)
         VALUES ('N', :cia, :ruta, :notaCredito, :usuario)`,
      { replacements: { ...replacements, usuario: usuarioActual(req) } }
    );
    const [encabezado] = await sequelize.query(
      `${SELECT_ENC} WHERE E.COD_CIA = :cia AND E.COD_ZON = :ruta AND E.NUM_DEV = :notaCredito`,
      { replacements, type: QueryTypes.SELECT }
    );
    res.send({ result: conMotivo(encabezado), success: true, errors: [] });
  } catch (error) {
    console.log(error);
    res.send({ result: {}, success: false, errors: ["Error al aprobar la nota de credito"] });
  }
};
```

### 2.4 `routes/fr/notaCredito.js`

```js
const { getNotasCredito, getNotaCredito, aprobarNotaCredito } = require("../../controllers/fr/notaCredito");
// ...
router.put("/:cia/:ruta/:notaCredito/aprobar", authMiddleware, checkRol(["Admin", "Fr", "Supervisor"]), aprobarNotaCredito);
```

---

## 3. Sincronización a la app

### 3.1 `controllers/fr/sync.js` (junto a `getSyncDescuentos`, y agregarlo a `module.exports`)

```js
//
// GET /fr/sync/aprobaciones   (header Authorization: Bearer <token movil>)
// Estado de aprobacion (desde la web) de los recibos de cobro de ESTA handheld y de las notas de
// credito de SUS rutas, de los ultimos 60 dias. Solo vienen los aprobados: lo que no venga, sigue
// pendiente. La app reemplaza su lista de aprobaciones con lo recibido.
//
// result: {
//   recibos:      [{ CONSEC_DEP, NUM_DEP, APROBADO_POR, FECHA_APROBACION }],
//   notasCredito: [{ COD_CIA, COD_ZON, NUM_DEV, APROBADO_POR, FECHA_APROBACION }]
// }
// FECHA_APROBACION como texto 'YYYY-MM-DD HH:mm:ss'.
const getSyncAprobaciones = async (req, res) => {
  try {
    const rutas = req.mobile.codigosRuta.length ? req.mobile.codigosRuta : ["--"];
    const [recibos, notasCredito] = await Promise.all([
      sequelize.query(
        `SELECT E.CONSEC_DEP, LTRIM(RTRIM(E.NUM_DEP)) AS NUM_DEP, A.APROBADO_POR,
                CONVERT(varchar(19), A.FECHA_APROBACION, 120) AS FECHA_APROBACION
           FROM COAGRO2.erpadmin.FR_APROBACION_DOC A
           JOIN COAGRO2.erpadmin.alCXC_ENC_DEP E ON E.CONSEC_DEP = A.CONSEC_DEP
          WHERE A.TIPO = 'R' AND E.HandHeld = :handheld
            AND E.FEC_DEP >= DATEADD(day, -60, CAST(GETDATE() AS date))
          ORDER BY E.FEC_DEP DESC`,
        { replacements: { handheld: req.mobile.handheld }, type: QueryTypes.SELECT }
      ),
      sequelize.query(
        `SELECT LTRIM(RTRIM(E.COD_CIA)) AS COD_CIA, LTRIM(RTRIM(E.COD_ZON)) AS COD_ZON,
                LTRIM(RTRIM(E.NUM_DEV)) AS NUM_DEV, A.APROBADO_POR,
                CONVERT(varchar(19), A.FECHA_APROBACION, 120) AS FECHA_APROBACION
           FROM COAGRO2.erpadmin.FR_APROBACION_DOC A
           JOIN COAGRO2.erpadmin.alFAC_ENC_DEV E
             ON E.COD_CIA = A.COD_CIA AND E.COD_ZON = A.COD_ZON AND E.NUM_DEV = A.NUM_DOC
          WHERE A.TIPO = 'N' AND E.COD_ZON IN (:rutas)
            AND E.FEC_DEV >= DATEADD(day, -60, CAST(GETDATE() AS date))
          ORDER BY E.FEC_DEV DESC`,
        { replacements: { rutas }, type: QueryTypes.SELECT }
      ),
    ]);
    res.send({ result: { recibos, notasCredito }, success: true, errors: [] });
  } catch (error) {
    console.log(error);
    res.send({ result: {}, success: false, errors: ["Error al preparar la sincronizacion de aprobaciones"] });
  }
};
```

### 3.2 `routes/fr/sync.js`

```js
// en el require de controllers/fr/sync: agregar getSyncAprobaciones
router.get("/aprobaciones", getSyncAprobaciones);
```

y agregar `/aprobaciones` a la lista de rutas del comentario del inicio del archivo.

---

## 4. App móvil

1. En cada sincronización llamar `GET /fr/sync/aprobaciones` (junto con las demás descargas).
2. Guardar `recibos` y `notasCredito` en una tabla local de aprobaciones, **reemplazándola completa** cada vez.
3. En la lista de **cobros/recibos** de la app: si el `NUM_DEP` está en `recibos` → mostrar **"Aprobado"** con
   la fecha; si no → **"Pendiente de aprobación"**.
4. En la lista de **devoluciones / notas de crédito**: igual con `NUM_DEV` + `COD_ZON`.

---

## 5. Pruebas

1. Correr el SQL. Debe crearse `erpadmin.FR_APROBACION_DOC` vacía.
2. `GET /fr/deposito?desde=2026-12-01&hasta=2026-12-02` → cada fila trae `APROBADO: "N"`.
3. `PUT /fr/deposito/<CONSEC_DEP>/aprobar` con `{ "aprobado": "S" }` → `success: true`, `APROBADO: "S"`,
   `APROBADO_POR` = correo del usuario. Repetirlo → sigue `success: true` (no duplica).
4. `GET /fr/deposito/documentos` → las líneas de ese recibo traen `APROBADO: "S"`.
5. `PUT /fr/notaCredito/<COD_CIA>/<COD_ZON>/<NUM_DEV>/aprobar` → igual que el punto 3. Ejemplo con datos de hoy:
   la nota **RBV-NOT0001** de la ruta **RBV**.
6. Con el token de la handheld de esa ruta, `GET /fr/sync/aprobaciones` → aparece el recibo / la nota aprobados.
   Con el token de otra handheld no deben aparecer.
7. En la web, con `APROBACION_DISPONIBLE = true`, el botón ✔ de Cobros y Devoluciones aprueba y la columna
   "Aprobación" cambia a "Aprobado".
