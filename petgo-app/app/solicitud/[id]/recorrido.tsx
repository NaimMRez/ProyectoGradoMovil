import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import type MapView from 'react-native-maps';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BotonIcono } from '../../../src/components/Button';
import Card from '../../../src/components/Card';
import ErrorState from '../../../src/components/ErrorState';
import Icono from '../../../src/components/Icono';
import Mapa, {
  Recorrido,
  regionCercana,
  regionDelRecorrido,
} from '../../../src/components/Mapa';
import PressableScale from '../../../src/components/PressableScale';
import { Skeleton } from '../../../src/components/Skeleton';
import Texto from '../../../src/components/Texto';
import { useRecorrido, useSolicitud } from '../../../src/api/hooks';
import { elPaseoEmpezo } from '../../../src/api/estados';
import { useUsuario } from '../../../src/estado/sesion';
import { borde, superficie, texto, verde } from '../../../src/theme/colors';
import { espacio, profundidad, radio } from '../../../src/theme/layout';

/**
 * El recorrido del paseo, a pantalla completa.
 *
 * La tarjeta del seguimiento sirve para enterarse de un vistazo; esto sirve
 * para **mirar de verdad**: con zoom y arrastre, que es lo único que permite
 * comprobar que el cuidador se está moviendo por donde dice. Un mapa de ciento
 * noventa píxeles y sin gestos no responde esa pregunta.
 *
 * **Aquí no se enciende el GPS.** Lo hace la tarjeta del seguimiento, y esta
 * pantalla se abre siempre desde ella: al ser una pila, la de abajo sigue
 * montada y sigue emitiendo. Montar un segundo observador aquí duplicaría las
 * lecturas para que el servidor las descartara por repetidas.
 */
