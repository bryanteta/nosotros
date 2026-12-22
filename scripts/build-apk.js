#!/usr/bin/env node
/**
 * Construye el APK en esta computadora (sin la fila de EAS).
 *
 *   npm run apk
 *
 * Requiere: Java 17 y el SDK de Android (scripts/setup-android.cmd) y la llave
 * de firma descargada de EAS en credentials.json (eas credentials → Download).
 * El APK queda en ./apk/.
 */
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const androidDir = path.join(root, 'android');
const isWin = process.platform === 'win32';

function fail(msg) {
  console.error(`\n✖ ${msg}\n`);
  process.exit(1);
}

function run(cmd, args, opts = {}) {
  execFileSync(cmd, args, { stdio: 'inherit', cwd: root, shell: isWin, ...opts });
}

// ─── Entorno ────────────────────────────────────────────────────────────────
const env = { ...process.env };
if (!env.JAVA_HOME && isWin) {
  const base = 'C:\\Program Files\\Microsoft';
  const jdk = fs.existsSync(base) && fs.readdirSync(base).find((d) => d.startsWith('jdk-17'));
  if (jdk) env.JAVA_HOME = path.join(base, jdk);
}
if (!env.JAVA_HOME) fail('No encontré Java 17. Ejecuta scripts\\setup-android.cmd primero.');

const sdk = env.ANDROID_HOME || path.join(env.LOCALAPPDATA || '', 'Android', 'Sdk');
if (!fs.existsSync(path.join(sdk, 'platform-tools'))) fail('No encontré el SDK de Android. Ejecuta scripts\\setup-android.cmd primero.');
env.ANDROID_HOME = sdk;
// En Windows la variable se llama "Path": hay que modificar esa misma clave
const pathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path') || 'PATH';
env[pathKey] = `${path.join(env.JAVA_HOME, 'bin')}${path.delimiter}${env[pathKey]}`;

// ─── Llave de firma (la misma de EAS, para instalar encima de la versión actual) ──
// --practica: compila sin la llave (solo para dejar todo descargado y en caché)
const practice = process.argv.includes('--practica');
const credsFile = path.join(root, 'credentials.json');
if (!practice && !fs.existsSync(credsFile)) {
  fail('Falta credentials.json. Ejecuta: eas.cmd credentials -p android → preview → credentials.json → Download credentials from EAS');
}
// La llave va por variables de entorno: así nunca aparece en la línea de
// comandos ni en los mensajes de error.
const gradleProps = {};
let keystoreRel = null;
if (!practice) {
  const ks = JSON.parse(fs.readFileSync(credsFile, 'utf8')).android?.keystore;
  if (!ks?.keystorePath) fail('credentials.json no tiene la llave de Android.');
  if (!fs.existsSync(path.resolve(root, ks.keystorePath))) fail(`No encuentro la llave en ${ks.keystorePath}`);
  keystoreRel = ks.keystorePath;
  gradleProps['android.injected.signing.store.password'] = ks.keystorePassword;
  gradleProps['android.injected.signing.key.alias'] = ks.keyAlias;
  gradleProps['android.injected.signing.key.password'] = ks.keyPassword;
}

// ─── Proyecto nativo: solo se regenera si cambió la configuración ───────────
const hash = crypto.createHash('sha1');
for (const f of ['app.json', 'google-services.json']) hash.update(fs.readFileSync(path.join(root, f)));
// De package.json solo importan las librerías, no los scripts
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
hash.update(JSON.stringify([pkg.dependencies, pkg.devDependencies]));
const assetsDir = path.join(root, 'assets');
for (const f of fs.readdirSync(assetsDir).sort()) hash.update(fs.readFileSync(path.join(assetsDir, f)));
const configHash = hash.digest('hex');
const hashFile = path.join(androidDir, '.nosotros-config-hash');

if (!fs.existsSync(hashFile) || fs.readFileSync(hashFile, 'utf8') !== configHash) {
  console.log('\n▶ Generando el proyecto Android (solo cuando cambia la configuración)…\n');
  run('npx', ['expo', 'prebuild', '--platform', 'android', '--clean', '--no-install'], { env });
  fs.writeFileSync(hashFile, configHash);
}
fs.writeFileSync(path.join(androidDir, 'local.properties'), `sdk.dir=${sdk.replace(/\\/g, '\\\\')}\n`);

// ─── Ruta corta ─────────────────────────────────────────────────────────────
// Windows no admite rutas de más de 260 caracteres y las librerías nativas
// generan rutas muy largas. Si la carpeta del proyecto ya es larga, la
// compilación se hace desde una letra de unidad temporal (subst).
let drive = null;
function releaseDrive() {
  if (drive) {
    try {
      execFileSync('subst', [drive, '/d'], { stdio: 'ignore' });
    } catch {
      /* ya no existe */
    }
    drive = null;
  }
}
if (isWin && root.length > 40) {
  for (const letter of 'NOPQRSTUVWXYZ') {
    const d = `${letter}:`;
    if (!fs.existsSync(`${d}\\`)) {
      // Se mapea la carpeta de arriba: Expo no busca package.json en la raíz de una unidad
      execFileSync('subst', [d, path.dirname(root)], { stdio: 'ignore' });
      drive = d;
      break;
    }
  }
  if (!drive) fail('No hay una letra de unidad libre para compilar con rutas cortas.');
  process.on('exit', releaseDrive);
  process.on('SIGINT', () => process.exit(130));
}
const buildRoot = drive ? path.join(`${drive}\\`, path.basename(root)) : root;
const buildAndroid = path.join(buildRoot, 'android');

for (const [k, v] of Object.entries(gradleProps)) env[`ORG_GRADLE_PROJECT_${k}`] = v;
if (keystoreRel) env['ORG_GRADLE_PROJECT_android.injected.signing.store.file'] = path.join(buildRoot, keystoreRel);

// ─── Compilar ───────────────────────────────────────────────────────────────
console.log(`\n▶ Compilando el APK${drive ? ` (desde ${drive})` : ''}…\n`);
try {
  execFileSync(
    path.join(buildAndroid, isWin ? 'gradlew.bat' : 'gradlew'),
    [
      // Fecha e id del paquete nuevos en cada APK. Si Gradle reutiliza los anteriores, la app
      // cree que una actualización OTA vieja es más reciente y la abre en lugar del APK.
      ':app:createReleaseUpdatesResources',
      '--rerun',
      'assembleRelease',
      // Solo procesadores de teléfonos reales: compila mucho más rápido
      '-PreactNativeArchitectures=arm64-v8a,armeabi-v7a',
    ],
    { stdio: 'inherit', cwd: buildAndroid, env, shell: isWin },
  );
} catch {
  releaseDrive();
  fail('La compilación falló. Revisa el error de Gradle arriba.');
}
releaseDrive();

const built = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
if (!fs.existsSync(built)) fail('Gradle terminó pero no encontré el APK.');
if (practice) {
  console.log('\n✔ Compilación de práctica lista. Ya puedes construir el APK firmado con: npm run apk\n');
  process.exit(0);
}
const outDir = path.join(root, 'apk');
fs.mkdirSync(outDir, { recursive: true });
const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
const out = path.join(outDir, `Nosotros-${stamp}.apk`);
fs.copyFileSync(built, out);
const mb = (fs.statSync(out).size / 1024 / 1024).toFixed(1);
console.log(`\n✔ APK listo (${mb} MB): ${out}\n`);
