# Selva Alta Roasters — Documentación de Arquitectura, Operación y API

## 1. Resumen de Arquitectura

La plataforma integral de **Selva Alta Roasters** evoluciona el repositorio existente sin reemplazar su stack ni su identidad visual:

- **Framework**: Next.js 16.2.6 (App Router + Turbopack + `output: "standalone"`), React 19, TypeScript 5.
- **Estilos e Identidad Visual**: Tailwind CSS v4 extendiendo los tokens originales de `BRAND.md` (`#143326` verde bosque, `#FAF6F0` / `#FFFDF9` blanco crema, `#9E2A2B` rojo cereza café, tipografías `Geist Sans` y `Geist Mono`).
- **Base de Datos**: PostgreSQL 16+ mediante pool transaccional `pg` (`src/lib/db.ts`), compatible con Neon, Vercel Postgres, Docker y PostgreSQL local.
- **Migraciones Versionadas**: SQL versionado en `db/migrations/001..004_*.sql` ejecutado por `scripts/migrate.ts` y registrado en `schema_migrations`.
- **Seguridad y RBAC**:
  - Contraseñas hasheadas con `crypto.scryptSync` y verificación `crypto.timingSafeEqual`.
  - Sesiones persistidas en PostgreSQL (`sessions`) con cookies `HttpOnly`, `SameSite=Lax`, `Secure` en producción.
  - Protección optimista en `src/proxy.ts` (convención Next.js 16) + verificación estricta de sesión y roles (`ADMIN`, `SOCIO`, `OPERADOR`) en cada Server Component y cada Route Handler (`/api/admin/*`).
  - Auditoría inmutable de operaciones sensibles en `audit_logs`.
- **Integridad de Inventario y Concurrencia**:
  - Ledger inmutable `inventory_movements` protegido por trigger PostgreSQL `prevent_inventory_movement_mutation()` que impide `UPDATE` y `DELETE` sobre movimientos históricos.
  - Saldos multiubicación en `inventory_balances` con restricción `CHECK (units >= 0)` y bloqueos por fila `SELECT ... FOR UPDATE` en orden determinístico dentro de transacciones ACID.
  - Llaves de idempotencia (`idempotency_key`) para evitar dobles descuentos por solicitudes o pedidos repetidos.
  - Conciliación automática en tiempo real entre `inventory_balances` y la suma neta de `inventory_movements`.

### Separación de Capas

```text
db/migrations/             # Migraciones SQL versionadas (001 a 004)
scripts/
├── migrate.ts             # Ejecutor CLI de migraciones
└── seed.ts                # Seed operativo idempotente (200 kg / 800 bolsas, Diego y Karen, 3 kg conjuntos)
src/lib/
├── db.ts                  # Pool PostgreSQL, withTransaction(), helper sql retrocompatible
├── auth.ts                # scrypt, sesiones DB, requireAuth(), logAudit()
├── money.ts               # Aritmética exacta CLP, IVA 19% y conversión bolsas <-> kg
├── domain-errors.ts       # DomainError y mapeo consistente de errores HTTP/PostgreSQL
├── admin-page-guard.ts    # Guard de servidor para páginas /admin/*
└── services/
    ├── pricing.ts         # Política de precio único e historial inmutable
    ├── inventory.ts       # Motor multiubicación, recepción de lotes y conciliación
    ├── partners.ts        # Socios, consignaciones individuales/conjuntas, asignaciones y rendiciones
    ├── sales.ts           # Ventas B2C/B2B, pedidos pendientes vs reconocidos, transiciones de stock
    ├── crm.ts             # CRM B2B, pipeline y muestras comerciales con conversión
    ├── finances.ts        # Costos de importación por lote, gastos operacionales, IVA y rentabilidad
    ├── dashboard.ts       # KPIs y datasets de gráficos con filtros por período y aislamiento por rol
    ├── reports.ts         # Generación de reportes CSV (UTF-8 BOM) y Excel (.xlsx via ExcelJS)
    ├── users.ts           # Gestión de cuentas y lectura de auditoría
    └── public-catalog.ts  # Oferta pública (precio vigente + disponibilidad vendible sin datos internos)
```

---

## 2. Instalación y Despliegue

### Requisitos
- Node.js 20+ (probado en Node 22)
- PostgreSQL 15+ (Neon, Supabase, Docker o PostgreSQL local)

### Instalación Local Paso a Paso

