import * as ImagePicker from 'expo-image-picker';

/**
 * Elegir y tomar fotos.
 *
 * Las dos devuelven la URI local **y el base64**, porque son dos cosas
 * distintas: la URI sirve para enseñar la foto de inmediato, antes de que
 * termine de subir, y el base64 es lo que viaja a `POST /api/uploads`.
 *
 * Durante mucho tiempo esto devolvía sólo la URI local, y por eso **ninguna
 * foto del proyecto viajaba**: `file:///...` es una ruta del teléfono, así que
 * la foto se veía en el aparato donde se eligió y en cualquier otro salía el
 * marcador con la inicial. Ahora hay dónde subirla.
 */

/**
 * Cancelar y que te nieguen el permiso no son lo mismo, y la interfaz tiene que
 * poder distinguirlos: cancelar es normal y no merece ni un aviso; sin permiso
 * hay que decirle al usuario qué pasó y cómo arreglarlo.
 */
export type ResultadoFoto =
  | { estado: 'elegida'; uri: string; base64: string }
  | { estado: 'cancelada' }
  | { estado: 'sinPermiso' };

export async function elegirFoto(): Promise<ResultadoFoto> {
  const permiso = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permiso.granted) return { estado: 'sinPermiso' };

  const resultado = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    // Cuadrada, porque todos los huecos de foto de mascota lo son: recortar
    // aquí evita que la cara del perro quede fuera del encuadre después.
    allowsEditing: true,
    aspect: [1, 1],
    // Las fotos van a verse a 92 px como mucho. Subir el original de 4 MB de la
    // cámara sería tirar los datos móviles del usuario a la basura.
    quality: 0.7,
    base64: true,
  });

  return deResultado(resultado);
}

/**
 * Toma una foto con la cámara. Para la prueba de devolución del perro.
 *
 * **Cámara y no galería, a propósito.** Una foto elegida de la galería podría
 * ser de cualquier día, así que no probaría nada: la constancia de que el perro
 * volvió tiene que hacerse en el momento. Es el mismo razonamiento que el
 * código de entrega — lo que importa no es que haya una foto, es que se tomó
 * ahí.
 *
 * Sin recorte cuadrado: un perro en una puerta tiene la forma que tenga, y
 * forzar el cuadrado recortaría justo lo que se quiere mostrar.
 */
export async function tomarFoto(): Promise<ResultadoFoto> {
  const permiso = await ImagePicker.requestCameraPermissionsAsync();
  if (!permiso.granted) return { estado: 'sinPermiso' };

  const resultado = await ImagePicker.launchCameraAsync({
    mediaTypes: ['images'],
    // Algo más de calidad que en las de mascota: ésta es una prueba y se va a
    // mirar de cerca, no un avatar de 92 píxeles.
    quality: 0.6,
    base64: true,
  });

  return deResultado(resultado);
}

/** Lo que las dos tienen en común. */
function deResultado(resultado: ImagePicker.ImagePickerResult): ResultadoFoto {
  if (resultado.canceled) return { estado: 'cancelada' };

  const activo = resultado.assets[0];
  // Sin base64 no se puede subir, y sin subir no sirve de nada: se trata como
  // cancelada en vez de dejar al llamante con una foto que no viaja.
  if (!activo?.uri || !activo.base64) return { estado: 'cancelada' };

  return { estado: 'elegida', uri: activo.uri, base64: activo.base64 };
}
