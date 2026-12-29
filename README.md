# Selva Alta Roasters (TastyChile)

Plataforma comercial, inventario multiubicación, CRM B2B y panel ERP/POS de **Selva Alta Roasters**, emprendimiento familiar chileno dedicado a la comercialización de café de especialidad peruano (Tingo María, Huánuco · Variedad Marsellesa · 1.820 msnm · 87 puntos SCA · bolsas selladas de 250g).

---

## Módulos Implementados

- **Landing Pública (`/`)**: Identidad visual original (verde bosque `#143326`, blanco crema `#FAF6F0`, rojo cereza café `#9E2A2B`), historia familiar, ficha técnica de origen, contacto directo WhatsApp (`+569 97997447`) y sincronización en vivo con el precio centralizado y disponibilidad vendible.
- **Tienda Online (`/club`) y Portal Mayorista (`/b2b`)**: Sincronizados con la política de precio único centralizada; los encargos web crean pedidos `PENDIENTE` con reserva de stock y los formularios B2B alimentan directamente el CRM.
- **Panel Administrativo ERP/POS (`/admin`)**:
  - **Dashboard (`/admin`)**: KPIs de inventario, ventas, margen y rendiciones + 4 gráficos + filtros por día, semana, mes y rango personalizado.
  - **Inventario Multiubicación (`/admin/inventario`)**: Bodega central, socios en consignación, reservado, vendido y muestras/mermas; ledger inmutable con bloqueo por fila `SELECT ... FOR UPDATE` y conciliación automática.
  - **Socios y Consignación (`/admin/socios`)**: Fichas de Diego y Karen, soporte para entregas conjuntas (3 kg / 12 bolsas iniciales) con asignación individual posterior y rendiciones conciliadas.
  - **Ventas B2C y B2B (`/admin/ventas`)**: Precio centralizado bloqueado, separación entre pedidos pendientes y ventas reconocidas, transiciones con control de stock.
  - **CRM B2B (`/admin/crm`)**: Pipeline de 7 etapas, muestras comerciales sin contabilizar venta y tasa de conversión.
  - **Costos y Finanzas (`/admin/finanzas`)**: Inversión inicial preliminar vs costos reales de importación por lote, IVA 19%, cuentas por cobrar, gastos operacionales y rentabilidad por canal.
  - **Precios, Usuarios y Auditoría (`/admin/precios`)**: Política de precio único editable sin cambiar código, historial de precios, roles (`ADMIN`, `SOCIO`, `OPERADOR`) y auditoría.
  - **Reportes y Exportación (`/admin/reportes`)**: Descarga en CSV y Excel (`.xlsx`) de los 8 reportes operativos y financieros.

---

## Inicio Rápido

```bash
# 1. Instalar dependencias
npm install

# 2. Configurar variables de entorno
cp .env.example .env.local

# 3. Ejecutar migraciones versionadas en PostgreSQL
npm run db:migrate

# 4. Cargar operación inicial (200 kg / 800 bolsas, precio único, Diego y Karen, 3 kg conjuntos)
npm run db:seed

# 5. Ejecutar pruebas automatizadas de aceptación (Escenarios A-G)
DATABASE_URL="postgresql://usuario:clave@127.0.0.1:5432/selvaalta_test" npm test

# 6. Iniciar servidor de desarrollo
npm run dev
```

Para la documentación completa de instalación, variables de entorno, arquitectura, guía de administración y referencia de endpoints REST, ver [docs/OPERACION_Y_ARQUITECTURA.md](docs/OPERACION_Y_ARQUITECTURA.md).
