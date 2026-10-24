import AsyncStorage from '@react-native-async-storage/async-storage';
import { URL_BASE } from './config';
import {
  ErrorApi,
  type Conversacion,
  type Autorizado,
  type Busqueda,
  type CargaCobro,
  type DatosDevolucion,
  type DatosMascota,
  MENSAJE_INTERES,
  type DatosPerfil,
  type Filtros,
  type Interesado,
  type LecturaGps,
  type Mascota,
  type Mensaje,
  type MetodoPago,
  type Notificacion,
  type PerfilCuidador,
  type Recorrido,
  type SemanaHorario,
  type Rol,
  type Sexo,
  type Solicitud,
  type Tamano,
  type Usuario,
  type ViaPago,
} from './tipos';
import type { Punto } from '../utiles/geo';
import type { Tarifa } from '../utiles/tarifa';

/**
 * Cliente HTTP contra el backend real.
 *
 * Implementa exactamente la misma superficie que `mock/adaptador.ts`, así que
 * `client.ts` puede intercambiar uno por otro sin que ninguna pantalla se
 * entere.
 *
 * Las etiquetas ya vienen formateadas del servidor, de modo que este archivo no
 * transforma nada: sólo mueve JSON y traduce errores a la forma que la interfaz
 * sabe pintar.
 */

const CLAVE_TOKEN = 'petgo:token';

let token: string | null = null;

/** Recupera el token guardado. Lo llama el proveedor de sesión al arrancar. */
export async function cargarToken(): Promise<string | null> {
  if (token) return token;
  token = await AsyncStorage.getItem(CLAVE_TOKEN);
  return token;
}

async function guardarToken(nuevo: string): Promise<void> {
  token = nuevo;
  await AsyncStorage.setItem(CLAVE_TOKEN, nuevo);
}

export async function olvidarToken(): Promise<void> {
  token = null;
  await AsyncStorage.removeItem(CLAVE_TOKEN);
}

type RespuestaError = {
  mensaje?: string;
  clave?: ErrorApi['clave'];
  /** Qué campo falló y por qué. Lo manda el validador del servidor. */
  detalles?: { campo: string; problema: string }[];
};

/**
 * Una petición a la API.
 *
 * Todo error se convierte en `ErrorApi` con una `clave` que la app ya sabe
 * pintar: así ninguna pantalla tiene que interpretar códigos HTTP para decidir
 * qué mensaje mostrar.
 */
async function pedir<T>(
  metodo: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  ruta: string,
  cuerpo?: unknown,
): Promise<T> {
  const autenticacion = await cargarToken();

  let respuesta: Response;
  try {
    respuesta = await fetch(`${URL_BASE}${ruta}`, {
      method: metodo,
      headers: {
        'Content-Type': 'application/json',
        ...(autenticacion ? { Authorization: `Bearer ${autenticacion}` } : {}),
      },
      ...(cuerpo !== undefined ? { body: JSON.stringify(cuerpo) } : {}),
    });
  } catch {
    // `fetch` sólo rechaza cuando la petición no llegó a salir: sin datos, wifi
    // caído, servidor inalcanzable. Un 500 no pasa por aquí.
    throw new ErrorApi('No pudimos comunicarnos con PetGo', 'red');
  }

  const texto = await respuesta.text();
  const datos = texto ? (JSON.parse(texto) as unknown) : null;

  if (!respuesta.ok) {
    const error = (datos ?? {}) as RespuestaError;

    // El validador manda `detalles` con el campo y el problema concretos, y
    // `mensaje` con un genérico. Enseñar el genérico deja al usuario probando
    // a ciegas: "Revisa los datos que enviaste" no dice cuál revisar. Se usa el
    // primer problema, que es el que tiene que corregir para pasar al
    // siguiente.
    const primero = error.detalles?.[0]?.problema;

    throw new ErrorApi(
      primero ?? error.mensaje ?? 'Algo salió mal',
      error.clave ?? 'servidor',
      respuesta.status,
    );
  }

  return datos as T;
}

/** Las mutaciones devuelven el dato y el texto del toast, ya redactado. */
type Sobre<T> = { datos: T; toast: string };

// ── Sesión ──────────────────────────────────────────────────────────────────

export async function iniciarSesion(correo: string, clave: string): Promise<Usuario> {
  const { usuario, token: nuevo } = await pedir<{ usuario: Usuario; token: string }>(
    'POST',
    '/auth/login',
    { correo, clave },
  );
  await guardarToken(nuevo);
  return usuario;
}