1. Instalar dependencias:
   ```bash
   npm install
   ```
2. Copiar archivo de variables de entorno y completar credenciales:
   ```bash
   cp .env.example .env.local
   ```
3. Ejecutar migraciones versionadas:
   ```bash
   npm run db:migrate
   ```
4. Ejecutar seed operativo inicial (idempotente):
   ```bash
   npm run db:seed
   ```
5. Iniciar servidor de desarrollo o producción:
   ```bash
   npm run dev
   # o para producción:
   npm run build && npm run start
   ```
6. Ejecutar pruebas automatizadas (requiere PostgreSQL de pruebas en `DATABASE_URL`):
   ```bash
   DATABASE_URL="postgresql://usuario:clave@127.0.0.1:5432/selvaalta_test" npm test
   ```

---

## 3. Documentación de Variables de Entorno

| Variable | Obligatoria | Descripción |
| --- | --- | --- |
| `DATABASE_URL` | Sí (producción) | Cadena de conexión PostgreSQL (`postgresql://...`). También soporta `POSTGRES_URL`, `TASTY_DATABASE_URL`, `TASTY_POSTGRES_URL`. |
| `DB_POOL_MAX` | No | Máximo de conexiones simultáneas en el pool (por defecto `15`). |
| `SESSION_SECRET` | Sí (producción) | Secreto criptográfico HMAC-SHA256 para firmar tokens de sesión (`openssl rand -hex 32`). |
| `ADMIN_EMAIL` | No | Correo de la cuenta maestra inicial (por defecto `felipe@selvaalta.cl`). Es la única cuenta creada en el bootstrap inicial; los demás usuarios (socios, operadores, admins) se crean desde `/admin/precios`. |
| `ADMIN_NAME` | No | Nombre visible de la cuenta maestra (por defecto `Felipe · Administración Maestra`). |
| `ADMIN_INITIAL_PASSWORD` | Sí (producción / Vercel) | Contraseña inicial para crear la cuenta maestra en el primer arranque o en `npm run db:seed`. Configurar solo en variables de entorno de Vercel o `.env.local` (nunca en el repositorio). |
| `CONTACT_EMAIL` / `SALES_EMAIL` | No | Correo receptor de notificaciones comerciales (`comercial@selvaalta.cl`). |
| `RESEND_API_KEY` | No | API key de Resend para correos reales (si falta, opera en modo simulación segura en consola). |
| `RESEND_FROM_EMAIL` | No | Remitente transaccional (`Selva Alta Roasters <pedidos@selvaalta.cl>`). |
| `NEXT_PUBLIC_APP_URL` | No | URL pública canónica (`https://selvaalta.cl`). |
| `NEXT_PUBLIC_WHATSAPP_NUMBER` | No | Número WhatsApp sin `+` ni espacios (`56997997447`). |

---

## 4. Guía de Administración Operativa

### Roles y Permisos (aplicados en backend)
- **ADMIN**: Control total. Modifica precios centralizados, recepciona lotes, ejecuta ajustes compensatorios, entrega consignaciones a socios, asigna entregas conjuntas, gestiona finanzas/costos/IVA, crea usuarios y consulta auditoría.
- **SOCIO** (ej. Diego, Karen): Visualiza exclusivamente su ficha, su stock en consignación, sus ventas propias y sus rendiciones. Puede registrar ventas propias (a precio centralizado, sin descuentos ni modificación de precios) y registrar rendiciones si su cuenta está autorizada. No puede ver otros socios, inventario global ni finanzas.
- **OPERADOR**: Consulta inventario, registra ventas y gestiona pedidos/CRM B2B y muestras comerciales. No puede alterar precios, ver finanzas globales ni registrar rendiciones de socios.

### Operación Inicial Confirmada
Al ejecutar `npm run db:seed`:
1. Se crea el producto **Café de Especialidad Marsellesa de Altura (250g)** (`SAR-MARS-250G`, Tingo María, Huánuco, Perú, 1.820 msnm, 87.0 SCA).
2. Se fija la política de precio único: **Regular \$17.990 CLP** y **Promocional \$13.990 CLP** (activa).
3. Se recepciona el primer lote `LOTE-INICIAL-001` por **200 kg (800 bolsas de 250g)** con costos estimados preliminares (`$3.200.000` a `$3.400.000` CLP; `$4.000` a `$4.250` CLP/bolsa) y sin fecha de tueste inventada (`roast_date = NULL`).
4. Se registra la primera entrega comercial `CONS-INIT-0001` de **3 kg totales (12 bolsas de 250g)** en modalidad **consignación conjunta para Diego y Karen** (`CONSIGNACION_CONJUNTA_DIEGO_KAREN`), sin asumir división interna y sin contabilizar venta. Desde `/admin/socios` el administrador puede asignar individualmente unidades a Diego o Karen cuando se confirme la distribución.

