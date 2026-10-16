import { useState } from 'react';
import { useSubirFoto } from '../api/hooks';
import { View } from 'react-native';

import { BotonIcono } from './Button';
import Campo from './Campo';
import Card from './Card';
import { GrupoChips } from './Chip';
import Icono from './Icono';
import PhotoPlaceholder from './PhotoPlaceholder';
import PressableScale from './PressableScale';
import Texto from './Texto';
import type { Mascota, Sexo, Tamano } from '../api/tipos';
import { elegirFoto } from '../utiles/foto';
import { ambar, borde, superficie, texto, verde } from '../theme/colors';
import { espacio, profundidad, radio } from '../theme/layout';

const SEXOS: Sexo[] = ['Macho', 'Hembra'];
const TAMANOS: Tamano[] = ['Pequeño', 'Mediano', 'Grande'];

/**
 * El formulario de una mascota, repartido en piezas.
 *
 * Existe porque hay **dos pantallas con los mismos campos**: el alta, que los
 * reparte en dos pasos, y la edición, que los enseña todos de una vez. Tener
 * dos copias significaría que añadir un campo —o cambiar la unidad de uno—
 * haya que acordarse de hacerlo dos veces, y la que se olvida es siempre la
 * de editar, que se abre menos.
 *
 * El estado vive en el hook y la pintura en los tres componentes, así que cada
 * pantalla compone lo que necesita sin heredar la disposición de la otra.
 */
export type ValoresMascota = {
  nombre: string;
  raza: string;
  edad: string;
  sexo: Sexo | null;
  tamano: Tamano | null;
  peso: string;
  notas: string;
  fotoUrl: string | null;
};

export type FormularioMascota = {
  valores: ValoresMascota;
  poner: <C extends keyof ValoresMascota>(campo: C, valor: ValoresMascota[C]) => void;
  /** Nombre, raza, edad, sexo y tamaño. La foto no cuenta. */
  identidadCompleta: boolean;
  /** Peso y observaciones. */
  cuidadoCompleto: boolean;
  /** Si algo cambió respecto a los valores de partida. Para el botón de editar. */
  hayCambios: boolean;
  /**
   * La mascota traía una foto que no se puede compartir, y se descartó.
   *
   * Existe para que la pérdida no sea silenciosa: guardar la mascota sin tocar
   * la foto la borraría, y el dueño merece saber por qué antes de que pase.
   */
  fotoNoViaja: boolean;
};

/**
 * Quita la unidad de una edad o un peso guardados.
 *
 * El servidor guarda "5 años" y "10 kg" porque la lista los pinta tal cual,
 * pero el campo pide sólo el número — su etiqueta ya dice la unidad. Sin esto,
 * editar una mascota enseñaría "5 años" dentro de un campo rotulado "Edad
 * (años)".
 *
 * Lo que no sea un número con su unidad se deja como está: quien escribió
 * "cachorro" tiene que poder leerlo y corregirlo. Y el guión del respaldo se
 * convierte en vacío, porque es la forma de "no hay dato" del backend, no algo
 * que el usuario quiera ver en un campo.
 */
function sinUnidad(valor: string | undefined): string {
  if (!valor || valor === '—') return '';
  const m = /^(\d+(?:[.,]\d+)?)\s*(?:años?|kg)$/i.exec(valor.trim());
  return m ? m[1] : valor;
}

/** Valores de partida: los de una mascota existente, o todo en blanco. */
function desde(mascota?: Mascota): ValoresMascota {
  return {
    nombre: mascota?.nombre ?? '',
    raza: mascota?.raza ?? '',
    edad: sinUnidad(mascota?.edad),
    // Sin valor por defecto en el alta: un chip ya marcado es una respuesta
    // que el usuario no ha dado, y se guarda tal cual si no se fija.
    sexo: mascota?.sexo ?? null,
    tamano: mascota?.tamano ?? null,
    peso: sinUnidad(mascota?.peso),
    notas: mascota?.notas ?? '',
    /**
     * Las fotos de antes eran rutas del propio teléfono (`file:///…`), así que
     * no valían para nadie más. Ahora el servidor sólo acepta las que subió, y
     * una vieja sería rechazada al guardar — se descarta aquí y el formulario
     * arranca sin foto, para que el dueño la vuelva a elegir una vez.
     */
    fotoUrl: esFotoDelServidor(mascota?.fotoUrl) ? (mascota?.fotoUrl ?? null) : null,
  };
}

