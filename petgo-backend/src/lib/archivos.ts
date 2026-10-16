import { z } from 'zod';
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

/**
 * Cómo se ve una ruta que salió de `POST /uploads`.
 *
 * Vive aquí y no en cada esquema porque **toda foto que la app guarde tiene que
 * pasar por esto**: la de la mascota, la del perfil y la de la devolución. Si
 * alguno aceptara texto libre, un cliente podría guardar la URL de un servidor
 * ajeno y la app la pintaría con la confianza de venir de PetGo — una imagen
 * que controla un tercero, en el avatar de alguien o como prueba de un paseo.
 *
 * Y rechaza también `file:///…`, que es lo que se guardaba antes de que
 * existiera dónde subir: una ruta del teléfono de quien la eligió, inútil para
 * cualquier otro aparato.
 */
export const PATRON_ARCHIVO =
  /^\/archivos\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png)$/;

/**
 * Una foto subida a PetGo, o nada.
 *
 * La cadena vacía es "sin foto", igual que `null`: un formulario que nunca
 * llegó a abrir el selector manda `""` y eso no es un error del usuario.
 */
export const fotoSubidaSchema = z
  .union([z.string().regex(PATRON_ARCHIVO, 'Esa no es una foto subida a PetGo'), z.literal('')])
  .nullish()
  .transform((v) => v || null);
