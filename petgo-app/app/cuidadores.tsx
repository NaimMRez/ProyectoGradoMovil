import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Card from '../src/components/Card';
import { NotaEnLinea } from '../src/components/Estrellas';
import Icono from '../src/components/Icono';
import { CabeceraDetalle } from '../src/components/Pantalla';
import PhotoPlaceholder from '../src/components/PhotoPlaceholder';
import PressableScale from '../src/components/PressableScale';
import { CampoHora, useSelectorHora } from '../src/components/SelectorHora';
import Skeleton from '../src/components/Skeleton';
import Texto from '../src/components/Texto';
import { useBuscarCuidadores } from '../src/api/hooks';
import type { CuidadorConHuecos, Hueco } from '../src/api/tipos';
import { DIAS_CORTOS } from '../src/api/mock/formato';
import { borde, intencion, superficie, texto, verde } from '../src/theme/colors';
import { espacio, golpeo, radio } from '../src/theme/layout';
import {
  diasElegibles,
  DURACION_MIN,
  mismoDia,
  proximaMediaHora,
} from '../src/utiles/agenda';
import { minutosDelDia } from '../src/utiles/horario';

/**
 * Buscar un cuidador por **cuándo** tiene hueco.
 *
 * La puerta de la reserva dirigida, y está puesta sobre el cuándo y no sobre el
 * quién a propósito: el dueño no conoce a los cuidadores del Cercado, así que
 * una lista de nombres no le dice nada. Lo que sabe es que el martes por la
 * tarde no va a estar en casa.
 *
 * **No pregunta la duración.** Busca con el paseo más corto, así que enseña
 * todos los bloques que podrían albergar alguno, y es el formulario el que
 * acota la duración al bloque que se elija. Preguntarla aquí obligaría a
 * decidir dos cosas a la vez —cuándo y cuánto— antes de ver si alguien puede.
 */
export default function Cuidadores() {
  const insets = useSafeAreaInsets();

  // Se calculan una vez al montar, igual que en el selector de fecha: la lista
  // caducaría si la pantalla quedara abierta pasada la medianoche, y con un
  // recálculo en cada render el día elegido saltaría solo.
  const [dias] = useState(diasElegibles);
  const [dia, setDia] = useState(() => dias[0]!);

  /**
   * La hora a la que el dueño quiere empezar.
   *
   * Arranca en la próxima media hora en punto, que es el único valor con una
   * propiedad útil: si el día elegido es hoy, está por delante del reloj. Una
   * hora fija como las 09:00 dejaría la pantalla abriendo en vacío cada vez que
   * alguien la consultara por la tarde.
   */
  const [horaMin, setHoraMin] = useState(() => minutosDelDia(proximaMediaHora()));

  const busqueda = useBuscarCuidadores(dia, horaMin, DURACION_MIN);

  /**
   * Si la hora elegida ya pasó, cuando el día es hoy.
   *
   * Importa decirlo porque si no, el servidor contesta con la lista vacía y eso
   * se lee como "nadie puede", que es una respuesta distinta y desanima a
   * seguir buscando.
   */
  const yaPaso =
    mismoDia(dia, new Date()) && horaMin <= minutosDelDia(new Date());

  const selectorHora = useSelectorHora('¿A qué hora quieres el paseo?', setHoraMin);

  return (
    <View style={{ flex: 1, backgroundColor: superficie.app }}>
      <View
        style={{
          paddingHorizontal: espacio['4xl'],
          paddingTop: insets.top + espacio.xl,
        }}
      >
        <CabeceraDetalle
          titulo="Pedir a un cuidador"
          iconoAtras="arrow_back"
          onAtras={() => router.back()}
        />
      </View>

      {/* ── Qué día ────────────────────────────────────────────────────── */}
      <View style={{ paddingHorizontal: espacio['4xl'], paddingTop: espacio.xxl }}>
        <View style={{ flexDirection: 'row', gap: espacio.xxs }}>
          {dias.map((d) => {
            const elegido = mismoDia(d, dia);
            return (
              <PressableScale
                key={d.getTime()}
                fuerza="fuerte"
                accessibilityRole="button"
                accessibilityState={{ selected: elegido }}
                accessibilityLabel={`${DIAS_CORTOS[d.getDay()]} ${d.getDate()}`}
                onPress={() => setDia(d)}
                style={{ flex: 1 }}
              >
                <View
                  style={{
                    alignItems: 'center',
                    gap: espacio.xs,
                    paddingVertical: espacio.lg,
                    borderRadius: radio.xl,
                    minHeight: golpeo.minHeight,
                    backgroundColor: elegido ? verde.primario : 'transparent',
                  }}
                >
                  <Texto
                    variante="caption"
                    color={elegido ? texto.sobreAccion : texto.terciario}
                  >
                    {DIAS_CORTOS[d.getDay()]}
                  </Texto>
                  <Texto
                    variante="cifra"
                    color={elegido ? texto.sobreAccion : texto.principal}
                  >
                    {d.getDate()}
                  </Texto>
                </View>
              </PressableScale>
            );
          })}
        </View>

        {/* ── A qué hora ──────────────────────────────────────────────── */}
        {/* Era mañana / tarde / noche. Con una hora concreta la pregunta es la
            que el dueño se hace de verdad —"¿quién puede a las diez?"— y la
            respuesta ya le dice cuánto rato tiene cada uno desde ahí, en vez de
            devolverle trozos de seis horas entre los que todavía elegir. */}
        <View
          style={{
            marginTop: espacio.xxl,
            paddingBottom: espacio.xxl,
            borderBottomWidth: 1,
            borderBottomColor: borde.divisor,
            gap: espacio.xs,
          }}
        >
          <View style={{ flexDirection: 'row' }}>
            <CampoHora
              etiqueta="A qué hora"
              minutos={horaMin}
              error={yaPaso}
              onPress={() => selectorHora.abrir(horaMin)}
            />
          </View>

          {yaPaso ? (
            <Texto variante="meta" color={intencion.destructivoTexto}>
              Esa hora ya pasó. Elige una más tarde o pasa a otro día.
            </Texto>
          ) : null}
        </View>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: espacio['4xl'],
          paddingTop: espacio.xxl,
          paddingBottom: insets.bottom + espacio['5xl'],
          gap: espacio.lg,
        }}
        showsVerticalScrollIndicator={false}
      >
        {yaPaso ? null : busqueda.isPending ? (
          <>
            <Skeleton alto={116} radioForma={radio.xl} />
            <Skeleton alto={116} radioForma={radio.xl} />
          </>
        ) : busqueda.data && busqueda.data.cuidadores.length > 0 ? (
          <>
            <Texto variante="meta" color={texto.terciario}>
              {busqueda.data.busquedaEtiqueta}
            </Texto>

            {busqueda.data.cuidadores.map((c) => (
              <TarjetaCuidador key={c.id} cuidador={c} dia={dia} />
            ))}
          </>
        ) : (
          <View style={{ alignItems: 'center', paddingTop: espacio['5xl'], gap: espacio.lg }}>
            <Icono nombre="search" tamano={32} color={texto.inactivo} />
            {/* El texto lo manda el servidor: la app no redacta el vacío, igual
                que no redacta ninguna otra etiqueta. */}
            <Texto
              variante="cuerpo"
              color={texto.secundario}
              style={{ textAlign: 'center', lineHeight: 22 }}
            >
              {busqueda.data?.vacioEtiqueta ??
                'Ningún cuidador tiene ese rato libre. Prueba otra franja u otro día.'}
            </Texto>
          </View>
        )}
      </ScrollView>

      {selectorHora.sheet}
    </View>
  );
}

