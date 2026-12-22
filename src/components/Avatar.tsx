import React from 'react';
import Svg, { Circle, ClipPath, Defs, Ellipse, G, Path, RadialGradient, Rect, Stop, Text as SvgText } from 'react-native-svg';
import { type AvatarDef, getAvatar } from '../constants/avatars';
import { useTheme } from '../context/ThemeContext';
import type { MoodKey } from '../types';

const INK = '#3A2A25';
const BLUSH = '#F29CA3';
const TEAR = '#8EC5EA';
const HEART = '#E2556A';

function heartPath(cx: number, cy: number, s: number): string {
  return (
    `M ${cx} ${cy + s * 0.9} ` +
    `C ${cx - s * 1.6} ${cy - s * 0.2}, ${cx - s * 0.6} ${cy - s * 1.3}, ${cx} ${cy - s * 0.4} ` +
    `C ${cx + s * 0.6} ${cy - s * 1.3}, ${cx + s * 1.6} ${cy - s * 0.2}, ${cx} ${cy + s * 0.9} Z`
  );
}

function starPath(cx: number, cy: number, r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i += 1) {
    const radius = i % 2 === 0 ? r : r * 0.45;
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    pts.push(`${(cx + radius * Math.cos(angle)).toFixed(1)} ${(cy + radius * Math.sin(angle)).toFixed(1)}`);
  }
  return `M ${pts.join(' L ')} Z`;
}

const CURLS_BACK: [number, number, number][] = [
  [56, 78, 18], [66, 56, 20], [86, 42, 21], [114, 42, 21], [134, 56, 20], [144, 78, 18], [52, 102, 14], [148, 102, 14],
];
const CURLS_FRONT: [number, number, number][] = [
  [70, 62, 14], [88, 54, 15], [108, 53, 15], [126, 61, 14],
];

function HairBack({ a }: { a: AvatarDef }) {
  switch (a.hairStyle) {
    case 'long':
      return <Path d="M50 92 C48 40 152 40 150 92 L158 172 C138 182 62 182 42 172 Z" fill={a.hair} />;
    case 'bob':
      return <Path d="M50 92 C48 42 152 42 150 92 L152 136 C134 144 66 144 48 136 Z" fill={a.hair} />;
    case 'bun':
      return <Circle cx={100} cy={38} r={20} fill={a.hair} />;
    case 'curly':
      return (
        <G fill={a.hair}>
          {CURLS_BACK.map(([x, y, r]) => (
            <Circle key={`${x}-${y}`} cx={x} cy={y} r={r} />
          ))}
        </G>
      );
    default:
      return null;
  }
}

function HairFront({ a }: { a: AvatarDef }) {
  switch (a.hairStyle) {
    case 'long':
    case 'bob':
      return (
        <Path d="M54 90 C54 52 86 40 110 45 C134 50 148 66 147 90 C132 80 114 68 102 58 C92 74 74 84 54 90 Z" fill={a.hair} />
      );
    case 'short':
      return (
        <Path d="M53 92 C48 50 90 36 112 42 C138 48 152 66 147 92 C140 76 126 66 104 66 C84 66 62 74 53 92 Z" fill={a.hair} />
      );
    case 'bun':
      return (
        <Path d="M54 88 C54 54 84 44 100 44 C116 44 146 54 146 88 C132 72 116 64 100 64 C84 64 68 72 54 88 Z" fill={a.hair} />
      );
    case 'curly':
      return (
        <G fill={a.hair}>
          {CURLS_FRONT.map(([x, y, r]) => (
            <Circle key={`${x}-${y}`} cx={x} cy={y} r={r} />
          ))}
        </G>
      );
    case 'buzz':
      return <Path d="M55 82 C58 48 142 48 145 82 C130 68 70 68 55 82 Z" fill={a.hair} />;
    default:
      return null;
  }
}

const line = { stroke: INK, strokeWidth: 4, strokeLinecap: 'round' as const, fill: 'none' };

function Blush({ strong = false }: { strong?: boolean }) {
  return (
    <G fill={BLUSH} opacity={strong ? 0.8 : 0.55}>
      <Ellipse cx={72} cy={113} rx={strong ? 10 : 8} ry={strong ? 6 : 5} />
      <Ellipse cx={128} cy={113} rx={strong ? 10 : 8} ry={strong ? 6 : 5} />
    </G>
  );
}

