import { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';

import Button from './Button';
import Campo from './Campo';
import Card from './Card';
import Icono from './Icono';
import PressableScale from './PressableScale';
import Sheet from './Sheet';
import Texto from './Texto';
import { useResponderPropuesta } from '../api/hooks';
import type { Solicitud } from '../api/tipos';
import { estado as colorEstado, intencion, superficie, texto, verde } from '../theme/colors';
import { espacio, radio } from '../theme/layout';

/** Lo que cabe en el motivo. El mismo tope que el servidor. */
const MOTIVO_MAX = 200;

/**
 * El pedido directo, en la pantalla de las dos partes.
 *
 * Tres estados, y los tres son de esta tarjeta porque los tres hablan de lo
 * mismo —si este paseo va a ocurrir— y ponerlos en sitios distintos obligaría
 * al lector a juntarlos:
 *
 * - **Al cuidador, con el pedido en pie:** las dos salidas. Dos botones y no
 *   uno de "avanzar", porque aquí no hay un paso siguiente sino una decisión
 *   con dos destinos.
 * - **Al dueño, esperando:** que no tiene nada que hacer. Decirlo evita que
 *   busque un botón que no existe.
 * - **Al dueño, rechazado:** la salida. Es la única cancelación que deja algo
 *   por hacer, y sin esto "cancelada" sería un callejón: eligió a ese cuidador
 *   a propósito, así que lo que le sirve son sus otros huecos.
 */
export function TarjetaPropuesta({
  solicitud,
  papel,
}: {
  solicitud: Solicitud;
  papel: 'cuidador-responde' | 'dueno-espera' | 'dueno-rechazada';
}) {
  const responder = useResponderPropuesta(solicitud.id);
  const [abierto, setAbierto] = useState(false);
  const [motivo, setMotivo] = useState('');

  const quien = solicitud.cuidador?.primerNombre ?? 'El cuidador';
  const tono = colorEstado.propuesta;

  if (papel === 'dueno-rechazada') {
    return (
      <Card
        nivel="raised"
        radioTarjeta={radio.xxl}
        style={{ marginTop: espacio.xxl, padding: espacio['4xl'], gap: espacio.xxl }}
      >
        <View style={{ flexDirection: 'row', gap: espacio.xl }}>
          <Icono nombre="cancel" tamano={22} color={intencion.destructivoTexto} />
          <View style={{ flex: 1, gap: espacio.xs }}>
            <Texto variante="tituloDenso" color={texto.fuerte}>
              {`${quien} no pudo tomar este paseo`}
            </Texto>
            <Texto variante="cuerpoS" color={texto.secundario} style={{ lineHeight: 21 }}>
              Puedes pedirle otro horario suyo, o buscar otro cuidador para ese
              día.
            </Texto>
          </View>
        </View>

        <View style={{ gap: espacio.md }}>
          {/* El cuidador se conserva en la solicitud cancelada justamente para
              poder ofrecer esto: sin su id habría que volver a buscarlo a
              ciegas. */}
          {solicitud.cuidadorId ? (
            <Button
              titulo={`Ver los horarios de ${quien}`}
              completo
              tamano="medio"
              onPress={() => router.push(`/cuidador/${solicitud.cuidadorId!}`)}
            />
          ) : null}
          <Button
            titulo="Buscar otro cuidador"
            variante="secundario"
            completo
            tamano="medio"
            onPress={() => router.push('/cuidadores')}
          />
        </View>
      </Card>
    );
  }

  if (papel === 'dueno-espera') {
    return (
      <Card
        nivel="raised"
        radioTarjeta={radio.xxl}
        style={{
          marginTop: espacio.xxl,
          padding: espacio['4xl'],
          flexDirection: 'row',
          gap: espacio.xl,
          backgroundColor: tono.fondo,
        }}
      >
        <Icono nombre="send" tamano={22} color={tono.texto} />
        <View style={{ flex: 1, gap: espacio.xs }}>
          <Texto variante="tituloDenso" color={tono.texto}>
            {`Esperando la respuesta de ${quien}`}
          </Texto>
          <Texto variante="cuerpoS" color={tono.texto} style={{ lineHeight: 21 }}>
            Le llegó tu pedido. Cuando acepte, vas a recibir el código de
            entrega para dárselo cuando venga por tu mascota.
          </Texto>
        </View>
      </Card>
    );
  }

  // ── El cuidador, con el pedido en pie ──────────────────────────────────
  return (
    <>
      <Card
        nivel="raised"
        radioTarjeta={radio.xxl}
        style={{ marginTop: espacio.xxl, padding: espacio['4xl'], gap: espacio.xxl }}
      >
        <View style={{ flexDirection: 'row', gap: espacio.xl }}>
          <Icono nombre="send" tamano={22} color={tono.texto} />
          <View style={{ flex: 1, gap: espacio.xs }}>
            <Texto variante="tituloDenso" color={texto.fuerte}>
              {`Te pidieron el paseo de ${solicitud.mascotasEtiqueta}`}
            </Texto>
            <Texto variante="cuerpoS" color={texto.secundario} style={{ lineHeight: 21 }}>
              {/* Se dice que el hueco está reservado porque es cierto y porque
                  cambia la urgencia: mientras no responda, nadie más puede
                  pedirle esa hora. */}
              Cae dentro de tu horario, y mientras no respondas nadie más puede
              pedirte esa hora.
            </Texto>
          </View>
        </View>

        <View style={{ gap: espacio.md }}>
          <Button
            titulo="Aceptar el paseo"
            completo
            tamano="medio"
            haptico="exito"
            cargando={responder.isPending}
            onPress={() => responder.mutate({ acepta: true })}
          />

          {/* "No puedo" y no "Rechazar": lo que va a pasar es que avisa de que
              no puede, no que juzgue el pedido. Y abre un sheet en vez de
              resolverse aquí porque el motivo es lo único que le queda al
              dueño para saber si reintentar. */}
          <PressableScale
            fuerza="fuerte"
            accessibilityRole="button"
            accessibilityLabel="Avisar que no puedo con este paseo"
            disabled={responder.isPending}
            onPress={() => setAbierto(true)}
            style={{ alignSelf: 'center', paddingVertical: espacio.xl }}
          >
            <Texto variante="enlace" color={intencion.destructivoTexto}>
              No puedo con este paseo
            </Texto>
          </PressableScale>
        </View>
      </Card>

      <Sheet abierto={abierto} onCerrar={() => setAbierto(false)}>
        <Texto
          variante="tituloSheet"
          color={texto.principal}
          style={{ marginBottom: espacio.lg }}
        >
          Avisar que no puedes
        </Texto>

        <Texto
          variante="cuerpoS"
          color={texto.secundario}
          style={{ marginBottom: espacio.xxl, lineHeight: 21 }}
        >
          {/* Se le dice el efecto antes de que pulse: la solicitud no vuelve al
              mercado, así que el dueño se queda sin paseo. Eso cambia cuánto
              cuesta decir que no, y esconderlo sería dejarle creer que alguien
              más lo va a tomar. */}
          {`El pedido se cancela y no se publica para otros cuidadores: el dueño te eligió a ti. Si le dices por qué, puede proponerte otra hora.`}
        </Texto>

        <Campo
          etiqueta="Motivo (opcional)"
          value={motivo}
          onChangeText={setMotivo}
          placeholder="Ej. Estoy fuera de la ciudad ese día"
          multiline
          filas={3}
          maxLength={MOTIVO_MAX}
        />

        <View style={{ gap: espacio.lg, marginTop: espacio['4xl'] }}>
          <Button
            titulo="Avisar que no puedo"
            variante="destructivo"
            completo
            cargando={responder.isPending}
            onPress={() =>
              responder.mutate(
                { acepta: false, ...(motivo.trim() ? { motivo: motivo.trim() } : {}) },
                { onSuccess: () => setAbierto(false) },
              )
            }
          />
          <Button
            titulo="Volver"
            variante="fantasma"
            completo
            onPress={() => setAbierto(false)}
          />
        </View>
      </Sheet>
    </>
  );
}

export default TarjetaPropuesta;
