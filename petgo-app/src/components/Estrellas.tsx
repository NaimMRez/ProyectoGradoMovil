import { View } from 'react-native';

import Icono from './Icono';
import PressableScale from './PressableScale';
import Texto from './Texto';
import { ESTRELLAS_MAX, type Reputacion } from '../api/tipos';
import { calificacion as colorCalificacion, texto as colorTexto } from '../theme/colors';
import { espacio, golpeo } from '../theme/layout';

/**
 * Las estrellas de la calificación: para leerlas y para ponerlas.
 *
 * Son dos componentes y no uno con bandera porque hacen cosas distintas: uno
 * **dibuja** un número y el otro **recoge** un toque. Lo único que comparten es
 * la forma, y eso es el icono.
 *
 * **La media estrella existe a propósito.** Un promedio de 4,7 redondeado a
 * cinco estrellas enteras diría cinco, que no es lo que el cuidador tiene, y
 * redondeado a cuatro le quitaría una que sí se ganó. La mitad es la única
 * forma honesta de dibujar un decimal.
 */

/** Cuántas llenas, cuántas medias y cuántas vacías dibuja un valor. */
function repartir(valor: number) {
  const llenas = Math.floor(valor);
  // Media sólo desde 0,25: por debajo de ahí la mitad de estrella exagera, y
  // por encima de 0,75 lo honesto es la entera.
  const resto = valor - llenas;
  const media = resto >= 0.25 && resto < 0.75 ? 1 : 0;
  const redondeadaArriba = resto >= 0.75 ? 1 : 0;

  return {
    llenas: llenas + redondeadaArriba,
    media,
    vacias: ESTRELLAS_MAX - llenas - redondeadaArriba - media,
  };
}

/**
 * Un promedio, dibujado. Sólo lectura.
 *
 * El número va al lado y no se omite nunca: las estrellas se leen de un
 * vistazo pero no distinguen 4,6 de 4,8, y es la cifra la que el dueño compara
 * entre dos cuidadores.
 */
export function Estrellas({
  valor,
  tamano = 15,
  etiqueta,
}: {
  valor: number;
  tamano?: number;
  /** El número ya redactado por el servidor: "4,7". */
  etiqueta?: string | null;
}) {
  const { llenas, media, vacias } = repartir(valor);

  return (
    <View
      style={{ flexDirection: 'row', alignItems: 'center', gap: espacio.xs }}
      // Una sola etiqueta para el grupo: cinco iconos leídos uno a uno por el
      // lector de pantalla son cinco interrupciones para decir un número.
      accessible
      accessibilityLabel={`${etiqueta ?? valor} de ${ESTRELLAS_MAX} estrellas`}
    >
      <View style={{ flexDirection: 'row' }}>
        {Array.from({ length: llenas }, (_, i) => (
          <Icono key={`l${i}`} nombre="star" tamano={tamano} color={colorCalificacion.estrella} />
        ))}
        {media === 1 ? (
          <Icono nombre="star_half" tamano={tamano} color={colorCalificacion.estrella} />
        ) : null}
        {Array.from({ length: vacias }, (_, i) => (
          <Icono
            key={`v${i}`}
            nombre="star_border"
            tamano={tamano}
            color={colorCalificacion.estrellaVacia}
          />
        ))}
      </View>

      {etiqueta ? (
        <Texto variante="meta" color={colorTexto.secundario}>
          {etiqueta}
        </Texto>
      ) : null}
    </View>
  );
}

/**
 * Las cinco estrellas que el dueño toca para calificar.
 *
 * Toca una y se llenan todas las anteriores, que es como funciona esto en
 * cualquier sitio y no hace falta explicarlo. **No hay medias al poner**: el
 * promedio puede ser 4,7 pero nadie opina «cuatro y media» — se piden enteras
 * y el decimal aparece al promediarlas.
 *
 * Arranca en cero, sin nada preseleccionado. Preseleccionar cinco convertiría
 * la calificación en un botón de aceptar, y la mayoría lo pulsaría sin mirar.
 */
export function SelectorEstrellas({
  valor,
  onCambiar,
  tamano = 38,
}: {
  /** 0 significa «todavía no eligió», y entonces no se puede enviar. */
  valor: number;
  onCambiar: (estrellas: number) => void;
  tamano?: number;
}) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'center', gap: espacio.xs }}>
      {Array.from({ length: ESTRELLAS_MAX }, (_, i) => {
        const n = i + 1;
        const elegida = n <= valor;

        return (
          <PressableScale
            key={n}
            fuerza="fuerte"
            haptico="ligero"
            accessibilityRole="radio"
            accessibilityState={{ selected: elegida }}
            accessibilityLabel={`${n} ${n === 1 ? 'estrella' : 'estrellas'}`}
            onPress={() => onCambiar(n)}
            // El área de toque es la del dedo, no la del icono: con 38 px de
            // estrella y cinco en fila, un golpeo ajustado al dibujo deja
            // tocando la de al lado.
            style={{
              minWidth: golpeo.minHeight,
              minHeight: golpeo.minHeight,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icono
              nombre={elegida ? 'star' : 'star_border'}
              tamano={tamano}
              color={elegida ? colorCalificacion.estrella : colorCalificacion.estrellaVacia}
            />
          </PressableScale>
        );
      })}
    </View>
  );
}

/**
 * La nota de un cuidador en una línea, para las listas y las fichas.
 *
 * Existe porque son cuatro los sitios donde aparece —el buscador, la lista de
 * interesados, su perfil y la ficha de la contraparte— y las cuatro necesitan
 * resolver lo mismo: que **por debajo del umbral no hay promedio que pintar**.
 * Con una copia en cada pantalla, la primera corrección las dejaría distintas.
 *
 * Toda la redacción viene del servidor. Esto sólo elige entre dibujar estrellas
 * o escribir la palabra, según venga o no el promedio.
 */
export function NotaEnLinea({
  nota,
  tamano = 14,
  /** Si se dice cuántas calificaciones la sostienen. En el perfil sí; en una
   *  tarjeta de lista estrecha, el número a secas ya ocupa lo suyo. */
  conConteo = true,
}: {
  nota: Reputacion | null;
  tamano?: number;
  conConteo?: boolean;
}) {
  // Nula en los dueños: no se les califica, y escribir "Nuevo" diría que
  // todavía no tienen nota en vez de que la pregunta no les aplica.
  if (!nota) return null;

  // Sin promedio: la palabra, y el conteo al lado si cabe. No se esconde
  // cuántas tiene —eso sería ocultar información— sólo se le niega autoridad de
  // nota a lo que no la tiene.
  if (nota.promedio === null) {
    return (
      <Texto variante="meta" color={colorTexto.terciario}>
        {conConteo ? nota.resumenEtiqueta : nota.cortoEtiqueta}
      </Texto>
    );
  }

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: espacio.sm }}>
      <Estrellas valor={nota.promedio} etiqueta={nota.promedioEtiqueta} tamano={tamano} />
      {conConteo ? (
        <Texto variante="meta" color={colorTexto.terciario}>
          {`· ${nota.conteoEtiqueta}`}
        </Texto>
      ) : null}
    </View>
  );
}

export default Estrellas;
