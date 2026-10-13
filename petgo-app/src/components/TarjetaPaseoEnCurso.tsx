import { View, type StyleProp, type ViewStyle } from 'react-native';
import { router } from 'expo-router';

import Card from './Card';
import Icono from './Icono';
import Mapa, { Recorrido, regionCercana, regionDelRecorrido } from './Mapa';
import PressableScale from './PressableScale';
import Texto from './Texto';
import { useRecorrido } from '../api/hooks';
import type { Solicitud } from '../api/tipos';
import { superficie, texto, verde } from '../theme/colors';
import { espacio, radio } from '../theme/layout';

const ALTO_MAPA = 120;

/**
 * El paseo que está pasando ahora mismo, en el inicio del dueño.
 *
 * Va alta en la pantalla y no enterrada en el detalle de la solicitud porque
 * responde la pregunta que el dueño va a hacerse diez veces durante esa hora:
 * dónde está mi perro. Tres toques para eso son dos de más.
 *
 * Aparece sola cuando hay paseo y desaparece sola cuando acaba, así que no
 * necesita un estado vacío — el motivo por el que no es una pestaña fija.
 */
export default function TarjetaPaseoEnCurso({
  solicitud,
  style,
}: {
  solicitud: Solicitud;
  /** El margen lo pone quien la coloca, no la tarjeta. */
  style?: StyleProp<ViewStyle>;
}) {
  const consulta = useRecorrido(solicitud.id);
  const recorrido = consulta.data;

  const region = recorrido && recorrido.puntos.length > 0
    ? regionDelRecorrido(recorrido.puntos, regionCercana(solicitud.lat, solicitud.lng))
    : regionCercana(solicitud.lat, solicitud.lng);

  return (
    <PressableScale
      onPress={() => router.push(`/solicitud/${solicitud.id}/recorrido`)}
      fuerza="suave"
      accessibilityRole="button"
      accessibilityLabel={`${solicitud.mascotasEtiqueta} está de paseo. Ver el recorrido en el mapa`}
      style={style}
    >
      <Card nivel="raised" radioTarjeta={radio.xxl} style={{ overflow: 'hidden' }}>
        <View style={{ height: ALTO_MAPA, backgroundColor: superficie.hundida }}>
          {recorrido && recorrido.puntos.length > 0 ? (
            <Mapa interactivo={false} region={region}>
              <Recorrido
                puntos={recorrido.puntos}
                ultimo={recorrido.ultimo}
                enCurso={recorrido.compartiendo}
              />
            </Mapa>
          ) : (
            // Sin lecturas todavía: el GPS tarda unos segundos, y bajo techo
            // más. No es un error, así que no se pinta como tal.
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <Texto variante="meta" color={texto.terciario}>
                Esperando la señal del GPS
              </Texto>
            </View>
          )}
        </View>

        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: espacio.xl,
            paddingVertical: espacio.xxl,
            paddingHorizontal: espacio['3xl'],
          }}
        >
          {/* El punto verde es lo que dice "ahora": sin él, la tarjeta se lee
              como un paseo cualquiera del historial.
              En `verde.texto` y no en la menta: ésta da 2,1 sobre el blanco de
              la tarjeta y a nueve píxeles no se vería. */}
          <View
            style={{
              width: 9,
              height: 9,
              borderRadius: radio.pastilla,
              backgroundColor: verde.texto,
            }}
          />
          <View style={{ flex: 1 }}>
            <Texto variante="tituloDenso" color={texto.fuerte} numberOfLines={1}>
              {`${solicitud.mascotasEtiqueta} está de paseo`}
            </Texto>
            <Texto variante="meta" color={texto.terciario} numberOfLines={1}>
              {recorrido?.ultimaSenalEtiqueta
                ? `${recorrido.metrosEtiqueta} · última señal ${recorrido.ultimaSenalEtiqueta.toLocaleLowerCase('es-BO')}`
                : 'Toca para ver el recorrido'}
            </Texto>
          </View>
          <Icono nombre="chevron_right" tamano={20} color={texto.terciario} />
        </View>
      </Card>
    </PressableScale>
  );
}
