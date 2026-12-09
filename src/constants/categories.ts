import type { ComponentProps } from 'react';
import type { Ionicons } from '@expo/vector-icons';
import type { EventCategory } from '../types';

export type IoniconName = ComponentProps<typeof Ionicons>['name'];

export interface CategoryDef {
  key: EventCategory;
  label: string;
  shortLabel: string;
  icon: IoniconName;
  color: string;
  placeholder: string;
}

export const CATEGORIES: Record<EventCategory, CategoryDef> = {
  date: {
    key: 'date',
    label: 'Citas',
    shortLabel: 'Cita',
    icon: 'wine',
    color: '#E26D74',
    placeholder: 'Cena en nuestro lugar favorito',
  },
  intimacy: {
    key: 'intimacy',
    label: 'Intimidad',
    shortLabel: 'Intimidad',
    icon: 'heart',
    color: '#B4649A',
    placeholder: 'Noche especial',
  },
  period: {
    key: 'period',
    label: 'Ciclo',
    shortLabel: 'Periodo',
    icon: 'water',
    color: '#C94A4A',
    placeholder: 'Inicio de periodo',
  },
  habit: {
    key: 'habit',
    label: 'Hábitos y salud',
    shortLabel: 'Salud',
    icon: 'leaf',
    color: '#3F9A8C',
    placeholder: 'Ida al baño, 2 L de agua, dolor de cabeza…',
  },
  other: {
    key: 'other',
    label: 'Otros',
    shortLabel: 'Otro',
    icon: 'ellipsis-horizontal-circle',
    color: '#7C879B',
    placeholder: 'Recordatorio',
  },
};

export const CATEGORY_ORDER: EventCategory[] = ['date', 'intimacy', 'period', 'habit', 'other'];
