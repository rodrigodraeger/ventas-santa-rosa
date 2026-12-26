// La página se publica cifrada: sin la contraseña no se puede leer.
// Para cambiar la contraseña: CLAVE='...' node datos/clave.js  (escribe clave.json) y después node datos/armar.js
const fs = require('fs');
const path = require('path');
const { generateKeyPairSync, publicEncrypt, pbkdf2Sync, randomBytes, createCipheriv, constants } = require('crypto');
const { gzipSync } = require('zlib');

const ARCHIVO = path.join(__dirname, 'clave.json');
const VUELTAS = 600000;

function cifrar(llave, datos) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', llave, iv);
  return { iv: iv.toString('base64'), datos: Buffer.concat([c.update(datos), c.final(), c.getAuthTag()]).toString('base64') };
}

// Cifra con la parte pública de clave.json: la rutina que actualiza el mapa arma la página sin conocer la contraseña
function cerrar(html) {
  const { publica, ...candado } = JSON.parse(fs.readFileSync(ARCHIVO, 'utf8'));
  const llave = randomBytes(32);
  const sobre = {
    ...candado,
    llave: publicEncrypt({ key: publica, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, llave).toString('base64'),
    pagina: cifrar(llave, gzipSync(html, { level: 9 })),
  };
  return fs.readFileSync(path.join(__dirname, 'entrada.html'), 'utf8').replace('/*SOBRE*/{}', () => JSON.stringify(sobre));
}

if (require.main === module) {
  if (!process.env.CLAVE) throw new Error("Falta la contraseña: CLAVE='...' node datos/clave.js");
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 3072,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'der' },
  });
  const sal = randomBytes(16);
  const privada = cifrar(pbkdf2Sync(process.env.CLAVE, sal, VUELTAS, 32, 'sha256'), privateKey);
  fs.writeFileSync(ARCHIVO, JSON.stringify({ publica: publicKey, sal: sal.toString('base64'), vueltas: VUELTAS, privada }, null, 2) + '\n');
}

module.exports = { cerrar };
