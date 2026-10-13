import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import type MapView from 'react-native-maps';
import { router } from 'expo-router';

import Card from './Card';
import Icono from './Icono';
import Mapa, { Recorrido, regionCercana, regionDelRecorrido } from './Mapa';
import PressableScale from './PressableScale';
import { Skeleton } from './Skeleton';
import Texto from './Texto';
import { useRecorrido } from '../api/hooks';
import { elPaseoEmpezo } from '../api/estados';
import type { Solicitud } from '../api/tipos';
import { useCompartirUbicacion } from '../estado/compartirUbicacion';
import { ambar, superficie, texto, verde } from '../theme/colors';
import { espacio, radio } from '../theme/layout';

const ALTO_MAPA = 190;

/**
 * El recorrido del paseo, en el seguimiento.
 *
 * Hace dos cosas que parecen una: **al dueño le muestra** por dónde va su perro,
 * y **en el teléfono del cuidador enciende el GPS** que produce esa línea. Están
 * juntas porque es la misma tarjeta la que aparece y desaparece con el paseo, y
 * separarlas significaría dos condiciones que mantener en paralelo.
 *
 * Quien decide si hay que emitir no es esta pantalla: es el servidor, en
 * `compartiendo`. La app sólo sabe quién está mirando.
 */
export default function TarjetaRecorrido({
  solicitud,
  esDueno,
}: {
  solicitud: Solicitud;
  esDueno: boolean;
}) {
  const mapa = useRef<MapView>(null);

  // Sólo se pregunta por el recorrido si el paseo llegó a empezar. Antes de eso
  // la respuesta sería una lista vacía, y pedirla en cada servicio aceptado es
  // una petición por nada.
  const empezo = elPaseoEmpezo(solicitud);
  const consulta = useRecorrido(solicitud.id, empezo);
  const recorrido = consulta.data;

  const enCurso = recorrido?.compartiendo ?? false;

  // El GPS se enciende sólo en el teléfono del cuidador, y sólo mientras el
  // servidor diga que el paseo está en curso.
  const compartir = useCompartirUbicacion(solicitud.id, !esDueno && enCurso);

  /**
   * El mapa persigue la línea mientras crece.
   *
   * `Mapa` pasa la región a `initialRegion`, así que no se recoloca solo: sin
   * esto, el cuidador se saldría del encuadre a las dos cuadras y el dueño
   * vería un mapa quieto con la línea escapándose por el borde. Se anima por
   * la referencia, que es lo que admite un mapa no interactivo.
   */
  const cuantos = recorrido?.puntos.length ?? 0;
  useEffect(() => {
    if (!recorrido || cuantos === 0) return;
    mapa.current?.animateToRegion(
      regionDelRecorrido(recorrido.puntos, regionCercana(solicitud.lat, solicitud.lng)),
      600,
    );
  }, [cuantos, recorrido, solicitud.lat, solicitud.lng]);

  if (!empezo) return null;

  const titulo = enCurso
    ? esDueno
      ? `Por dónde va ${solicitud.mascotasEtiqueta}`
      : 'Tu recorrido'
    : 'Recorrido del paseo';

  return (
    <Card
      nivel="raised"
      radioTarjeta={radio.xxl}
      style={{ marginTop: espacio.xxl, padding: espacio['3xl'], gap: espacio.xxl }}
    >
      <PressableScale
        onPress={() => router.push(`/solicitud/${solicitud.id}/recorrido`)}
        fuerza="suave"
        accessibilityRole="button"
        accessibilityLabel="Abrir el recorrido a pantalla completa"
        style={{ flexDirection: 'row', alignItems: 'center', gap: espacio.xl }}
      >
        <Icono
          nombre={enCurso ? 'directions_walk' : 'timeline'}
          tamano={20}
          color={verde.texto}
        />
        <View style={{ flex: 1 }}>
          <Texto variante="tituloDenso" color={texto.fuerte} numberOfLines={1}>
            {titulo}
          </Texto>
          {recorrido ? (
            <Texto variante="meta" color={texto.terciario}>
              {/* Mientras pasea, cuándo fue la última señal importa más que el
                  total: es lo que distingue "va caminando" de "se quedó sin
                  batería". Terminado, lo que queda es cuánto caminaron. */}
              {enCurso && recorrido.ultimaSenalEtiqueta
                ? `${recorrido.metrosEtiqueta} · última señal ${recorrido.ultimaSenalEtiqueta.toLocaleLowerCase('es-BO')}`
                : `${recorrido.metrosEtiqueta} recorridos`}
            </Texto>
          ) : null}
        </View>
        {/* El chevron es lo que insinúa que hay algo más grande detrás: un mapa
            de ciento noventa píxeles y sin gestos no dice que se pueda abrir. */}
        <Icono nombre="fullscreen" tamano={20} color={texto.terciario} />
      </PressableScale>

      <PressableScale
        onPress={() => router.push(`/solicitud/${solicitud.id}/recorrido`)}
        fuerza="suave"
        accessibilityRole="button"
        accessibilityLabel="Abrir el recorrido a pantalla completa"
        style={{
          height: ALTO_MAPA,
          borderRadius: radio.lg,
          overflow: 'hidden',
          backgroundColor: superficie.hundida,
        }}
      >
        {consulta.isPending ? (
          <Skeleton alto={ALTO_MAPA} radioForma={radio.lg} />
        ) : recorrido && recorrido.puntos.length > 0 ? (
          <Mapa
            ref={mapa}
            interactivo={false}
            region={regionDelRecorrido(
              recorrido.puntos,
              regionCercana(solicitud.lat, solicitud.lng),
            )}
          >
            <Recorrido
              puntos={recorrido.puntos}
              ultimo={recorrido.ultimo}
              enCurso={enCurso}
            />
          </Mapa>
        ) : (
          // Sin ninguna lectura todavía. No es un error: el GPS tarda unos
          // segundos en dar la primera, y bajo techo tarda más.
          <View
            style={{
              flex: 1,
              alignItems: 'center',
              justifyContent: 'center',
              gap: espacio.lg,
              paddingHorizontal: espacio['4xl'],
            }}
          >
            {/* `atenuado` y no `inactivo`: éste da 2,33 sobre el gris de la
                caja, por debajo del 3:1 que pide un icono. */}
            <Icono nombre="my_location" tamano={22} color={texto.atenuado} />
            <Texto
              variante="meta"
              color={texto.terciario}
              style={{ textAlign: 'center', lineHeight: 18 }}
            >
              {esDueno
                ? 'Esperando la primera señal del GPS del cuidador.'
                : 'Buscando tu ubicación. Deja la app abierta mientras paseas.'}
            </Texto>
          </View>
        )}
      </PressableScale>

      {/* ── Lo que ve el cuidador sobre su propio GPS ───────────────────────── */}
      {/* No se recoge nada en silencio: quien está compartiendo su ubicación
          tiene que verlo dicho, y ver la misma línea que ve el dueño. */}
      {!esDueno && enCurso ? <AvisoCompartir compartir={compartir} /> : null}
    </Card>
  );
}