export async function registrar(datos: {
  nombre: string;
  correo: string;
  telefono: string;
  rol: Rol;
  clave: string;
}): Promise<Usuario> {
  const { usuario, token: nuevo } = await pedir<{ usuario: Usuario; token: string }>(
    'POST',
    '/auth/register',
    datos,
  );
  await guardarToken(nuevo);
  return usuario;
}

export function actualizarPerfil(
  _id: string,
  datos: DatosPerfil,
): Promise<{ usuario: Usuario; toast: string }> {
  return pedir<Sobre<Usuario>>('PATCH', '/auth/me', datos).then((r) => ({
    usuario: r.datos,
    toast: r.toast,
  }));
}

export function cambiarClave(
  _id: string,
  actual: string,
  nueva: string,
): Promise<{ toast: string }> {
  return pedir<Sobre<null>>('PATCH', '/auth/password', { actual, nueva }).then((r) => ({
    toast: r.toast,
  }));
}

// ── Mascotas ────────────────────────────────────────────────────────────────

export function listarMascotas(_duenoId: string): Promise<Mascota[]> {
  // El servidor saca el dueño del token; el id que pasa la app se ignora, pero
  // se conserva en la firma para que ésta y la del mock sean intercambiables.
  return pedir<Mascota[]>('GET', '/pets');
}

export function crearMascota(
  _duenoId: string,
  datos: {
    nombre: string;
    raza: string;
    edad: string;
    sexo: Sexo;
    tamano: Tamano;
    peso: string;
    notas: string;
    fotoUrl?: string | null;
  },
): Promise<{ mascota: Mascota; toast: string }> {
  return pedir<Sobre<Mascota>>('POST', '/pets', datos).then((r) => ({
    mascota: r.datos,
    toast: r.toast,
  }));
}

export function actualizarMascota(
  id: string,
  datos: DatosMascota,
): Promise<{ mascota: Mascota; toast: string }> {
  return pedir<Sobre<Mascota>>('PATCH', `/pets/${id}`, datos).then((r) => ({
    mascota: r.datos,
    toast: r.toast,
  }));
}

// ── Solicitudes ─────────────────────────────────────────────────────────────

export function listarSolicitudes(
  _usuarioId: string,
  _rol: Rol,
  chipEstado = 'Todas',
): Promise<Solicitud[]> {
  return pedir<Solicitud[]>('GET', `/requests?estado=${encodeURIComponent(chipEstado)}`);
}

export function solicitudesActivas(_duenoId: string): Promise<Solicitud[]> {
  return pedir<Solicitud[]>('GET', '/requests/activas');
}

/**
 * La consulta geoespacial.
 *
 * **Los chips viajan tal cual.** `"5 km"`, `"Bs 40+"` y `"Esta semana"` se
 * mandan como los ve el usuario y los traduce el servidor: cambiar lo que
 * significa un chip no obliga a publicar una versión nueva de la app.
 */
export function solicitudesCercanas(
  _cuidadorId: string,
  filtros: Filtros,
  punto: Punto | null = null,
): Promise<Solicitud[]> {
  if (!punto) {
    // El servidor no inventa una posición, y con razón: un cuidador de La Paz
    // no debe ver paseos de Cochabamba.
    throw new ErrorApi('Necesitamos tu ubicación para buscar paseos cerca', 'ubicacion');
  }

  const parametros = new URLSearchParams({
    lat: String(punto.lat),
    lng: String(punto.lng),
    distancia: filtros.distancia,
    pago: filtros.pago,
    duracion: filtros.duracion,
    fecha: filtros.fecha,
    mascotas: filtros.mascotas,
  });

  return pedir<Solicitud[]>('GET', `/requests/cercanas?${parametros.toString()}`);
}

export function obtenerSolicitud(
  id: string,
  _rol: Rol,
  _usuarioId: string,
): Promise<Solicitud> {
  // El servidor sabe quién pregunta por el token: `yaMeOfreci` lo decide él.
  return pedir<Solicitud>('GET', `/requests/${id}`);
}

