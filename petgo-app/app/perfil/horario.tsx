import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Button from '../../src/components/Button';
import Card from '../../src/components/Card';
import Icono from '../../src/components/Icono';
import { CabeceraDetalle } from '../../src/components/Pantalla';
import PressableScale from '../../src/components/PressableScale';
import Texto from '../../src/components/Texto';
import { CampoHora, useSelectorHora } from '../../src/components/SelectorHora';
import { useGuardarHorario, useHorario } from '../../src/api/hooks';
import { borde, intencion, superficie, texto, verde } from '../../src/theme/colors';
import { espacio, radio } from '../../src/theme/layout';
import {
  largoEnHoras,
  MINUTOS_POR_DIA,
  problemaDelTramo,
  TRAMO_MINIMO_MIN,
  unir,
  type Tramo,
} from '../../src/utiles/horario';

/** Lo que propone el botón de añadir cuando el día está vacío: una mañana. */
const TRAMO_POR_DEFECTO: Tramo = { desdeMin: 8 * 60, hastaMin: 12 * 60 };

/** Cuántos tramos admite un día. El mismo tope que el servidor. */
const TRAMOS_POR_DIA_MAX = 6;

/**
 * El horario semanal del cuidador.
 *
 * **Es una plantilla que se repite cada semana**, no una agenda de fechas: se
 * declara "los martes de 08:00 a 12:00" una vez y vale para todos los martes.
 * Guardar fechas concretas obligaría a rellenarla cada semana, que es trabajo
 * que nadie hace dos veces.
 *
 * Esto gobierna **sólo los pedidos directos**. El mapa le sigue mostrando todas
 * las solicitudes publicadas que tenga cerca, caigan o no en su horario: lo que
 * declara aquí es cuándo se le puede pedir un paseo, no cuándo le dejan
 * trabajar. Lo dice la pantalla, porque es la duda que cualquiera tendría al
 * ver un formulario que pide sus horas.
 *
 * Se edita entero y se guarda de una vez, igual que el perfil. Guardar por
 * tramo obligaría a que cada toque viajara, y con mala cobertura eso se nota
 * justo cuando el cuidador está configurando siete días.
 */
export default function Horario() {
  const insets = useSafeAreaInsets();
  const { data: semana, isPending } = useHorario();
  const guardar = useGuardarHorario();

  /** La semana en edición. `null` mientras no ha llegado la del servidor. */
  const [dias, setDias] = useState<Tramo[][] | null>(null);

  // Se siembra una sola vez, cuando llega: con un `useEffect` que siguiera a
  // `semana`, cada refetch pisaría lo que el cuidador esté editando.
  const editando = dias ?? semana?.dias.map((d) => d.tramos.map((t) => ({ ...t }))) ?? null;

  const etiquetas = semana?.dias.map((d) => d.etiqueta) ?? [];

  /** Qué está mal, por día y tramo. Se calcula al vuelo, no al guardar. */
  const problemas = useMemo(
    () =>
      (editando ?? []).map((tramos) =>
        tramos.map((t) => problemaDelTramo(t)),
      ),
    [editando],
  );

  const hayProblemas = problemas.some((dia) => dia.some((p) => p !== null));

  const totalMin = (editando ?? [])
    .flat()
    .reduce((suma, t) => suma + Math.max(0, t.hastaMin - t.desdeMin), 0);

  const cambiar = (indice: number, tramos: Tramo[]) => {
    const base = editando ?? [];
    setDias(base.map((d, i) => (i === indice ? tramos : d)));
  };

  const enviar = () => {
    if (!editando || hayProblemas) return;

    guardar.mutate(
      editando.map((tramos, diaSemana) => ({
        diaSemana,
        // Se funden antes de mandar: el servidor lo haría igual, y así lo que
        // el cuidador ve guardado es lo que va a recibir de vuelta.
        tramos: unir(tramos),
      })),
      { onSuccess: () => router.back() },
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: superficie.app }}>
      <View
        style={{
          paddingHorizontal: espacio['4xl'],
          paddingTop: insets.top + espacio.xl,
        }}
      >
        <CabeceraDetalle
          titulo="Mi horario de la semana"
          iconoAtras="close"
          onAtras={() => router.back()}
        />
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: espacio['4xl'],
          paddingTop: espacio['4xl'],
          paddingBottom: espacio['5xl'],
          gap: espacio.xxl,
        }}
        showsVerticalScrollIndicator={false}
      >
        <Texto variante="cuerpo" color={texto.secundario} style={{ lineHeight: 22 }}>
          Marca las horas en que puedes pasear. Los dueños van a poder pedirte un
          paseo dentro de ellas, y tú decides si aceptas cada pedido.
        </Texto>

        {/* La duda que cualquiera tendría al ver este formulario. Dicha aquí y
            no en una ayuda escondida, porque de otro modo un cuidador podría
            dejarlo vacío creyendo que así deja de recibir trabajo. */}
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
          <Icono nombre="map" tamano={18} color={verde.texto} />
          <Texto variante="meta" color={texto.secundario} style={{ flex: 1, lineHeight: 17 }}>
            Esto no cambia tu mapa: vas a seguir viendo todos los paseos
            publicados cerca de ti, a cualquier hora.
          </Texto>
        </View>

        {isPending || !editando ? (
          <Texto variante="cuerpo" color={texto.terciario}>
            Cargando tu horario…
          </Texto>
        ) : (
          editando.map((tramos, indice) => (
            <DiaEditable
              key={indice}
              etiqueta={etiquetas[indice] ?? ''}
              tramos={tramos}
              problemas={problemas[indice] ?? []}
              onCambiar={(nuevos) => cambiar(indice, nuevos)}
            />
          ))
        )}
      </ScrollView>

      <View
        style={{
          paddingHorizontal: espacio['4xl'],
          paddingBottom: insets.bottom + espacio['4xl'],
          paddingTop: espacio.md,
          gap: espacio.md,
          borderTopWidth: 1,
          borderTopColor: borde.divisor,
          backgroundColor: superficie.app,
        }}
      >
        <Texto variante="meta" color={texto.terciario} style={{ textAlign: 'center' }}>
          {totalMin === 0
            ? 'Sin horario no te van a llegar pedidos directos'
            : `${largoEnHoras(totalMin)} a la semana`}
        </Texto>

        <Button
          titulo="Guardar horario"
          completo
          haptico="exito"
          cargando={guardar.isPending}
          disabled={!editando || hayProblemas}
          onPress={enviar}
        />
      </View>
    </View>
  );
}

