import React, { useMemo } from 'react';
import { Text, View } from 'react-native';
import { getMood } from '../constants/moods';
import { useTheme } from '../context/ThemeContext';
import type { MoodHistoryEntry, MoodKey } from '../types';
import { startOfDay, tsToDate } from '../utils/date';
import { Card, Txt } from './ui';

const DAY_LETTERS = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];

/** Estado que más se repitió ese día (si empatan, el más reciente). */
function dominant(entries: MoodHistoryEntry[]): MoodKey | null {
  if (!entries.length) return null;
  const counts = new Map<MoodKey, number>();
  entries.forEach((e) => counts.set(e.mood, (counts.get(e.mood) ?? 0) + 1));
  let best: MoodKey | null = null;
  let bestCount = 0;
  // entries viene del más reciente al más viejo: en empate gana el primero visto
  entries.forEach((e) => {
    const c = counts.get(e.mood) ?? 0;
    if (c > bestCount) {
      best = e.mood;
      bestCount = c;
    }
  });
  return best;
}

/** Tira de 7 días con el ánimo de cada uno y un mini resumen. */
export function MoodWeek({
  history,
  myUid,
  partnerUid,
  partnerName,
  now,
}: {
  history: MoodHistoryEntry[];
  myUid?: string;
  partnerUid?: string | null;
  partnerName: string;
  now: Date;
}) {
  const { colors } = useTheme();

  const { days, rows, summary } = useMemo(() => {
    const today = startOfDay(now).getTime();
    const dayList = Array.from({ length: 7 }, (_, i) => new Date(today - (6 - i) * 86_400_000));
    const byUserDay = (uid: string | null | undefined) =>
      dayList.map((d) => {
        const start = d.getTime();
        const end = start + 86_400_000;
        return dominant(
          history.filter((e) => {
            const t = tsToDate(e.createdAt)?.getTime() ?? 0;
            return e.userId === uid && t >= start && t < end;
          }),
        );
      });
    const mine = byUserDay(myUid);
    const theirs = byUserDay(partnerUid);
    const describe = (list: (MoodKey | null)[]) => {
      const counts = new Map<MoodKey, number>();
      list.forEach((m) => m && counts.set(m, (counts.get(m) ?? 0) + 1));
      return [...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(([m, n]) => `${n} ${n === 1 ? 'día' : 'días'} ${getMood(m).emoji} ${getMood(m).label.toLowerCase()}`)
        .join(', ');
    };
    return {
      days: dayList,
      rows: [
        { label: 'Tú', moods: mine },
        { label: partnerName, moods: theirs },
      ],
      summary: [
        { who: 'Tú', text: describe(mine) },
        { who: partnerName, text: describe(theirs) },
      ],
    };
  }, [history, myUid, partnerUid, partnerName, now]);

  return (
    <Card>
      <View className="flex-row">
        <View style={{ width: 64 }} />
        {days.map((d, i) => (
          <View key={d.getTime()} className="flex-1 items-center">
            <Txt variant="caption" tone={i === 6 ? 'teal' : 'muted'} className="font-semibold">
              {i === 6 ? 'Hoy' : DAY_LETTERS[d.getDay()]}
            </Txt>
          </View>
        ))}
      </View>
      {rows.map((row) => (
        <View key={row.label} className="mt-2 flex-row items-center">
          <Txt className="font-semibold" numberOfLines={1} style={{ width: 64 }}>
            {row.label}
          </Txt>
          {row.moods.map((m, i) => (
            <View key={i} className="flex-1 items-center">
              <View
                className="h-9 w-9 items-center justify-center rounded-full"
                style={{ backgroundColor: m ? colors.tealSoft : 'transparent', borderWidth: m ? 0 : 1, borderColor: colors.line }}
              >
                <Text style={{ fontSize: 18 }}>{m ? getMood(m).emoji : ''}</Text>
              </View>
            </View>
          ))}
        </View>
      ))}
      <View className="mt-3 border-t border-line pt-3 dark:border-line-dark">
        {summary.map((s) => (
          <Txt key={s.who} variant="caption" tone="muted" className="mt-0.5">
            <Txt variant="caption" className="font-semibold">
              {s.who}:
            </Txt>{' '}
            {s.text || 'sin registros esta semana'}
          </Txt>
        ))}
      </View>
    </Card>
  );
}