export function crearSolicitud(
  _duenoId: string,
  datos: {
    mascotaIds: string[];
    fechaHora: Date;
    duracionMin: number;
    // `pagoBs` ya no viaja: lo calcula el servidor con la tarifa.
    metodoPago: MetodoPago;
    /** Reemplaza al del perfil sólo para este paseo. Omitirlo usa el del perfil. */
    autorizado?: Autorizado;
    direccion: string;
    zona: string;
    lat: number;
    lng: number;
    notas: string;
    /**
     * A quién se le pide, si se le pide a alguien concreto.
     *
     * **Es lo que elige la puerta de entrada.** Con cuidador nace `propuesta` y
     * sólo la ve él; sin cuidador nace `publicada` y la ven todos los que la
     * tengan cerca. El resto del formulario es el mismo.
     */
    cuidadorId?: string;
  },
): Promise<{ solicitud: Solicitud; toast: string }> {
  return pedir<Sobre<Solicitud>>('POST', '/requests', {
    ...datos,
    fechaHora: datos.fechaHora.toISOString(),
  }).then((r) => ({ solicitud: r.datos, toast: r.toast }));
}

/**
 * El cuidador responde a un pedido directo: una llamada para el sí y el no.
 *
 * `acepta` en verdadero lleva a `aceptada` y crea el código de entrega; en
 * falso lleva a `cancelada` **sin** republicar la solicitud.
 */
export function responderPropuesta(
  solicitudId: string,
  acepta: boolean,
  motivo?: string,
): Promise<{ solicitud: Solicitud; toast: string }> {
  return pedir<Sobre<Solicitud>>('POST', `/requests/${solicitudId}/proposal`, {
    acepta,
    ...(motivo ? { motivo } : {}),
  }).then((r) => ({ solicitud: r.datos, toast: r.toast }));
}

// ── El cobro del servicio ───────────────────────────────────────────────────

/**
 * El cuidador abre el cobro y recibe lo que va dentro de su QR.
 *
 * El monto viaja dentro de la carga, que es la razón de ser de un QR dinámico:
 * nadie teclea la cifra, así que nadie la teclea mal.
 */
export function abrirCobro(solicitudId: string): Promise<CargaCobro> {
  return pedir<CargaCobro>('POST', `/requests/${solicitudId}/charge`);
}

/**
 * El dueño registra el pago.
 *
 * El monto **no se manda**: lo pone el servidor desde la solicitud. Si lo
 * mandara quien paga, nada impediría registrar un paseo de Bs 50 como pagado
 * con Bs 1.
 */
export function registrarPago(
  solicitudId: string,
  via: ViaPago,
  nonce?: string,
): Promise<{ solicitud: Solicitud; toast: string }> {
  return pedir<Sobre<Solicitud>>('POST', `/requests/${solicitudId}/payment`, {
    via,
    ...(nonce ? { nonce } : {}),
  }).then((r) => ({ solicitud: r.datos, toast: r.toast }));
}

// ── El horario del cuidador ─────────────────────────────────────────────────

export function obtenerHorario(_cuidadorId: string): Promise<SemanaHorario> {
  // El id va en la firma y no se usa: quién pregunta lo dice el token. Está
  // para que el adaptador simulado —que no tiene token— pueda cumplir la misma
  // superficie, igual que en `crearSolicitud(_duenoId, …)`.
  return pedir<SemanaHorario>('GET', '/schedule');
}

/**
 * Reemplaza la semana entera.
 *
 * Se manda completa y no tramo a tramo: el editor tiene la semana delante y la
 * guarda de una vez, y así el guardado es idempotente — reintentarlo deja lo
 * mismo.
 */
export function guardarHorario(
  _cuidadorId: string,
  dias: { diaSemana: number; tramos: { desdeMin: number; hastaMin: number }[] }[],
): Promise<{ semana: SemanaHorario; toast: string }> {
  return pedir<Sobre<SemanaHorario>>('PATCH', '/schedule', { dias }).then((r) => ({
    semana: r.datos,
    toast: r.toast,
  }));
}

// ── Buscar cuidadores por cuándo tienen hueco ───────────────────────────────

/**
 * Quién puede empezar un paseo ese día a esa hora.
 *
 * La fecha va como `AAAA-MM-DD` **en calendario boliviano**, armada con los
 * campos locales y no con `toISOString()`: aquél da el día en UTC, que de noche
 * ya es el siguiente, y se buscaría un día distinto del que el usuario tocó.
 *
 * La hora va en minutos desde la medianoche, que es como la guarda el horario
 * del cuidador: así no hay que traducir en ninguna frontera.
 */
