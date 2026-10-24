import { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Button from '../src/components/Button';
import Card from '../src/components/Card';
import EmptyState from '../src/components/EmptyState';
import ErrorState from '../src/components/ErrorState';
import Icono from '../src/components/Icono';
import Pantalla, { CabeceraDetalle } from '../src/components/Pantalla';
import PressableScale from '../src/components/PressableScale';
import SheetConfirmar from '../src/components/SheetConfirmar';
import { ListaSkeleton, SkeletonNotificacion } from '../src/components/Skeleton';
import Texto from '../src/components/Texto';
import {
  useAceptarInteresado,
  useConfirmarFinalizacion,
  useNotificaciones,
  useVaciarNotificaciones,
} from '../src/api/hooks';
import type { Notificacion } from '../src/api/tipos';
import {
  intencion,
  notificacion as coloresNotificacion,
  texto,
} from '../src/theme/colors';
import { espacio, radio } from '../src/theme/layout';
import type { NombreIcono } from '../src/components/Icono';

const ICONO_POR_TIPO: Record<Notificacion['tipo'], NombreIcono> = {
  interes: 'person_add',
  confirmar: 'flag',
  iniciado: 'directions_walk',
  aceptado: 'how_to_reg',
  cancelada: 'cancel',
  // El código de entrega y el aviso de que se bloqueó. Un apretón de manos:
  // es lo que la notificación está pidiendo que ocurra en la puerta.
  entrega: 'handshake',
  // Un pedido directo esperando respuesta. El sobre enviado, porque es
  // exactamente eso: alguien le mandó una petición y está esperando.
  propuesta: 'send',
  // Y el no. El mismo icono que una cancelación, porque el resultado es ése.
  rechazada: 'cancel',
  // La calificación recibida. Una estrella: es lo que llega.
  calificacion: 'star',
  // El pago registrado.
  pago: 'paid',
};

function TarjetaNotificacion({
  aviso,
  onAccion,
  onVer,
  confirmando,
}: {
  aviso: Notificacion;
  onAccion: () => void;
  onVer: () => void;
  confirmando: boolean;
}) {
  const piel = coloresNotificacion[aviso.tipo];
  const conAcciones = Boolean(aviso.accionEtiqueta);

  return (
    <Card
      // Una no leída se distingue por superficie, no sólo por el punto: el
      // punto es de 8 px y se pierde en una lista larga.
      nivel={aviso.leida ? 'flat' : 'raised'}
      tono={aviso.leida ? 'apagado' : 'blanco'}
      onPress={conAcciones ? undefined : onVer}
      accessibilityLabel={`${aviso.titulo}. ${aviso.cuerpo}`}
      style={{ padding: espacio['3xl'] }}
    >
      <View style={{ flexDirection: 'row', gap: espacio.xl }}>
        <View
          style={{
            width: 38,
            height: 38,
            borderRadius: radio.md,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: piel.fondo,
          }}
        >
          <Icono nombre={ICONO_POR_TIPO[aviso.tipo]} tamano={20} color={piel.icono} />
        </View>

        <View style={{ flex: 1, gap: espacio.xs }}>
          <Texto variante="tituloDenso" color={texto.tarjeta} style={{ lineHeight: 19 }}>
            {aviso.titulo}
          </Texto>
          <Texto variante="cuerpoS" color={texto.secundario} style={{ lineHeight: 20 }}>
            {aviso.cuerpo}
          </Texto>
          <Texto variante="caption" color={texto.atenuado} style={{ marginTop: espacio.xs }}>
            {aviso.horaEtiqueta}
          </Texto>
        </View>

        {!aviso.leida ? (
          <View
            style={{
              width: 8,
              height: 8,
              borderRadius: radio.pastilla,
              backgroundColor: intencion.puntoNoLeida,
              marginTop: espacio.xs + 1,
            }}
          />
        ) : null}
      </View>

      {conAcciones ? (
        <View style={{ flexDirection: 'row', gap: espacio.lg, marginTop: espacio.xl + 1 }}>
          <Button
            titulo={aviso.accionEtiqueta!}
            tamano="pequeno"
            haptico="exito"
            cargando={confirmando}
            onPress={onAccion}
            style={{ flex: 1 }}
          />
          <Button titulo="Ver" variante="secundario" tamano="pequeno" onPress={onVer} />
        </View>
      ) : null}
    </Card>
  );
}

/**
 * Bandeja de notificaciones.
 *
 * Es **el camino principal de la confirmación del dueño**: el botón
 * "Confirmar" de una notificación de tipo `confirmar` es lo que cierra el
 * servicio. El botón equivalente del seguimiento es el secundario.
 */
export default function Notificaciones() {
  const insets = useSafeAreaInsets();

  const consulta = useNotificaciones();
  const vaciar = useVaciarNotificaciones();
  const confirmar = useConfirmarFinalizacion();
  const aceptar = useAceptarInteresado();

  /** La notificación cuyo "Aceptar" está esperando confirmación. */
  const [porAceptar, setPorAceptar] = useState<Notificacion | null>(null);

  const hayAlguna = (consulta.data?.length ?? 0) > 0;

  /**
   * "Ver" lleva donde está la información, que depende del tipo.
   *
   * Un interés lleva **a su conversación**, no a la lista de interesados: la
   * notificación habla de una persona concreta y el aviso ya dice cuál. Antes
   * los dos botones del bloque acababan en la misma lista, que es lo que los
   * hacía redundantes.
   */
  const abrir = (aviso: Notificacion) => {
    if (aviso.tipo === 'interes' && aviso.interesId) {
      router.push(`/chat/${aviso.interesId}`);
      return;
    }
    if (aviso.solicitudId) router.push(`/solicitud/${aviso.solicitudId}`);
  };

  /**
   * El botón principal. Sólo dos tipos lo tienen y hacen cosas distintas:
   * `confirmar` cierra el servicio, `interes` acepta al cuidador. Los dos son
   * irreversibles, pero sólo el segundo deja gente fuera, así que es el único
   * que pide confirmación.
   */
  const ejecutar = (aviso: Notificacion) => {
    if (aviso.tipo === 'confirmar' && aviso.solicitudId) {
      confirmar.mutate(aviso.solicitudId);
      return;
    }
    if (aviso.tipo === 'interes' && aviso.solicitudId && aviso.interesId) {
      setPorAceptar(aviso);
    }
  };

  return (
    <Pantalla contentContainerStyle={{ paddingTop: insets.top + espacio.xl }}>
      {/* Se llega aquí desde la campana, no desde la barra de tabs, así que la
          salida es el botón de volver. Antes se pintaba la barra con `activo=""`
          — ningún tab marcado — y eso dejaba a los cuatro repartiéndose el
          hueco de tres, con un vacío al final. */}
      <CabeceraDetalle
        titulo="Notificaciones"
        derecha={
          hayAlguna ? (
            <PressableScale
              onPress={() => vaciar.mutate()}
              fuerza="fuerte"
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Vaciar notificaciones"
            >
              <Texto variante="enlace" color={texto.terciario}>
                Vaciar
              </Texto>
            </PressableScale>
          ) : null
        }
      />

        <View style={{ marginTop: espacio['4xl'], gap: espacio.xl - 1 }}>
          {consulta.isPending ? (
            <ListaSkeleton cuantos={4} separacion={espacio.xl - 1}>
              <SkeletonNotificacion />
            </ListaSkeleton>
          ) : consulta.isError ? (
            <ErrorState clave="red" onAccion={() => void consulta.refetch()} />
          ) : !hayAlguna ? (
            <EmptyState clave="notificaciones" />
          ) : (
            consulta.data.map((aviso) => (
              <TarjetaNotificacion
                key={aviso.id}
                aviso={aviso}
                confirmando={
                  (confirmar.isPending && confirmar.variables === aviso.solicitudId) ||
                  (aceptar.isPending && aceptar.variables?.interesId === aviso.interesId)
                }
                onAccion={() => ejecutar(aviso)}
                onVer={() => abrir(aviso)}
              />
            ))
          )}
        </View>

      <SheetConfirmar
        abierto={porAceptar !== null}
        titulo="¿Aceptar a este cuidador?"
        cuerpo={
          `El paseo queda a su cargo y la solicitud deja de estar publicada. ` +
          `Los demás interesados quedarán fuera y no podrás cambiar de cuidador.`
        }
        etiquetaConfirmar="Aceptar servicio"
        cargando={aceptar.isPending}
        onCerrar={() => setPorAceptar(null)}
        onConfirmar={() => {
          if (!porAceptar?.solicitudId || !porAceptar.interesId) return;
          aceptar.mutate(
            { solicitudId: porAceptar.solicitudId, interesId: porAceptar.interesId },
            { onSuccess: () => setPorAceptar(null) },
          );
        }}
      />
    </Pantalla>
  );
}