function Face({ mood }: { mood: MoodKey }) {
  switch (mood) {
    case 'happy':
      return (
        <G>
          <Blush />
          <Path d="M74 100 Q82 91 90 100" {...line} />
          <Path d="M110 100 Q118 91 126 100" {...line} />
          <Path d="M86 114 Q100 128 114 114" {...line} />
        </G>
      );
    case 'tired':
      return (
        <G>
          <Path d="M74 100 Q82 105 90 100" {...line} />
          <Path d="M110 100 Q118 105 126 100" {...line} />
          <Path d="M93 121 L107 121" {...line} />
          <SvgText x={146} y={64} fontSize={22} fontWeight="700" fill="#7AA9C9">
            z
          </SvgText>
          <SvgText x={160} y={46} fontSize={16} fontWeight="700" fill="#7AA9C9">
            z
          </SvgText>
        </G>
      );
    case 'in_love':
      return (
        <G>
          <Blush strong />
          <Path d={heartPath(82, 99, 8)} fill={HEART} />
          <Path d={heartPath(118, 99, 8)} fill={HEART} />
          <Path d="M86 113 Q100 131 114 113 Z" fill={INK} />
          <Path d={heartPath(160, 52, 7)} fill="#E26D74" />
          <Path d={heartPath(42, 62, 5)} fill="#E26D74" opacity={0.7} />
        </G>
      );
    case 'sad':
      return (
        <G>
          <Path d="M72 92 L88 87" {...line} strokeWidth={3} />
          <Path d="M128 92 L112 87" {...line} strokeWidth={3} />
          <Circle cx={82} cy={101} r={4.5} fill={INK} />
          <Circle cx={118} cy={101} r={4.5} fill={INK} />
          <Path d="M88 125 Q100 114 112 125" {...line} />
          <Path d="M80 108 Q75 117 80 121 Q85 117 80 108 Z" fill={TEAR} />
        </G>
      );
    case 'hungry':
      return (
        <G>
          <Blush />
          <Circle cx={82} cy={99} r={5.5} fill={INK} />
          <Circle cx={84} cy={97} r={1.8} fill="#FFFFFF" />
          <Circle cx={118} cy={99} r={5.5} fill={INK} />
          <Circle cx={120} cy={97} r={1.8} fill="#FFFFFF" />
          <Ellipse cx={100} cy={121} rx={10} ry={9} fill={INK} />
          <Ellipse cx={100} cy={126} rx={6} ry={3.5} fill="#E8737A" />
          <Path d="M112 124 Q115 132 112 137 Q109 132 112 124 Z" fill={TEAR} />
        </G>
      );
    case 'stressed':
      return (
        <G>
          <Path d="M72 87 L88 91" {...line} strokeWidth={3} />
          <Path d="M128 87 L112 91" {...line} strokeWidth={3} />
          <Circle cx={82} cy={101} r={7} fill="#FFFFFF" stroke={INK} strokeWidth={2.5} />
          <Circle cx={82} cy={101} r={3} fill={INK} />
          <Circle cx={118} cy={101} r={7} fill="#FFFFFF" stroke={INK} strokeWidth={2.5} />
          <Circle cx={118} cy={101} r={3} fill={INK} />
          <Path d="M86 121 Q91 116 96 121 Q101 126 106 121 Q111 116 116 121" {...line} strokeWidth={3.5} />
          <Path d="M146 70 Q140 82 146 87 Q152 82 146 70 Z" fill={TEAR} />
        </G>
      );
    case 'excited':
      return (
        <G>
          <Blush strong />
          <Path d={starPath(82, 99, 10)} fill="#F5B83D" stroke={INK} strokeWidth={2} strokeLinejoin="round" />
          <Path d={starPath(118, 99, 10)} fill="#F5B83D" stroke={INK} strokeWidth={2} strokeLinejoin="round" />
          <Path d="M84 114 Q100 136 116 114 Z" fill={INK} />
          <Path d="M90 124 Q100 130 110 124 Q100 134 90 124 Z" fill="#E8737A" />
          <Path d={starPath(158, 56, 7)} fill="#F5B83D" />
          <Path d={starPath(40, 70, 5)} fill="#F5B83D" opacity={0.8} />
        </G>
      );
    case 'calm':
      return (
        <G>
          <Blush />
          <Path d="M74 99 Q82 106 90 99" {...line} />
          <Path d="M110 99 Q118 106 126 99" {...line} />
          <Path d="M90 117 Q100 124 110 117" {...line} strokeWidth={3.5} />
          <Path d="M150 58 C162 50 172 56 170 68 C160 70 152 66 150 58 Z" fill="#8CC5A0" />
          <Path d="M152 60 L166 64" stroke="#5E9C72" strokeWidth={1.5} strokeLinecap="round" />
        </G>
      );
    case 'missing':
      return (
        <G>
          <Blush strong />
          <Path d="M73 86 Q80 82 88 86" {...line} strokeWidth={3} />
          <Path d="M127 86 Q120 82 112 86" {...line} strokeWidth={3} />
          <Circle cx={82} cy={100} r={8} fill={INK} />
          <Circle cx={85} cy={97} r={3} fill="#FFFFFF" />
          <Circle cx={79} cy={103} r={1.5} fill="#FFFFFF" />
          <Circle cx={118} cy={100} r={8} fill={INK} />
          <Circle cx={121} cy={97} r={3} fill="#FFFFFF" />
          <Circle cx={115} cy={103} r={1.5} fill="#FFFFFF" />
          <Path d="M92 124 Q96 120 100 124 Q104 120 108 124" {...line} strokeWidth={3} />
          <Path d={heartPath(160, 56, 6)} fill="#E26D74" opacity={0.85} />
        </G>
      );
    case 'bored':
      return (
        <G>
          <Path d="M72 96 L92 96" {...line} strokeWidth={3.5} />
          <Path d="M108 96 L128 96" {...line} strokeWidth={3.5} />
          <Path d="M74 97 Q82 106 90 97 Z" fill="#FFFFFF" stroke={INK} strokeWidth={2.5} />
          <Circle cx={82} cy={99} r={2.8} fill={INK} />
          <Path d="M110 97 Q118 106 126 97 Z" fill="#FFFFFF" stroke={INK} strokeWidth={2.5} />
          <Circle cx={118} cy={99} r={2.8} fill={INK} />
          <Path d="M90 122 L112 119" {...line} strokeWidth={3.5} />
        </G>
      );
    case 'angry':
      return (
        <G>
          <G fill="#F07B7B" opacity={0.45}>
            <Ellipse cx={72} cy={113} rx={10} ry={6} />
            <Ellipse cx={128} cy={113} rx={10} ry={6} />
          </G>
          <Path d="M70 86 L90 94" {...line} strokeWidth={4.5} />
          <Path d="M130 86 L110 94" {...line} strokeWidth={4.5} />
          <Circle cx={82} cy={102} r={4.5} fill={INK} />
          <Circle cx={118} cy={102} r={4.5} fill={INK} />
          <Path d="M86 126 Q100 114 114 126" {...line} />
          <G stroke="#E2556A" strokeWidth={4} strokeLinecap="round" fill="none">
            <Path d="M150 50 Q156 58 150 64" />
            <Path d="M170 50 Q164 58 170 64" />
            <Path d="M152 46 Q160 52 168 46" />
            <Path d="M152 68 Q160 62 168 68" />
          </G>
        </G>
      );
    case 'sick':
      return (
        <G>
          <G fill="#F07B7B" opacity={0.6}>
            <Ellipse cx={72} cy={113} rx={9} ry={6} />
            <Ellipse cx={128} cy={113} rx={9} ry={6} />
          </G>
          <Path d="M73 97 L91 97" {...line} strokeWidth={3} />
          <Path d="M75 98 Q82 104 89 98" {...line} strokeWidth={3} />
          <Path d="M109 97 L127 97" {...line} strokeWidth={3} />
          <Path d="M111 98 Q118 104 125 98" {...line} strokeWidth={3} />
          <Ellipse cx={98} cy={121} rx={7} ry={5} fill={INK} />
          <Path d="M100 121 L140 132" stroke="#D9E1EA" strokeWidth={6} strokeLinecap="round" />
          <Path d="M100 121 L112 124" stroke="#E2556A" strokeWidth={6} strokeLinecap="round" />
          <Path d="M144 66 Q138 78 144 83 Q150 78 144 66 Z" fill={TEAR} />
        </G>
      );
    default:
      return null;
  }
}

