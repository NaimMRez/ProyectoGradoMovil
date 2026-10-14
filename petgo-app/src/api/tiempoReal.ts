import { io, type Socket } from 'socket.io-client';
// Desde `config` y no desde `client`: importar `client` aquí cerraría un ciclo
// con el adaptador mock, que es quien emite estos eventos.
import { USAR_MOCK, URL_BASE } from './config';
// `http` sí se puede importar: no conoce a este módulo, así que no hay ciclo.
// El socket se autentica con el mismo JWT que la API, y el token vive ahí.
import { cargarToken } from './http';

/**
 * Tiempo real.
 *
 * Tres cosas de PetGo lo necesitan: el chat, las notificaciones y el recorrido
 * del paseo en curso. Todo lo demás se resuelve invalidando la caché después de
 * una mutación.
 *
 * Hay dos transportes detrás de la misma interfaz:
 *
 * - **`socket`** — Socket.io contra el backend. Es el de producción.
 * - **`local`** — un emisor en memoria que dispara el adaptador mock al mutar.
 *
 * Sobre el transporte local conviene ser claro, porque es una limitación real:
 * **no puede simular dos dispositivos.** Cuando Camila manda un mensaje desde
 * su teléfono, el emisor local sólo notifica a su propia app; el teléfono de
 * Diego no se entera de nada, porque no hay servidor entre medias. Sirve para
 * que la interfaz reaccione al instante a lo que hace su propio usuario, y para
 * que la app quede escrita contra la forma definitiva. La demostración de chat
 * entre dos teléfonos necesita el backend levantado.
 */

export type EventoTiempoReal =
  | { tipo: 'mensaje'; solicitudId: string }
  | { tipo: 'solicitud'; solicitudId: string }
  | { tipo: 'notificacion' }
  /** Hay lecturas nuevas del GPS del cuidador. Sólo el aviso, no el punto. */
  | { tipo: 'posicion'; solicitudId: string };

type Escucha = (evento: EventoTiempoReal) => void;

type Transporte = {
  /**
   * No recibe el id del usuario: **quién eres lo dice el token**, y lo lee el
   * servidor del JWT. La firma anterior lo pedía como argumento, que es
   * justamente lo que hizo creer que mandarlo bastaba para autenticarse.
   */
  conectar: () => void;
  desconectar: () => void;
  suscribir: (escucha: Escucha) => () => void;
};

// ── Transporte local, para el adaptador mock ────────────────────────────────

const escuchasLocales = new Set<Escucha>();

/** La dispara el adaptador mock cuando muta algo. */
export function emitirLocal(evento: EventoTiempoReal): void {
  for (const escucha of escuchasLocales) escucha(evento);
}

const transporteLocal: Transporte = {
  conectar: () => {},
  desconectar: () => escuchasLocales.clear(),
  suscribir: (escucha) => {
    escuchasLocales.add(escucha);
    return () => escuchasLocales.delete(escucha);
  },
};

// ── Transporte Socket.io, para el backend real ──────────────────────────────

let socket: Socket | null = null;
const escuchasSocket = new Set<Escucha>();

const transporteSocket: Transporte = {
  conectar: () => {
    if (socket?.connected) return;

    // `URL_BASE` acaba en /api; el socket vive en la raíz del servidor.
    socket = io(URL_BASE.replace(/\/api\/?$/, ''), {
      transports: ['websocket'],
      /**
       * **El mismo JWT que la API.** Antes aquí iba `{ usuarioId }`, y el
       * servidor rechazaba la conexión entera con "Falta el token": el socket
       * no funcionó nunca contra el backend real, y con él no funcionaban el
       * chat en vivo, las notificaciones ni el recorrido del paseo. Se veía
       * como "la pantalla sólo se actualiza al entrar y salir", porque lo que
       * refrescaba era React Query al montar, no el servidor empujando.
       *
       * Va como función y no como objeto a propósito: socket.io guarda el
       * objeto una sola vez, y la función se vuelve a llamar en **cada**
       * reconexión. Así un token que cambió entre medias —otra sesión, otra
       * cuenta— se manda actualizado en vez de reintentar para siempre con el
       * viejo.
       */
      auth: (cb) => {
        void cargarToken().then((token) => cb({ token }));
      },
      // Sin esto, una app que vuelve del segundo plano tras perder cobertura se
      // queda muda para siempre y el usuario no ve mensajes nuevos hasta que la
      // reinicia.
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 8000,
    });

    // Un rechazo del handshake es silencioso por defecto: el socket reintenta
    // y la app se queda sin tiempo real sin que nada lo diga. Dejarlo en el
    // registro es lo que habría ahorrado descubrir esto por el síntoma.
    socket.on('connect_error', (error) => {
      console.warn('[petgo] el socket no pudo conectar:', error.message);
    });

    const reenviar = (tipo: EventoTiempoReal['tipo']) => (datos: { solicitudId?: string }) => {
      const evento = { tipo, solicitudId: datos?.solicitudId ?? '' } as EventoTiempoReal;
      for (const escucha of escuchasSocket) escucha(evento);
    };

    socket.on('mensaje', reenviar('mensaje'));
    socket.on('solicitud', reenviar('solicitud'));
    socket.on('notificacion', reenviar('notificacion'));
    socket.on('posicion', reenviar('posicion'));
  },

  desconectar: () => {
    socket?.disconnect();
    socket = null;
    escuchasSocket.clear();
  },

  suscribir: (escucha) => {
    escuchasSocket.add(escucha);
    return () => escuchasSocket.delete(escucha);
  },
};

export const tiempoReal: Transporte = USAR_MOCK ? transporteLocal : transporteSocket;

/**
 * ¿Hay tiempo real de verdad, entre dispositivos?
 *
 * Con el transporte local no lo hay, así que las consultas que dependen de él
 * mantienen un refresco periódico como red de seguridad. Con el socket ese
 * refresco sobra y se apaga: el servidor empuja.
 */
export const HAY_TIEMPO_REAL_REMOTO = !USAR_MOCK;
