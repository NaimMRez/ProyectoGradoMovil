import { router } from 'expo-router';

import TabBar, { TABS_CUIDADOR, TABS_DUENO } from './TabBar';
import { useUsuario } from '../estado/sesion';
import { espacio, medida } from '../theme/layout';

/**
 * Cuánto sitio hay que dejarle a la barra al final del contenido.
 *
 * La barra es flotante —`position: absolute`— así que no empuja nada: sin este
 * hueco, la última tarjeta de la pantalla queda debajo de ella. Son el alto del
 * círculo más el relleno de la píldora y su separación del borde; el
 * `insets.bottom` lo pone cada pantalla, que ya lo tenía.
 */
export const ESPACIO_BARRA = medida.tabLado + espacio.md * 2 + espacio.lg;

/**
 * La barra de pestañas en las pantallas de detalle de un servicio.
 *
 * El detalle y el seguimiento viven fuera de los grupos `(dueno)` y
 * `(cuidador)` en el árbol de rutas, así que no heredan la barra de sus
 * `Tabs`. Esto la pone a mano en las dos.
 *
 * **Es la convención de iOS**, no un añadido: ahí la barra se queda visible al
 * entrar a un detalle dentro de una pestaña, y desaparece sólo en lo modal. Sin
 * ella, volver a cualquier sitio obliga a la flecha de atrás, y desde el
 * seguimiento de un paseo eso son dos o tres toques para llegar a Mascotas.
 *
 * Se resuelve aquí y no en cada pantalla porque las dos necesitan lo mismo —los
 * tabs del rol, qué pestaña marcar, cómo salir— y dos copias de eso acabarían
 * divergiendo en la primera corrección.
 */
export function TabBarDetalle() {
  const usuario = useUsuario();
  const esDueno = usuario.rol === 'dueno';

  const items = esDueno ? TABS_DUENO : TABS_CUIDADOR;

  /**
   * Qué pestaña se marca estando en un detalle.
   *
   * La de la lista: un servicio **vive** ahí, aunque se haya llegado desde la
   * tarjeta del inicio. La barra tiene que marcar algo —su diseño da una
   * píldora al activo— y marcar la lista dice dónde encontrarlo otra vez, que
   * es información verdadera y útil. Dejarla sin ninguno sería una barra sin
   * píldora, que en este diseño se lee como un fallo de pintado.
   */
  const activo = esDueno ? 'solicitudes' : 'servicios';

  const ir = (clave: string) => {
    const destino = `/${esDueno ? '(dueno)' : '(cuidador)'}/${clave}`;

    // `dismissTo` cierra las pantallas apiladas encima y aterriza en la
    // pestaña, que es lo que hace el resto de la app al salir de un formulario.
    // El `canDismiss` es por el caso del enlace profundo: si alguien abre el
    // detalle directamente, no hay nada que cerrar y habría que reemplazar.
    if (router.canDismiss()) router.dismissTo(destino as never);
    else router.replace(destino as never);
  };

  return <TabBar items={items} activo={activo} onSeleccionar={ir} />;
}

export default TabBarDetalle;
