#!/bin/bash
#
# Pone al simulador en el Cercado de Cochabamba.
#
# Hace falta porque un simulador recién arrancado **no tiene ubicación**: el
# GPS devuelve error, y PetGo se queda sin punto de recogida al publicar y sin
# origen de búsqueda en el mapa del cuidador. No es un fallo de la app.
#
# Y hay que volver a correrlo cada vez que se arranca el simulador. La
# ubicación simulada vive en el proceso, no en disco: `simctl` sólo tiene
# `set`, `clear`, `run` y `start`, ninguna noción de "por defecto". Lo único
# que se puede hacer es dejar el comando a mano, que es lo que es esto.
#
#   npm run simulador:ubicacion          → el simulador arrancado
#   npm run simulador:ubicacion -- "iPhone 17"   → uno concreto
#
# El punto es la plaza 14 de Septiembre, centro del Cercado. Coincide con la
# zona de las solicitudes sembradas, así que el mapa del cuidador abre con
# paseos cerca en vez de vacío.
set -euo pipefail

CERCADO="-17.3935,-66.157"
DISPOSITIVO="${1:-booted}"

if ! xcrun simctl list devices booted | grep -q '(Booted)'; then
  echo "No hay ningún simulador arrancado. Ábrelo desde Xcode (Window → Devices) y vuelve a correr esto." >&2
  exit 1
fi

xcrun simctl location "$DISPOSITIVO" set "$CERCADO"
echo "Ubicación puesta en $CERCADO · Cercado, Cochabamba"
