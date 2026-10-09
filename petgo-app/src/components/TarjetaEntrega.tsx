import { useState } from 'react';
import { TextInput, View } from 'react-native';

import Button from './Button';
import Icono from './Icono';
import Texto from './Texto';
import { useConfirmarEntrega, useEntregarConCodigo } from '../api/hooks';
import { hayQueMostrarEntrega } from '../api/estados';
import type { Entrega, EstadoServicio } from '../api/tipos';
import { ambar, borde, superficie, texto, verde } from '../theme/colors';
import { espacio, radio } from '../theme/layout';

/** Los dígitos del código. Son cuatro siempre, ceros a la izquierda incluidos. */
const DIGITOS = 4;

type Props = {
  /** El bloque que manda el servidor. Si es `null`, no hay nada que pintar. */
  entrega: Entrega | null;
  solicitudId: string;
  esDueno: boolean;
  /** Decide si al cuidador le toca ya la casilla. Ver `hayQueMostrarEntrega`. */
  estado: EstadoServicio;
  /** Primer nombre de la otra parte, para hablarle de ella y no "del usuario". */
  contraparte: string;
  /** "Rocco y Luna". El código se entrega *con* el perro, y conviene nombrarlo. */
  mascotas: string;
};

/**
 * El traspaso del perro: la tarjeta del código de entrega.
 *
 * **Es el único camino a `proceso`.** El dueño ve cuatro dígitos y se los dicta
 * al cuidador cuando le pasa la correa; el cuidador los teclea y el paseo
 * empieza. Antes esto era un botón que el cuidador pulsaba solo, y ahí estaba
 * el agujero: declaraba por su cuenta que ya tenía el perro en la mano.
 *
 * El código no prueba que el dueño esté *de acuerdo* —eso ya lo probó al
 * aceptarlo—, prueba que **estaba ahí**. A un botón de confirmar se le puede
 * dar desde el otro lado de la ciudad; un número que sólo está en su pantalla,
 * no.
 *
 * **Pinta el contenido, no el marco.** El chat la monta como barra fija encima
 * del compositor y el seguimiento como tarjeta, así que el fondo y el relleno
 * los pone quien la usa. Que la lógica viva en un solo sitio es justo lo que
 * evita que las dos pantallas se desincronicen.
 */
