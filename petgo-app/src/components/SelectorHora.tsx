import { useState } from 'react';
import { Platform, View } from 'react-native';
import DateTimePicker, {
  DateTimePickerAndroid,
  type DateTimePickerEvent,
} from '@react-native-community/datetimepicker';

import Button from './Button';
import Icono from './Icono';
import PressableScale from './PressableScale';
import Sheet from './Sheet';
import Texto from './Texto';
import { borde, intencion, superficie, texto, verde } from '../theme/colors';
import { espacio, radio } from '../theme/layout';
import { minutosAHora, MINUTOS_POR_DIA } from '../utiles/horario';

/**
 * Selector de **una hora del día**, sin fecha.
 *
 * Hermano de `SelectorFechaHora`, que elige un instante concreto del calendario.
 * Éste elige una hora que se repite cada semana —"los martes de 08:00 a
 * 12:00"— así que no hay día que mostrar ni pasado que validar: las 08:00 del
 * horario no son las 08:00 de ningún día en particular.
 *
 * La separación por plataforma es la misma que allí, y por el mismo motivo:
 *
 * - **iOS** monta la rueda en línea dentro del sheet, en `spinner` y no en
 *   `compact`, porque el desplegable de `compact` lo dibuja UIKit por encima
 *   del campo y dentro de un sheet con `overflow` recortado no hay garantía de
 *   que quepa.
 * - **Android** sólo sabe abrir el reloj como diálogo del sistema, así que el
 *   sheet no aparece: se lanza el diálogo directamente.
 *
 * Trabaja en **minutos desde la medianoche**, que es lo que guarda el horario.
 * El `Date` es sólo el vehículo que entiende el selector nativo.
 */
export function useSelectorHora(
  titulo: string,
  onElegir: (minutos: number) => void,
) {
  const [abierto, setAbierto] = useState(false);
  const [momento, setMomento] = useState(() => new Date());

  /** Un `Date` cualquiera con esa hora puesta. El día no importa. */
  const conHora = (minutos: number) => {
    const d = new Date();
    d.setHours(Math.floor(minutos / 60), minutos % 60, 0, 0);
    return d;
  };

  const minutosDe = (fecha: Date) => fecha.getHours() * 60 + fecha.getMinutes();

  const abrir = (minutosIniciales: number) => {
    const arranque = conHora(minutosIniciales);

    if (Platform.OS === 'android') {
      // En Android no hay sheet: el reloj del sistema ya es un diálogo modal, y
      // meterlo dentro de otro sólo añadiría una capa que tapar.
      DateTimePickerAndroid.open({
        value: arranque,
        mode: 'time',
        is24Hour: true,
        onChange: (evento: DateTimePickerEvent, hora?: Date) => {
          if (evento.type !== 'set' || !hora) return;
          onElegir(minutosDe(hora));
        },
      });
      return;
    }

    setMomento(arranque);
    setAbierto(true);
  };

  const confirmar = () => {
    onElegir(minutosDe(momento));
    setAbierto(false);
  };

  const sheet =
    Platform.OS === 'android' ? null : (
      <Sheet abierto={abierto} onCerrar={() => setAbierto(false)}>
        <Texto
          variante="tituloSheet"
          color={texto.principal}
          style={{ marginBottom: espacio.xxl }}
        >
          {titulo}
        </Texto>

        <View style={{ alignItems: 'center' }}>
          <DateTimePicker
            value={momento}
            mode="time"
            display="spinner"
            accentColor={verde.primario}
            onChange={(_evento, hora) => {
              if (hora) setMomento(hora);
            }}
          />
        </View>

        <View style={{ gap: espacio.lg, marginTop: espacio.xxl }}>
          <Button titulo="Confirmar" completo haptico="ligero" onPress={confirmar} />
          <Button
            titulo="Cancelar"
            variante="fantasma"
            completo
            onPress={() => setAbierto(false)}
          />
        </View>
      </Sheet>
    );

  return { abrir, sheet };
}

/**
 * El campo que muestra una hora y abre su selector.
 *
 * Separado del hook para que el editor pueda poner dos en una fila —desde y
 * hasta— sin repetir el estilo.
 */
export function CampoHora({
  etiqueta,
  minutos,
  onPress,
  error,
}: {
  etiqueta: string;
  minutos: number;
  onPress: () => void;
  error?: boolean;
}) {
  return (
    <View style={{ flex: 1, gap: espacio.xs }}>
      <Texto variante="caption" color={texto.terciario}>
        {etiqueta}
      </Texto>

      <PressableScale
        fuerza="suave"
        accessibilityRole="button"
        accessibilityLabel={`${etiqueta}, ${minutosAHora(minutos)}`}
        onPress={onPress}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: espacio.md,
          paddingHorizontal: espacio.xl,
          paddingVertical: espacio.lg,
          borderRadius: radio.lg,
          borderWidth: 1,
          borderColor: error ? intencion.destructivoTexto : borde.input,
          backgroundColor: superficie.tarjeta,
        }}
      >
        <Icono nombre="schedule" tamano={16} color={verde.primario} />
        <Texto variante="cuerpo" color={texto.principal}>
          {/* 24:00 se escribe así y no como 00:00: es el final del día, no el
              principio, y "de 18:00 a 00:00" se lee como un tramo invertido. */}
          {minutos === MINUTOS_POR_DIA ? '24:00' : minutosAHora(minutos)}
        </Texto>
      </PressableScale>
    </View>
  );
}

export default useSelectorHora;
