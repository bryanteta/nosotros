#!/bin/bash
# Instala o actualiza "Nuestra música" en la emisora (Debian). Uso: sudo bash instalar.sh [id-de-la-pareja]
# No abre ningún puerto: el servicio solo escucha dentro de la propia computadora.
set -euo pipefail
cd "$(dirname "$0")"
[ "$(id -u)" = 0 ] || { echo "Ejecútalo con sudo"; exit 1; }

apt-get install -y --no-install-recommends nodejs node-ws ffmpeg
install -d -m 755 /opt/nosotros-musica
install -m 644 servidor.cjs sala.cjs biblioteca.cjs copia.cjs /opt/nosotros-musica/
install -m 644 nosotros-musica.service /etc/systemd/system/
# La configuración que ya exista se conserva
[ -e /etc/nosotros-musica.env ] || install -m 640 nosotros-musica.env.ejemplo /etc/nosotros-musica.env
if [ $# -gt 0 ]; then
  [[ $1 =~ ^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$ ]] || { echo "Ese id de pareja no es válido"; exit 1; }
  sed -i "s/^PAREJA=.*/PAREJA=$1/" /etc/nosotros-musica.env
fi
systemctl daemon-reload
systemctl enable nosotros-musica
systemctl restart nosotros-musica
sleep 2
systemctl --no-pager --lines=5 status nosotros-musica