export default function TarjetaEntrega({
  entrega,
  solicitudId,
  esDueno,
  estado,
  contraparte,
  mascotas,
}: Props) {
  const entregar = useEntregarConCodigo();
  const confirmar = useConfirmarEntrega();
  const [tecleado, setTecleado] = useState('');

  // La misma puerta que usan las dos pantallas para decidir el marco. Se
  // repite aquí porque el componente no puede fiarse de que lo hayan
  // preguntado: si alguna vez se monta sin comprobarlo, calla en vez de
  // pedirle un código a un cuidador al que todavía no le toca.
  if (!entrega || !hayQueMostrarEntrega(entrega, esDueno, estado)) return null;

  // ── El código se agotó ────────────────────────────────────────────────────
  if (entrega.agotado) {
    return (
      <View style={{ flexDirection: 'row', gap: espacio.xl }}>
        <Icono nombre="error_outline" tamano={20} color={ambar.icono} />
        <View style={{ flex: 1, gap: espacio.md }}>
          <Texto variante="tituloDenso" color={ambar.titulo}>
            El código quedó bloqueado
          </Texto>
          <Texto variante="cuerpoS" color={ambar.cuerpo} style={{ lineHeight: 20 }}>
            {esDueno
              ? `Se falló demasiadas veces. Si ya le pasaste a ${mascotas} a ${contraparte}, confírmalo aquí.`
              : `Pídele a ${contraparte} que confirme la entrega desde su teléfono.`}
          </Texto>

          {/* El respaldo sólo existe para el dueño, y sólo aquí. Es lo que
              salva la entrega sin batería, sin señal o con el teléfono
              adentro — y estando cerrado hasta este punto, no convierte el
              código en un trámite que nadie usa. */}
          {entrega.puedeConfirmarDueno ? (
            <Button
              titulo="Confirmar entrega"
              tamano="medio"
              haptico="exito"
              cargando={confirmar.isPending}
              onPress={() => confirmar.mutate(solicitudId)}
              style={{ marginTop: espacio.xs }}
            />
          ) : null}
        </View>
      </View>
    );
  }

  // ── El dueño dicta ────────────────────────────────────────────────────────
  if (esDueno) {
    return (
      <View style={{ gap: espacio.xl }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: espacio.xl }}>
          <Icono nombre="handshake" tamano={20} color={verde.texto} />
          <Texto variante="tituloDenso" color={texto.fuerte} style={{ flex: 1 }}>
            {`Dale este código a ${contraparte}`}
          </Texto>
        </View>

        <View
          style={{
            alignItems: 'center',
            backgroundColor: superficie.tarjeta,
            borderWidth: 1,
            borderColor: borde.input,
            borderRadius: radio.lg,
            paddingVertical: espacio.xxl,
          }}
        >
          {/* Separados a propósito: cuatro cifras pegadas se dictan mal por
              teléfono, y éste se dicta en voz alta en una puerta. */}
          <Texto
            variante="tituloL"
            color={verde.texto}
            style={{ letterSpacing: 10, marginLeft: 10 }}
          >
            {entrega.codigo ?? '----'}
          </Texto>
        </View>

        {/* El **cuándo** es la mitad del mecanismo, y es lo único que el
            dueño puede estropear. Dictado por teléfono antes de que el
            cuidador llegue, el código deja de probar nada: el paseo quedaría
            registrado como empezado con el perro todavía en casa. Por eso la
            instrucción va con su motivo pegado — "sólo cuando" a secas se lee
            como una recomendación. */}
        <Texto variante="meta" color={texto.secundario} style={{ lineHeight: 18 }}>
          {`Dáselo sólo cuando ya tenga a ${mascotas} y esté listo para salir: el paseo empieza en cuanto lo introduzca.`}
        </Texto>
      </View>
    );
  }

  // ── El cuidador teclea ────────────────────────────────────────────────────
  const completo = tecleado.length === DIGITOS;

  return (
    <View style={{ gap: espacio.xl }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: espacio.xl }}>
        <Icono nombre="handshake" tamano={20} color={verde.texto} />
        <View style={{ flex: 1 }}>
          {/* Se nombra al dueño **y** a la mascota: el cuidador puede tener
              varios paseos abiertos y se acuerda de qué perro va a buscar
              antes que de cómo se llamaba quien lo publicó. */}
          <Texto variante="tituloDenso" color={texto.fuerte}>
            {`Pídele el código a ${contraparte}`}
          </Texto>
          {/* Y se dice qué provoca teclearlo. Una casilla sin explicación deja
              al cuidador sin saber si está confirmando algo o arrancando el
              paseo — y el paseo arranca, con la hora que quede registrada. */}
          <Texto variante="meta" color={texto.secundario} style={{ lineHeight: 17 }}>
            {entrega.intentosFallidos > 0
              ? `Son los 4 dígitos de su teléfono. Fallaste ${entrega.intentosFallidos} ${
                  entrega.intentosFallidos === 1 ? 'vez' : 'veces'
                }.`
              : `Al llegar por ${mascotas}, pídele los 4 dígitos que le aparecen en el teléfono. El paseo empieza en cuanto los introduzcas.`}
          </Texto>
        </View>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: espacio.lg }}>
        <TextInput
          value={tecleado}
          // Sólo dígitos: en Android el teclado numérico deja pasar guiones y
          // puntos, y cualquiera de ellos gastaría un intento del tope.
          onChangeText={(t) => setTecleado(t.replace(/\D/g, '').slice(0, DIGITOS))}
          placeholder="0000"
          // `atenuado` y no `inactivo`: el segundo da 2,97 sobre blanco, por
          // debajo del 3:1 que pide un control. Es el mismo cambio que se hizo
          // en el ojo de la contraseña.
          placeholderTextColor={texto.atenuado}
          selectionColor={verde.primario}
          keyboardType="number-pad"
          maxLength={DIGITOS}
          textAlign="center"
          accessibilityLabel="Código de entrega"
          style={{
            width: 124,
            height: 52,
            backgroundColor: superficie.tarjeta,
            borderWidth: 1,
            borderColor: completo ? verde.primario : borde.input,
            borderRadius: radio.lg,
            fontFamily: 'FamiljenGrotesk_600SemiBold',
            fontSize: 24,
            letterSpacing: 6,
            color: texto.principal,
          }}
        />

        <Button
          titulo="Empezar el paseo"
          haptico="exito"
          cargando={entregar.isPending}
          disabled={!completo}
          onPress={() =>
            entregar.mutate(
              { solicitudId, codigo: tecleado },
              // El campo se limpia pase lo que pase: si acertó, la tarjeta
              // desaparece, y si falló, dejar los dígitos malos obliga a
              // borrarlos a mano antes de reintentar.
              { onSettled: () => setTecleado('') },
            )
          }
          style={{ flex: 1 }}
        />
      </View>
    </View>
  );
}

/**
 * Lo mismo, montado como barra fija del chat.
 *
 * Va encima del compositor y no como mensaje del hilo porque **un código no es
 * un mensaje**: a los cinco mensajes se habría ido hacia arriba, y el dueño lo
 * busca con el perro tirando de la correa. Fijo, no scrollea; y desaparece solo
 * cuando ya no hay nada que entregar.
 */
export function BarraEntrega(props: Props) {
  // Antes de pintar la franja: una barra vacía encima del compositor se lee
  // como un fallo de la pantalla.
  if (!hayQueMostrarEntrega(props.entrega, props.esDueno, props.estado)) return null;

  return (
    <View
      style={{
        backgroundColor: props.entrega.agotado ? ambar.fondo : superficie.destacada,
        borderTopWidth: 1,
        borderTopColor: borde.divisor,
        paddingVertical: espacio.xxl,
        paddingHorizontal: espacio.xxl,
      }}
    >
      <TarjetaEntrega {...props} />
    </View>
  );
}
