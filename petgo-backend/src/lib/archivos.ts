import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

/**
 * Dónde viven las fotos.
 *
 * Una carpeta en disco, servida como estáticos. En un despliegue de verdad esto
 * sería almacenamiento de objetos —S3 o equivalente— y lo único que cambiaría
 * es este archivo: el resto del código sólo maneja la ruta pública, nunca el
 * disco.
 *
 * La carpeta queda fuera del control de versiones. Son datos de los usuarios,
 * no código, y un repositorio con las fotos de prueba de cada sesión dentro
 * crece sin motivo.
 */

const AQUI = dirname(fileURLToPath(import.meta.url));

/**
 * `petgo-backend/archivos/`.
 *
 * Se calcula desde este archivo y no desde `process.cwd()` a propósito: el
 * directorio de trabajo depende de desde dónde se arranque el servidor, y una
 * carpeta que cambia de sitio según cómo lo levantes es una carpeta que un día
 * aparece vacía.
 */
export const CARPETA_ARCHIVOS = resolve(AQUI, '../../archivos');

/** El prefijo con el que se sirven. Es lo que se guarda en la base. */
export const RUTA_PUBLICA_ARCHIVOS = '/archivos';
