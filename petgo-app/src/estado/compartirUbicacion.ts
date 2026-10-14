import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Platform } from 'react-native';
import * as Location from 'expo-location';

import { useSubirPosiciones } from '../api/hooks';
import type { LecturaGps } from '../api/tipos';

/**
 * Compartir la ubicación durante el paseo, desde el teléfono del cuidador.
 *
 * **Sólo funciona con la app en primer plano, y eso es una limitación real.**
 * La ubicación en segundo plano no existe en Expo Go: la documentación de SDK
 * 57 lo dice de las dos plataformas, y habilitarla exige un development build,
 * el permiso de segundo plano y un servicio en primer plano en Android. Mientras
 * tanto, el cuidador que bloquea el teléfono deja de emitir y el dueño ve la
 * línea detenida — con su "última señal hace X" diciendo exactamente eso.
 *
 * Todo lo demás está escrito para no tener que cambiar cuando se dé ese paso:
 * el buffer, el envío en lotes y el reintento son los mismos que necesita una
 * tarea de segundo plano, y el servidor y la pantalla del dueño no se enteran
 * de cuál de los dos modos está emitiendo.
 */

/**
 * Cada cuánto se sube el buffer.
 *
 * **No conviene bajarlo por debajo de lo que tarda el GPS en tener algo nuevo
 * que decir.** Subir cada dos segundos no haría que el dueño viera más: la
 * mayoría de las vueltas encontrarían el buffer vacío, y el techo lo pone la
 * lectura, no el envío.
 *
 * Diez segundos van emparejados con los diez metros de abajo: a paso de paseo
 * eso es una lectura cada ocho segundos, así que casi cada subida lleva un
 * punto nuevo y casi ninguna va en balde.
 */
const INTERVALO_SUBIDA_MS = 10_000;

/**
 * Cuánto tiene que haber caminado para que el GPS avise.
 *
 * Es el filtro más barato de todos, porque lo aplica el sistema operativo antes
 * de despertar a la app: un cuidador parado en un semáforo no genera lecturas
 * en vez de generarlas para que el servidor las tire.
 *
 * **Éste es el número que de verdad decide cuán fluida se ve la línea**, y el
 * único que se paga en batería: cuanto más corto, más tiempo trabaja el chip
 * del GPS. Diez metros son unos ocho segundos a paso de paseo.
 *
 * Por debajo de diez no merece la pena bajarlo: ahí ya se entra en el margen de
 * error del propio GPS, y el servidor descartaría esas lecturas por no poder
 * distinguirlas de su ruido.
 */
const METROS_ENTRE_LECTURAS = 10;

/**
 * Y un suelo de tiempo, para que una señal que salta no inunde el buffer.
 *
 * Cinco segundos y no diez porque **iOS ignora este parámetro**: allí sólo
 * cuenta la distancia. Con el suelo en diez, Android iba más lento que iOS sin
 * ningún motivo, y la misma app se comportaba distinto en cada teléfono.
 */
const MS_ENTRE_LECTURAS = 5_000;

/**
 * Cuántas lecturas acepta el servidor por lote. Tiene que ser el mismo número.
 *
 * Un buffer más grande no se descarta: se trocea y se manda en varias vueltas.
 * Tirar lo acumulado dejaría un hueco en el recorrido justo donde hubo mala
 * cobertura, que es donde más interesa saber por dónde se anduvo.
 */
const PUNTOS_POR_LOTE = 200;

export type EstadoCompartir =
  /** No toca: el paseo no está en curso, o quien mira no es el cuidador. */
  | 'apagado'
  | 'pidiendo'
  | 'compartiendo'
  | 'denegada'
  /** Hay permiso pero el GPS no da nada: bajo techo, modo avión. */
  | 'error';

export type Compartir = {
  estado: EstadoCompartir;
  /** Lecturas esperando a subir. Mayor que cero significa que algo no llegó. */
  pendientes: number;
  abrirAjustes: () => void;
};

