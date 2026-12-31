// Vite's settings: in dev, the laptop's address on the local network, so a phone can open what a QR code points at

import { networkInterfaces } from 'node:os';
import { defineConfig } from 'vite';

/** the first IPv4 address on the local network, or none */
const lan = (): string =>
    Object.values(networkInterfaces())
        .flat()
        .find((a) => a && a.family === 'IPv4' && !a.internal)?.address ?? '';

export default defineConfig(({ command }) => ({
    define: { __LAN__: JSON.stringify(command === 'serve' ? lan() : '') },
}));