### Flujos Críticos
- **Cambio de precio (`/admin/precios`)**: Al guardar un nuevo precio regular o promocional, se registra en `pricing_history`, se audita y se revalida la landing pública (`/`, `/club`, `/b2b`). Todas las ventas anteriores mantienen intacto su precio histórico en `sale_items.unit_price_clp`.
- **Pedidos vs Ventas (`/admin/ventas`)**: Un pedido `PENDIENTE` (incluidos los encargos entrantes desde `/club`) mueve stock `BODEGA_CENTRAL -> RESERVADO` y no se contabiliza como venta ni ingreso. Al pasar a `CONFIRMADO` o `PAGADO`, el stock pasa a `VENDIDO` y se reconoce la venta. Al `CANCELADO`, el stock retorna automáticamente a su ubicación de origen mediante movimiento compensatorio (`LIBERACION_RESERVA` o `DEVOLUCION`).
- **Muestras B2B (`/admin/crm`)**: Se descuentan desde `BODEGA_CENTRAL -> MUESTRAS_Y_REGALOS` con tipo `MUESTRA_COMERCIAL`, nunca se suman a ventas y miden conversión cuando el prospecto concreta su primera venta B2B.
- **Costos Reales e IVA (`/admin/finanzas`)**: Permite registrar y prorratear costos de importación por lote (compra origen, flete, aduana, IVA importación, empaque, tueste) y gastos operacionales separando Neto, IVA 19% y Bruto.

---

## 5. Descripción de Endpoints REST

### Autenticación y Catálogo Público
- `POST /api/auth/login` — Autentica email/contraseña y emite cookie de sesión `HttpOnly`.
- `POST /api/auth/logout` — Revoca sesión en DB y elimina cookie.
- `GET /api/auth/me` — Devuelve usuario autenticado y rol actual.
- `GET /api/public/catalog` — Público. Devuelve ficha de producto, precio vigente centralizado y estado de disponibilidad vendible (sin stock interno, socios ni finanzas).

### Administración y Operación (`/api/admin/*`)
- `GET /api/admin/dashboard?period=day|week|month|all|custom&from=&to=` — KPIs y gráficos (RBAC: `SOCIO` recibe solo su portal).
- `GET /api/admin/pricing` — Precio vigente e historial (`ADMIN` ve historial completo).
- `PATCH /api/admin/pricing` — (`ADMIN`) Actualiza política de precio único, registra historial y revalida landing.
- `GET /api/admin/inventory` — (`ADMIN`, `OPERADOR`) Resumen multiubicación, lotes y estado de conciliación.
- `GET /api/admin/inventory/movements` — (`ADMIN`, `OPERADOR`) Historial inmutable filtrable por tipo, ubicación, lote y fecha.
- `POST /api/admin/inventory/movements` — (`ADMIN`) Registra movimientos o ajustes compensatorios.
- `POST /api/admin/inventory/lots` — (`ADMIN`) Recepciona un nuevo lote en bodega central.
- `GET /api/admin/partners` — (`ADMIN`, `SOCIO`, `OPERADOR`) Ficha de socios y consignaciones conjuntas (`SOCIO` solo ve su propia ficha).
- `GET /api/admin/partners/[id]` — (`ADMIN`, `SOCIO`, `OPERADOR`) Detalle e historial de un socio (`403` si un `SOCIO` consulta otro socio).
- `POST /api/admin/consignments` — (`ADMIN`) Registra entrega individual o conjunta en consignación.
- `POST /api/admin/consignments/allocate` — (`ADMIN`) Asigna bolsas de una entrega conjunta a un socio individual.
- `POST /api/admin/consignments/return` — (`ADMIN`) Registra devolución de consignación a bodega central.
- `GET /api/admin/settlements` / `POST /api/admin/settlements` — (`ADMIN`, `SOCIO` autorizado) Consulta y registra rendiciones de dinero.
- `GET /api/admin/sales` / `POST /api/admin/sales` — (`ADMIN`, `SOCIO`, `OPERADOR`) Lista y registra ventas/pedidos con precio centralizado bloqueado.
- `PATCH /api/admin/sales/[id]` — (`ADMIN`, `SOCIO` propio, `OPERADOR`) Transiciona estado de pedido/venta respetando reglas de inventario.
- `GET /api/admin/channels` / `POST /api/admin/channels` — Consulta y crea (`ADMIN`) canales de venta configurables.
- `GET /api/admin/customers` / `POST /api/admin/customers` / `PATCH /api/admin/customers/[id]` — (`ADMIN`, `OPERADOR`) CRM B2B y directorio de clientes.
- `GET /api/admin/samples` / `POST /api/admin/samples` — (`ADMIN`, `OPERADOR`) Muestras comerciales B2B sin contabilizar como venta.
- `GET /api/admin/finances` — (`ADMIN`) Inversión, costos reales vs preliminares, IVA, cuentas por cobrar, rendiciones, gastos y rentabilidad por canal.
- `POST /api/admin/finances/lot-costs` — (`ADMIN`) Registra y distribuye costos de importación por lote.
- `POST /api/admin/finances/expenses` — (`ADMIN`) Registra gastos operacionales.
- `GET /api/admin/users` / `POST /api/admin/users` — (`ADMIN`) Gestión de cuentas y roles.
- `GET /api/admin/audit` — (`ADMIN`) Registro de auditoría de operaciones sensibles.
- `GET /api/admin/reports/export?type=<tipo>&format=csv|xlsx&from=&to=` — Exportación CSV y Excel (`.xlsx`) para: `inventory`, `movements`, `sales_period`, `sales_channel`, `partners_inventory`, `settlements`, `b2b_customers`, `profitability`.

