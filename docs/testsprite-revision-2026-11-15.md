# Correcciones relacionadas con TestSprite — 15/11/2026

Base actualizada de `origin/develop`: `79d31b0`.

- Búsqueda sacramental: normalización simétrica de guiones/espacios en cédulas.
- Parámetros de libro/folio/asiento: no se reservan cuando el tipo solicitado no
  los usa, evitando errores de parámetros PostgreSQL.
- Detalle sacramental: apellidos del presbítero en camelCase, como espera el cliente.
- Aprobación y rechazo de constancias: bloqueo `pessimistic_write` compartido;
  lectura y escritura de aprobación dentro de la misma transacción.
- Pruebas nuevas de filtros y transiciones; mocks/expectativas de usuarios
  actualizados al listado y modelo de roles vigentes, sin cambiar esa funcionalidad.

Verificaciones:

```text
pnpm exec jest --runInBand --silent
Test Suites: 1 skipped, 37 passed, 37 of 38 total
Tests:       8 skipped, 382 passed, 390 total

pnpm exec nest build
exit 0
```

La suite omitida en esa primera ejecución necesita PostgreSQL local indicado por `TEST_DATABASE_URL`.
Adicionalmente se ejecutaron 13 comprobaciones SQL contra PostgreSQL embebido
descartable: cinco actas, cuatro variantes de identidad y cuatro tipos con
filtro de libro. No se accedió a datos de producción para esas comprobaciones.

El frontend tiene la matriz de los 20 casos del PDF y evidencia de navegador en
`SanBlas-Frontend/docs/testsprite-revision-2026-11-15.md` de su propio repositorio.
Incluye las decisiones de conservar comprobantes, fe de bautismo, duplicados y
prerrequisitos cuando TestSprite solo carecía de datos/adjuntos de prueba.

No se desplegó, no se ejecutaron migraciones en producción y no se hicieron
commits/push. ESLint todavía detecta deuda previa de tipado en consultas SQL y
mocks; no debe confundirse compilación/pruebas aprobadas con lint global aprobado.

## Ejecución posterior en Docker

Se usó un PostgreSQL 17.11 exclusivo, enlazado a `127.0.0.1:55432`, sin conexiones
a producción ni volúmenes persistentes. Se actualizaron el montaje, las migraciones
y los datos fixture de la suite antes omitida para ajustarlos al código actual,
sin modificar los requisitos de la aplicación.

Se añadieron pruebas de exportación HTTP para ambos módulos con PostgreSQL real:
Excel completo sin fechas y filtro de estado; no se limita a la página visible.

```text
TEST_DATABASE_URL local definida + pnpm exec jest --runInBand --silent
Test Suites: 38 passed, 38 total
Tests:       392 passed, 392 total
```

Además, 13 comprobaciones de consultas sacramentales pasaron contra el contenedor.
Se probaron aprobación, rechazo con auditoría y 10 carreras concurrentes mediante
repositorios reales: una sola transición confirmada por carrera y listado posterior
coherente. Para constancias se usaron tablas fixture mínimas, no una certificación
de toda la cadena de migraciones históricas.

Los esquemas de prueba se limpiaron y el contenedor exclusivo se apagó y eliminó,
sin detener contenedores ni servidores previos de otros proyectos. Se verificó que
los puertos de pruebas quedaron libres; `pnpm exec nest build` terminó con exit 0.

## Ajuste posterior: requisitos al crear y editar sacramentos

Por solicitud del usuario se exige la cadena Bautismo → Comunión → Confirmación
→ Matrimonio para la misma persona. Esto sustituye la excepción anterior que
permitía Matrimonio con solo Bautismo. Se verifica al titular del expediente;
las actas del cónyuge pueden estar en otra parroquia.

La validación se aplica en POST y PUT, incluso si el PUT solo cambia la fecha.
El detalle y las personas se verifican dentro de la misma transacción, por lo que
un rechazo revierte los cambios parciales. No se borran actas históricas inválidas:
su edición requiere registrar primero los sacramentos faltantes.

Nueva suite `src/Modules/RegistroSacramentos/prerrequisitos.postgres.spec.ts`:
nueve pruebas con migración real, PostgreSQL local y personas sintéticas.
Incluye requisitos de otra persona, creación y edición válidas, rechazo de
Matrimonio sin Confirmación, PUT sin detalle, rollback de personas/detalles y
regularización posterior. Solo usa `TEST_DATABASE_URL` local explícita.
No se ejecutaron migraciones ni modificaciones de expedientes en producción.

Verificado: 9/9 casos de la nueva suite PostgreSQL y 16/16 pruebas unitarias del
servicio. `pnpm exec nest build` completó sin errores.

Regresión completa posterior: **39 suites, 401 pruebas aprobadas** con PostgreSQL
local explícito. El contenedor descartable de este ajuste fue detenido y eliminado.

## Envío conjunto solicitado posteriormente

Nuevo `POST /Sacramentos-nuevos/lote` con DTO anidado (entre una y cuatro actas).
Conserva los guardias globales y el permiso `sacramentos` del controller.
Todas las actas deben tener un mismo titular y tipos distintos. Se ordenan por
cadena sacramental y se guardan en una sola transacción: los requisitos pueden
estar persistidos o haberse insertado antes dentro de ese lote.

Se reutiliza la misma validación de creación individual. Un error en cualquier
acta revierte personas, actas y detalles del lote, sin tocar registros previos.
El frontend muestra el faltante en un Toast y solo limpia el borrador al confirmar
el éxito. Se agregaron casos de lote completo, parcial válido, combinación con
actas previas, salto de requisitos, mezcla de titulares, duplicados y rollback.

Verificación del lote: **39 suites y 416 pruebas aprobadas** con PostgreSQL.
Los 17 casos sacramentales se reejecutaron después de serializar también las
lecturas de detalle dentro de la transacción, sin la advertencia de consultas
simultáneas de pg. TypeScript (`--noEmit`, sin borrar `dist`) aprobado.
El endpoint nuevo rechaza acceso sin sesión con HTTP 401.
El contenedor de pruebas se detuvo y eliminó; no hay despliegue ni migración nueva.
