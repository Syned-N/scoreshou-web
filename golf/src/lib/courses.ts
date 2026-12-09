import type { TeeInfo } from "../engine/scorecard";

export interface CoursePreset { name: string; par: number[]; si: number[]; tees?: TeeInfo[]; note?: string }

// Men's cards. Check par and SI against the card in the cart; they can be edited per round.
export const PRESETS: CoursePreset[] = [
  {
    name: "Warren Golf & Country Club",
    par: [4, 5, 4, 3, 4, 4, 3, 5, 4, 4, 3, 4, 5, 3, 5, 3, 4, 4],
    si: [5, 7, 1, 11, 15, 17, 9, 13, 3, 16, 14, 8, 2, 12, 6, 18, 10, 4],
    tees: [
      { name: "Gold", rating: 76.2, slope: 131, length: null },
      { name: "Blue", rating: 74.9, slope: 129, length: null },
      { name: "White", rating: 72.6, slope: 125, length: null },
    ],
    note: "Singapore · par 71 · check SI against the club card",
  },
  {
    name: "Vinpearl Golf Nha Trang",
    par: [4, 4, 3, 4, 5, 5, 4, 3, 4, 3, 5, 4, 3, 4, 4, 3, 5, 4],
    si: [11, 17, 15, 1, 7, 3, 5, 9, 13, 18, 10, 14, 16, 6, 2, 12, 8, 4],
    note: "From published scorecards",
  },
];

export const BLANK: CoursePreset = {
  name: "",
  par: Array(18).fill(4),
  si: [1, 3, 5, 7, 9, 11, 13, 15, 17, 2, 4, 6, 8, 10, 12, 14, 16, 18],
};

export function siValid(si: number[]): boolean {
  return si.length === 18 && [...si].sort((a, b) => a - b).every((v, i) => v === i + 1);
}
