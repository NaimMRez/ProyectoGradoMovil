import { useState } from 'react';
import { ScrollView, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Button, { BotonIcono } from '../../../src/components/Button';
import Card from '../../../src/components/Card';
import ErrorState from '../../../src/components/ErrorState';
import Icono from '../../../src/components/Icono';
import Mapa, { PinUbicacion, regionCercana } from '../../../src/components/Mapa';
import PhotoPlaceholder, { Avatar } from '../../../src/components/PhotoPlaceholder';
import PressableScale from '../../../src/components/PressableScale';
import SheetPerfilUsuario from '../../../src/components/SheetPerfilUsuario';
import TarjetaCalificar, {
  LineaCalificacion,
} from '../../../src/components/TarjetaCalificar';
import TabBarDetalle, { ESPACIO_BARRA } from '../../../src/components/TabBarDetalle';
import { Skeleton } from '../../../src/components/Skeleton';
import StatusBadge from '../../../src/components/StatusBadge';
import Texto from '../../../src/components/Texto';
import { Divisor } from '../../../src/components/Pantalla';
import { useManifestarInteres, useSolicitud } from '../../../src/api/hooks';
import { puedeManifestarInteres, tieneConversacion } from '../../../src/api/estados';
import { MENSAJE_INTERES } from '../../../src/api/tipos';
import { useUsuario } from '../../../src/estado/sesion';
import { useUbicacion } from '../../../src/estado/ubicacion';
import { borde, chrome, superficie, texto, verde } from '../../../src/theme/colors';
import { espacio, profundidad, radio } from '../../../src/theme/layout';

/** Recuadro de estadística sobre el degradado del héroe. */
function EstadisticaHeroe({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: chrome.sobreHeroe,
        borderRadius: radio.xl,
        paddingVertical: espacio.xl,
        paddingHorizontal: espacio.lg,
        gap: espacio.xs,
      }}
    >
      {/* Blanca y no menta. El menta da 4,68 sobre el degradado, pero estas
          etiquetas no van sobre el degradado: van sobre el recuadro tintado,
          que es un tono medio, y ahí se queda en 3,33 — por debajo del 4,5 que
          pide un texto pequeño. Bajar el tinte no alcanza: ni al 6 % llega.
          El menta se queda para el texto que sí va directo sobre el fondo. */}
      <Texto variante="etiquetaStat" color={texto.sobrePrimario}>
        {etiqueta}
      </Texto>
      <Texto variante="tituloTarjeta" color={texto.sobrePrimario} numberOfLines={1}>
        {valor}
      </Texto>
    </View>
  );
}

/** Par etiqueta/valor del pie de la tarjeta de ubicación. */
function Dato({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <View style={{ gap: espacio.xxs }}>
      <Texto variante="caption" color={texto.tenue}>
        {etiqueta}
      </Texto>
      <Texto variante="cuerpoS" color={texto.medio} style={{ fontFamily: 'DMSans_500Medium' }}>
        {valor}
      </Texto>
    </View>
  );
}

/**
 * Detalle de solicitud.
 *
 * Es la pantalla donde el rol se nota más: la tercera estadística del héroe, el
 * acceso a los interesados, el enlace al seguimiento y las acciones del pie
 * cambian por completo entre dueño y cuidador. **El rol no es un tema visual,
 * es una bifurcación de permisos.**
 */
