import { View } from 'react-native';

import Button from './Button';
import Icono, { type NombreIcono } from './Icono';
import { Avatar } from './PhotoPlaceholder';
import Sheet from './Sheet';
import Texto from './Texto';
import type { Usuario } from '../api/tipos';
import { borde, superficie, texto, verde } from '../theme/colors';
import { espacio, radio } from '../theme/layout';

function Fila({
  icono,
  etiqueta,
  valor,
  ultima = false,
}: {
  icono: NombreIcono;
  etiqueta: string;
  valor: string;
  ultima?: boolean;
}) {
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: espacio.xl,
        paddingVertical: espacio.xxl,
        borderBottomWidth: ultima ? 0 : 1,
        borderBottomColor: borde.divisor,
      }}
    >
      <Icono nombre={icono} tamano={18} color={verde.primario} />
      <Texto variante="meta" color={texto.terciario} style={{ width: 86 }}>
        {etiqueta}
      </Texto>
      <Texto variante="cuerpoS" color={texto.fuerte} style={{ flex: 1 }} numberOfLines={1}>
        {valor}
      </Texto>
    </View>
  );
}

/**
 * Ficha de la otra persona, como la de WhatsApp al tocar su foto.
 *
 * Enseña lo que el sistema sabe de ella y nada más: no hay calificaciones en
 * PetGo, así que el nombre, el rol, la zona y —en un cuidador— los paseos
 * completados son todo el criterio que existe para hacerse una idea.
 *
 * **El número se enseña, pero no se ofrece ninguna salida de la app.** Quien
 * quiera seguir por WhatsApp puede copiarlo, y ésa es su decisión; poner un
 * botón para ello sería la app empujando a la gente fuera de su propio chat,
 * que es donde la conversación queda registrada y donde se cierra el trato.
 *
 * **El teléfono sólo aparece cuando hay trato cerrado.** Antes de que el dueño
 * acepte a alguien, cualquier cuidador puede abrir un hilo con sólo ofrecerse;
 * si el número se viera ahí, bastaría con ofrecerse a todo para recolectar
 * teléfonos. Una vez aceptado el servicio las dos partes van a quedar en la
 * calle, y ahí el número deja de ser un dato que proteger para ser uno que
 * hace falta.
 */
export function SheetPerfilUsuario({
  abierto,
  usuario,
  conTelefono = false,
  onCerrar,
}: {
  abierto: boolean;
  usuario: Usuario | null;
  /** Muestra el teléfono. Sólo con servicio aceptado. */
  conTelefono?: boolean;
  onCerrar: () => void;
}) {
  if (!usuario) return null;

  const esCuidador = usuario.rol === 'cuidador';

  return (
    <Sheet abierto={abierto} onCerrar={onCerrar}>
      <View style={{ alignItems: 'center', gap: espacio.lg }}>
        <Avatar nombre={usuario.nombre} fotoUrl={usuario.fotoUrl} tamano={96} />
        <Texto variante="tituloSheet" color={texto.principal} style={{ textAlign: 'center' }}>
          {usuario.nombre}
        </Texto>
        <View
          style={{
            backgroundColor: superficie.pildora,
            borderRadius: radio.xs,
            paddingVertical: 5,
            paddingHorizontal: espacio.lg,
          }}
        >
          <Texto variante="badge" color={verde.texto}>
            {usuario.rolEtiqueta}
          </Texto>
        </View>
      </View>

      <View
        style={{
          backgroundColor: superficie.tarjeta,
          borderRadius: radio.xl,
          paddingHorizontal: espacio['3xl'],
          marginTop: espacio['4xl'],
        }}
      >
        <Fila icono="place" etiqueta="Zona" valor={usuario.zona} />
        {esCuidador ? (
          <Fila
            icono="directions_walk"
            etiqueta="Paseos"
            valor={`${usuario.paseosCompletados ?? 0} completados`}
          />
        ) : null}
        {/* La nota va debajo de los paseos y no en vez de ellos: son dos
            preguntas distintas —cuánta experiencia tiene y qué tal lo hizo— y
            quien está mirando esta ficha quiere las dos. El texto lo redacta el
            servidor, así que aquí cabe tal cual. */}
        {esCuidador && usuario.calificacion ? (
          <Fila
            icono="star"
            etiqueta="Calificación"
            valor={usuario.calificacion.resumenEtiqueta}
            ultima={!conTelefono}
          />
        ) : null}
        {conTelefono ? <Fila icono="call" etiqueta="Teléfono" valor={usuario.telefono} ultima /> : null}
      </View>

      <View style={{ gap: espacio.lg, marginTop: espacio['4xl'] }}>
        {conTelefono ? null : (
          <Texto
            variante="caption"
            color={texto.terciario}
            style={{ textAlign: 'center', lineHeight: 17 }}
          >
            El teléfono se comparte cuando el paseo queda cerrado.
          </Texto>
        )}
        <Button titulo="Cerrar" variante="fantasma" completo onPress={onCerrar} />
      </View>
    </Sheet>
  );
}

export default SheetPerfilUsuario;