/** Si la foto guardada es una que el servidor pueda volver a aceptar. */
const esFotoDelServidor = (ruta: string | null | undefined): boolean =>
  typeof ruta === 'string' && ruta.startsWith('/archivos/');

/** Si la mascota traía una foto vieja que se va a perder al guardar. */
export function tieneFotoQueNoViaja(mascota?: Mascota): boolean {
  return Boolean(mascota?.fotoUrl) && !esFotoDelServidor(mascota?.fotoUrl);
}

export function useFormularioMascota(mascota?: Mascota): FormularioMascota {
  const [inicial] = useState(() => desde(mascota));
  const [fotoNoViaja] = useState(() => tieneFotoQueNoViaja(mascota));
  const [valores, setValores] = useState<ValoresMascota>(inicial);

  const poner: FormularioMascota['poner'] = (campo, valor) =>
    setValores((previos) => ({ ...previos, [campo]: valor }));

  return {
    valores,
    poner,
    identidadCompleta: Boolean(
      valores.nombre.trim() &&
        valores.raza.trim() &&
        valores.edad.trim() &&
        valores.sexo &&
        valores.tamano,
    ),
    cuidadoCompleto: Boolean(valores.peso.trim() && valores.notas.trim()),
    hayCambios: (Object.keys(valores) as (keyof ValoresMascota)[]).some(
      (campo) => valores[campo] !== inicial[campo],
    ),
    fotoNoViaja,
  };
}

/**
 * La foto, con su botón de quitar.
 *
 * `onSinPermiso` lo decide la pantalla porque el aviso es un toast y el toast
 * depende del contexto — sobre tabs o no.
 */
export function FotoMascota({
  form,
  onSinPermiso,
}: {
  form: FormularioMascota;
  onSinPermiso: () => void;
}) {
  const { fotoUrl } = form.valores;
  const subir = useSubirFoto();

  /** La local, para enseñarla mientras sube. Se descarta al llegar la ruta. */
  const [vistaPrevia, setVistaPrevia] = useState<string | null>(null);

  const escoger = async () => {
    const resultado = await elegirFoto();

    if (resultado.estado === 'sinPermiso') {
      onSinPermiso();
      return;
    }
    // Cancelar es una decisión normal del usuario: no se le avisa de nada.
    if (resultado.estado === 'cancelada') return;

    // La foto aparece al instante y la subida va por detrás. Hasta que llegue
    // la ruta, `fotoUrl` queda vacío: lo que se guarda es la del servidor.
    setVistaPrevia(resultado.uri);
    form.poner('fotoUrl', '');

    const subida = await subir.mutateAsync(resultado.base64).catch(() => null);
    if (subida) {
      form.poner('fotoUrl', subida.ruta);
      setVistaPrevia(null);
    }
  };

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: espacio['3xl'] }}>
      {/* El contenedor existe para anclar la ✕: va fuera del recorte circular
          de la foto, que si no la dejaría a medias. */}
      <View>
        <PressableScale
          onPress={() => void escoger()}
          fuerza="fuerte"
          accessibilityRole="button"
          accessibilityLabel={
            fotoUrl || vistaPrevia
              ? 'Cambiar la foto de tu mascota'
              : 'Agregar foto de tu mascota'
          }
          style={{
            width: 92,
            height: 92,
            borderRadius: radio.pastilla,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: superficie.pildora,
            borderWidth: 1,
            borderColor: borde.suave,
          }}
        >
          {vistaPrevia ?? fotoUrl ? (
            <PhotoPlaceholder fotoUrl={vistaPrevia ?? fotoUrl} tamano={92} circulo />
          ) : (
            <Icono nombre="add_a_photo" tamano={28} color={verde.enlace} />
          )}
        </PressableScale>

        {/* Quitar no es lo mismo que cambiar: tocar la foto abre la galería
            otra vez, pero quien se equivocó de imagen y no quiere ninguna no
            tenía salida. Va sobre el verde profundo porque debajo puede haber
            cualquier foto. */}
        {vistaPrevia ?? fotoUrl ? (
          <BotonIcono
            icono="close"
            lado={28}
            tamanoIcono={16}
            color={texto.sobrePrimario}
            fondo={verde.profundo}
            colorBorde={superficie.tarjeta}
            onPress={() => form.poner('fotoUrl', null)}
            accessibilityLabel="Quitar la foto"
            sombra={profundidad.marcador}
            style={{ position: 'absolute', top: -2, right: -2 }}
          />
        ) : null}
      </View>

      <View style={{ flex: 1, gap: espacio.xs }}>
        <Texto variante="nombreS" color={texto.fuerte}>
          {subir.isPending
            ? 'Subiendo la foto…'
            : fotoUrl
              ? 'Foto elegida'
              : 'Foto de tu mascota'}
        </Texto>
        {/* El aviso de la foto vieja gana a los demás textos: es lo único de
            esta fila que el dueño no se espera, y si no se dice, guardar sin
            tocar la foto la borra sin explicación. */}
        <Texto
          variante="meta"
          color={form.fotoNoViaja && !fotoUrl && !vistaPrevia ? ambar.cuerpo : texto.terciario}
          style={{ lineHeight: 18 }}
        >
          {form.fotoNoViaja && !fotoUrl && !vistaPrevia
            ? 'La foto anterior sólo se veía en tu teléfono. Vuelve a elegirla para que el cuidador también la vea.'
            : fotoUrl
              ? 'Toca la foto para cambiarla, o la ✕ para quitarla.'
              : 'Una foto clara ayuda al cuidador a reconocerla.'}
        </Texto>
      </View>
    </View>
  );
}

