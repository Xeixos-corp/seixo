#!/usr/bin/env node
// Gives and takes away the Pioneiro badge (2.1.0), from Bruno's PC only.
//
//   node tools/pioneiros.mjs dar <ID> [<ID> ...]
//   node tools/pioneiros.mjs tirar <ID> [<ID> ...]
//   node tools/pioneiros.mjs ver <ID>
//   node tools/pioneiros.mjs lista
//   node tools/pioneiros.mjs nova-chave        (once, ever)
//
// Why a program on the PC and not a menu in the app: the app is the same for
// everyone, and a function only one person can use is the kind of hidden
// feature App Store guideline 2.3.1 frowns on. Here the app only reads a
// public list; deciding who is on it happens out here.
//
// The list never names anyone. It holds a hash of each id, so neither this
// program nor the server keeps a list of who the pioneers are: to take
// someone off, give their id again and its hash is removed. The private key
// is asked for each time and never written anywhere by this program (except
// by `nova-chave`, which writes it once for Bruno to move into his password
// manager). Uses Node's own crypto: nothing to install.
//
// See supabase/migrations/0053_pioneer_list.sql for what the server keeps,
// and app/src/pioneers/pioneers.ts for how the apps check it.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

const FUNCTION_URL = 'https://zopexbtdbqboijysmpuy.supabase.co/functions/v1/publish-pioneers';
// Must equal PIONEER_PUBLIC_KEY in app/src/pioneers/pioneers.ts and in
// supabase/functions/publish-pioneers/index.ts.
const PUBLIC_KEY = 'exj5cnFJwldF0t7+7WoayUIjInbKcpf4kF1mPft4tCY=';
const FORMAT = 'seixo-pioneiros-1';
const HASH_PREFIX = 'seixo-pioneiro:';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PKCS8_ED25519_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');

/** Same as the app: SHA-256 of a fixed prefix and the id, first 16 bytes, hex. */
function pioneerHash(id) {
  return crypto.createHash('sha256').update(HASH_PREFIX + id.toLowerCase(), 'utf8').digest('hex').slice(0, 32);
}

function rawPublicKey(publicKeyObject) {
  return Buffer.from(publicKeyObject.export({ format: 'jwk' }).x, 'base64url');
}

function verify(list, signature) {
  const key = crypto.createPublicKey({
    key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(PUBLIC_KEY, 'base64').toString('base64url') },
    format: 'jwk',
  });
  return crypto.verify(null, Buffer.from(list, 'utf8'), key, Buffer.from(signature, 'base64'));
}

function cleanIds(args) {
  const ids = args.map((a) => a.trim().toLowerCase()).filter(Boolean);
  if (ids.length === 0) fail('Falta o ID. Exemplo: node tools/pioneiros.mjs dar 90b34043-...');
  for (const id of ids) if (!UUID.test(id)) fail(`Isto não parece um ID do Seixo: ${id}`);
  return ids;
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

async function current() {
  const response = await fetch(FUNCTION_URL, { method: 'GET' });
  if (!response.ok) fail(`O servidor não respondeu como devia (${response.status}).`);
  const row = await response.json();
  if (!row) return { version: 0, pioneers: [] };
  // Built only on a list Bruno signed: if the server handed back anything
  // else, stop rather than sign it.
  if (!verify(row.list, row.signature)) fail('A lista no servidor não tem a tua assinatura. Parei sem mudar nada.');
  const parsed = JSON.parse(row.list);
  if (parsed.format !== FORMAT || parsed.version !== row.version) fail('A lista no servidor tem um formato inesperado.');
  return { version: parsed.version, pioneers: parsed.pioneers };
}

function askHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    let muted = false;
    rl._writeToOutput = (text) => {
      if (!muted) process.stdout.write(text);
    };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer.trim());
    });
    muted = true;
  });
}

async function privateKey() {
  const seed = Buffer.from(await askHidden('Cola a chave privada dos Pioneiros (não aparece no ecrã): '), 'base64');
  if (seed.length !== 32) fail('Essa chave não tem o tamanho certo.');
  const key = crypto.createPrivateKey({ key: Buffer.concat([PKCS8_ED25519_PREFIX, seed]), format: 'der', type: 'pkcs8' });
  if (rawPublicKey(crypto.createPublicKey(key)).toString('base64') !== PUBLIC_KEY) {
    fail('Essa não é a chave dos Pioneiros. Nada foi mudado.');
  }
  return key;
}

async function publish(version, pioneers) {
  const key = await privateKey();
  const list = JSON.stringify({ format: FORMAT, version, issuedAt: new Date().toISOString(), pioneers: [...pioneers].sort() });
  const signature = crypto.sign(null, Buffer.from(list, 'utf8'), key).toString('base64');
  const response = await fetch(FUNCTION_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ list, signature }),
  });
  if (!response.ok) fail(`O servidor recusou a lista (${response.status}): ${await response.text()}`);
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'nova-chave') {
    if (PUBLIC_KEY) fail('A chave dos Pioneiros já existe. Uma chave nova tiraria o distintivo a toda a gente.');
    const { publicKey, privateKey: key } = crypto.generateKeyPairSync('ed25519');
    const seed = key.export({ format: 'der', type: 'pkcs8' }).subarray(PKCS8_ED25519_PREFIX.length);
    const file = path.join(os.homedir(), 'Documents', `seixo-pioneiros-chave-${new Date().toISOString().slice(0, 10)}.txt`);
    if (fs.existsSync(file)) fail(`Já existe ${file}. Não o substituo.`);
    fs.writeFileSync(
      file,
      `Chave privada dos Pioneiros do Seixo (guarda no gestor de palavras-passe e apaga este ficheiro):\n${seed.toString('base64')}\n`,
      { flag: 'wx' },
    );
    console.log(`Chave privada escrita em ${file}`);
    console.log(`Chave pública: ${rawPublicKey(publicKey).toString('base64')}`);
    return;
  }
  const { version, pioneers } = await current();
  if (command === 'lista') {
    console.log(`Lista versão ${version}: ${pioneers.length} pioneiro(s).`);
  } else if (command === 'ver') {
    const [id] = cleanIds(args);
    console.log(pioneers.includes(pioneerHash(id)) ? 'É Pioneiro.' : 'Não é Pioneiro.');
  } else if (command === 'dar' || command === 'tirar') {
    const ids = cleanIds(args);
    const set = new Set(pioneers);
    const changed = ids.filter((id) => (command === 'dar' ? !set.has(pioneerHash(id)) : set.has(pioneerHash(id))));
    if (changed.length === 0) {
      console.log(command === 'dar' ? 'Já era Pioneiro. Nada a mudar.' : 'Não era Pioneiro. Nada a mudar.');
      return;
    }
    for (const id of changed) command === 'dar' ? set.add(pioneerHash(id)) : set.delete(pioneerHash(id));
    await publish(version + 1, set);
    console.log(
      `${command === 'dar' ? 'Distintivo dado' : 'Distintivo retirado'} (${changed.length}). ` +
        `Lista versão ${version + 1}: ${set.size} pioneiro(s). As apps veem a mudança na próxima vez que a forem buscar.`,
    );
  } else {
    console.log('Uso: node tools/pioneiros.mjs dar|tirar|ver <ID>  ·  lista');
  }
}

main().catch((error) => fail(`Erro: ${error.message}`));
