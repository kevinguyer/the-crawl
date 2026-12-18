import type { BoxSource } from '../core/types';

/**
 * Where boxes come from (docs/PRD.md section 5.9). Crawler, Fan and Sponsor
 * boxes are handed out; Boss, Estate and Apology boxes arrive with the systems
 * that award them (M6).
 */
export const BOX_SOURCES: Record<BoxSource, { name: string; earnedBy: string }> = {
  crawler: { name: 'Crawler Box', earnedBy: 'Achievements' },
  boss: { name: 'Boss Box', earnedBy: 'District and floor bosses' },
  fan: { name: 'Fan Box', earnedBy: 'Follower milestones and fan requests' },
  sponsor: { name: 'Sponsor Box', earnedBy: 'Giving a sponsor what it wants' },
  estate: { name: 'Estate Box', earnedBy: 'The previous run' },
  apology: { name: 'Apology Box', earnedBy: 'Technical difficulties' },
};
