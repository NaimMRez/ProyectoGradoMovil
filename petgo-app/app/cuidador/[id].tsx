import { ScrollView, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Card from '../../src/components/Card';
import ErrorState from '../../src/components/ErrorState';
import { Estrellas, NotaEnLinea } from '../../src/components/Estrellas';
import Icono from '../../src/components/Icono';
import { CabeceraDetalle, EncabezadoSeccion } from '../../src/components/Pantalla';
import PhotoPlaceholder from '../../src/components/PhotoPlaceholder';
import PressableScale from '../../src/components/PressableScale';
import Skeleton from '../../src/components/Skeleton';
import Texto from '../../src/components/Texto';
import { useCuidador } from '../../src/api/hooks';
import type { Hueco } from '../../src/api/tipos';
import { borde, superficie, texto, verde } from '../../src/theme/colors';
import { espacio, golpeo, radio } from '../../src/theme/layout';
import { DURACION_MIN } from '../../src/utiles/agenda';

/**
 * El perfil de un cuidador: quién es, cuándo trabaja y qué le queda libre.
 *
 * Las dos cosas, y no sólo los huecos, porque responden a preguntas distintas.
 * **La semana declarada** dice "los martes trabaja de mañana", que es lo que
 * hace falta para volver la semana que viene. **Los huecos** dicen qué queda de
 * verdad en los próximos siete días, ya con sus paseos comprometidos
 * descontados. Enseñar sólo lo segundo haría parecer que un cuidador con la
 * agenda llena no trabaja.
 *
 * Pide los huecos con el paseo más corto, igual que el buscador: así se ven
 * todos los bloques y es el formulario el que acota la duración al que se elija.
 */
export default function PerfilCuidador() {
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const consulta = useCuidador(id, DURACION_MIN);

  const pedir = (hueco: Hueco, primerNombre: string) =>
    router.push({
      pathname: '/publicar',
      params: {
        cuidadorId: id,
        cuidadorNombre: primerNombre,
        desde: hueco.desde,
        hastaMin: String(hueco.hastaMin),
      },
    });

  return (
    <View style={{ flex: 1, backgroundColor: superficie.app }}>
      <View
        style={{
          paddingHorizontal: espacio['4xl'],
          paddingTop: insets.top + espacio.xl,
        }}
      >
        <CabeceraDetalle
          titulo={consulta.data?.cuidador.primerNombre ?? 'Cuidador'}
          iconoAtras="arrow_back"
          onAtras={() => router.back()}
        />
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: espacio['4xl'],
          paddingTop: espacio['4xl'],
          paddingBottom: insets.bottom + espacio['5xl'],
          gap: espacio['4xl'],
        }}
        showsVerticalScrollIndicator={false}
      >
        {consulta.isPending ? (
          <>
            <Skeleton alto={72} radioForma={radio.xl} />
            <Skeleton alto={160} radioForma={radio.xl} />
          </>
        ) : consulta.isError || !consulta.data ? (
          <ErrorState clave="servidor" onAccion={() => void consulta.refetch()} />
        ) : (
          <>
            {/* ── Quién es ───────────────────────────────────────────────── */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: espacio.xl }}>
              <PhotoPlaceholder
                fotoUrl={consulta.data.cuidador.fotoUrl}
                nombre={consulta.data.cuidador.nombre}
                tamano={64}
                circulo
              />
              <View style={{ flex: 1, gap: 2 }}>
                <Texto variante="tituloM" color={texto.fuerte}>
                  {consulta.data.cuidador.nombre}
                </Texto>
                <Texto variante="meta" color={texto.terciario}>
                  {consulta.data.cuidador.distanciaEtiqueta
                    ? `${consulta.data.cuidador.metaEtiqueta} · a ${consulta.data.cuidador.distanciaEtiqueta}`
                    : `${consulta.data.cuidador.metaEtiqueta} · ${consulta.data.cuidador.zona}`}
                </Texto>
                {/* Con el conteo, al contrario que en el buscador: aquí hay
                    sitio, y es el dato que impide leer un 5,0 de tres paseos
                    como un 5,0 de ochenta. */}
                <NotaEnLinea nota={consulta.data.cuidador.calificacion} tamano={15} />
              </View>
            </View>

            {/* ── Qué le queda libre ─────────────────────────────────────── */}
            <View style={{ gap: espacio.lg }}>
              <EncabezadoSeccion titulo="Horarios libres esta semana" />

              {consulta.data.dias.every((d) => d.huecos.length === 0) ? (
                <View
                  style={{
                    flexDirection: 'row',
                    gap: espacio.lg,
                    backgroundColor: superficie.aviso,
                    borderRadius: radio.lg,
                    paddingVertical: espacio.xl,
                    paddingHorizontal: espacio.xxl,
                  }}
                >
                  <Icono nombre="schedule" tamano={18} color={verde.texto} />
                  <Texto
                    variante="meta"
                    color={texto.secundario}
                    style={{ flex: 1, lineHeight: 17 }}
                  >
                    {consulta.data.vacioEtiqueta}
                  </Texto>
                </View>
              ) : (
                consulta.data.dias
                  // Los días sin nada libre no se pintan: siete filas con cinco
                  // vacías hacen buscar las dos que importan.
                  .filter((d) => d.huecos.length > 0)
                  .map((d) => (
                    <Card key={d.fechaEtiqueta} style={{ padding: espacio.xxl, gap: espacio.md }}>
                      <Texto variante="tituloDenso" color={texto.fuerte}>
                        {d.fechaEtiqueta}
                      </Texto>

                      {d.huecos.map((h) => (
                        <PressableScale
                          key={h.desde}
                          fuerza="suave"
                          haptico="ligero"
                          accessibilityRole="button"
                          accessibilityLabel={`Pedir un paseo de ${h.rangoEtiqueta} el ${d.fechaEtiqueta}`}
                          onPress={() => pedir(h, consulta.data!.cuidador.primerNombre)}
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
                          <Texto variante="meta" color={texto.terciario}>
                            {h.largoEtiqueta}
                          </Texto>
                        </PressableScale>
                      ))}
                    </Card>
                  ))
              )}
            </View>

            {/* ── Cuándo trabaja, en general ─────────────────────────────── */}
            {consulta.data.configurado ? (
              <View style={{ gap: espacio.lg }}>
                <EncabezadoSeccion titulo="Su horario habitual" />

                <Card style={{ padding: espacio.xxl, gap: espacio.md }}>
                  {consulta.data.semana.map((d) => (
                    <View
                      key={d.diaSemana}
                      style={{ flexDirection: 'row', justifyContent: 'space-between' }}
                    >
                      <Texto
                        variante="cuerpo"
                        color={d.tramos.length > 0 ? texto.principal : texto.inactivo}
                      >
                        {d.etiqueta}
                      </Texto>
                      <Texto
                        variante="meta"
                        color={d.tramos.length > 0 ? texto.secundario : texto.inactivo}
                      >
                        {d.tramos.length > 0
                          ? d.tramos.map((tr) => tr.rangoEtiqueta).join(' · ')
                          : '—'}
                      </Texto>
                    </View>
                  ))}
                </Card>

                {/* Lo que el bloque de arriba no dice y conviene que se sepa:
                    que no haya hueco esta semana no significa que no trabaje
                    ese día. */}
                <Texto variante="caption" color={texto.terciario} style={{ lineHeight: 16 }}>
                  Los horarios libres de arriba ya descuentan los paseos que
                  tiene comprometidos.
                </Texto>
              </View>
            ) : null}

            {/* ── Qué dicen de él ──────────────────────────────────────── */}
            {/* Va al final y no arriba a propósito: lo primero que el dueño
                necesita de esta pantalla es cuándo puede, que es lo que vino a
                buscar. Los comentarios son para cuando ya encontró un hueco y
                está decidiendo si se lo pide a éste. */}
            <View style={{ gap: espacio.lg }}>
              <EncabezadoSeccion titulo="Qué dicen los dueños" />

              {consulta.data.calificaciones.length === 0 ? (
                <Texto variante="cuerpoS" color={texto.secundario} style={{ lineHeight: 21 }}>
                  {consulta.data.calificacionesVacioEtiqueta}
                </Texto>
              ) : (
                consulta.data.calificaciones.map((c) => (
                  <Card key={c.id} style={{ padding: espacio.xxl, gap: espacio.md }}>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: espacio.lg,
                      }}
                    >
                      <Estrellas valor={c.estrellas} tamano={13} />
                      {/* Firmado. El anonimato sería ficticio con tan pocos
                          paseos al mes, y saber que se firma modera lo que se
                          escribe. */}
                      <Texto variante="meta" color={texto.terciario} style={{ flex: 1 }}>
                        {`${c.autorEtiqueta} · ${c.cuandoEtiqueta}`}
                      </Texto>
                    </View>
                    <Texto
                      variante="cuerpoS"
                      color={texto.secundario}
                      style={{ lineHeight: 21 }}
                    >
                      {c.comentario}
                    </Texto>
                  </Card>
                ))
              )}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}
