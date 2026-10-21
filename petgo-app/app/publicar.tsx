import { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Button from '../src/components/Button';
import Campo from '../src/components/Campo';
import Card from '../src/components/Card';
import Chip from '../src/components/Chip';
import Icono from '../src/components/Icono';
import Mapa, { PinUbicacion, regionCercana } from '../src/components/Mapa';
import { CabeceraDetalle, Divisor } from '../src/components/Pantalla';
import PhotoPlaceholder from '../src/components/PhotoPlaceholder';
import PressableScale from '../src/components/PressableScale';
import SelectorDuracion from '../src/components/SelectorDuracion';
import { CampoHora, useSelectorHora } from '../src/components/SelectorHora';
import { useSelectorUbicacion } from '../src/components/SelectorUbicacion';
import { Skeleton } from '../src/components/Skeleton';
import { useSelectorFechaHora } from '../src/components/SelectorFechaHora';
import Texto from '../src/components/Texto';
import EmptyState from '../src/components/EmptyState';
import { useCrearSolicitud, useMascotas, useTarifa } from '../src/api/hooks';
import { calcularPago, desglosar } from '../src/utiles/tarifa';
import { OPCIONES_METODO_PAGO, type MetodoPago } from '../src/api/tipos';
import {
  duracion as textoDuracion,
  fechaHora,
  unirNombres,
} from '../src/api/mock/formato';
import { useUsuario } from '../src/estado/sesion';
import { borde, intencion, superficie, texto, verde } from '../src/theme/colors';
import { espacio, radio } from '../src/theme/layout';
import { curvaCSS, duracion as duracionMotion } from '../src/theme/motion';
import {
  ajustarDuracion,
  DIAS_MAXIMOS,
  DURACION_MAX,
  DURACION_MIN,
} from '../src/utiles/agenda';
import {
  inicioDeDia,
  instanteDe,
  minutosAHora,
  minutosDelDia,
} from '../src/utiles/horario';
import type { Punto } from '../src/utiles/geo';

const PASOS = ['Mascotas', 'Cuándo y cuánto', 'Ubicación'] as const;

/** Punto de recogida por defecto: la dirección de la dueña del seed. */
/**
 * La zona que se guarda con la solicitud.
 *
 * Es fija porque PetGo entero vive en el Cercado y el punto lo pone el dueño
 * en el mapa: sacar el barrio de unas coordenadas pediría geocodificación
 * inversa, y el dato que de verdad orienta al cuidador es la dirección que
 * escribe el dueño, que se muestra encima de esta etiqueta.
 */
const ZONA = 'Cercado, Cochabamba';

/** Barra de progreso: tres segmentos que se van tiñendo. */
function Progreso({ paso }: { paso: number }) {
  const reducido = useReducedMotion();

  return (
    <View style={{ flexDirection: 'row', gap: espacio.sm, marginTop: espacio['4xl'] }}>
      {PASOS.map((etiqueta, i) => (
        <Animated.View
          key={etiqueta}
          style={[
            {
              flex: 1,
              height: 4,
              borderRadius: radio.pastilla,
              backgroundColor: i <= paso ? verde.primario : borde.suave,
            },
            // Sólo cambia el color: la barra no crece ni se desliza. Animar el
            // ancho de tres elementos en flujo reordenaría la fila entera cada
            // frame para ganar nada.
            !reducido && {
              transitionProperty: 'backgroundColor',
              transitionDuration: duracionMotion.progreso,
              transitionTimingFunction: curvaCSS.salida,
            },
          ]}
        />
      ))}
    </View>
  );
}

/** Pregunta que abre cada paso. */
function Pregunta({ titulo, ayuda }: { titulo: string; ayuda?: string }) {
  return (
    <View style={{ gap: espacio.sm }}>
      <Texto variante="tituloTarjeta" color={texto.principal} style={{ lineHeight: 23 }}>
        {titulo}
      </Texto>
      {ayuda ? (
        <Texto variante="cuerpoS" color={texto.terciario}>
          {ayuda}
        </Texto>
      ) : null}
    </View>
  );
}

function Etiqueta({ children }: { children: string }) {
  return (
    <Texto variante="etiqueta" color={texto.etiqueta} style={{ marginBottom: espacio.lg }}>
      {children}
    </Texto>
  );
}

/**
 * Asistente de publicación en tres pasos.
 *
 * Es el flujo prioritario del dueño y una decisión cerrada del cliente:
 * Mascotas → Cuándo y cuánto → Ubicación, con resumen antes de publicar. Cada
 * paso valida lo suyo y no deja avanzar sin ello.
 */
export default function Publicar() {
  const insets = useSafeAreaInsets();
  const usuario = useUsuario();
  const mascotas = useMascotas();
  const crear = useCrearSolicitud();

  /**
   * Los parámetros del pedido dirigido, si se entró por ahí.
   *
   * La misma pantalla sirve para las dos puertas, y no por ahorrar código: el
   * formulario es idéntico —las mismas mascotas, la misma dirección, el mismo
   * precio— y lo único que cambia es si la solicitud sale publicada o pedida a
   * alguien. Dos pantallas se separarían a la primera corrección que alguien
   * hiciera en una sola.
   */
  const params = useLocalSearchParams<{
    cuidadorId?: string;
    cuidadorNombre?: string;
    /** Inicio del hueco, en ISO. Lleva el día y la hora. */
    desde?: string;
    /** Dónde acaba el hueco, en minutos del día. */
    hastaMin?: string;
  }>();

  const bloque = useMemo(() => {
    if (!params.desde || !params.hastaMin) return null;

    const desde = new Date(params.desde);
    const hastaMin = Number(params.hastaMin);
    if (Number.isNaN(desde.getTime()) || !Number.isFinite(hastaMin)) return null;

    return { dia: inicioDeDia(desde), desdeMin: minutosDelDia(desde), hastaMin };
  }, [params.desde, params.hastaMin]);

  const dirigido = Boolean(params.cuidadorId) && bloque !== null;

  const [paso, setPaso] = useState(0);
  const [elegidas, setElegidas] = useState<string[]>([]);
  const [fecha, setFecha] = useState<Date | null>(null);
  // En minutos, no en la etiqueta: la barra trabaja con números y el texto lo
  // pone el formateador, que es el mismo que usa el resto de la app.
  /**
   * A qué hora empieza el paseo dentro del hueco elegido.
   *
   * Sólo en el flujo dirigido. El dueño tocó un bloque de tres horas, no una
   * hora concreta: dar por hecho que quiere el principio del bloque sería
   * decidir por él, y en un hueco de 09:00 a 12:00 las 09:00 y las 11:00 son
   * paseos muy distintos.
   */
  const [inicio, setInicio] = useState(() => bloque?.desdeMin ?? 0);

  const [duracion, setDuracion] = useState(60);
  // Efectivo por defecto: es lo que se usa en la mayoría de los paseos y lo que
  // la app prometía antes de que hubiera opción.
  const [metodoPago, setMetodoPago] = useState<MetodoPago>('efectivo');
  /**
   * El autorizado de **este** paseo, si el dueño quiere otro.
   *
   * Vacío usa el de su perfil, que es el caso normal. Por eso aquí no hay un
   * paso del asistente sino una línea que se despliega: alargar la publicación
   * con una pregunta que casi siempre se responde igual sería cobrarle a todos
   * el precio de un caso raro.
   */
  const [otroAutorizado, setOtroAutorizado] = useState(false);
  const [autNombre, setAutNombre] = useState('');
  const [autTelefono, setAutTelefono] = useState('');
  // Ninguno de los dos arranca con valor: el punto lo pone el dueño en el mapa
  // y la dirección la escribe él. Antes los dos venían rellenos con los datos
  // de una vivienda del seed, así que toda solicitud se publicaba en el mismo
  // sitio dijera lo que dijera el texto.
  const [punto, setPunto] = useState<Punto | null>(null);
  const [direccion, setDireccion] = useState('');
  const [notas, setNotas] = useState('');

  /**
   * El precio ya no lo elige el dueño: lo pone la tarifa.
   *
   * Se calcula aquí sólo para mostrarlo — el que se guarda lo calcula el
   * servidor con la misma aritmética. La vista previa existe para que la cifra
   * se mueva al instante al arrastrar la barra de duración o marcar otra
   * mascota; con una petición por cada arrastre iría a saltos.
   */
  const tarifa = useTarifa();
  const elegidasConTamano = useMemo(
    () => (mascotas.data ?? []).filter((m) => elegidas.includes(m.id)),
    [elegidas, mascotas.data],
  );
  const precio = tarifa.data
    ? calcularPago(tarifa.data, duracion, elegidasConTamano)
    : null;
  const desglose = tarifa.data
    ? desglosar(tarifa.data, duracion, elegidasConTamano)
    : [];

  /** Sólo viaja si está completo: a medias no sirve de nada al cuidador. */
  const autorizadoDelPaseo =
    otroAutorizado && autNombre.trim().length >= 2 && autTelefono.trim().length >= 6
      ? { nombre: autNombre.trim(), relacion: '', telefono: autTelefono.trim() }
      : null;

  /**
   * La fecha que se manda, venga de donde venga.
   *
   * En el mercado abierto la elige el selector de día y hora. En un pedido
   * dirigido sale del hueco: su día más la hora de inicio que el dueño ajuste
   * dentro de él.
   */
  const fechaFinal = dirigido && bloque ? instanteDe(bloque.dia, inicio) : fecha;

  /**
   * Cuánto puede durar el paseo sin salirse del hueco.
   *
   * Se baja al tramo de quince minutos más cercano por abajo: ofrecer "2 h 50"
   * porque el hueco acaba a y cincuenta daría un valor que el servidor
   * rechazaría por no estar en la rejilla.
   */
  const duracionMaxima =
    dirigido && bloque ? ajustarDuracion(bloque.hastaMin - inicio) : DURACION_MAX;

  const noCabe = dirigido && duracion > duracionMaxima;

  const selectorInicio = useSelectorHora('¿A qué hora empieza?', setInicio);
  const selectorFecha = useSelectorFechaHora(fecha, setFecha);
  const selectorUbicacion = useSelectorUbicacion(punto, setPunto);
  // Sin fecha no hay etiqueta que mostrar: el botón invita a elegirla.
  const cuandoEtiqueta = fecha ? fechaHora(fecha) : 'Elegir fecha y hora';

  const nombresElegidos = useMemo(
    () =>
      (mascotas.data ?? [])
        .filter((m) => elegidas.includes(m.id))
        .map((m) => m.nombre),
    [elegidas, mascotas.data],
  );

  const alternar = (id: string) =>
    setElegidas((previas) =>
      previas.includes(id) ? previas.filter((x) => x !== id) : [...previas, id],
    );

  const publicar = () => {
    // No se llega aquí sin fecha ni sin punto — los pasos 2 y 3 no dejan
    // avanzar sin ellos —, pero el tipo lo permite y una publicación sin
    // cualquiera de los dos sería un registro roto.
    if (!fechaFinal || !punto) return;

    crear.mutate(
      {
        mascotaIds: elegidas,
        fechaHora: fechaFinal,
        ...(dirigido && params.cuidadorId ? { cuidadorId: params.cuidadorId } : {}),
        duracionMin: duracion,
        metodoPago,
        ...(autorizadoDelPaseo ? { autorizado: autorizadoDelPaseo } : {}),
        direccion: direccion.trim(),
        zona: ZONA,
        lat: punto.lat,
        lng: punto.lng,
        notas,
      },
      {
        onSuccess: () => {
          router.dismissTo('/(dueno)/solicitudes');
        },
      },
    );
  };

  /**
   * Avanza o publica, según el paso.
   *
   * No valida ni avisa: el botón del pie está apagado mientras el paso esté
   * incompleto, así que aquí no se llega a medias. Los guardas que quedan son
   * red por si el pie dejara de mirarlo.
   *
   * Antes cada paso avisaba con un toast al intentar avanzar. Funcionaba, pero
   * obligaba a tocar para enterarse de que faltaba algo, y lo que falta está a
   * la vista: la fecha sin elegir se lee en su propio botón, el monto y la
   * dirección son campos vacíos, y el punto de recogida es una tarjeta
   * punteada que dice "Marcar en el mapa".
   */
  const avanzar = () => {
    if (paso === 0) {
      if (!pasoCompleto) return;
      setPaso(1);
      return;
    }

    if (paso === 1) {
      if (!pasoCompleto) return;
      setPaso(2);
      return;
    }

    if (!pasoCompleto) return;
    publicar();
  };

  const retroceder = () => {
    if (paso === 0) router.back();
    else setPaso(paso - 1);
  };

  const faltaMascota = elegidas.length === 0;

  /**
   * Si el paso en pantalla está completo. Es lo único que enciende el botón.
   *
   * La duración no aparece porque la barra siempre tiene un valor: no se puede
   * dejar sin elegir. Las notas tampoco, y eso sí es una decisión: el campo se
   * llama "Información adicional", así que exigirlo contradiría su propio
   * rótulo.
   */
  const pasoCompleto =
    paso === 0
      ? !faltaMascota
      : paso === 1
        ? // En el flujo dirigido la fecha siempre existe —sale del hueco— así
          // que lo que hay que comprobar es que el paseo quepa dentro de él.
          dirigido && bloque
          ? inicio >= bloque.desdeMin && !noCabe && duracionMaxima >= DURACION_MIN
          : Boolean(fecha)
        : punto != null && direccion.trim().length > 0;

  const avisoRecuento =
    elegidas.length === 0
      ? 'Selecciona al menos una mascota'
      : `${elegidas.length === 1 ? '1 mascota' : `${elegidas.length} mascotas`} en este paseo`;

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: superficie.app }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View
        style={{
          paddingHorizontal: espacio['4xl'],
          paddingTop: insets.top + espacio.xl,
        }}
      >
        <CabeceraDetalle
          titulo={PASOS[paso]}
          subtitulo={`Paso ${paso + 1} de 3`}
          iconoAtras={paso === 0 ? 'close' : 'arrow_back'}
          onAtras={retroceder}
        />
        <Progreso paso={paso} />
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: espacio['4xl'],
          paddingTop: espacio['6xl'],
          paddingBottom: espacio['5xl'],
          gap: espacio['6xl'],
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* ── Paso 1 · Mascotas ──────────────────────────────────────────── */}
        {paso === 0 ? (
          <>
            <Pregunta
              titulo="¿Qué mascotas van al paseo?"
              ayuda="Puedes elegir más de una."
            />

            {mascotas.isPending ? (
              <View style={{ flexDirection: 'row', gap: espacio.lg }}>
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} alto={124} radioForma={radio.xl} style={{ flex: 1 }} />
                ))}
              </View>
            ) : mascotas.data?.length === 0 ? (
              <EmptyState
                clave="mascotas"
                compacto
                onAccion={() => router.replace('/mascota/registrar')}
              />
            ) : (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: espacio.lg }}>
                {mascotas.data?.map((mascota) => {
                  const activa = elegidas.includes(mascota.id);
                  return (
                    <PressableScale
                      key={mascota.id}
                      onPress={() => alternar(mascota.id)}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: activa }}
                      accessibilityLabel={mascota.nombre}
                      style={{
                        flexGrow: 1,
                        flexBasis: '30%',
                        alignItems: 'center',
                        gap: espacio.md,
                        paddingVertical: espacio.xxl,
                        paddingHorizontal: espacio.md,
                        borderRadius: radio.xl + 2,
                        borderWidth: 1.5,
                        backgroundColor: activa ? superficie.seleccion : superficie.tarjeta,
                        borderColor: activa ? verde.primario : borde.suave,
                      }}
                    >
                      <PhotoPlaceholder
                        fotoUrl={mascota.fotoUrl}
                        nombre={mascota.nombre}
                        tamano={52}
                        circulo
                      />
                      <Texto
                        variante="tituloDenso"
                        color={activa ? verde.profundo : texto.medio}
                        numberOfLines={1}
                      >
                        {mascota.nombre}
                      </Texto>
                      <Texto variante="caption" color={texto.suave}>
                        {mascota.tamano}
                      </Texto>
                    </PressableScale>
                  );
                })}
              </View>
            )}

            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: espacio.md,
                backgroundColor: superficie.aviso,
                borderWidth: 1,
                borderColor: borde.aviso,
                borderRadius: radio.lg,
                paddingVertical: espacio.xl + 1,
                paddingHorizontal: espacio.xxl,
              }}
            >
              <Icono nombre="pets" tamano={18} color={verde.primario} />
              <Texto variante="chip" color={texto.fuerte}>
                {avisoRecuento}
              </Texto>
            </View>
          </>
        ) : null}

        {/* ── Paso 2 · Cuándo y cuánto ───────────────────────────────────── */}
        {paso === 1 ? (
          <>
            <Pregunta titulo="¿Cuándo y por cuánto?" />

            {dirigido && bloque ? (
              /* En un pedido dirigido el día no se elige: se eligió al tocar el
                 hueco. Lo que queda por decidir es a qué hora dentro de él, y
                 dar por hecho el principio del bloque sería decidir por el
                 dueño — en un hueco de 09:00 a 12:00, las 09:00 y las 11:00 son
                 paseos muy distintos. */
              <View>
                <Etiqueta>Hora del paseo</Etiqueta>

                <View
                  style={{
                    flexDirection: 'row',
                    gap: espacio.lg,
                    backgroundColor: superficie.aviso,
                    borderRadius: radio.lg,
                    paddingVertical: espacio.xl,
                    paddingHorizontal: espacio.xxl,
                    marginBottom: espacio.lg,
                  }}
                >
                  <Icono nombre="schedule" tamano={18} color={verde.texto} />
                  <Texto variante="meta" color={texto.secundario} style={{ flex: 1, lineHeight: 17 }}>
                    {`${params.cuidadorNombre ?? 'El cuidador'} tiene libre de ` +
                      `${minutosAHora(bloque.desdeMin)} a ${minutosAHora(bloque.hastaMin)} ` +
                      `el ${fechaHora(bloque.dia).split(' · ')[0]}.`}
                  </Texto>
                </View>

                <View style={{ flexDirection: 'row' }}>
                  <CampoHora
                    etiqueta="Empieza a las"
                    minutos={inicio}
                    error={inicio < bloque.desdeMin || noCabe}
                    onPress={() => selectorInicio.abrir(inicio)}
                  />
                </View>

                {inicio < bloque.desdeMin ? (
                  <Texto
                    variante="meta"
                    color={intencion.destructivoTexto}
                    style={{ marginTop: espacio.md }}
                  >
                    {`No empieza a trabajar hasta las ${minutosAHora(bloque.desdeMin)}.`}
                  </Texto>
                ) : noCabe ? (
                  <Texto
                    variante="meta"
                    color={intencion.destructivoTexto}
                    style={{ marginTop: espacio.md }}
                  >
                    {`Empezando a esa hora caben ${duracionMaxima} minutos como máximo.`}
                  </Texto>
                ) : null}
              </View>
            ) : (
              <View>
                <Etiqueta>Fecha y hora</Etiqueta>
                {/* Un solo control, que hace de invitación y de respuesta: dice
                    "Elegir fecha y hora" mientras no hay nada, y pasa a mostrar
                    lo elegido en cuanto lo hay. Es el único sitio donde se ve
                    qué día quedó puesto, así que un rótulo fijo escondería el
                    dato. */}
                <Chip
                  etiqueta={cuandoEtiqueta}
                  icono="event"
                  activo={Boolean(fecha)}
                  onPress={selectorFecha.abrir}
                />
                {/* El selector sólo enseña los días dentro del plazo, así que
                    no hay nada atenuado que delate el límite. Conviene decirlo
                    antes de abrirlo, o la tira corta se lee como un fallo. */}
                <Texto
                  variante="caption"
                  color={texto.terciario}
                  style={{ marginTop: espacio.md }}
                >
                  {`Hasta ${DIAS_MAXIMOS} días de antelación.`}
                </Texto>
              </View>
            )}

            <View>
              <Etiqueta>Duración del paseo</Etiqueta>
              {/* En un pedido dirigido la barra no pasa del hueco. Se acota
                  aquí y no en el componente para no tocar su lógica de gestos:
                  el pulgar vuelve al tope, y la leyenda de abajo explica por
                  qué en vez de dejarlo como un fallo sin motivo. */}
              <SelectorDuracion
                valor={duracion}
                onCambio={(m) => setDuracion(Math.min(m, duracionMaxima))}
              />
              {dirigido ? (
                <Texto
                  variante="caption"
                  color={texto.terciario}
                  style={{ marginTop: espacio.md }}
                >
                  {duracionMaxima < DURACION_MIN
                    ? 'Empezando a esa hora no cabe ningún paseo.'
                    : `Hasta ${duracionMaxima} min, que es lo que queda del hueco.`}
                </Texto>
              ) : null}
            </View>

            {/* ── El precio ────────────────────────────────────────────── */}
            {/* Aquí había un campo para escribir el monto. Ahora el precio lo
                pone la tarifa, así que la pantalla deja de preguntar y pasa a
                **justificar**: el dueño perdió la decisión, y lo mínimo es que
                entienda de dónde sale la cifra. Un precio fijo sin desglose se
                lee como un número arbitrario, y un dueño que no lo entiende
                sospecha de él. */}
            <View>
              <Etiqueta>Pago por el paseo</Etiqueta>
              <View
                style={{
                  backgroundColor: superficie.tarjeta,
                  borderWidth: 1,
                  borderColor: borde.input,
                  borderRadius: radio.xl,
                  paddingVertical: espacio.xxl,
                  paddingHorizontal: espacio['3xl'],
                  gap: espacio.lg,
                }}
              >
                {desglose.map((linea) => (
                  <View
                    key={linea.concepto}
                    style={{ flexDirection: 'row', justifyContent: 'space-between' }}
                  >
                    <Texto variante="cuerpoS" color={texto.secundario}>
                      {linea.concepto}
                    </Texto>
                    <Texto variante="cuerpoS" color={texto.medio}>
                      {`Bs ${linea.montoBs}`}
                    </Texto>
                  </View>
                ))}

                {desglose.length > 1 ? <Divisor /> : null}

                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <Texto variante="nombreS" color={texto.fuerte}>
                    Total
                  </Texto>
                  <Texto variante="cifraGrande" color={verde.texto}>
                    {precio != null ? `Bs ${precio}` : '—'}
                  </Texto>
                </View>
              </View>

              <Texto
                variante="caption"
                color={texto.suave}
                style={{ marginTop: espacio.lg, lineHeight: 18 }}
              >
                La tarifa es fija: depende de la duración, de cuántas mascotas
                van y de su tamaño.
              </Texto>
            </View>

            {/* ── Cómo se paga ─────────────────────────────────────────── */}
            {/* Debajo del precio porque es el mismo asunto: cuánto y cómo.
                Es informativo, no un compromiso del cuidador — él lo ve en el
                detalle antes de ofrecerse y decide. */}
            <View>
              <Etiqueta>Forma de pago</Etiqueta>
              <View style={{ flexDirection: 'row', gap: espacio.lg }}>
                {OPCIONES_METODO_PAGO.map((opcion) => (
                  <Chip
                    key={opcion.valor}
                    etiqueta={opcion.etiqueta}
                    activo={metodoPago === opcion.valor}
                    onPress={() => setMetodoPago(opcion.valor)}
                  />
                ))}
              </View>

              <Texto
                variante="caption"
                color={texto.suave}
                style={{ marginTop: espacio.lg, lineHeight: 18 }}
              >
                {/* Decía "el QR de su banco", del tiempo en que el cuidador
                    abría su app bancaria porque PetGo no tenía cobro. Ahora el
                    QR lo muestra la app, con el monto ya dentro — así nadie
                    teclea la cifra ni se equivoca al teclearla. */}
                {metodoPago === 'qr'
                  ? 'Al terminar el paseo, el cuidador te muestra su QR en PetGo con el monto ya puesto, y tú lo escaneas.'
                  : 'Le entregas el monto al cuidador al terminar el paseo.'}
              </Texto>
            </View>

            {/* ── Quién recibe la mascota ───────────────────────────────── */}
            {/* Una línea que se despliega, no un paso del asistente: lo normal
                es que valga el contacto del perfil, y preguntarlo en cada
                publicación cobraría a todos el precio de un caso raro. */}
            <View>
              <Etiqueta>Si no estás al terminar el paseo</Etiqueta>

              <PressableScale
                onPress={() => setOtroAutorizado((v) => !v)}
                fuerza="suave"
                accessibilityRole="button"
                accessibilityLabel={
                  otroAutorizado
                    ? 'Usar la persona de mi perfil'
                    : 'Indicar otra persona para este paseo'
                }
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: espacio.xl,
                  backgroundColor: superficie.tarjeta,
                  borderWidth: 1,
                  borderColor: borde.input,
                  borderRadius: radio.xl,
                  paddingVertical: espacio.xxl,
                  paddingHorizontal: espacio['3xl'],
                }}
              >
                <Icono
                  nombre={otroAutorizado ? 'person_add' : 'person'}
                  tamano={19}
                  color={verde.texto}
                />
                <View style={{ flex: 1 }}>
                  <Texto variante="nombreS" color={texto.fuerte}>
                    {otroAutorizado
                      ? 'Otra persona, sólo para este paseo'
                      : (usuario.autorizado?.nombre ?? 'Nadie configurado')}
                  </Texto>
                  <Texto variante="meta" color={texto.terciario}>
                    {otroAutorizado
                      ? 'Toca para volver a la de tu perfil'
                      : usuario.autorizado
                        ? 'La de tu perfil. Toca para cambiarla en este paseo'
                        : 'Toca para indicar quién puede recibirla'}
                  </Texto>
                </View>
                <Icono nombre="chevron_right" tamano={18} color={texto.atenuado} />
              </PressableScale>

              {otroAutorizado ? (
                <Card style={{ marginTop: espacio.xl, padding: espacio['4xl'], gap: espacio.xxl }}>
                  <Campo
                    etiqueta="Nombre"
                    value={autNombre}
                    onChangeText={setAutNombre}
                    placeholder="Ej. Rosa Vargas"
                    autoCapitalize="words"
                  />
                  <Campo
                    etiqueta="Teléfono"
                    value={autTelefono}
                    onChangeText={setAutTelefono}
                    placeholder="+591 7xx xx xxx"
                    keyboardType="phone-pad"
                    ayuda="El cuidador necesita poder llamarla."
                  />
                </Card>
              ) : null}
            </View>
          </>
        ) : null}

        {/* ── Paso 3 · Ubicación ─────────────────────────────────────────── */}
        {paso === 2 ? (
          <>
            <Pregunta
              titulo={`¿Dónde recogen a ${nombresElegidos.length ? unirNombres(nombresElegidos) : 'tu mascota'}?`}
            />

            <View>
              <Etiqueta>Punto de recogida</Etiqueta>

              {punto ? (
                /* Vista previa: se mira, no se explora. El ajuste se hace en
                   un sheet aparte, donde el mapa tiene sitio de sobra y no
                   compite con el scroll de esta pantalla. */
                <PressableScale
                  fuerza="suave"
                  accessibilityRole="button"
                  accessibilityLabel="Ajustar el punto de recogida en el mapa"
                  onPress={selectorUbicacion.abrir}
                  style={{
                    backgroundColor: superficie.tarjeta,
                    borderWidth: 1,
                    borderColor: borde.input,
                    borderRadius: radio.xl + 2,
                    overflow: 'hidden',
                  }}
                >
                  <View style={{ height: 190 }}>
                    <Mapa interactivo={false} region={regionCercana(punto.lat, punto.lng)}>
                      <PinUbicacion latitude={punto.lat} longitude={punto.lng} />
                    </Mapa>
                  </View>

                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: espacio.lg,
                      borderTopWidth: 1,
                      borderTopColor: borde.sutil,
                      paddingVertical: espacio.xxl,
                      paddingHorizontal: espacio['3xl'],
                    }}
                  >
                    <Icono nombre="my_location" tamano={18} color={verde.primario} />
                    <Texto variante="boton" color={verde.texto} style={{ flex: 1 }}>
                      Ajustar en el mapa
                    </Texto>
                    <Icono nombre="chevron_right" tamano={18} color={texto.inactivo} />
                  </View>
                </PressableScale>
              ) : (
                <PressableScale
                  fuerza="suave"
                  accessibilityRole="button"
                  accessibilityLabel="Marcar el punto de recogida en el mapa"
                  onPress={selectorUbicacion.abrir}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: espacio.lg,
                    borderStyle: 'dashed',
                    borderWidth: 1.5,
                    borderColor: borde.discontinuo,
                    borderRadius: radio.xl + 2,
                    backgroundColor: superficie.aviso,
                    paddingVertical: espacio['6xl'],
                    paddingHorizontal: espacio['4xl'],
                  }}
                >
                  <Icono nombre="place" tamano={20} color={verde.primario} />
                  <Texto variante="boton" color={verde.texto}>
                    Marcar en el mapa
                  </Texto>
                </PressableScale>
              )}

              {/* El atajo a la ubicación guardada. Sólo mientras no se haya
                  elegido nada: una vez puesto el punto, lo que hace falta es
                  cambiarlo, y para eso ya está la vista previa. Quien se saltó
                  el paso al registrarse no ve este botón y publica como antes. */}
              {!punto && usuario.ubicacion ? (
                <PressableScale
                  fuerza="suave"
                  accessibilityRole="button"
                  accessibilityLabel={`Usar mi ubicación guardada: ${usuario.ubicacion.direccion}`}
                  onPress={() => {
                    setPunto({ lat: usuario.ubicacion!.lat, lng: usuario.ubicacion!.lng });
                    // La dirección también: guardamos las dos para que esto sea
                    // un toque y no un toque más rellenar el campo de abajo.
                    if (!direccion.trim()) setDireccion(usuario.ubicacion!.direccion);
                  }}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: espacio.lg,
                    backgroundColor: superficie.tarjeta,
                    borderWidth: 1,
                    borderColor: borde.input,
                    borderRadius: radio.xl,
                    paddingVertical: espacio.xxl,
                    paddingHorizontal: espacio['3xl'],
                    marginTop: espacio.lg,
                  }}
                >
                  <Icono nombre="home" tamano={18} color={verde.primario} />
                  <View style={{ flex: 1 }}>
                    <Texto variante="boton" color={verde.texto}>
                      Usar mi ubicación guardada
                    </Texto>
                    <Texto variante="caption" color={texto.terciario} numberOfLines={1}>
                      {usuario.ubicacion.direccion}
                    </Texto>
                  </View>
                </PressableScale>
              ) : null}
            </View>

            <Campo
              etiqueta="Dirección de referencia"
              value={direccion}
              onChangeText={setDireccion}
              placeholder="Ej. Av. América #1204, timbre 2B"
              ayuda="El punto del mapa es el que usan los cuidadores para calcular la distancia; esto les ayuda a encontrar la puerta."
            />

            <Campo
              etiqueta="Información adicional"
              value={notas}
              onChangeText={setNotas}
              placeholder="Ej. Rocco jala al inicio; llevar bolsas. Timbre 2B."
              filas={3}
            />

            {/* ── Resumen ────────────────────────────────────────────────── */}
            <View
              style={{
                backgroundColor: superficie.aviso,
                borderWidth: 1,
                borderColor: borde.aviso,
                borderRadius: radio.xl + 2,
                padding: espacio['3xl'],
              }}
            >
              <Texto variante="etiquetaStat" color={verde.texto}>
                Resumen
              </Texto>

              {[
                ['Mascotas', unirNombres(nombresElegidos) || '—'],
                ['Fecha', fecha ? fechaHora(fecha) : '—'],
                ['Duración', textoDuracion(duracion)],
                ['Pago', precio != null ? `Bs ${precio} · ${metodoPago === 'qr' ? 'QR' : 'Efectivo'}` : '—'],
                ['Recogida', direccion],
              ].map(([etiqueta, valor]) => (
                <View
                  key={etiqueta}
                  style={{
                    flexDirection: 'row',
                    gap: espacio.xl,
                    marginTop: espacio.lg,
                  }}
                >
                  <Texto variante="meta" color={texto.secundario} style={{ width: 92 }}>
                    {etiqueta}
                  </Texto>
                  <Texto
                    variante="cuerpoS"
                    color={texto.fuerte}
                    style={{ flex: 1, textAlign: 'right', fontFamily: 'DMSans_500Medium' }}
                  >
                    {valor}
                  </Texto>
                </View>
              ))}
            </View>
          </>
        ) : null}
      </ScrollView>

      <View
        style={{
          paddingHorizontal: espacio['4xl'],
          paddingBottom: insets.bottom + espacio['5xl'],
          paddingTop: espacio.md,
        }}
      >
        <Button
          titulo={
            paso !== 2
              ? 'Siguiente'
              : dirigido
                ? `Pedirle el paseo a ${params.cuidadorNombre ?? 'este cuidador'}`
                : 'Publicar solicitud'
          }
          completo
          haptico={paso === 2 ? 'exito' : false}
          cargando={crear.isPending}
          disabled={!pasoCompleto}
          onPress={avanzar}
        />
      </View>

      {selectorInicio.sheet}
      {selectorFecha.sheet}
      {selectorUbicacion.sheet}
    </KeyboardAvoidingView>
  );
}
