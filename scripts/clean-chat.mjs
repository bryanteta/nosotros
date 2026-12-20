// Ejecutar solo en el servidor. Nunca incluir esta clave en Expo.
import { createClient } from '@supabase/supabase-js';

const client = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const { data, error } = await client.rpc('chat_unused_files');
if (error) throw error;
if (data.length) {
  const result = await client.storage.from('chat-private').remove(data.map(row => row.path));
  if (result.error) throw result.error;
}
console.log('Objetos procesados', data.length);
