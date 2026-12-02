import type { NetworkInterfaceInfo } from 'os';

/**
 * CA1 — Filtra un mapa de interfaces (forma de os.networkInterfaces())
 * a las direcciones IPv4 activas no-internas (no-loopback).
 * Guarda contra entradas undefined del Dict. Preserva el orden de
 * inserción de las interfaces. No deduplica (no procede en la práctica).
 *
 * @param interfaces  Mapa interfaz -> infos (p.ej. os.networkInterfaces()).
 * @returns           Lista de IPs IPv4 no-internas, p.ej. ['192.168.1.42'].
 */
export function listLanIpv4Addresses(
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>
): string[] {
  const addresses: string[] = [];
  for (const infos of Object.values(interfaces)) {
    if (infos === undefined) {
      continue;
    }
    for (const info of infos) {
      if (info.family === 'IPv4' && info.internal === false) {
        addresses.push(info.address);
      }
    }
  }
  return addresses;
}

/**
 * CA2 — Formatea las URLs de acceso HTTP. Siempre incluye
 * 'http://localhost:<port>' como PRIMER elemento, seguido de una URL
 * 'http://<ip>:<port>' por cada IP recibida, en el mismo orden.
 *
 * @param addresses  IPs IPv4 (típicamente salida de listLanIpv4Addresses).
 * @param port       Puerto de escucha (config.port).
 * @returns          ['http://localhost:3000', 'http://192.168.1.42:3000', ...]
 */
export function formatAccessUrls(addresses: string[], port: number): string[] {
  const urls = [`http://localhost:${port}`];
  for (const address of addresses) {
    urls.push(`http://${address}:${port}`);
  }
  return urls;
}

/**
 * Conveniencia usada por el entrypoint (main.ts). Combina las dos
 * anteriores: getAccessUrls(os.networkInterfaces(), config.port).
 *
 * @param interfaces  Mapa interfaz -> infos (p.ej. os.networkInterfaces()).
 * @param port        Puerto de escucha (config.port).
 * @returns           URLs de acceso, localhost primero seguido de las LAN.
 */
export function getAccessUrls(
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>,
  port: number
): string[] {
  return formatAccessUrls(listLanIpv4Addresses(interfaces), port);
}