/** Un cuidador con sus bloques libres de ese día. */
function TarjetaCuidador({
  cuidador,
  dia,
}: {
  cuidador: CuidadorConHuecos;
  dia: Date;
}) {
  const pedir = (hueco: Hueco) =>
    router.push({
      pathname: '/publicar',
      params: {
        cuidadorId: cuidador.id,
        cuidadorNombre: cuidador.primerNombre,
        desde: hueco.desde,
        hastaMin: String(hueco.hastaMin),
      },
    });

  return (
    <Card style={{ padding: espacio.xxl, gap: espacio.xl }}>
      {/* Toda la cabecera lleva al perfil: desde el buscador no se ve cuándo
          trabaja el resto de la semana, y es lo que hace falta para volver. */}
      <PressableScale
        fuerza="suave"
        accessibilityRole="button"
        accessibilityLabel={`Ver el perfil de ${cuidador.nombre}`}
        onPress={() => router.push(`/cuidador/${cuidador.id}`)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: espacio.xl }}
      >
        <PhotoPlaceholder
          fotoUrl={cuidador.fotoUrl}
          nombre={cuidador.nombre}
          tamano={48}
          circulo
        />

        <View style={{ flex: 1, gap: 2 }}>
          <Texto variante="tituloDenso" color={texto.fuerte}>
            {cuidador.nombre}
          </Texto>
          <Texto variante="meta" color={texto.terciario}>
            {/* La distancia es nula cuando el dueño no guardó su ubicación: sin
                punto de referencia no hay nada que medir, y entonces la zona es
                lo único que ubica al cuidador. */}
            {cuidador.distanciaEtiqueta
              ? `${cuidador.metaEtiqueta} · a ${cuidador.distanciaEtiqueta}`
              : `${cuidador.metaEtiqueta} · ${cuidador.zona}`}
          </Texto>
          {/* La nota, en su propia línea y no pegada a la de arriba. Aquí es
              donde de verdad decide: el dueño está comparando desconocidos, y
              los paseos completados no distinguen al que hace treinta bien del
              que hace treinta mal. Sin conteo, que en una tarjeta de lista la
              cifra sola ya ocupa lo suyo. */}
          <NotaEnLinea nota={cuidador.calificacion} conConteo={false} />
        </View>

        <Icono nombre="chevron_right" tamano={18} color={texto.inactivo} />
      </PressableScale>

      <View style={{ gap: espacio.md }}>
        {cuidador.huecos.map((h) => (
          <PressableScale
            key={h.desde}
            fuerza="suave"
            haptico="ligero"
            accessibilityRole="button"
            accessibilityLabel={`Pedir un paseo de ${h.rangoEtiqueta} con ${cuidador.primerNombre}`}
            onPress={() => pedir(h)}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: espacio.lg,
              paddingVertical: espacio.lg,
              paddingHorizontal: espacio.xl,
              borderRadius: radio.lg,
              borderWidth: 1,
              borderColor: borde.input,
              backgroundColor: superficie.tarjeta,
              minHeight: golpeo.minHeight,
            }}
          >
            <Icono nombre="schedule" tamano={16} color={verde.primario} />
            <Texto variante="cuerpo" color={texto.principal} style={{ flex: 1 }}>
              {h.rangoEtiqueta}
            </Texto>
            {/* El largo del bloque, no la duración del paseo: el dueño elige
                después cuánto dura, acotado por esto. */}
            <Texto variante="meta" color={texto.terciario}>
              {h.largoEtiqueta}
            </Texto>
          </PressableScale>
        ))}
      </View>
    </Card>
  );
}