export default function RecorridoDelPaseo() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const usuario = useUsuario();
  const insets = useSafeAreaInsets();
  const mapa = useRef<MapView>(null);

  const solicitud = useSolicitud(id);
  const empezo = solicitud.data ? elPaseoEmpezo(solicitud.data) : false;
  const consulta = useRecorrido(id, empezo);

  const recorrido = consulta.data;
  const enCurso = recorrido?.compartiendo ?? false;

  /**
   * Si el mapa persigue al cuidador.
   *
   * Arranca en `true` y se apaga **en cuanto el dueño toca el mapa**: desde ese
   * momento es él quien lo conduce, y recolocarlo cada quince segundos sería
   * pelearse con él justo cuando está mirando algo de cerca.
   *
   * La detección va por el sistema de responders de React Native y no por los
   * eventos del mapa, por una razón concreta: `isGesture` de
   * `onRegionChangeComplete` sólo existe en Google Maps, y `onPanDrag` en iOS
   * exige desactivar el arrastre — es decir, exige romper justo lo que esta
   * pantalla viene a dar. El responder funciona igual en las dos.
   */
  const [siguiendo, setSiguiendo] = useState(true);

  const cuantos = recorrido?.puntos.length ?? 0;
  const ultimo = recorrido?.ultimo ?? null;

  useEffect(() => {
    if (!siguiendo || !ultimo) return;

    /**
     * Se mueve el centro, **no la región**.
     *
     * `animateToRegion` traería también el zoom del encuadre completo, así que
     * un dueño que se acercó a ver la esquina se vería alejado de golpe cada
     * vez que llega un punto. `animateCamera` con sólo el centro respeta el
     * zoom que eligió.
     */
    mapa.current?.animateCamera(
      { center: { latitude: ultimo.lat, longitude: ultimo.lng } },
      { duration: 600 },
    );
  }, [siguiendo, ultimo, cuantos]);

  if (solicitud.isError) {
    return (
      <View style={{ flex: 1, paddingTop: insets.top + espacio['7xl'] }}>
        <ErrorState clave="noEncontrada" onAccion={() => router.back()} />
      </View>
    );
  }

  const datos = solicitud.data;
  const esDueno = usuario.rol === 'dueno';
  const contraparte = esDueno ? datos?.cuidador : datos?.dueno;

  return (
    <View style={{ flex: 1, backgroundColor: superficie.app }}>
      {/* El mapa ocupa la pantalla y todo lo demás flota encima: en un mapa, el
          espacio que se le quita es información que se pierde. */}
      <View
        style={{ flex: 1 }}
        // Devuelve `false` a propósito: no quiere quedarse el gesto, sólo
        // enterarse de que existe. El mapa lo recibe igual.
        onStartShouldSetResponderCapture={() => {
          setSiguiendo(false);
          return false;
        }}
      >
        {consulta.isPending || !datos ? (
          <Skeleton alto={900} radioForma={0} />
        ) : recorrido && recorrido.puntos.length > 0 ? (
          <Mapa
            ref={mapa}
            region={regionDelRecorrido(
              recorrido.puntos,
              regionCercana(datos.lat, datos.lng),
            )}
          >
            <Recorrido
              puntos={recorrido.puntos}
              ultimo={recorrido.ultimo}
              enCurso={enCurso}
            />
          </Mapa>
        ) : (
          <View
            style={{
              flex: 1,
              alignItems: 'center',
              justifyContent: 'center',
              gap: espacio.xl,
              paddingHorizontal: espacio['6xl'],
            }}
          >
            <Icono nombre="my_location" tamano={28} color={texto.atenuado} />
            <Texto
              variante="cuerpo"
              color={texto.secundario}
              style={{ textAlign: 'center', lineHeight: 22 }}
            >
              {esDueno
                ? 'Todavía no llega ninguna señal del GPS del cuidador.'
                : 'Buscando tu ubicación. Deja la app abierta mientras paseas.'}
            </Texto>
          </View>
        )}
      </View>

      {/* ── Volver ──────────────────────────────────────────────────────────── */}
      <View
        style={{
          position: 'absolute',
          top: insets.top + espacio.xl,
          left: espacio['3xl'],
        }}
      >
        <BotonIcono
          icono="arrow_back"
          lado={42}
          radioBoton={radio.md}
          fondo={superficie.tarjeta}
          colorBorde={borde.suave}
          color={texto.medio}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          accessibilityLabel="Volver"
          style={profundidad.marcador}
        />
      </View>

      {/* ── Volver a seguir ─────────────────────────────────────────────────── */}
      {/* Sólo aparece cuando hace falta: mientras el mapa persigue al cuidador,
          un botón para pedirle que lo persiga sobra. Y sólo con el paseo en
          curso — en un recorrido terminado no hay a quién seguir. */}
      {!siguiendo && enCurso && ultimo ? (
        <PressableScale
          onPress={() => setSiguiendo(true)}
          fuerza="suave"
          haptico="ligero"
          accessibilityRole="button"
          accessibilityLabel="Volver a seguir al cuidador"
          style={[
            {
              position: 'absolute',
              right: espacio['3xl'],
              bottom: insets.bottom + 136,
              flexDirection: 'row',
              alignItems: 'center',
              gap: espacio.lg,
              backgroundColor: superficie.tarjeta,
              borderWidth: 1,
              borderColor: borde.suave,
              borderRadius: radio.pastilla,
              paddingVertical: espacio.xl,
              paddingHorizontal: espacio.xxl,
            },
            profundidad.marcador,
          ]}
        >
          <Icono nombre="my_location" tamano={17} color={verde.texto} />
          <Texto variante="botonS" color={verde.texto}>
            Seguir
          </Texto>
        </PressableScale>
      ) : null}

      {/* ── Panel de datos ─────────────────────────────────────────────────── */}
      <Card
        nivel="raised"
        radioTarjeta={radio.xxl}
        style={{
          position: 'absolute',
          left: espacio['3xl'],
          right: espacio['3xl'],
          bottom: insets.bottom + espacio['3xl'],
          padding: espacio['3xl'],
          gap: espacio.md,
        }}
      >
        {datos ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: espacio.xl }}>
              {/* El punto de color es el estado: verde mientras camina, apagado
                  cuando el recorrido ya está cerrado. Los dos tonos se eligen
                  por contraste y no por familia — la menta da 2,1 sobre blanco
                  e `inactivo` 2,97, los dos por debajo del mínimo. */}
              <View
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: radio.pastilla,
                  backgroundColor: enCurso ? verde.texto : texto.atenuado,
                }}
              />
              <Texto variante="tituloDenso" color={texto.fuerte} style={{ flex: 1 }} numberOfLines={1}>
                {enCurso
                  ? esDueno
                    ? `${contraparte?.primerNombre ?? 'El cuidador'} con ${datos.mascotasEtiqueta}`
                    : `Paseando con ${datos.mascotasEtiqueta}`
                  : `Paseo de ${datos.mascotasEtiqueta}`}
              </Texto>
            </View>

            <Texto variante="meta" color={texto.terciario}>
              {recorrido
                ? enCurso && recorrido.ultimaSenalEtiqueta
                  ? `${recorrido.metrosEtiqueta} · última señal ${recorrido.ultimaSenalEtiqueta.toLocaleLowerCase('es-BO')}`
                  : `${recorrido.metrosEtiqueta} recorridos · ${datos.fechaEtiqueta}`
                : datos.fechaEtiqueta}
            </Texto>
          </>
        ) : (
          <Skeleton alto={40} radioForma={radio.md} />
        )}
      </Card>
    </View>
  );
}