export function buscarCuidadores(
  fecha: Date,
  horaMin: number,
  duracionMin: number,
): Promise<Busqueda> {
  const dia =
    `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}` +
    `-${String(fecha.getDate()).padStart(2, '0')}`;

  return pedir<Busqueda>(
    'GET',
    `/carers/search?fecha=${dia}&horaMin=${horaMin}&duracionMin=${duracionMin}`,
  );
}

export function obtenerCuidador(
  cuidadorId: string,
  duracionMin: number,
): Promise<PerfilCuidador> {
  return pedir<PerfilCuidador>('GET', `/carers/${cuidadorId}?duracionMin=${duracionMin}`);
}

// ── Intereses ───────────────────────────────────────────────────────────────

export function listarInteresados(solicitudId: string): Promise<Interesado[]> {
  return pedir<Interesado[]>('GET', `/requests/${solicitudId}/interests`);
}

export function manifestarInteres(
  solicitudId: string,
  _cuidadorId: string,
  mensaje = MENSAJE_INTERES,
  punto: Punto | null = null,
): Promise<{ toast: string }> {
  return pedir<Sobre<null>>('POST', `/requests/${solicitudId}/interest`, {
    mensaje,
    ...(punto ? { lat: punto.lat, lng: punto.lng } : {}),
  }).then((r) => ({ toast: r.toast }));
}

export function aceptarInteresado(
  solicitudId: string,
  interesId: string,
): Promise<{ solicitud: Solicitud; toast: string }> {
  return pedir<Sobre<Solicitud>>(
    'POST',
    `/requests/${solicitudId}/interests/${interesId}/accept`,
  ).then((r) => ({ solicitud: r.datos, toast: r.toast }));
}

// ── Transiciones de estado ──────────────────────────────────────────────────

export function avanzarEstado(
  solicitudId: string,
): Promise<{ solicitud: Solicitud; toast: string }> {
  return pedir<Sobre<Solicitud>>('POST', `/requests/${solicitudId}/advance`).then((r) => ({
    solicitud: r.datos,
    toast: r.toast,
  }));
}

/** El único camino a `finalizada`, y sólo el dueño puede recorrerlo. */
/**
 * Sube una imagen y devuelve su ruta en el servidor.
 *
 * Lo que vuelve es una ruta relativa (`/archivos/abc.jpg`) y es lo que se
 * guarda: `urlDeArchivo` la resuelve al mostrarla contra el servidor al que la
 * app esté hablando en ese momento. Ver el porqué en `config.ts`.
 */
export function subirFoto(base64: string): Promise<{ ruta: string }> {
  return pedir<{ ruta: string }>('POST', '/uploads', { base64 });
}

/**
 * Los parámetros de la tarifa.
 *
 * Se piden una vez y la app calcula la vista previa en local, para que el
 * precio se mueva al instante mientras se arrastra la barra de duración.
 */
export function obtenerTarifa(): Promise<Tarifa> {
  return pedir<Tarifa>('GET', '/tariff');
}

/**
 * El recorrido del paseo. Lo ven las dos partes.
 *
 * No va envuelto en `datos`: es una lectura, como la lista de interesados.
 */
export function obtenerRecorrido(solicitudId: string): Promise<Recorrido> {
  return pedir<Recorrido>('GET', `/requests/${solicitudId}/track`);
}

/**
 * Sube un lote de lecturas del GPS. Sólo el cuidador, y con el paseo en curso.
 *
 * Va en lote y no de una en una porque el teléfono las acumula: sin cobertura
 * se guardan y se suben todas juntas cuando vuelve la señal. El servidor
 * descarta las repetidas, así que reintentar un lote es seguro.
 */
export function subirPosiciones(
  solicitudId: string,
  puntos: readonly LecturaGps[],
): Promise<{ guardados: number; recibidos: number }> {
  return pedir<Sobre<{ guardados: number; recibidos: number }>>(
    'POST',
    `/requests/${solicitudId}/positions`,
    { puntos: puntos.map((p) => ({ ...p, medidoEn: p.medidoEn.toISOString() })) },
  ).then((r) => r.datos);
}

/** El código del dueño: el único camino a `proceso`. */
export function entregarConCodigo(
  solicitudId: string,
  codigo: string,
): Promise<{ solicitud: Solicitud; toast: string }> {
  return pedir<Sobre<Solicitud>>('POST', `/requests/${solicitudId}/handover`, {
    codigo,
  }).then((r) => ({ solicitud: r.datos, toast: r.toast }));
}

