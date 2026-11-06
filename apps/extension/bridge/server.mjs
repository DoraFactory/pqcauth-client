import http from 'node:http';
import { CONFIG } from '../src/config.js';
export function handler(req, res) {
  if (req.headers.host !== '127.0.0.1:8790' || req.method !== 'GET' || req.url !== '/pqc-keplr-bridge') {
    res.writeHead(404); res.end('Not found'); return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'X-PQC-Bridge': '1', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; script-src 'self' chrome-extension:; style-src 'none'; connect-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'" });
  res.end('<!doctype html><meta charset="utf-8"><title>PQC Auth · Keplr Bridge</title><h1>Keplr bridge ready</h1><p>Return to the Dora PQC Auth Lab extension. This page connects to Keplr only; it does not receive PQC private keys or backup passwords, or broadcast transactions.</p><p>This experiment uses this local tab to connect the two extensions; it does not depend on the original web signer.</p>');
}
if (process.argv[1]?.endsWith('/server.mjs')) http.createServer(handler).listen(8790, '127.0.0.1', () => console.log(`Independent Keplr bridge: ${CONFIG.bridge}`));
