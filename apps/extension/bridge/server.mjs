import http from 'node:http';
import { CONFIG } from '../src/config.js';
export function handler(req, res) {
  if (req.headers.host !== '127.0.0.1:8790' || req.method !== 'GET' || req.url !== '/pqc-keplr-bridge') {
    res.writeHead(404); res.end('Not found'); return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'X-PQC-Bridge': '1', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; script-src 'self' chrome-extension:; style-src 'none'; connect-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'" });
  res.end('<!doctype html><meta charset="utf-8"><title>PQC Auth · Keplr 连接桥</title><h1>Keplr 连接桥已就绪</h1><p>请回到 Dora PQC Auth Lab 插件操作。此页只连接 Keplr，不接收 PQC 私钥或备份密码，不广播交易。</p><p>本实验使用此本地标签页连接两个插件；没有依赖原来的网页签名器。</p>');
}
if (process.argv[1]?.endsWith('/server.mjs')) http.createServer(handler).listen(8790, '127.0.0.1', () => console.log(`Independent Keplr bridge: ${CONFIG.bridge}`));
