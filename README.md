# Con100ciaElectrica

Portal de gestión para un gremio de electricistas. La aplicación incluye acceso por perfiles, catálogo de productos y servicios, presupuestos, clientes, órdenes de trabajo y agenda.

## Tecnologías

- Next.js 16 y React 19
- TypeScript
- Tailwind CSS 4
- Google Drive para persistir todas las entidades JSON

## Requisitos

- Node.js compatible con Next.js 16
- npm
- Para usar Google Drive: una cuenta de servicio de Google con acceso de edición a una carpeta de Drive

## Configuración

Creá `.env.local` en la raíz del proyecto con las variables de la plantilla `.env.example`.

```env
SESSION_SECRET=un-secreto-aleatorio-de-al-menos-32-bytes
NEXT_PUBLIC_IDLE_TIMEOUT_MINUTES=3

# Obligatorio en todos los entornos
GOOGLE_DRIVE_FILE_ID=id-de-la-carpeta-de-drive
GOOGLE_CLIENT_EMAIL=cuenta-de-servicio@proyecto.iam.gserviceaccount.com
GOOGLE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
```

- `SESSION_SECRET`: secreto utilizado para firmar los JWT de sesión con HS256. Debe tener al menos 32 bytes. Usá un valor seguro y distinto en producción.
- `NEXT_PUBLIC_IDLE_TIMEOUT_MINUTES`: minutos de inactividad antes del cierre automático. El valor predeterminado es `3`; valores no numéricos o menores que 1 también utilizan ese valor.
- `GOOGLE_DRIVE_FILE_ID`: ID de la carpeta de Drive, no el ID de un archivo.
- `GOOGLE_CLIENT_EMAIL` y `GOOGLE_PRIVATE_KEY`: credenciales de la cuenta de servicio. Configurá las tres variables de Drive en conjunto. Los saltos de línea de la clave privada pueden representarse como `\n`.

Al completar una orden se selecciona una garantía de 3, 6 o 12 meses, que queda guardada y se usa en la factura. Las órdenes completadas existentes sin un plazo guardado se migran a 3 meses al cargarse.

Google Drive es obligatorio en todos los entornos. Si falta alguna variable requerida o no se puede acceder a Drive, la operación falla explícitamente; la aplicación no usa almacenamiento local ni efímero como alternativa.

### Usuario administrador inicial

La API de administración requiere una sesión con perfil `Admin`. El código actual no implementa variables `MOCK_LOGIN_*` ni crea automáticamente un usuario inicial. Antes de usar el portal, debe existir un registro administrador válido en `usuarios.json`, creado mediante un proceso de aprovisionamiento autorizado y con la contraseña almacenada como hash bcrypt.

## Desarrollo y validaciones

```bash
npm install
npm run dev
```

