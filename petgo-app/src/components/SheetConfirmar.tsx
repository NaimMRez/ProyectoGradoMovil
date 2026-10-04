import { View } from 'react-native';

import Button from './Button';
import Sheet from './Sheet';
import Texto from './Texto';
import { texto } from '../theme/colors';
import { espacio } from '../theme/layout';

/**
 * Confirmación de una acción que no se puede deshacer.
 *
 * Existe porque hasta ahora la app no tenía ninguna: todas las acciones se
 * disparaban al primer toque. Eso valía mientras lo peor que podía pasar era
 * mandar un mensaje, pero aceptar a un cuidador cierra la solicitud y deja
 * fuera a los demás interesados — un roce accidental no debería poder hacerlo.
 *
 * El texto lo pone quien la usa, porque un diálogo que dice "¿Estás seguro?"
 * no informa de nada: lo que hace falta saber es **qué va a pasar**, y eso
 * depende del sitio.
 */
export function SheetConfirmar({
  abierto,
  titulo,
  cuerpo,
  etiquetaConfirmar,
  cargando = false,
  onConfirmar,
  onCerrar,
}: {
  abierto: boolean;
  titulo: string;
  /** Qué pasa al confirmar. En frases, no en advertencias genéricas. */
  cuerpo: string;
  etiquetaConfirmar: string;
  cargando?: boolean;
  onConfirmar: () => void;
  onCerrar: () => void;
}) {
  return (
    <Sheet abierto={abierto} onCerrar={onCerrar}>
      <Texto variante="tituloSheet" color={texto.principal}>
        {titulo}
      </Texto>

      <Texto
        variante="cuerpo"
        color={texto.secundario}
        style={{ marginTop: espacio.xl, lineHeight: 21 }}
      >
        {cuerpo}
      </Texto>

      <View style={{ gap: espacio.lg, marginTop: espacio['5xl'] }}>
        <Button
          titulo={etiquetaConfirmar}
          completo
          haptico="exito"
          cargando={cargando}
          onPress={onConfirmar}
        />
        <Button titulo="Cancelar" variante="fantasma" completo onPress={onCerrar} />
      </View>
    </Sheet>
  );
}

export default SheetConfirmar;
