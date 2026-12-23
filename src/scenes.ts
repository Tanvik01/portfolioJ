import type { ImageMetadata } from 'astro';
import home from './assets/vault/home.webp';
import goals from './assets/vault/goals.webp';
import landing from './assets/wanderly/landing.png';
import seoul from './assets/wanderly/seoul.png';

export interface Shot { src: ImageMetadata; alt: string; y?: number; bar?: string }

// The two screens used on the home page and at the top of each case study.
export const scenes: Record<string, Shot[]> = {
  vault: [{ src: home, alt: 'Vault home screen with total savings and three goals' }, { src: goals, alt: 'All goals, with a progress bar for each' }],
  wanderly: [{ src: landing, alt: 'Wanderly landing page: South Korea, beside a palace', bar: '#b1d2dc' }, { src: seoul, alt: 'Seoul page: one day in the city, starting at the palace', bar: '#b0d1da' }],
};
