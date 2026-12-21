export type Spark = { level: number; seed: number; step: number };
export const levels = ['Coqueteo', 'Piel', 'Fuego'];
const cards = [
  [
    '¿Qué gesto mío te distrae aunque estemos rodeados de gente?',
    'Inventa una frase para conquistarme como si nos acabáramos de conocer.',
    'Si pudieras repetir uno de nuestros besos, ¿cuál elegirías?',
    'Elige una canción y dedícame el verso que más te recuerde a mí.',
    '¿Cuál fue el primer momento en que pensaste «quiero besarle»?',
    'Mírame diez segundos. Después dime qué se te pasó por la cabeza.',
    '¿Qué prenda mía te encanta y nunca me lo has dicho?',
    'Inventa una señal secreta para decir «vámonos juntos» sin hablar.',
  ],
  [
    '¿Dónde te gustaría recibir un beso inesperado esta noche?',
    'Elige una canción lenta e invítame a bailar muy cerca.',
    '¿Qué prefieres hoy, un masaje en la espalda o besos en el cuello?',
    'Susúrrame al oído tres palabras que te gustaría escuchar después.',
    '¿Qué caricia te gustaría que durara un poquito más?',
    'Guía mi mano hasta el lugar donde te apetece una caricia.',
    '¿Cómo sería un beso perfecto después de una semana sin vernos?',
    'Elige un lugar que no sean los labios y pregúntame si puedes besarme ahí.',
  ],
  [
    '¿Qué fantasía te da curiosidad contarme, aunque solo se quede en palabras?',
    'Acércate como si fueras a besarme. Espera a que yo te diga cuándo.',
    'Si tú llevaras la iniciativa esta noche, ¿cómo empezarías?',
    'Dime al oído algo atrevido que te gustaría que probáramos juntos.',
    '¿Qué te enciende más, una mirada larga o una frase en voz baja?',
    'Si a ambos nos apetece, elige tres besos y guía su ritmo.',
    '¿Qué detalle convertiría nuestra próxima noche en una cita inolvidable?',
    'Propón una regla divertida para los próximos cinco minutos. La otra persona puede cambiarla.',
  ],
];
export function validSpark(value: unknown): value is Spark {
  const s = value as Spark;
  return (
    !!s &&
    Number.isInteger(s.level) &&
    s.level >= 0 &&
    s.level < levels.length &&
    Number.isSafeInteger(s.seed) &&
    s.seed >= 0 &&
    s.seed < 1000000 &&
    Number.isSafeInteger(s.step) &&
    s.step >= 0 &&
    s.step < 1000000
  );
}
export function sharedCard(a: Spark, b: Spark) {
  const level = Math.min(a.level, b.level);
  const deck = cards[level];
  const turn = a.step + b.step;
  const text = deck[(a.seed + b.seed + turn) % deck.length];
  return { turn, level, text, kind: text.startsWith('¿') || text.endsWith('?') ? 'Pregunta' : 'Reto' };
}
