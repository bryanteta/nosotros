import { addMonthsClamped, daysBetween, nextAnniversary, relationshipBreakdown } from '../utils/date';

const d = (y: number, m: number, day: number, h = 12) => new Date(y, m - 1, day, h);

describe('relationshipBreakdown', () => {
  it('caso obligatorio: 31 ene 2025 → 1 mar 2025 = 29 días, sin negativos', () => {
    const b = relationshipBreakdown(d(2025, 1, 31), d(2025, 3, 1));
    expect(b.totalDays).toBe(29);
    expect(b).toEqual({ years: 0, months: 1, weeks: 0, days: 1, totalDays: 29, totalWeeks: 4, totalMonths: 1 });
  });

  it.each([
    ['febrero de 28 días', d(2025, 2, 1), d(2025, 3, 1), 28, 1, 0],
    ['febrero de 29 días (bisiesto)', d(2024, 2, 1), d(2024, 3, 1), 29, 1, 0],
    ['mes de 30 días', d(2025, 4, 1), d(2025, 5, 1), 30, 1, 0],
    ['mes de 31 días', d(2025, 1, 1), d(2025, 2, 1), 31, 1, 0],
    ['31 → 30 del mes siguiente (mes corto)', d(2025, 3, 31), d(2025, 4, 30), 30, 1, 0],
    ['un día antes de cumplir mes', d(2025, 3, 31), d(2025, 4, 29), 29, 0, 29],
  ])('%s', (_name, from, to, totalDays, months, restDays) => {
    const b = relationshipBreakdown(from, to);
    expect(b.totalDays).toBe(totalDays);
    expect(b.totalMonths).toBe(months);
    expect(b.weeks * 7 + b.days).toBe(restDays);
  });

  it('nunca da valores negativos en todo un año de fechas', () => {
    const start = d(2023, 1, 31);
    for (let i = 0; i < 800; i += 1) {
      const to = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i, 12);
      const b = relationshipBreakdown(start, to);
      for (const v of Object.values(b)) expect(v).toBeGreaterThanOrEqual(0);
      expect(b.weeks).toBeLessThan(5);
      expect(b.days).toBeLessThan(7);
      expect(b.months).toBeLessThan(12);
      expect(b.totalDays).toBe(i);
    }
  });

  it('años completos con aniversario 29 de febrero', () => {
    const b = relationshipBreakdown(d(2024, 2, 29), d(2025, 2, 28));
    expect(b.years).toBe(1);
    expect(b.months).toBe(0);
    expect(b.totalDays).toBe(365);
  });

  it('fecha futura → todo en cero', () => {
    expect(relationshipBreakdown(d(2030, 1, 1), d(2025, 1, 1))).toEqual({
      years: 0, months: 0, weeks: 0, days: 0, totalDays: 0, totalWeeks: 0, totalMonths: 0,
    });
  });

  it('la hora del día y el horario de verano no cambian el conteo', () => {
    // Medianoche contra casi medianoche, cruzando el cambio de horario de marzo
    expect(relationshipBreakdown(d(2025, 3, 1, 0), d(2025, 3, 31, 23)).totalDays).toBe(30);
    expect(daysBetween(d(2025, 3, 8, 23), d(2025, 3, 10, 0))).toBe(2);
    expect(daysBetween(d(2025, 10, 25, 23), d(2025, 11, 3, 1))).toBe(9);
  });
});

describe('addMonthsClamped', () => {
  it('ajusta al último día del mes', () => {
    expect(addMonthsClamped(d(2025, 1, 31), 1).getDate()).toBe(28);
    expect(addMonthsClamped(d(2024, 1, 31), 1).getDate()).toBe(29);
    expect(addMonthsClamped(d(2025, 1, 31), 2).getDate()).toBe(31);
    expect(addMonthsClamped(d(2025, 11, 30), 3).getMonth()).toBe(1);
  });
});

describe('nextAnniversary', () => {
  it('29 de febrero se celebra el 28 en años no bisiestos', () => {
    const n = nextAnniversary(d(2024, 2, 29), d(2025, 2, 1));
    expect(n.date.getMonth()).toBe(1);
    expect(n.date.getDate()).toBe(28);
    expect(n.years).toBe(1);
  });
  it('hoy es el aniversario → 0 días', () => {
    const n = nextAnniversary(d(2020, 6, 15), d(2025, 6, 15, 20));
    expect(n.daysLeft).toBe(0);
    expect(n.years).toBe(5);
  });
  it('ya pasó este año → el próximo', () => {
    const n = nextAnniversary(d(2020, 6, 15), d(2025, 6, 16));
    expect(n.date.getFullYear()).toBe(2026);
  });
});