/** Un día con sus tramos, sus dos selectores y su botón de añadir. */
function DiaEditable({
  etiqueta,
  tramos,
  problemas,
  onCambiar,
}: {
  etiqueta: string;
  tramos: Tramo[];
  problemas: (string | null)[];
  onCambiar: (tramos: Tramo[]) => void;
}) {
  /**
   * Qué tramo y qué extremo se está editando.
   *
   * Un solo selector para los dos campos de los seis tramos posibles: con uno
   * por campo habría doce sheets montados a la vez por día, ochenta y cuatro en
   * la pantalla.
   */
  const [editando, setEditando] = useState<{ i: number; extremo: 'desde' | 'hasta' } | null>(
    null,
  );

  const selector = useSelectorHora(
    editando?.extremo === 'hasta' ? 'Hasta qué hora' : 'Desde qué hora',
    (minutos) => {
      if (!editando) return;
      onCambiar(
        tramos.map((t, i) =>
          i === editando.i
            ? { ...t, [editando.extremo === 'desde' ? 'desdeMin' : 'hastaMin']: minutos }
            : t,
        ),
      );
      setEditando(null);
    },
  );

  const abrir = (i: number, extremo: 'desde' | 'hasta') => {
    setEditando({ i, extremo });
    selector.abrir(extremo === 'desde' ? tramos[i]!.desdeMin : tramos[i]!.hastaMin);
  };

  /**
   * Dónde empieza el tramo que se añade.
   *
   * Detrás del último, con el margen mínimo: proponer otra vez las 08:00 cuando
   * ya hay un tramo de mañana crea un solape que el cuidador tiene que
   * deshacer. Si no cabe nada más en el día, el botón no se pinta.
   */
  const siguienteTramo = (): Tramo | null => {
    if (tramos.length === 0) return TRAMO_POR_DEFECTO;

    const ultimo = Math.max(...tramos.map((t) => t.hastaMin));
    const desdeMin = ultimo + TRAMO_MINIMO_MIN;
    if (desdeMin + TRAMO_MINIMO_MIN > MINUTOS_POR_DIA) return null;

    return {
      desdeMin,
      hastaMin: Math.min(MINUTOS_POR_DIA, desdeMin + 2 * 60),
    };
  };

  const puedeAnadir = tramos.length < TRAMOS_POR_DIA_MAX && siguienteTramo() !== null;

  return (
    <Card style={{ padding: espacio.xxl, gap: espacio.lg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Texto variante="tituloDenso" color={texto.fuerte}>
          {etiqueta}
        </Texto>

        {tramos.length === 0 ? (
          <Texto variante="meta" color={texto.inactivo}>
            Sin horario
          </Texto>
        ) : null}
      </View>

      {tramos.map((tramo, i) => (
        <View key={i} style={{ gap: espacio.xs }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: espacio.md }}>
            <CampoHora
              etiqueta="Desde"
              minutos={tramo.desdeMin}
              error={problemas[i] !== null}
              onPress={() => abrir(i, 'desde')}
            />
            <CampoHora
              etiqueta="Hasta"
              minutos={tramo.hastaMin}
              error={problemas[i] !== null}
              onPress={() => abrir(i, 'hasta')}
            />

            <PressableScale
              fuerza="fuerte"
              accessibilityRole="button"
              accessibilityLabel={`Quitar el tramo de ${etiqueta}`}
              onPress={() => onCambiar(tramos.filter((_, j) => j !== i))}
              style={{ paddingVertical: espacio.lg, paddingHorizontal: espacio.sm }}
            >
              <Icono nombre="cancel" tamano={20} color={texto.inactivo} />
            </PressableScale>
          </View>

          {/* El error sale mientras se edita, no al guardar: enterarse al final
              de que un tramo termina antes de empezar obliga a buscar cuál. */}
          {problemas[i] ? (
            <Texto variante="meta" color={intencion.destructivoTexto}>
              {problemas[i]}
            </Texto>
          ) : null}
        </View>
      ))}

      {puedeAnadir ? (
        <PressableScale
          fuerza="suave"
          accessibilityRole="button"
          accessibilityLabel={`Añadir un tramo el ${etiqueta}`}
          onPress={() => {
            const nuevo = siguienteTramo();
            if (nuevo) onCambiar([...tramos, nuevo]);
          }}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: espacio.md,
            paddingVertical: espacio.md,
          }}
        >
          <Icono nombre="add" tamano={18} color={verde.texto} />
          <Texto variante="enlace" color={verde.texto}>
            {tramos.length === 0 ? 'Añadir horario' : 'Añadir otro tramo'}
          </Texto>
        </PressableScale>
      ) : null}

      {selector.sheet}
    </Card>
  );
}