Abrí [http://localhost:3000](http://localhost:3000).

```bash
npm run lint
npm run build
npm start
```

`npm run start` sirve la compilación de producción generada por `npm run build`.

## Versionado y releases

Los commits de `main` usan Conventional Commits. Release Please analiza los commits desde el estado inicial de esta configuración y abre o actualiza un PR de release cuando encuentra cambios que requieren versión. El PR actualiza `package.json`, `package-lock.json` y `CHANGELOG.md`; al integrarlo, crea el tag y la publicación de GitHub. La versión del pie del menú se lee de `package.json`.

| Tipo de commit | Ejemplo | Aumento |
|---|---|---|
| `fix:` | `fix: corregir validacion del presupuesto` | Patch (`0.1.0` → `0.1.1`) |
| `perf:` | `perf: reducir lecturas de ordenes` | Patch |
| `feat:` | `feat: agregar historial de clientes` | Minor (`0.1.0` → `0.2.0`) |
| Cambio incompatible | `feat!: cambiar el formato de la API` o pie `BREAKING CHANGE: ...` | Breaking; antes de `1.0.0`, aumenta minor |

Prefijos como `docs:`, `test:`, `refactor:`, `chore:`, `ci:`, `build:` y `style:` no generan por sí solos un release. Si alguno incluye un cambio incompatible, agregá `!` después del tipo o un pie `BREAKING CHANGE:`.

El formato es `tipo(alcance opcional): descripción`, por ejemplo `fix(auth): validar expiracion de sesion`. En GitHub debe estar habilitada la opción para que GitHub Actions pueda crear pull requests; el workflow propone la versión y no la publica hasta que se integre el PR de release.

## Inicio de sesión y permisos

- Las contraseñas se validan contra hashes bcrypt; las respuestas de usuario no exponen el hash.
- Los perfiles disponibles son `Admin` y `Operario`.
- El ABM de Perfiles administra `perfiles.json` en Google Drive; si no existe, la aplicación lo inicializa con `Admin` y `Operario`. Los perfiles personalizados habilitan opciones de menú, pero no conceden permisos administrativos de API. Los perfiles protegidos no se pueden renombrar ni eliminar; los perfiles personalizados tampoco se pueden renombrar o eliminar mientras estén asignados a usuarios o menús.
- El JWT se guarda en una cookie HttpOnly, SameSite Lax y con una duración deslizante de 12 horas. Las peticiones autenticadas renuevan la cookie cuando queda menos de la mitad de su vigencia.
- La validación consulta una caché en memoria de usuarios con vencimiento de 5 segundos. Los cambios de usuarios hechos por la API invalidan la caché en esa instancia; las demás instancias reflejan el cambio al vencer el plazo.
- La interfaz vuelve a validar la sesión periódicamente y cierra la sesión tras el tiempo de inactividad configurado.
- Cerrar sesión desde la interfaz solicita confirmación.
- El login incluye una animación de circuito durante la validación, con estados visuales diferenciados para acceso aprobado y credenciales rechazadas. La animación respeta la preferencia del sistema por movimiento reducido.
- Los modales comparten un estilo visual; sus encabezados distinguen formularios/mensajes estándar (azul), consultas y advertencias (amarillo), errores (rojo) y éxitos (verde).

## Funcionalidades

### Servicios y actualización de valores AAIERIC

Los servicios se guardan en `servicios.json` como catálogo, historial de valores, estado de la última consulta y propuestas pendientes. La consulta del PDF de AAIERIC se realiza manualmente desde Administración → Servicios, mediante **Consultar AAIERIC** o **Forzar comparación**; no hay una consulta programada. Los cambios detectados crean propuestas y no modifican precios vigentes hasta que un Admin las apruebe. La unidad extraída combina los encabezados de grupo, el encabezado de columna asociado al valor y, cuando existe, la unidad explícita del PDF (por ejemplo, `Cable subterráneo - Tierra` o `Tableros - TP Monofásicos - $ x ud.`), para distinguir filas con descripciones iguales en distintas secciones. La URL puede configurarse con `AAIERIC_SERVICES_PDF_URL`.

Desde Administración → Servicios, **Consultar AAIERIC** detecta cambios en el documento y **Forzar comparación** vuelve a comparar sus valores aunque el PDF no haya cambiado, actualizando también las propuestas pendientes para reflejar los encabezados actuales. La lista para comparar y revisar se abre en un modal únicamente después de iniciar una de estas acciones. El botón **Aceptar todos** guarda las propuestas compatibles en `servicios.json` y deja pendientes, con sus motivos, las ambiguas o conflictivas para confirmación manual. La extracción automática depende del diseño del PDF; revisá siempre descripción, unidad y precio antes de aprobar.

Los presupuestos admiten secciones separadas de productos y servicios. Las líneas guardan una copia de la descripción y el precio al momento de generar el presupuesto, por lo que las actualizaciones futuras no cambian cotizaciones existentes.

### Productos y servicios

El perfil `Admin` puede crear, consultar y editar productos y servicios. Antes de borrar un producto, la aplicación consulta sus referencias y muestra los presupuestos y órdenes de trabajo que lo utilizan. Si existe alguna referencia, el borrado se bloquea tanto en la interfaz como en la API.

La pantalla permite importar archivos Excel `.xlsx` con la hoja `Actualizador Masivo` y las columnas `SKU`, `Producto (ref.)` y `Precio actual (ref.)`. El SKU se guarda como campo del producto, separado del identificador interno. Los SKU existentes se actualizan y los nuevos se agregan; los productos que no aparecen en el archivo se conservan. La importación valida todas las filas antes de guardar y no aplica cambios si encuentra errores.

### Presupuestos

El perfil `Admin` puede crear, consultar, editar, borrar y exportar presupuestos en PDF. Un presupuesto contiene cliente, descripción, fecha, productos, cantidades, valores y total calculado a partir del catálogo.

Estados disponibles:

- `borrador`
- `enviado`
- `aceptado`
- `rechazado`

La fecha de vigencia es opcional; al vencer, los presupuestos en borrador o enviados se muestran como vencidos. Al aprobar un presupuesto con productos, se consulta el stock y se solicita confirmación antes de usarlo. Si se confirma, se descuentan las cantidades disponibles; si no alcanzan, se descuenta lo disponible y se informa cuánto falta. Si se rechaza el uso del stock, el inventario no cambia. La orden registra la cantidad tomada del stock por producto. Una vez aceptado, el presupuesto no puede editarse ni borrarse y queda como referencia de la orden.

### Clientes e historial

Los clientes se registran con nombre, apellido y teléfono, incluyendo al crear un presupuesto. La sección de clientes —solo para `Admin`— reúne el historial de presupuestos y órdenes de trabajo asociados a cada cliente.

### Órdenes de trabajo

Al aceptar un presupuesto se genera una orden asociada al cliente y al presupuesto de origen, con sus materiales y el origen de stock de cada producto. El perfil `Admin` puede asignarla a un usuario `Operario`, definir las tareas, la dirección, la fecha programada y el estado.

Estados de una orden: `pendiente`, `programada`, `en_curso`, `completada` y `cancelada`. El `Operario` ve solamente las órdenes asignadas a su usuario y puede avanzar su estado siguiendo las transiciones habilitadas por la API.

### Agenda

Los usuarios autenticados pueden consultar, crear, editar y borrar actividades con descripción, fecha, hora y duración.

### Administración de menús

El perfil `Admin` dispone de la opción **Menús** dentro del submenú **Administración**. Desde el árbol puede crear, editar y eliminar nodos, asignarles perfiles y vincularlos con las secciones disponibles de la aplicación. Los nodos se pueden reordenar o anidar mediante arrastrar y soltar. El acceso a la pantalla de administración y su API está restringido en el servidor al perfil `Admin`; los destinos de las opciones se limitan a secciones existentes.

### Usuarios del sistema

El ABM de usuarios permite registrar y modificar nombre, apellido, usuario de acceso y perfil. Las cuentas antiguas sin nombre y apellido siguen siendo válidas y se muestran temporalmente con su usuario de acceso hasta completar esos datos. Al editar, la contraseña es opcional; al cambiarla o modificar el perfil se revocan las sesiones anteriores.

## API

Las rutas de administración requieren una sesión `Admin` y responden `403` si el perfil no está autorizado. Las rutas que requieren inicio de sesión responden `401` si la sesión no es válida.

| Método y ruta | Acceso | Descripción |
|---|---|---|
| `POST /api/auth/login` | Público | Inicia sesión con usuario y contraseña. |
| `POST /api/auth/logout` | Sesión | Cierra la sesión. |
| `GET /api/auth/session` | Sesión | Valida y renueva la sesión cuando corresponde. |
| `GET /api/dashboard` | Sesión | Devuelve métricas agregadas y los próximos elementos visibles para el perfil. |
| `GET /api/menu` | Sesión | Devuelve el menú permitido para el perfil. |
| `PUT /api/menu` | Admin | Valida y guarda el árbol, los perfiles y destinos del menú. |
| `GET /api/users` | Admin | Lista usuarios y perfil, sin incluir sus hashes de contraseña. |
| `POST /api/users` | Admin | Crea un usuario con nombre, apellido y contraseña. |
| `PATCH /api/users/:idusuario` | Admin | Modifica nombre, apellido, usuario y perfil; la contraseña es opcional. |
| `DELETE /api/users/:idusuario` | Admin | Elimina un usuario. |
| `GET /api/products` | Admin | Lista productos y servicios. |
| `POST /api/products` | Admin | Crea un producto o servicio. |
| `GET /api/products/:idproducto` | Admin | Consulta las referencias de presupuestos, órdenes de trabajo y stock de un producto. |
| `PATCH /api/products/:idproducto` | Admin | Modifica un producto o servicio. |
| `DELETE /api/products/:idproducto` | Admin | Elimina solo si no tiene referencias. |
| `POST /api/products/import` | Admin | Importa un Excel `.xlsx`; actualiza productos por SKU y agrega los nuevos. |
| `GET /api/stock` | Admin | Lista las cantidades registradas y los productos del catálogo. |
| `POST /api/stock` | Admin | Registra un producto del catálogo con su cantidad disponible. |
| `PATCH /api/stock/:idproducto` | Admin | Actualiza la cantidad disponible de un producto. |
| `DELETE /api/stock/:idproducto` | Admin | Quita un producto del inventario sin eliminarlo del catálogo. |
| `GET /api/clients` | Admin | Lista clientes. |
| `POST /api/clients` | Admin | Crea un cliente. |
| `GET /api/budgets` | Admin | Lista presupuestos. |
| `POST /api/budgets` | Admin | Crea un presupuesto. |
| `PATCH /api/budgets/:idpresupuesto` | Admin | Modifica un presupuesto no aceptado. |
| `DELETE /api/budgets/:idpresupuesto` | Admin | Elimina un presupuesto solo si no tiene una orden asociada. |
| `GET /api/budgets/:idpresupuesto/export` | Admin | Descarga el presupuesto como PDF. |
| `GET /api/work-orders` | Sesión | Admin lista todas; Operario solo las asignadas a su usuario. Completa en lote órdenes faltantes de presupuestos aceptados. |
| `PATCH /api/work-orders/:id` | Sesión | Admin configura la orden; Operario actualiza el estado de una orden asignada. Para completarla requiere ambas firmas. |
| `GET /api/work-orders/:id/export` | Sesión | Descarga la factura PDF de una orden completada; Admin o técnico asignado. |
| `GET /api/calendar` | Sesión | Lista actividades de agenda. |
| `POST /api/calendar` | Sesión | Crea una actividad. |
| `PUT /api/calendar/:id` | Sesión | Modifica una actividad. |
| `DELETE /api/calendar/:id` | Sesión | Elimina una actividad. |

## Persistencia

Cada entidad se guarda como un archivo JSON en la carpeta indicada por `GOOGLE_DRIVE_FILE_ID`. Al leer una entidad cuyo archivo todavía no existe, la aplicación lo inicializa en Drive con el valor inicial correspondiente.

| Archivo | Contenido |
|---|---|
| `usuarios.json` | Usuarios, nombre, apellido y hashes bcrypt de contraseña. |
| `menu.json` | Elementos y estructura del menú. |
| `productos.json` | Catálogo de productos y servicios. |
| `stock.json` | Cantidades disponibles vinculadas a los productos por `idproducto`. |
| `clientes.json` | Datos de clientes. |
| `presupuestos.json` | Presupuestos y copia de los valores cotizados. |
| `ordenes-trabajo.json` | Órdenes, asignación, estado, materiales y firmas capturadas al completar el trabajo. |
| `calendario.json` | Actividades de agenda. |

Al leer `menu.json`, la API conserva la configuración existente y garantiza las opciones protegidas de Administración, incluido **Stock**. Los archivos JSON son adecuados para un volumen y concurrencia acotados; al crecer el uso, conviene migrar a una base de datos transaccional y establecer copias de seguridad.
