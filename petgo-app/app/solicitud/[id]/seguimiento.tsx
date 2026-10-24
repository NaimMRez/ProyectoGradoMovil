import { useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Button from '../../../src/components/Button';
import Card from '../../../src/components/Card';
import ErrorState from '../../../src/components/ErrorState';
import Icono from '../../../src/components/Icono';
import Pantalla, { CabeceraDetalle } from '../../../src/components/Pantalla';
import PhotoPlaceholder from '../../../src/components/PhotoPlaceholder';
import PressableScale from '../../../src/components/PressableScale';
import { Skeleton } from '../../../src/components/Skeleton';
import StatusBadge from '../../../src/components/StatusBadge';
import TarjetaEntrega from '../../../src/components/TarjetaEntrega';
import TarjetaRecorrido from '../../../src/components/TarjetaRecorrido';
import TarjetaPropuesta from '../../../src/components/TarjetaPropuesta';
import TabBarDetalle, { ESPACIO_BARRA } from '../../../src/components/TabBarDetalle';
import TarjetaCalificar, {
  LineaCalificacion,
} from '../../../src/components/TarjetaCalificar';
import TarjetaCobro, {
  AvisoFaltaPagar,
  LineaPagado,
} from '../../../src/components/TarjetaCobro';
import Texto from '../../../src/components/Texto';
import {
  useAvanzarEstado,
  useCancelarSolicitud,
  useConfirmarFinalizacion,
  useSolicitud,
} from '../../../src/api/hooks';
import {
  cuidadorDebeDevolver,
  cuidadorDebeResponder,
  cuidadorPuedeAvanzar,
  duenoEsperaRespuesta,
  fueRechazada,
  duenoPuedeConfirmar,
  hayQueMostrarEntrega,
  puedeCancelar,
} from '../../../src/api/estados';
import { urlDeArchivo } from '../../../src/api/config';
import type { Hito } from '../../../src/api/tipos';
import { useUsuario } from '../../../src/estado/sesion';
import { ambar, borde, intencion, superficie, texto, verde } from '../../../src/theme/colors';
import { espacio, radio } from '../../../src/theme/layout';

/**
 * Una entrada del timeline.
 *
 * El indicador y la línea van en una columna propia a la izquierda para que la
 * línea vertical pueda unir un punto con el siguiente sin depender de la altura
 * del texto de al lado.
 */
function EntradaHito({ hito, ultima }: { hito: Hito; ultima: boolean }) {
  const alcanzado = hito.fase !== 'pendiente';

  const piel =
    hito.fase === 'completado'
      ? { fondo: verde.primario, borde: verde.primario, icono: texto.sobreAccion }
      : hito.fase === 'actual'
        ? { fondo: ambar.actualFondo, borde: ambar.actualBorde, icono: ambar.actualIcono }
        : { fondo: superficie.tarjeta, borde: borde.suave, icono: texto.inactivo };

  return (
    <View style={{ flexDirection: 'row', gap: espacio['3xl'] - 1 }}>
      <View style={{ alignItems: 'center' }}>
        <View
          style={{
            width: 26,
            height: 26,
            borderRadius: radio.pastilla,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: piel.fondo,
            borderWidth: 2,
            borderColor: piel.borde,
          }}
        >
          <Icono
            nombre={hito.fase === 'completado' ? 'check' : hito.icono}
            tamano={15}
            color={piel.icono}
          />
        </View>

        {!ultima ? (
          <View
            style={{
              width: 2,
              flex: 1,
              minHeight: 30,
              backgroundColor:
                hito.fase === 'completado' ? verde.primario : borde.tarjeta,
            }}
          />
        ) : null}
      </View>

      <View style={{ flex: 1, paddingBottom: ultima ? 0 : espacio['4xl'] }}>
        <Texto
          variante="nombreS"
          color={alcanzado ? texto.principal : texto.atenuado}
        >
          {hito.etiqueta}
        </Texto>
        <Texto variante="meta" color={texto.tenue} style={{ marginTop: espacio.xxs }}>
          {hito.detalle}
        </Texto>
      </View>
    </View>
  );
}

/**
 * Seguimiento del servicio.
 *
 * Es donde se ejerce la regla que sostiene todo el flujo: **el cuidador avanza
 * hasta `proceso` y desde ahí marca el fin del paseo, pero sólo el dueño cierra
 * el servicio como `finalizada`.** Marcar el fin no finaliza nada: activa
 * `awaitingConfirmation` y deja el estado donde estaba.
 *
 * Mientras esa bandera esté activa, el botón de avanzar del cuidador
 * desaparece y en su lugar ve el aviso de espera. La ruta principal de la
 * confirmación es la notificación; el botón de aquí es la secundaria.
 */
export default function Seguimiento() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const usuario = useUsuario();
  const insets = useSafeAreaInsets();


  const consulta = useSolicitud(id);
  const avanzar = useAvanzarEstado();
  const confirmar = useConfirmarFinalizacion();
  const cancelar = useCancelarSolicitud();

  const esDueno = usuario.rol === 'dueno';
  const solicitud = consulta.data;

  if (consulta.isError) {
    return (
      <View style={{ flex: 1, paddingTop: insets.top + espacio['7xl'] }}>
        <ErrorState clave="noEncontrada" onAccion={() => router.back()} />
      </View>
    );
  }

  if (!solicitud) {
    return (
      <Pantalla
        relleno="detalle"
        contentContainerStyle={{ paddingTop: insets.top + espacio.xl, gap: espacio.xxl }}
      >
        <Skeleton alto={40} radioForma={radio.md} ancho="60%" />
        <Skeleton alto={96} radioForma={radio.xxl} />
        <Skeleton alto={320} radioForma={radio.xxl} />
      </Pantalla>
    );
  }

  // Del serializador del servidor, no del listado simulado. Buscar por id en
  // `USUARIOS` funcionaba sólo con el adaptador de prueba: contra el backend
  // real los ids son los de la base, no están en esa lista, y la contraparte
  // salía siempre `null` — lo que dejaba sin pintar **las acciones enteras**.
  // Es el mismo fallo que ya se corrigió en el detalle de la solicitud.
  const contraparte = esDueno ? solicitud.cuidador : solicitud.dueno;

  const esperando = solicitud.awaitingConfirmation;
  const cuidadorAvanza = !esDueno && cuidadorPuedeAvanzar(solicitud);
  const devolver = !esDueno && cuidadorDebeDevolver(solicitud);

  /**
   * Cuál de las tres caras del pedido directo toca, si alguna.
   *
   * Se resuelve aquí y no dentro de la tarjeta para que la pantalla decida si
   * la pinta: una tarjeta que se monta siempre y se devuelve vacía deja un
   * hueco en la composición que no se explica.
   */
  const propuesta = !esDueno && cuidadorDebeResponder(solicitud)
    ? ('cuidador-responde' as const)
    : esDueno && duenoEsperaRespuesta(solicitud)
      ? ('dueno-espera' as const)
      : esDueno && fueRechazada(solicitud)
        ? ('dueno-rechazada' as const)
        : null;
  const puedeContactar = solicitud.hiloId !== null;

  return (
    <View style={{ flex: 1, backgroundColor: superficie.app }}>
      <Pantalla
        relleno="detalle"
        contentContainerStyle={{
          paddingTop: insets.top + espacio.xl,
          paddingBottom: insets.bottom + espacio['7xl'] + ESPACIO_BARRA,
        }}
      >
        <CabeceraDetalle titulo="Seguimiento" onAtras={() => router.back()} />

        {/* ── Resumen ──────────────────────────────────────────────────── */}
        <Card
          nivel="raised"
          radioTarjeta={radio.xxl}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: espacio['3xl'],
            padding: espacio['4xl'] - 2,
            marginTop: espacio['5xl'],
          }}
        >
          <PhotoPlaceholder
            fotoUrl={solicitud.fotoUrl}
            nombre={solicitud.mascotas[0]?.nombre}
            tamano={54}
            radioFoto={radio.xl}
          />
          <View style={{ flex: 1, gap: espacio.xxs }}>
            <Texto variante="nombre" color={texto.principal} numberOfLines={1}>
              {solicitud.mascotasEtiqueta}
            </Texto>
            <Texto variante="meta" color={texto.terciario}>
              {`${solicitud.fechaEtiqueta} · ${solicitud.duracionEtiqueta}`}
            </Texto>
          </View>
          <StatusBadge estado={solicitud.estado} etiqueta={solicitud.estadoEtiqueta} />
        </Card>

        {/* ── El traspaso del perro ─────────────────────────────────────── */}
        {/* Va arriba del timeline, no abajo con las acciones: mientras haya un
            código pendiente es lo único que se puede hacer en esta pantalla, y
            el historial es consulta. La misma tarjeta está en el chat — el
            componente es uno, así que las dos no se pueden desincronizar. */}
        {hayQueMostrarEntrega(solicitud.entrega, esDueno, solicitud.estado) ? (
          <Card
            nivel="flat"
            radioTarjeta={radio.tarjeta}
            style={{
              marginTop: espacio.xxl,
              padding: espacio['3xl'],
              backgroundColor: solicitud.entrega.agotado
                ? ambar.fondo
                : superficie.destacada,
              borderColor: solicitud.entrega.agotado ? ambar.borde : borde.suave,
            }}
          >
            <TarjetaEntrega
              entrega={solicitud.entrega}
              solicitudId={solicitud.id}
              esDueno={esDueno}
              estado={solicitud.estado}
              contraparte={contraparte?.primerNombre ?? (esDueno ? 'tu cuidador' : 'el dueño')}
              mascotas={solicitud.mascotasEtiqueta}
            />
          </Card>
        ) : null}

        {/* ── El recorrido del paseo ────────────────────────────────────── */}
        {/* Debajo del traspaso y encima del timeline: el orden de la pantalla
            es lo que hay que hacer, lo que está pasando, y lo que ya pasó. La
            tarjeta se oculta sola mientras el paseo no haya empezado. */}
        <TarjetaRecorrido solicitud={solicitud} esDueno={esDueno} />

        {/* ── La devolución del perro ───────────────────────────────────── */}
        {/* La prueba del final: la foto, a quién se le entregó y lo que el
            cuidador tenga que contar. Se queda después de cerrar el servicio,
            porque es la constancia — y el cuidador la necesita tanto como el
            dueño, por si después alguien dice que el perro no volvió. */}
        {solicitud.devolucion ? (
          <Card
            nivel="raised"
            radioTarjeta={radio.xxl}
            style={{ marginTop: espacio.xxl, overflow: 'hidden' }}
          >
            {solicitud.devolucion.fotoUrl ? (
              <Image
                source={{ uri: urlDeArchivo(solicitud.devolucion.fotoUrl) ?? undefined }}
                style={{ width: '100%', height: 220, backgroundColor: superficie.hundida }}
                contentFit="cover"
                accessibilityLabel={`Foto de ${solicitud.mascotasEtiqueta} al ser devuelto`}
              />
            ) : null}

            <View style={{ padding: espacio['3xl'], gap: espacio.md }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: espacio.xl }}>
                <Icono nombre="handshake" tamano={20} color={verde.texto} />
                <Texto variante="tituloDenso" color={texto.fuerte} style={{ flex: 1 }}>
                  {solicitud.devolucion.receptorEtiqueta}
                </Texto>
              </View>

              <Texto variante="meta" color={texto.terciario}>
                {solicitud.devolucion.cuandoEtiqueta}
              </Texto>

              {solicitud.devolucion.comentario ? (
                <Texto
                  variante="cuerpoS"
                  color={texto.secundario}
                  style={{ marginTop: espacio.xs, lineHeight: 21 }}
                >
                  {`“${solicitud.devolucion.comentario}”`}
                </Texto>
              ) : null}
            </View>
          </Card>
        ) : null}

        {/* ── Aviso de confirmación pendiente ──────────────────────────── */}
        {esperando ? (
          <Card
            nivel="flat"
            radioTarjeta={radio.tarjeta}
            style={{
              marginTop: espacio.xxl,
              padding: espacio['3xl'],
              backgroundColor: ambar.fondo,
              borderColor: ambar.borde,
              gap: espacio.xl,
            }}
          >
            <View style={{ flexDirection: 'row', gap: espacio.xl }}>
              <Icono nombre="pending_actions" tamano={20} color={ambar.icono} />
              <View style={{ flex: 1, gap: espacio.xs }}>
                <Texto variante="tituloDenso" color={ambar.titulo}>
                  {esDueno
                    ? `${contraparte?.primerNombre ?? 'El cuidador'} devolvió a ${solicitud.mascotasEtiqueta}`
                    : 'Esperando confirmación del dueño'}
                </Texto>
                <Texto variante="cuerpoS" color={ambar.cuerpo} style={{ lineHeight: 21 }}>
                  {esDueno
                    ? 'Mira la foto de arriba y confirma para cerrar el servicio.'
                    : `${contraparte?.primerNombre ?? 'El dueño'} debe confirmar la devolución para cerrar el servicio.`}
                </Texto>
              </View>
            </View>

            {esDueno && duenoPuedeConfirmar(solicitud) ? (
              <>
                <Button
                  titulo="Confirmar finalización"
                  completo
                  tamano="medio"
                  haptico="exito"
                  cargando={confirmar.isPending}
                  // Deshabilitado mientras falte el pago, en vez de dejarlo
                  // pulsable para que el servidor lo rechace: el dueño ya tiene
                  // la tarjeta del cobro justo encima, así que lo que falta
                  // está a la vista y un error después del toque sólo
                  // confirmaría lo que ya se veía.
                  disabled={solicitud.cobro.bloqueaCierre}
                  onPress={() => confirmar.mutate(solicitud.id)}
                />
                {solicitud.cobro.bloqueaCierre ? <AvisoFaltaPagar /> : null}
              </>
            ) : null}
          </Card>
        ) : null}

        {/* ── El cobro del servicio ────────────────────────────────────── */}
        {/* Los dos permisos los decide el servidor. La app no calcula si toca
            cobrar: pinta la tarjeta que recibe. */}
        {solicitud.cobro.puedeCobrar ? (
          <TarjetaCobro solicitud={solicitud} papel="cuidador" />
        ) : solicitud.cobro.puedePagar ? (
          <TarjetaCobro solicitud={solicitud} papel="dueno" />
        ) : null}

        {/* Y la constancia, cuando ya se pagó. */}
        <LineaPagado solicitud={solicitud} />

        {/* ── La calificación del cuidador ─────────────────────────────── */}
        {/* Justo después del cobro, que es su orden en el tiempo: el paseo
            terminó, el dinero se movió, y lo último que queda es decir qué tal
            fue. Igual que el cobro, quién puede lo decide el servidor. */}
        {solicitud.calificacion.puedeCalificar ? (
          <TarjetaCalificar solicitud={solicitud} />
        ) : null}

        {/* Y la nota ya dada, que ven las dos partes. */}
        <LineaCalificacion solicitud={solicitud} />

        {/* ── El pedido directo ────────────────────────────────────────── */}
        {/* Va antes del timeline, porque es lo único de esta pantalla que pide
            una acción ahora mismo. */}
        {propuesta ? <TarjetaPropuesta solicitud={solicitud} papel={propuesta} /> : null}

        {/* ── Timeline ─────────────────────────────────────────────────── */}
        <Card
          nivel="raised"
          radioTarjeta={radio.xxl}
          style={{
            marginTop: espacio.xxl,
            paddingVertical: espacio['5xl'] - 2,
            paddingHorizontal: espacio['4xl'],
          }}
        >
          {solicitud.hitos.map((hito, i) => (
            <EntradaHito
              key={hito.clave}
              hito={hito}
              ultima={i === solicitud.hitos.length - 1}
            />
          ))}
        </Card>

        {/* ── Acciones ─────────────────────────────────────────────────── */}
        {/* Cada botón responde a su propia condición y no los dos a la
            existencia de la contraparte. Son cosas distintas: contactar
            necesita un hilo abierto, y avanzar necesita que el cuidador sea
            el asignado y que no esté esperando la confirmación. Atarlos a un
            mismo dato hacía que el fallo de uno se llevara al otro por
            delante. */}
        {puedeContactar || cuidadorAvanza || devolver ? (
          <View style={{ flexDirection: 'row', gap: espacio.lg, marginTop: espacio['5xl'] }}>
            {puedeContactar ? (
              <Button
                titulo="Contactar"
                icono="chat_bubble"
                onPress={() => router.push(`/chat/${solicitud.hiloId!}`)}
                style={{ flex: 1 }}
              />
            ) : null}
            {cuidadorAvanza ? (
              <Button
                titulo="Actualizar estado"
                variante="secundario"
                cargando={avanzar.isPending}
                haptico="medio"
                onPress={() => avanzar.mutate(solicitud.id)}
                style={{ flex: 1 }}
              />
            ) : null}
            {/* El final del paseo. Abre pantalla en vez de resolverse aquí
                porque pide una foto, una elección y un texto: es un formulario,
                no un toque. Antes sí era un toque, y por eso el final del
                servicio no dejaba constancia de nada. */}
            {devolver ? (
              <Button
                titulo="Devolver la mascota"
                variante="secundario"
                haptico="medio"
                onPress={() => router.push(`/solicitud/${solicitud.id}/devolucion`)}
                style={{ flex: 1 }}
              />
            ) : null}
          </View>
        ) : null}

        {/* ── Nota de reglas ───────────────────────────────────────────── */}
        <Texto
          variante="caption"
          color={texto.suave}
          style={{
            marginTop: espacio['4xl'],
            textAlign: 'center',
            lineHeight: 18,
            paddingHorizontal: espacio.xl,
          }}
        >
          {esDueno
            ? 'El cuidador actualiza el avance; tú confirmas la finalización.'
            : 'Al marcar el paseo como terminado, el dueño debe confirmar para cerrar el servicio.'}
        </Texto>

        {/* ── Cancelar ─────────────────────────────────────────────────── */}
        {/* Ambas partes pueden cancelar en cualquier momento antes de un estado
            terminal. Va sin fondo ni borde, al final y en rojo apagado: tiene
            que estar disponible sin invitar a pulsarlo. */}
        {/* Al cuidador con un pedido sin responder no se le ofrece: ya tiene
            su salida en la tarjeta de arriba, y la suya además avisa al dueño
            con un motivo. Dos caminos al mismo sitio, uno de ellos peor, es
            una elección que nadie quiere tomar. */}
        {puedeCancelar(solicitud) && propuesta !== 'cuidador-responde' ? (
          <PressableScale
            onPress={() =>
              cancelar.mutate(solicitud.id, { onSuccess: () => router.back() })
            }
            disabled={cancelar.isPending}
            fuerza="fuerte"
            accessibilityRole="button"
            accessibilityLabel="Cancelar servicio"
            style={{ alignSelf: 'center', paddingVertical: espacio['4xl'] }}
          >
            {/* `destructivoTexto`, no `destructivo`: éste da 4,48 sobre el
                fondo de la app. Llevaba así desde que existe la pantalla, y lo
                cazó la suite de contraste al medirlo por primera vez. */}
            <Texto variante="enlace" color={intencion.destructivoTexto}>
              Cancelar servicio
            </Texto>
          </PressableScale>
        ) : null}
      </Pantalla>

      {/* Igual que en el detalle: desde el seguimiento de un paseo, llegar a
          cualquier otra pestaña eran dos o tres toques. */}
      <TabBarDetalle />
    </View>
  );
}
