# Caja y Ventas

Punto de venta simple para comercios: ventas, inventario, caja diaria, gastos y fiados.
Todos los datos se guardan en una **base de datos en el servidor**, así que cualquier
computadora, tablet o celular que abra la app ve la misma información.

- Interfaz: React + Vite + Tailwind.
- Servidor: Node.js 24 (sin dependencias externas) con base de datos **SQLite** integrada.
- Un solo contenedor Docker. La base vive en el volumen `/data` (archivo `caja.db`).

## Funciones

- **Vender**: buscar productos, ticket con cantidades, descuento %, forma de pago
  (efectivo, transferencia, tarjeta, fiado) y vuelto. El servidor controla el stock y lo descuenta al cobrar.
- **Inventario**: alta, edición y baja de productos, entradas de mercadería, alertas de stock bajo.
- **Caja y gastos**: cierre del día por forma de pago, gastos por categoría, movimientos, anulación de ventas (devuelve el stock).
- **Fiados**: saldo por cliente y registro de pagos (no deja cobrar más que lo adeudado).
- Las pantallas se actualizan solas cada 15 segundos para ver lo que cargan otros equipos.

## Base de datos

Tablas: `products`, `sales`, `sale_lines`, `expenses`, `payments` y `stock_moves`
(historial de cada movimiento de stock: venta, entrada, ajuste, anulación).
Los productos eliminados se ocultan pero no se borran, para no perder el historial de ventas.

Con la base vacía, el primer arranque carga 12 productos de ejemplo. Para arrancar sin ellos,
poné `SEED_DEMO: "false"` en el compose **antes del primer despliegue**.

## Correr en tu máquina (Node 22.13 o superior)

```bash
npm install
npm run server     # API + base en ./data (puerto 3000)
npm run dev        # interfaz en http://localhost:5173 (en otra terminal)
```

Para probarlo como en producción: `npm run build && npm start` → http://localhost:3000

## Subir a GitHub

```bash
git init
git add .
git commit -m "Caja y Ventas con base de datos"
git branch -M main
git remote add origin https://github.com/TU_USUARIO/caja-ventas.git
git push -u origin main
```

(Primero creá el repositorio vacío `caja-ventas` en github.com → New repository.)

## Publicar en Portainer

### Opción A — Stack desde el repositorio (Portainer compila la imagen)

1. Portainer → **Stacks** → **Add stack**.
2. Nombre: `caja-ventas`. Método: **Repository**.
3. Repository URL: `https://github.com/TU_USUARIO/caja-ventas`
   (si el repo es privado, activá **Authentication** con tu usuario y un Personal Access Token).
4. Repository reference: `refs/heads/main`. Compose path: `docker-compose.yml`.
5. **Deploy the stack**. La app queda en `http://IP-DEL-SERVIDOR:8080`.

Para actualizar después de un `git push`: abrí el stack → **Pull and redeploy**
(o activá **GitOps updates**). Los datos no se pierden: quedan en el volumen `caja-datos`.

### Opción B — Imagen publicada en GitHub Container Registry

1. Al hacer push a `main`, la acción `.github/workflows/docker.yml` publica
   `ghcr.io/TU_USUARIO/caja-ventas:latest`.
2. Si el paquete es privado, en Portainer → **Registries** agregá `ghcr.io` con tu usuario y un token con permiso `read:packages`.
3. Portainer → **Stacks** → **Add stack** → **Web editor**, pegá `docker-compose.ghcr.yml`
   (cambiando `TU_USUARIO`) y desplegá.

### Puerto y proxy inverso

En el compose, cambiá `"8080:3000"` por el puerto que quieras. Con Nginx Proxy Manager o Traefik,
apuntá al puerto 3000 del contenedor.

## Copias de seguridad

La base es el archivo `caja.db` dentro del volumen `caja-datos`. Para sacar una copia:

```bash
docker run --rm -v caja-ventas_caja-datos:/data -v "$PWD":/backup alpine \
  sh -c "cp /data/caja.db* /backup/"
```

(El nombre del volumen puede variar según el nombre del stack: revisalo en Portainer → **Volumes**.)

## Seguridad

La app no tiene usuario ni contraseña: cualquiera que llegue a la dirección puede usarla.
Publicala solo en tu red local o VPN, o detrás de un proxy con autenticación.

## Estructura

```
server/server.mjs        API y base de datos SQLite
src/pages/home.tsx       pantallas (Vender, Inventario, Caja, Fiados)
src/lib/pos-data.ts      tipos y llamadas a la API
Dockerfile               compila la interfaz y arma el contenedor del servidor
docker-compose.yml       stack para Portainer (compila desde el código, con volumen de datos)
docker-compose.ghcr.yml  stack para Portainer (usa la imagen de ghcr.io)
```