export function useCompartirUbicacion(
  solicitudId: string | undefined,
  /** Lo manda el servidor en el recorrido: la misma regla que autoriza escribir. */
  activo: boolean,
): Compartir {
  const subir = useSubirPosiciones();

  const [estado, setEstado] = useState<EstadoCompartir>('apagado');
  const [pendientes, setPendientes] = useState(0);

  /**
   * El buffer va en una ref y no en estado.
   *
   * Si fuera estado, cada lectura del GPS volvería a renderizar la pantalla
   * entera y el temporizador de subida se rearmaría con cada punto. Lo que sí
   * es estado es el **número** de pendientes, porque eso sí se pinta.
   */
  const buffer = useRef<LecturaGps[]>([]);

  const vaciar = useCallback(
    async (id: string) => {
      if (buffer.current.length === 0) return;

      // Se saca del buffer antes de mandarlo, pero no se da por perdido: si la
      // subida falla, el lote vuelve al principio de la cola. Sin eso, un túnel
      // sin cobertura abriría un hueco permanente en el recorrido.
      const lote = buffer.current.slice(0, PUNTOS_POR_LOTE);

      try {
        await subir.mutateAsync({ solicitudId: id, puntos: lote });
        buffer.current = buffer.current.slice(lote.length);
      } catch {
        // Nada: el lote sigue en el buffer y lo intenta la vuelta siguiente.
        // No hay aviso al usuario a propósito — no puede arreglar la cobertura,
        // y un error cada treinta segundos sería ruido sobre algo que se
        // resuelve solo.
      }

      setPendientes(buffer.current.length);
    },
    [subir],
  );

  useEffect(() => {
    if (!solicitudId || !activo) {
      setEstado('apagado');
      return;
    }

    let suscripcion: Location.LocationSubscription | null = null;
    let temporizador: ReturnType<typeof setInterval> | null = null;
    let vivo = true;

    const arrancar = async () => {
      setEstado('pidiendo');

      try {
        const permiso = await Location.requestForegroundPermissionsAsync();
        if (!vivo) return;

        if (!permiso.granted) {
          setEstado('denegada');
          return;
        }

        suscripcion = await Location.watchPositionAsync(
          {
            // `High` y no `Balanced` como en el resto de la app: allí se decide
            // si un paseo está a 600 m o a 3 km y sobran unos metros, aquí se
            // dibuja por qué calle se fue. Con `Balanced` la línea sería ruido.
            accuracy: Location.Accuracy.High,
            distanceInterval: METROS_ENTRE_LECTURAS,
            timeInterval: MS_ENTRE_LECTURAS,
          },
          (posicion) => {
            buffer.current.push({
              lat: posicion.coords.latitude,
              lng: posicion.coords.longitude,
              precision: posicion.coords.accuracy ?? undefined,
              // La hora del teléfono, no la de ahora: si el lote se sube tarde,
              // el servidor tiene que saber cuándo se leyó de verdad.
              medidoEn: new Date(posicion.timestamp),
            });
            setPendientes(buffer.current.length);
          },
        );

        if (!vivo) {
          suscripcion.remove();
          return;
        }

        setEstado('compartiendo');
        temporizador = setInterval(() => void vaciar(solicitudId), INTERVALO_SUBIDA_MS);
      } catch {
        if (vivo) setEstado('error');
      }
    };

    void arrancar();

    return () => {
      vivo = false;
      suscripcion?.remove();
      if (temporizador) clearInterval(temporizador);

      // Un último intento al salir, para no perder lo que quedara en el buffer:
      // el cuidador que cierra la pantalla justo antes de un ciclo de subida es
      // el caso normal, no el raro.
      void vaciar(solicitudId);
    };
    // `vaciar` cambia de identidad con la mutación y volvería a pedir el
    // permiso y a rearmar el GPS en cada render. Lo que tiene que reiniciar
    // esto es cambiar de paseo o que el paseo empiece o acabe, y nada más.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [solicitudId, activo]);

  const abrirAjustes = useCallback(() => {
    // Lo mismo que hace `useUbicacion`: a un permiso denegado de forma
    // permanente no sirve volver a pedírselo, el sistema ya no pregunta.
    if (Platform.OS === 'ios') void Linking.openURL('app-settings:');
    else void Linking.openSettings();
  }, []);

  return { estado, pendientes, abrirAjustes };
}