/** El estado del GPS del cuidador, en una línea. */
function AvisoCompartir({
  compartir,
}: {
  compartir: ReturnType<typeof useCompartirUbicacion>;
}) {
  if (compartir.estado === 'denegada') {
    return (
      <PressableScale
        onPress={compartir.abrirAjustes}
        fuerza="suave"
        accessibilityRole="button"
        accessibilityLabel="Abrir los ajustes para permitir la ubicación"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: espacio.lg,
          backgroundColor: ambar.fondo,
          borderRadius: radio.lg,
          paddingVertical: espacio.xl,
          paddingHorizontal: espacio.xxl,
        }}
      >
        <Icono nombre="location_off" tamano={18} color={ambar.icono} />
        <Texto variante="meta" color={ambar.cuerpo} style={{ flex: 1, lineHeight: 17 }}>
          Sin permiso de ubicación, el dueño no puede seguir el paseo. Toca para
          permitirlo.
        </Texto>
      </PressableScale>
    );
  }

  const leyenda =
    compartir.estado === 'error'
      ? 'No se consigue señal del GPS. El dueño verá el recorrido detenido.'
      : compartir.pendientes > 0
        ? `Compartiendo tu ubicación · ${compartir.pendientes} por enviar`
        : 'Compartiendo tu ubicación con el dueño';

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: espacio.lg,
        backgroundColor: superficie.aviso,
        borderRadius: radio.lg,
        paddingVertical: espacio.xl,
        paddingHorizontal: espacio.xxl,
      }}
    >
      <Icono
        nombre={compartir.estado === 'error' ? 'location_off' : 'my_location'}
        tamano={18}
        color={compartir.estado === 'error' ? ambar.icono : verde.texto}
      />
      <Texto variante="meta" color={texto.secundario} style={{ flex: 1, lineHeight: 17 }}>
        {leyenda}
      </Texto>
    </View>
  );
}