export default function DetalleSolicitud() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const usuario = useUsuario();
  const insets = useSafeAreaInsets();

  const [verPerfil, setVerPerfil] = useState(false);
  const [presentacion, setPresentacion] = useState(MENSAJE_INTERES);

  const esDueno = usuario.rol === 'dueno';

  const consulta = useSolicitud(id);
  // El dueño no se ofrece a nada, así que no se le pide la ubicación aquí.
  const ubicacion = useUbicacion();
  const interes = useManifestarInteres(esDueno ? null : ubicacion.punto);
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
      <View style={{ flex: 1, backgroundColor: superficie.app }}>
        <Skeleton
          alto={260 + insets.top}
          radioForma={0}
          style={{ borderBottomLeftRadius: radio.sheet, borderBottomRightRadius: radio.sheet }}
        />
        <View style={{ padding: espacio['4xl'], gap: espacio.xxl }}>
          <Skeleton alto={112} radioForma={radio.tarjeta} />
          <Skeleton alto={220} radioForma={radio.tarjeta} />
        </View>
      </View>
    );
  }

  // La contraparte viene serializada del servidor. Antes se resolvía buscando
  // en la lista de usuarios del adaptador simulado, que contra el backend real
  // no contiene a nadie: el cuidador veía el detalle sin saber quién lo publicó.
  const contraparte = esDueno ? solicitud.cuidador : solicitud.dueno;

  const puedeOfrecerse = !esDueno && puedeManifestarInteres(solicitud, usuario.id);

  /**
   * Ya se ofreció y la solicitud sigue libre.
   *
   * No basta con `solicitud.yaMeOfreci`: si entre medias el dueño eligió a
   * otro, lo que toca decir es que ya tiene cuidador, no que el aviso está
   * enviado. Por eso se exige también que siga publicada y sin asignar.
   */
  const yaSeOfrecio =
    !esDueno &&
    solicitud.yaMeOfreci &&
    solicitud.estado === 'publicada' &&
    !solicitud.cuidadorId;

  return (
    <View style={{ flex: 1, backgroundColor: superficie.app }}>
      <ScrollView
        style={{ flex: 1 }}
        // El hueco de la barra se suma al que ya había: es flotante, así que no
        // empuja nada y sin esto la última tarjeta queda debajo.
        contentContainerStyle={{
          paddingBottom: insets.bottom + espacio['7xl'] + ESPACIO_BARRA,
        }}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Héroe ──────────────────────────────────────────────────────── */}
        <LinearGradient
          colors={[verde.heroe, verde.profundo]}
          start={{ x: 0.25, y: 0 }}
          end={{ x: 0.75, y: 1 }}
          style={{
            paddingTop: insets.top + espacio['4xl'],
            paddingHorizontal: espacio['4xl'],
            paddingBottom: espacio['5xl'],
            borderBottomLeftRadius: radio.sheet,
            borderBottomRightRadius: radio.sheet,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: espacio.xl }}>
            <BotonIcono
              icono="arrow_back"
              lado={40}
              radioBoton={radio.md}
              fondo={chrome.sobreHeroe}
              colorBorde={null}
              color={texto.sobrePrimario}
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
              accessibilityLabel="Volver"
            />
            <Texto variante="tituloTarjeta" color={texto.sobrePrimario} style={{ flex: 1 }}>
              {`Solicitud ${solicitud.codigo}`}
            </Texto>
            <StatusBadge
              estado={solicitud.estado}
              etiqueta={solicitud.estadoEtiqueta}
              sobreHeroe
            />
          </View>

          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: espacio['3xl'],
              marginTop: espacio['5xl'],
            }}
          >
            <PhotoPlaceholder
              fotoUrl={solicitud.fotoUrl}
              nombre={solicitud.mascotas[0]?.nombre}
              tamano={74}
              radioFoto={radio.tarjeta}
              sobreHeroe
            />
            <View style={{ flex: 1 }}>
              <Texto variante="tituloS" color={texto.sobrePrimario} numberOfLines={2}>
                {solicitud.mascotasEtiqueta}
              </Texto>
              <Texto variante="cuerpoS" color={texto.sobreHeroe} style={{ marginTop: espacio.xs }}>
                {solicitud.heroeMetaEtiqueta}
              </Texto>
            </View>
          </View>

          <View style={{ flexDirection: 'row', gap: espacio.lg, marginTop: espacio['5xl'] }}>
            {/* La etiqueta dice **cómo** se paga, no la palabra "Pago": que el
                recuadro muestra dinero ya se ve, y así la forma de pago queda
                arriba —donde el cuidador decide si se ofrece— sin ocupar un
                hueco nuevo. Para alguien sin cuenta bancaria es tan decisivo
                como el monto. */}
            {/* Y pasa a decir "Pagado" en cuanto se cobró. Antes de pagar, la
                forma de pago es el dato que decide —un cuidador sin cuenta
                bancaria no se ofrece a un paseo por QR—; después, lo que
                importa es que está saldado, y seguir rotulando "QR" dejaba el
                recuadro del dinero sin decir lo único que había cambiado. */}
            <EstadisticaHeroe
              etiqueta={solicitud.cobro.pagado ? 'Pagado' : solicitud.metodoPagoEtiqueta}
              valor={solicitud.pagoEtiqueta}
            />
            <EstadisticaHeroe etiqueta="Duración" valor={solicitud.duracionEtiqueta} />
            {/* El cuidador necesita saber cuán lejos está; el dueño ya sabe
                cuántas mascotas tiene. */}
            {esDueno ? (
              <EstadisticaHeroe
                etiqueta="Mascotas"
                valor={String(solicitud.mascotas.length)}
              />
            ) : (
              <EstadisticaHeroe
                etiqueta="Distancia"
                valor={solicitud.distanciaEtiqueta ?? '—'}
              />
            )}
          </View>

          {/* La fecha, a lo ancho y más grande que las cajas.
              Antes era un dato pequeño al final de la tarjeta de ubicación,
              después de la dirección, el mapa y un divisor — lo último de la
              pantalla. Para un cuidador que decide si se ofrece es lo primero
              que filtra: si no puede a esa hora, lo demás da igual.

              Va a lo ancho en vez de ocupar una cuarta caja porque las tres
              que hay son decisivas —el pago es el motivo, la duración el
              compromiso, la distancia si llega— y porque un tercio de ancho
              obliga a abreviar. Sin etiqueta: el calendario ya dice qué es. */}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: espacio.xl,
              backgroundColor: chrome.sobreHeroe,
              borderRadius: radio.xl,
              paddingVertical: espacio.xxl,
              paddingHorizontal: espacio['3xl'],
              marginTop: espacio.lg,
            }}
          >
            <Icono nombre="event" tamano={22} color={texto.sobreHeroe} />
            <View style={{ flex: 1 }}>
              <Texto variante="tituloS" color={texto.sobrePrimario} numberOfLines={1}>
                {solicitud.fechaEtiqueta}
              </Texto>
              {/* "Hoy · 17:00" no dice si eso es dentro de veinte minutos o
                  dentro de ocho horas, y desde que una solicitud vence sola al
                  llegar su hora, esa diferencia decide si merece la pena
                  ofrecerse. El servidor sólo la manda cuando aporta. */}
              {solicitud.urgenciaEtiqueta ? (
                <Texto variante="meta" color={texto.sobrePrimario}>
                  {solicitud.urgenciaEtiqueta}
                </Texto>
              ) : null}
            </View>
          </View>
        </LinearGradient>

        <View style={{ padding: espacio['4xl'], gap: espacio.xxl }}>
          {/* ── Acciones ────────────────────────────────────────────────── */}
          {/* Van arriba, no al final. Es lo que esta pantalla existe para
              hacer: el cuidador entra a decidir si se ofrece, y hacerle
              recorrer el mapa y los datos para llegar a la caja de mensaje
              pone el trámite por delante de la decisión. Lo de abajo es
              consulta — dónde es, qué dijo el dueño, quién es la otra parte. */}
          <View style={{ flexDirection: 'row', gap: espacio.lg, marginTop: espacio.md }}>
            {yaSeOfrecio ? (
              <>
              {/* Un botón apagado y nada más dejaría al cuidador sin saber si
                  su toque llegó. El aviso es el acuse de recibo. Y el atajo de
                  contacto se queda: haberse ofrecido no quita las ganas de
                  escribirle al dueño. */}
              <Card
                nivel="flat"
                style={{
                  flex: 1,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: espacio.lg,
                  // Sin borde: `borde.aviso` sobre `superficie.aviso` da
                  // 1,02 de contraste, o sea que no se ve. El panel ya se
                  // separa del fondo por su propio relleno.
                  backgroundColor: superficie.aviso,
                  paddingVertical: espacio.xxl,
                  paddingHorizontal: espacio['3xl'],
                }}
              >
                <Icono nombre="check_circle" tamano={20} color={verde.primario} />
                <View style={{ flex: 1, gap: espacio.xxs }}>
                  <Texto variante="nombreS" color={texto.fuerte}>
                    Ya enviaste tu interés
                  </Texto>
                  <Texto variante="meta" color={texto.terciario} style={{ lineHeight: 17 }}>
                    El dueño lo está viendo en la conversación.
                  </Texto>
                </View>
              </Card>
                {/* Lleva al hilo propio del cuidador, que es lo que el
                    botón de mensajes nunca pudo hacer: antes no existía hilo
                    al que entrar antes de que el dueño aceptara a alguien. */}
                {solicitud.miInteresId ? (
                  <BotonIcono
                    icono="chat_bubble"
                    lado={56}
                    tamanoIcono={20}
                    radioBoton={radio.xl}
                    fondo={superficie.tarjeta}
                    colorBorde={borde.suave}
                    color={verde.texto}
                    onPress={() => router.push(`/chat/${solicitud.miInteresId!}`)}
                    accessibilityLabel="Ver la conversación con el dueño"
                    style={{ height: 56 }}
                  />
                ) : null}
              </>
            ) : puedeOfrecerse ? (
              // Ofrecerse **es** abrir la conversación, así que lo que se
              // manda es un mensaje. Va ya escrito, como en Marketplace: la
              // mayoría lo envía tal cual y quien quiera decir algo propio no
              // empieza de cero.
              <View style={{ flex: 1, flexDirection: 'row', alignItems: 'flex-end', gap: espacio.lg }}>
                <TextInput
                  value={presentacion}
                  onChangeText={setPresentacion}
                  placeholder={MENSAJE_INTERES}
                  placeholderTextColor={texto.atenuado}
                  selectionColor={verde.primario}
                  multiline
                  maxLength={300}
                  style={{
                    flex: 1,
                    maxHeight: 96,
                    minHeight: 56,
                    backgroundColor: superficie.tarjeta,
                    borderWidth: 1,
                    borderColor: borde.input,
                    borderRadius: radio.xl,
                    paddingVertical: espacio.xl,
                    paddingHorizontal: espacio['3xl'],
                    fontFamily: 'DMSans_400Regular',
                    fontSize: 14,
                    lineHeight: 20,
                    color: texto.principal,
                  }}
                  accessibilityLabel="Mensaje para el dueño"
                />
                <PressableScale
                  onPress={() =>
                    interes.mutate({
                      solicitudId: solicitud.id,
                      mensaje: presentacion.trim() || MENSAJE_INTERES,
                    })
                  }
                  disabled={interes.isPending}
                  fuerza="fuerte"
                  haptico="exito"
                  accessibilityRole="button"
                  accessibilityLabel="Enviar mi interés al dueño"
                  style={{
                    width: 56,
                    height: 56,
                    borderRadius: radio.xl,
                    backgroundColor: verde.primario,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Icono nombre="send" tamano={22} color={texto.sobreAccion} />
                </PressableScale>
              </View>
            ) : contraparte ? (
              <Button
                titulo="Contactar"
                variante="secundario"
                icono="chat_bubble"
                completo
                onPress={() =>
                  router.push(`/chat/${solicitud.hiloId ?? solicitud.miInteresId!}`)
                }
                style={{ flex: 1 }}
              />
            ) : null}
          </View>
          {/* ── Interesados (sólo dueño, sólo publicada) ─────────────────── */}
          {esDueno && solicitud.estado === 'publicada' ? (
            <Card
              nivel="raised"
              tono="destacado"
              onPress={() => router.push(`/solicitud/${solicitud.id}/interesados`)}
              accessibilityLabel={`${solicitud.interesadosEtiqueta}. Elige quién hará el paseo`}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: espacio.xxl,
                padding: espacio['3xl'],
              }}
            >
              <Icono nombre="group" tamano={22} color={verde.heroe} />
              <View style={{ flex: 1 }}>
                <Texto variante="tituloDenso" color={texto.fuerte}>
                  {solicitud.interesadosEtiqueta}
                </Texto>
                <Texto variante="meta" color={texto.secundario}>
                  Elige quién hará el paseo
                </Texto>
              </View>
              <Icono nombre="chevron_right" tamano={20} color={texto.terciario} />
            </Card>
          ) : null}

          {/* ── Ubicación ───────────────────────────────────────────────── */}
          <Card nivel="raised" style={{ padding: espacio['3xl'] }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: espacio.xl }}>
              <Icono nombre="place" tamano={20} color={verde.primario} />
              <View style={{ flex: 1 }}>
                <Texto variante="tituloDenso" color={texto.fuerte} numberOfLines={1}>
                  {solicitud.direccion}
                </Texto>
                <Texto variante="meta" color={texto.terciario}>
                  {solicitud.zona}
                </Texto>
              </View>
            </View>

            <View
              style={{
                height: 130,
                borderRadius: radio.lg,
                overflow: 'hidden',
                marginTop: espacio['3xl'],
              }}
            >
              <Mapa interactivo={false} region={regionCercana(solicitud.lat, solicitud.lng)}>
                <PinUbicacion latitude={solicitud.lat} longitude={solicitud.lng} />
              </Mapa>
            </View>

            <Divisor style={{ marginTop: espacio['3xl'] }} />

            <View style={{ flexDirection: 'row', gap: espacio['4xl'], marginTop: espacio['3xl'] }}>
              <Dato etiqueta="Mascotas" valor={solicitud.mascotasConteoEtiqueta} />
            </View>
          </Card>

          {/* ── Información adicional ───────────────────────────────────── */}
          {solicitud.notas ? (
            <Card nivel="flat" style={{ padding: espacio['3xl'], gap: espacio.md }}>
              <Texto variante="tituloDenso" color={texto.fuerte}>
                Información adicional
              </Texto>
              <Texto variante="cuerpo" color={texto.secundario} style={{ lineHeight: 22 }}>
                {solicitud.notas}
              </Texto>
            </Card>
          ) : null}

          {/* ── La calificación del cuidador ────────────────────────────── */}
          {/* El detalle la lleva además del seguimiento, y no es duplicar por
              duplicar: un servicio cerrado se abre desde la lista y aterriza
              aquí, no en el seguimiento. Sin esta tarjeta, el dueño que cerró
              el servicio ayer no tendría por dónde calificar. */}
          {solicitud.calificacion.puedeCalificar ? (
            <TarjetaCalificar solicitud={solicitud} />
          ) : null}

          <LineaCalificacion solicitud={solicitud} />

          {/* ── Contraparte ─────────────────────────────────────────────── */}
          {contraparte ? (
            <Card nivel="raised" style={{ padding: espacio['3xl'], gap: espacio['3xl'] }}>
              <Texto variante="tituloDenso" color={texto.fuerte}>
                {esDueno ? 'Cuidador asignado' : 'Quién publica el paseo'}
              </Texto>

              {/* La tarjeta entera abre la ficha. El botón de chat que había
                  aquí sobraba: "Contactar" está unos centímetros más arriba y
                  lleva al mismo hilo. Dejarlo repartía la tarjeta en dos
                  destinos y hacía dudar de cuál era cuál. */}
              <PressableScale
                onPress={() => setVerPerfil(true)}
                fuerza="suave"
                accessibilityRole="button"
                accessibilityLabel={`Ver más detalles de ${contraparte.nombre}`}
                style={{ gap: espacio.xl }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: espacio.xxl }}>
                  <Avatar nombre={contraparte.nombre} fotoUrl={contraparte.fotoUrl} tamano={52} />
                  <View style={{ flex: 1 }}>
                    <Texto variante="nombreS" color={texto.principal} numberOfLines={1}>
                      {contraparte.nombre}
                    </Texto>
                    <Texto variante="meta" color={texto.terciario}>
                      {contraparte.metaEtiqueta}
                    </Texto>
                  </View>
                  <Icono nombre="chevron_right" tamano={20} color={texto.inactivo} />
                </View>

                {/* Que una tarjeta se pueda tocar no se ve: el chevron lo
                    insinúa y esta línea lo dice. */}
                <Texto variante="caption" color={texto.terciario}>
                  {esDueno
                    ? 'Presiona para ver más detalles del cuidador'
                    : 'Presiona para ver más detalles del dueño'}
                </Texto>
              </PressableScale>
            </Card>
          ) : null}

          {/* ── Seguimiento ─────────────────────────────────────────────── */}
          {tieneConversacion(solicitud) ? (
            <Card
              nivel="flat"
              onPress={() => router.push(`/solicitud/${solicitud.id}/seguimiento`)}
              accessibilityLabel="Ver seguimiento del servicio"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: espacio.xxl,
                padding: espacio['3xl'],
              }}
            >
              <Icono nombre="timeline" tamano={21} color={verde.primario} />
              <Texto variante="tituloDenso" color={texto.fuerte} style={{ flex: 1 }}>
                Ver seguimiento del servicio
              </Texto>
              <Icono nombre="chevron_right" tamano={20} color={texto.terciario} />
            </Card>
          ) : null}

        </View>
      </ScrollView>

      <SheetPerfilUsuario
        abierto={verPerfil}
        usuario={contraparte}
        conTelefono={solicitud.estado !== 'publicada'}
        onCerrar={() => setVerPerfil(false)}
      />

      {/* La barra se queda visible en el detalle, como en iOS. Sin ella, volver
          a Mascotas o al Mapa obliga a la flecha de atrás y a buscar la pestaña
          después. */}
      <TabBarDetalle />
    </View>
  );
}