/** Etiqueta de un grupo de chips. Los `Campo` traen la suya; estos no. */
function Rotulo({ children }: { children: string }) {
  return (
    <Texto variante="etiqueta" color={texto.etiqueta} style={{ marginBottom: espacio.sm + 1 }}>
      {children}
    </Texto>
  );
}

/** Quién es: nombre, raza, edad, sexo y tamaño. */
export function TarjetaIdentidad({
  form,
  style,
}: {
  form: FormularioMascota;
  style?: Parameters<typeof Card>[0]['style'];
}) {
  const { valores, poner } = form;

  return (
    <Card style={[{ padding: espacio['4xl'], gap: espacio.xxl }, style]}>
      <Campo
        etiqueta="Nombre"
        value={valores.nombre}
        onChangeText={(v) => poner('nombre', v)}
        placeholder="Ej. Rocco"
      />

      <View style={{ flexDirection: 'row', gap: espacio.xl }}>
        <Campo
          etiqueta="Raza"
          value={valores.raza}
          onChangeText={(v) => poner('raza', v)}
          placeholder="Ej. Border collie"
          style={{ flex: 1.4 }}
        />
        <Campo
          etiqueta="Edad (años)"
          value={valores.edad}
          onChangeText={(v) => poner('edad', v)}
          placeholder="3"
          style={{ flex: 1 }}
        />
      </View>

      <View>
        <Rotulo>Sexo</Rotulo>
        {/* `?? ''` no coincide con ninguna opción, así que ningún chip sale
            marcado hasta que el usuario elija. */}
        <GrupoChips
          opciones={SEXOS}
          valor={valores.sexo ?? ''}
          onCambio={(v) => poner('sexo', v as Sexo)}
        />
      </View>

      <View>
        <Rotulo>Tamaño</Rotulo>
        <GrupoChips
          opciones={TAMANOS}
          valor={valores.tamano ?? ''}
          onCambio={(v) => poner('tamano', v as Tamano)}
        />
      </View>
    </Card>
  );
}

/** Lo que el cuidador necesita saber: peso y observaciones. */
export function TarjetaCuidado({
  form,
  ayuda,
  style,
}: {
  form: FormularioMascota;
  /** Línea de contexto. El alta explica para qué sirve el paso; editar no la usa. */
  ayuda?: string;
  style?: Parameters<typeof Card>[0]['style'];
}) {
  const { valores, poner } = form;

  return (
    <Card style={[{ padding: espacio['4xl'], gap: espacio.xxl }, style]}>
      {ayuda ? (
        <Texto variante="meta" color={texto.terciario} style={{ lineHeight: 18 }}>
          {ayuda}
        </Texto>
      ) : null}

      <Campo
        etiqueta="Peso aproximado (kg)"
        value={valores.peso}
        onChangeText={(v) => poner('peso', v)}
        placeholder="18"
      />

      <Campo
        etiqueta="Observaciones o cuidados especiales"
        value={valores.notas}
        onChangeText={(v) => poner('notas', v)}
        placeholder="Ej. no tolera otros perros grandes, usa arnés"
        filas={3}
      />
    </Card>
  );
}
