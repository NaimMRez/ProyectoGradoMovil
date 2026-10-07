import { Linking, View } from 'react-native';

import Button from './Button';
import Icono, { type NombreIcono } from './Icono';
import { Avatar } from './PhotoPlaceholder';
import Sheet from './Sheet';
import Texto from './Texto';
import type { Usuario } from '../api/tipos';
import { borde, superficie, texto, verde } from '../theme/colors';
import { espacio, radio } from '../theme/layout';

/** El teléfono tal como lo quiere `wa.me`: sólo dígitos, con prefijo de país. */
function paraWhatsApp(telefono: string): string {
  const digitos = telefono.replace(/\D/g, '');
  return digitos.startsWith('591') ? digitos : `591${digitos}`;
}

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
  /** Muestra el teléfono y el botón de WhatsApp. Sólo con servicio aceptado. */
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
            ultima={!conTelefono}
          />
        ) : null}
        {conTelefono ? <Fila icono="call" etiqueta="Teléfono" valor={usuario.telefono} ultima /> : null}
      </View>

      <View style={{ gap: espacio.lg, marginTop: espacio['4xl'] }}>
        {conTelefono ? (
          <Button
            titulo="Contactar por WhatsApp"
            variante="whatsapp"
            icono="chat"
            completo
            haptico="ligero"
            onPress={() =>
              void Linking.openURL(`https://wa.me/${paraWhatsApp(usuario.telefono)}`)
            }
          />
        ) : (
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
