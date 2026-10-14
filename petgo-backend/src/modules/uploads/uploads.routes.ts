import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Router, json } from 'express';
import { z } from 'zod';
import { asincrono, errorRegla } from '../../lib/errores.js';
import { exigirSesion } from '../../middleware/auth.js';
import { validar } from '../../middleware/validar.js';
import { CARPETA_ARCHIVOS, RUTA_PUBLICA_ARCHIVOS } from '../../lib/archivos.js';

/**
 * Subida de imágenes.
 *
 * **Las fotos son archivos en disco y la base guarda la ruta.** No van en una
 * columna: una foto de teléfono pesa cientos de kilobytes, y meter eso en
 * Postgres engorda cada copia de seguridad y cada consulta que toque la fila
 * para devolver algo que un servidor de estáticos sirve mejor.
 *
 * Llegan en base64 dentro del JSON, no como `multipart/form-data`. Es una
 * decisión de tamaño del proyecto: el multipart es el estándar, pero implica
 * una dependencia más y las rarezas de `FormData` en React Native, mientras que
 * decodificar base64 y escribir el archivo son dos líneas. El precio es un 33 %
 * de más por el cable, que a cambio de esa simplicidad está bien pagado.
 *
 * Antes de esto, **ninguna foto del proyecto viajaba**: el formulario de
 * mascota guardaba la ruta local del teléfono (`file:///…`), así que la foto se
 * veía en el aparato donde se eligió y en cualquier otro salía el marcador con
 * la inicial.
 */
export const rutasArchivos = Router();

rutasArchivos.use(exigirSesion);

/**
 * El tope de una imagen, ya en base64.
 *
 * La app las reduce antes de mandarlas, así que lo normal son unos cientos de
 * kilobytes. Ocho megas dejan margen de sobra para una foto sin reducir de un
 * teléfono reciente, y cortan mucho antes de que alguien pueda llenar el disco
 * con una sola petición.
 */
const TOPE_BASE64 = 8 * 1024 * 1024;

/**
 * Lo que se acepta, por los **bytes de cabecera** y no por lo que diga el
 * cliente.
 *
 * Un `tipo: "image/jpeg"` en el JSON no prueba nada: lo escribe quien manda la
 * petición. Mirar los primeros bytes sí, porque son el formato de verdad — y
 * sin esta comprobación el endpoint aceptaría cualquier cosa, incluido un
 * ejecutable, y la dejaría servida públicamente con nombre de imagen.
 */
const FIRMAS: { extension: string; bytes: readonly number[] }[] = [
  { extension: 'jpg', bytes: [0xff, 0xd8, 0xff] },
  { extension: 'png', bytes: [0x89, 0x50, 0x4e, 0x47] },
  // Los dos que manda `expo-image-picker` en iOS y en Android. WebP y HEIC se
  // dejan fuera a propósito: el selector convierte a JPEG al reducir.
];

function extensionReal(datos: Buffer): string | null {
  for (const firma of FIRMAS) {
    if (firma.bytes.every((byte, i) => datos[i] === byte)) return firma.extension;
  }
  return null;
}

const subidaSchema = z.object({
  /** La imagen en base64, sin el prefijo `data:`. */
  base64: z.string().min(1, 'La imagen viene vacía').max(TOPE_BASE64, 'La imagen es demasiado grande'),
});

type Subida = z.infer<typeof subidaSchema>;

/**
 * `POST /api/uploads` — guarda una imagen y devuelve su ruta.
 *
 * Devuelve una **ruta relativa** (`/archivos/abc.jpg`) y no una URL completa, y
 * eso es deliberado: en desarrollo el servidor vive en la IP del Mac, que cambia
 * al reiniciar el router o al pasar de wifi a cable. Una URL absoluta guardada
 * en la base quedaría apuntando a una dirección que ya no existe, y las fotos de
 * ayer se romperían hoy. La ruta la resuelve la app contra el servidor al que
 * esté hablando en ese momento.
 */
rutasArchivos.post(
  '/',
  // El límite propio, y no el global de 1 MB: subir una foto es lo único en
  // toda la API que necesita un cuerpo grande, y levantarlo para todas las
  // rutas abriría la puerta a mandarle megas a cualquiera de ellas.
  json({ limit: '9mb' }),
  validar(subidaSchema, 'body'),
  asincrono(async (req, res) => {
    const { base64 } = req.body as Subida;

    const datos = Buffer.from(base64, 'base64');
    const extension = extensionReal(datos);

    if (!extension) {
      throw errorRegla('Ese archivo no es una imagen JPEG ni PNG');
    }

    await mkdir(CARPETA_ARCHIVOS, { recursive: true });

    // Nombre aleatorio y no el que venga del cliente: un nombre controlado por
    // quien sube es la vía directa a escribir fuera de la carpeta.
    const nombre = `${randomUUID()}.${extension}`;
    await writeFile(join(CARPETA_ARCHIVOS, nombre), datos);

    res.status(201).json({ ruta: `${RUTA_PUBLICA_ARCHIVOS}/${nombre}` });
  }),
);
