import type { GameRow } from "../engine";
import type { PayMethod } from "../engine/money";

export interface Profile { id: string; display_name: string; handicap: number | null; paynow: string | null; pay_method?: PayMethod | null; pay_detail?: string | null; home_currency?: string | null }

export interface Round {
  id: string; name: string; played_on: string; course_name: string;
  par: number[]; si: number[]; status: "live" | "finished";
  invite_code: string; created_by: string; created_at: string;
  tee_name?: string | null; course_rating?: number | null; slope?: number | null; start_hole?: number;
  currency?: string; // ISO code; rounds made before currencies were added are SGD
  my_net?: number | null; // in the rounds list: the signed-in player's result once the round is finished
}


export interface RoundPlayer {
  id: string; round_id: string; user_id: string | null; name: string;
  handicap: number; flight: number; paynow: string | null; pay_method?: PayMethod | null; pay_detail?: string | null;
  home_currency?: string | null; // from the linked account; guests have none
}

export type GameDb = GameRow & { round_id: string; created_by: string; created_at: string };

export interface Payment {
  id: string; round_id: string; from_player: string; to_player: string; amount: number;
  status: "pending" | "paid" | "confirmed"; paid_at: string | null; confirmed_at: string | null;
}
