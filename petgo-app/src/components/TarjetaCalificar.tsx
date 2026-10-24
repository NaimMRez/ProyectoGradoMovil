import { useState } from 'react';
import { View } from 'react-native';

import Button from './Button';
import Campo from './Campo';
import Card from './Card';
import { Estrellas, SelectorEstrellas } from './Estrellas';
import Icono from './Icono';
import Texto from './Texto';
import { useCalificar } from '../api/hooks';
import type { Solicitud } from '../api/tipos';
import { calificacion as colorCalificacion, superficie, texto } from '../theme/colors';
import { espacio, radio } from '../theme/layout';
import { COMENTARIO_MAX } from '../utiles/reputacion';

/**
 * La calificación del cuidador, en la pantalla del dueño.
 *
 * Aparece cuando el servidor dice que toca —`calificacion.puedeCalificar`— y
 * **se queda ahí hasta que se dé**. No bloquea nada: calificar es opcional, por
 * lo mismo que el pago en efectivo no bloquea el cierre. Exigirla sólo
 * conseguiría notas puestas a desgana para quitarse el trámite de encima.
 *
 * ── Por qué el comentario aparece después ───────────────────────────────────
 *
 * Las estrellas se piden primero y solas. Con el campo de texto desde el
 * principio, la tarjeta se lee como un formulario, y un formulario al final de
 * un servicio se salta. Tocar una estrella cuesta un gesto; lo que venga
 * después ya lo decide alguien que empezó.
 *
 * ── Y por qué no hay nada preseleccionado ───────────────────────────────────
 *
 * Arranca en cero. Si arrancara en cinco, el botón diría «enviar» sobre una
 * nota que el dueño no eligió, y la mitad de las calificaciones de la app
 * serían cinco estrellas puestas por el valor por defecto.
 */
export function TarjetaCalificar({ solicitud }: { solicitud: Solicitud }) {
  const calificar = useCalificar(solicitud.id);
  const [estrellas, setEstrellas] = useState(0);
  const [comentario, setComentario] = useState('');

  const nombre = solicitud.cuidador?.primerNombre ?? 'el cuidador';

  return (
    <Card
      nivel="raised"
      radioTarjeta={radio.xxl}
      style={{ marginTop: espacio.xxl, padding: espacio['4xl'], gap: espacio.xxl }}
    >
      <View style={{ flexDirection: 'row', gap: espacio.xl }}>
        <Icono nombre="star" tamano={22} color={colorCalificacion.estrella} />
        <View style={{ flex: 1, gap: espacio.xs }}>
          <Texto variante="tituloDenso" color={texto.fuerte}>
            {`¿Qué tal lo hizo ${nombre}?`}
          </Texto>
          <Texto variante="cuerpoS" color={texto.secundario} style={{ lineHeight: 21 }}>
            {/* Se dice que la va a ver, porque es lo que cambia cómo se
                escribe, y que es para una vez, porque después no se puede
                corregir y nadie debería enterarse al intentarlo. */}
            {`Tu calificación la ve ${nombre} con tu nombre, y ayuda a otros dueños a elegir. Se da una sola vez.`}
          </Texto>
        </View>
      </View>

      <SelectorEstrellas valor={estrellas} onCambiar={setEstrellas} />

      {estrellas > 0 ? (
        <View style={{ gap: espacio.xl }}>
          <Campo
            etiqueta="¿Quieres contar algo? (opcional)"
            placeholder="Fue puntual, me mandó fotos…"
            value={comentario}
            onChangeText={setComentario}
            filas={3}
            maxLength={COMENTARIO_MAX}
          />

          <Button
            titulo="Enviar calificación"
            completo
            tamano="medio"
            haptico="exito"
            cargando={calificar.isPending}
            onPress={() =>
              calificar.mutate({
                estrellas,
                // Vacío es lo mismo que no haber escrito: el servidor también
                // lo recorta, pero mandarlo sería mandar un comentario vacío.
                comentario: comentario.trim() || undefined,
              })
            }
          />
        </View>
      ) : null}
    </Card>
  );
}

/**
 * La calificación ya dada, para el detalle del servicio.
 *
 * La ven **las dos partes**, y se queda: para el dueño es lo que le dice que ya
 * calificó, y para el cuidador es su nota de ese paseo. Esconderla al cuidador
 * sería guardarle una opinión sobre su trabajo que cualquier otro dueño sí
 * puede leer en su perfil.
 */
export function LineaCalificacion({ solicitud }: { solicitud: Solicitud }) {
  const { calificacion } = solicitud;
  if (!calificacion.dada || calificacion.estrellas === null) return null;

  return (
    <View
      style={{
        backgroundColor: superficie.aviso,
        borderRadius: radio.lg,
        paddingVertical: espacio.xl,
        paddingHorizontal: espacio.xxl,
        marginTop: espacio.xxl,
        gap: espacio.md,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: espacio.lg }}>
        <Estrellas valor={calificacion.estrellas} tamano={14} />
        {calificacion.cuandoEtiqueta ? (
          <Texto variante="meta" color={texto.terciario} style={{ flex: 1 }}>
            {calificacion.cuandoEtiqueta}
          </Texto>
        ) : null}
      </View>

      {calificacion.comentario ? (
        <Texto variante="cuerpoS" color={texto.secundario} style={{ lineHeight: 21 }}>
          {`«${calificacion.comentario}»`}
        </Texto>
      ) : null}
    </View>
  );
}

export default TarjetaCalificar;