/** Personaje ilustrado cuya expresión cambia según el estado de ánimo. */
export function AvatarFace({
  avatarId,
  mood = 'happy',
  size = 120,
  light = false,
}: {
  avatarId?: string | null;
  mood?: MoodKey;
  size?: number;
  /** Fondo claro siempre (stickers) */
  light?: boolean;
}) {
  const { isDark } = useTheme();
  const a = getAvatar(avatarId);
  const night = isDark && !light;
  return (
    <Svg width={size} height={size} viewBox="0 0 200 200">
      <Defs>
        <ClipPath id="avatarClip">
          <Circle cx={100} cy={100} r={100} />
        </ClipPath>
        <RadialGradient id="avatarNight" cx="50%" cy="42%" r="60%">
          <Stop offset="0" stopColor={a.bgDark[0]} />
          <Stop offset="1" stopColor={a.bgDark[1]} />
        </RadialGradient>
      </Defs>
      <G clipPath="url(#avatarClip)">
        <Rect width={200} height={200} fill={night ? 'url(#avatarNight)' : a.bg} />
        <HairBack a={a} />
        <Path d="M36 212 C36 166 66 150 100 150 C134 150 164 166 164 212 Z" fill={a.shirt} />
        <Rect x={87} y={128} width={26} height={28} rx={10} fill={a.skin} />
        <Ellipse cx={55} cy={100} rx={7} ry={9} fill={a.skin} />
        <Ellipse cx={145} cy={100} rx={7} ry={9} fill={a.skin} />
        <Ellipse cx={100} cy={94} rx={46} ry={48} fill={a.skin} />
        <HairFront a={a} />
        <Face mood={mood} />
      </G>
    </Svg>
  );
}
