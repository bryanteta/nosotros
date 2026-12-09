/**
 * Pega aquí las credenciales de tu proyecto de Firebase
 * (Consola de Firebase → Configuración del proyecto → Tus apps → App web).
 */
export const firebaseConfig = {
  apiKey: 'AIzaSyBKPMxrBSPpnSK91ne4QG8Z6Cs5CBI7fAQ',
  authDomain: 'nosotros-219bd.firebaseapp.com',
  projectId: 'nosotros-219bd',
  storageBucket: 'nosotros-219bd.firebasestorage.app',
  messagingSenderId: '148814324379',
  appId: '1:148814324379:web:09c67e76bd70f7eb56dc3e',
};

/**
 * IDs de cliente OAuth de Google (Google Cloud Console → APIs y servicios → Credenciales).
 * - webClientId: el "Web client" que Firebase crea automáticamente al activar Google Sign-In.
 * - iosClientId / androidClientId: clientes OAuth creados con el bundle id / package
 *   y huella SHA-1 de tu build (ver README).
 */
export const googleAuthConfig = {
  webClientId: '148814324379-137uj5llpi54gdgvtbsio2k7tk01sbjc.apps.googleusercontent.com',
  iosClientId: 'PEGA_AQUI_IOS.apps.googleusercontent.com',
  androidClientId: '148814324379-aooleqk8vdssu0gupv66plg1tclp8mho.apps.googleusercontent.com',
};
