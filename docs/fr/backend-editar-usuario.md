# Backend: editar usuario (rol, nombre, activo, contraseña)

## Por qué

En **Usuarios → Listar Usuarios**, el lápiz abre el diálogo de edición. Hoy el backend no tiene ninguna ruta para actualizar `dte.dbo.usuario`; solo existen `GET /auth/listarUsuario` y `POST /auth/register`. Por eso a un usuario existente no se le puede cambiar el rol.

El frontend ya llama a la ruta de abajo. Mientras no exista, el diálogo muestra: *"El servidor todavía no permite editar usuarios (falta publicar PUT /auth/usuario en el backend)."*

## Contrato

`PUT /api/v1/auth/usuario/:id`. Requiere `authMiddleware` y `checkRol(["Admin"])`.

```json
{ "nombres": "JUAN PEREZ", "rol": "Supervisor", "activo": true, "password": "opcional" }
```

- `rol` debe ser uno de `Admin`, `Supervisor`, `FAC` o `RUTA`. Cualquier otro valor se rechaza.
- `password` es opcional. Si viene vacío o no viene, se conserva la contraseña actual. Si viene, se guarda con `encrypt()`, igual que en `registerCtrl`.
- Solo se actualizan usuarios de la misma `empresa` que el Admin.
- Un Admin no puede quitarse su propio rol Admin ni desactivarse a sí mismo; así no se queda la empresa sin administrador.
- El correo no se edita.

Respuesta con el formato de siempre:

- Éxito: `{ "success": true, "result": { "usuario_id": 12 }, "errors": [] }`
- Error: `{ "success": false, "result": {}, "errors": ["mensaje"] }`

## Código sugerido

En `routes/auth.js`:

```js
router.put("/usuario/:id", authMiddleware, checkRol(["Admin"]), editarUsuario);
```

En `controllers/auth.js`, y exportarlo:

```js
const ROLES_VALIDOS = ["Admin", "Supervisor", "FAC", "RUTA"];

const editarUsuario = async (req, res) => {
  try {
    const admin = req.cliente[0];
    const id = Number(req.params.id);
    const { nombres, rol, activo, password } = req.body;

    if (!id) return res.send({ result: {}, success: false, errors: ["Usuario inválido"] });
    if (!nombres || !String(nombres).trim())
      return res.send({ result: {}, success: false, errors: ["El nombre es requerido"] });
    if (!ROLES_VALIDOS.includes(rol))
      return res.send({ result: {}, success: false, errors: ["Rol no válido"] });
    if (typeof activo !== "boolean")
      return res.send({ result: {}, success: false, errors: ["El campo activo debe ser true o false"] });
    if (Number(admin.usuario_id) === id && (rol !== "Admin" || !activo))
      return res.send({ result: {}, success: false, errors: ["No puede quitarse el rol Admin ni desactivarse a sí mismo"] });

    const sets = ["nombres = UPPER(:nombres)", "rol = :rol", "activo = :activo"];
    const replacements = { id, empresa: admin.empresa, nombres: String(nombres).trim(), rol, activo: activo ? 1 : 0 };
    if (password) {
      sets.push("password = :password");
      replacements.password = await encrypt(password);
    }

    const [, filas] = await sequelize.query(
      `UPDATE dte.dbo.usuario SET ${sets.join(", ")} WHERE usuario_id = :id AND empresa = :empresa`,
      { replacements, type: QueryTypes.UPDATE }
    );
    if (!filas) return res.send({ result: {}, success: false, errors: ["No existe el usuario"] });

    res.send({ result: { usuario_id: id }, success: true, errors: [] });
  } catch (error) {
    console.log(error);
    res.send({ result: {}, success: false, errors: ["Error al actualizar el usuario"] });
  }
};
```

El cambio de rol aplica en el backend **de inmediato**, porque `middleware/session.js` lee el rol de la base en cada petición. El menú del usuario afectado se actualiza cuando cierra sesión y vuelve a entrar.

## Roles y lo que ve cada uno (referencia)

| Rol | Menú web | Backend |
|---|---|---|
| Admin | Todo | Todo |
| Supervisor | Clientes-DTEs, Facturación de Rutas | `/fr/*`, `/dte`, `/documentos`, `/envioMH` |
| FAC | Clientes-DTEs | `/dte`, `/documentos`, `/envioMH` |
| RUTA | — (solo app móvil) | `/fr/mobile`, `/fr/sync` |

El rol `Fr` aparece en varios `checkRol` de `routes/fr/*.js`, pero `routes/fr/index.js` exige `Admin` o `Supervisor` para todo `/fr`. Por eso un usuario `Fr` no puede entrar a nada y no se ofrece en el frontend. Si se quiere un rol solo de Facturación de Rutas, sin DTE, hay que agregarlo a `routes/fr/index.js`.
