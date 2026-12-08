import {
  Bike,
  Bus,
  Car,
  Footprints,
  Plane,
  ShoppingBag,
  Sparkles,
  TrainFront,
  UtensilsCrossed,
  BedDouble,
  Ticket,
  CircleDot,
  type LucideIcon,
} from 'lucide-react';
import type { Category, TravelMode } from '@/domain';

export const MODE_META: Record<TravelMode, { label: string; icon: LucideIcon; color: string; dashed?: boolean }> = {
  train: { label: 'Train', icon: TrainFront, color: 'var(--mode-train)' },
  car: { label: 'Car / cab', icon: Car, color: 'var(--mode-car)' },
  bus: { label: 'Bus', icon: Bus, color: 'var(--mode-bus)' },
  flight: { label: 'Flight', icon: Plane, color: 'var(--mode-flight)', dashed: true },
  bike: { label: 'Bike / two-wheeler', icon: Bike, color: 'var(--mode-bike)' },
  walk: { label: 'Walk', icon: Footprints, color: 'var(--mode-walk)', dashed: true },
};

export const CATEGORY_META: Record<Category, { label: string; icon: LucideIcon; color: string }> = {
  stay: { label: 'Stay', icon: BedDouble, color: '#4c55d4' },
  food: { label: 'Food', icon: UtensilsCrossed, color: '#e08a00' },
  transport: { label: 'Transport', icon: Car, color: '#0f8f82' },
  activities: { label: 'Activities', icon: Ticket, color: '#c2364f' },
  shopping: { label: 'Shopping', icon: ShoppingBag, color: '#9150d8' },
  other: { label: 'Other', icon: CircleDot, color: '#6b7090' },
};

export const AiIcon = Sparkles;