/**
 * Registra la devolución del perro. El final del paseo, con prueba.
 *
 * La foto se sube antes, por separado, y aquí viaja su ruta. Son dos peticiones
 * en vez de una con la imagen dentro: así el formulario puede enseñar la foto
 * en cuanto termina de subir, sin esperar a que el resto sea válido.
 */
export function registrarDevolucion(
  solicitudId: string,
  datos: DatosDevolucion,
): Promise<{ solicitud: Solicitud; toast: string }> {
  return pedir<Sobre<Solicitud>>('POST', `/requests/${solicitudId}/return`, datos).then(
    (r) => ({ solicitud: r.datos, toast: r.toast }),
  );
}

/** El respaldo del dueño, cuando el código ya se agotó. */
export function confirmarEntrega(
  solicitudId: string,
): Promise<{ solicitud: Solicitud; toast: string }> {
  return pedir<Sobre<Solicitud>>(
    'POST',
    `/requests/${solicitudId}/handover/confirm`,
  ).then((r) => ({ solicitud: r.datos, toast: r.toast }));
}

export function confirmarFinalizacion(
  solicitudId: string,
): Promise<{ solicitud: Solicitud; toast: string }> {
  return pedir<Sobre<Solicitud>>('POST', `/requests/${solicitudId}/confirm`).then((r) => ({
    solicitud: r.datos,
    toast: r.toast,
  }));
}

/**
 * El dueño califica al cuidador.
 *
 * Va sin monto, sin cuidador y sin nada más que la nota: a quién se califica lo
 * decide la solicitud, no quien llama. Si el cliente mandara el cuidador, nada
 * impediría cargarle una estrella a alguien que no hizo ese paseo.
 */
export function calificar(
  solicitudId: string,
  estrellas: number,
  comentario?: string,
): Promise<{ solicitud: Solicitud; toast: string }> {
  return pedir<Sobre<Solicitud>>('POST', `/requests/${solicitudId}/rating`, {
    estrellas,
    ...(comentario ? { comentario } : {}),
  }).then((r) => ({ solicitud: r.datos, toast: r.toast }));
}

export function cancelarSolicitud(
  solicitudId: string,
): Promise<{ solicitud: Solicitud; toast: string }> {
  return pedir<Sobre<Solicitud>>('POST', `/requests/${solicitudId}/cancel`).then((r) => ({
    solicitud: r.datos,
    toast: r.toast,
  }));
}

// ── Notificaciones ──────────────────────────────────────────────────────────

export function listarNotificaciones(): Promise<Notificacion[]> {
  return pedir<Notificacion[]>('GET', '/notifications');
}

export async function marcarNotificacionLeida(id: string): Promise<void> {
  await pedir<Sobre<null>>('POST', `/notifications/${id}/read`);
}

export async function vaciarNotificaciones(): Promise<void> {
  await pedir<Sobre<null>>('DELETE', '/notifications');
}

export function contarNoLeidas(): Promise<number> {
  return pedir<{ cuenta: number }>('GET', '/notifications/unread-count').then(
    (r) => r.cuenta,
  );
}

// ── Chat ────────────────────────────────────────────────────────────────────

export function listarConversaciones(
  _usuarioId: string,
  _rol: Rol,
): Promise<Conversacion[]> {
  return pedir<Conversacion[]>('GET', '/conversations');
}

export function obtenerConversacion(
  interesId: string,
  _usuarioId: string,
  _rol: Rol,
): Promise<Conversacion> {
  return pedir<Conversacion>('GET', `/conversations/${interesId}`);
}

export function obtenerMensajes(interesId: string): Promise<Mensaje[]> {
  return pedir<Mensaje[]>('GET', `/conversations/${interesId}/messages`);
}

export function enviarMensaje(
  interesId: string,
  _autorId: string,
  texto: string,
): Promise<Mensaje> {
  return pedir<Mensaje>('POST', `/conversations/${interesId}/messages`, { texto });
}

// ── Utilidades ──────────────────────────────────────────────────────────────

/** "Filtros aplicados · 4 solicitudes". */
export function toastFiltros(cuantas: number): string {
  const palabra = cuantas === 1 ? 'solicitud' : 'solicitudes';
  return `Filtros aplicados · ${cuantas} ${palabra}`;
}