---

## 6. Registro de Cambios Realizados

1. **Base de datos y migraciones**: Se reemplazó el DDL ad-hoc por 4 migraciones SQL versionadas en `db/migrations/`, pool `pg` transaccional en `src/lib/db.ts` (preservando retrocompatibilidad del helper `sql`) y seed idempotente en `scripts/seed.ts`.
2. **Motor de inventario**: Se implementó trazabilidad multiubicación con trigger de inmutabilidad en `inventory_movements`, bloqueos `SELECT ... FOR UPDATE`, idempotencia y conciliación automática.
3. **Socios y consignación**: Se modeló Diego, Karen y entregas conjuntas sin asumir división interna, asignaciones posteriores, devoluciones y rendiciones conciliadas.
4. **Ventas B2C/B2B y precios centralizados**: Se eliminó el precio hardcodeado en el flujo comercial y se centralizó la política de precio único (`$13.990` promo / `$17.990` regular) con historial y protección de ventas pasadas.
5. **CRM B2B y muestras**: Se incorporó el pipeline de 7 etapas, registro de clientes comerciales, muestras sin contabilizar como venta y medición de conversión.
6. **Finanzas, IVA y reportes**: Se construyó el cálculo de inversión preliminar vs real, prorrateo de importación por lote, IVA 19%, gastos operacionales, rentabilidad por canal y exportación CSV/Excel.
7. **Panel `/admin` y Landing pública**: Se creó el panel ERP/POS respetando los tokens de `BRAND.md`, y se sincronizó `/`, `/club`, `/b2b`, `Navbar`, `Footer` y `actions.ts` con precios en vivo, disponibilidad real y WhatsApp `+569 97997447`.
8. **Seguridad y pruebas**: Se implementó autenticación por sesiones en DB, RBAC estricto en backend, auditoría y suite Vitest (`tests/acceptance.test.ts`) validando los Escenarios A–G contra PostgreSQL real.

---

## 7. Funcionalidades Pendientes / Evolución Futura Sugerida

- **Integración de facturación electrónica SII (DTE)**: Emitir boletas/facturas electrónicas automáticamente al confirmar ventas cuando la operación lo requiera.
- **Recuperación de contraseña por correo (Resend)**: Flujo de reseteo de clave auto-gestionado desde `/admin/login`.
- **Webhooks de courier (Pantera Courier)**: Actualización automática de estado `DESPACHADO -> ENTREGADO` al recibir confirmación de entrega.
- **Notificaciones automáticas por WhatsApp Business API**: Alertas de pedido recibido y recordatorios de rendición.
