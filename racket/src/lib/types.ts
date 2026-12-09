import type { Rules, Side, Outcome } from "../engine/rally";

export interface Profile { id: string; display_name: string; handicap: number | null; paynow: string | null }

export interface Session {
  id: string; sport: "pickleball" | "padel"; name: string; played_on: string; status: "live" | "finished";
  invite_code: string; created_by: string; created_at: string; rules: Rules; stake: number; courts: number;
}
export interface SPlayer { id: string; session_id: string; user_id: string | null; name: string; paynow: string | null }
export interface Match {
  id: string; session_id: string; round_no: number; court: number; team_a: string[]; team_b: string[]; rules: Rules;
  first_server: Side; log: Side[]; result: Outcome | null; status: "scheduled" | "live" | "done"; stake: number; created_by: string;
}
export interface Payment {
  id: string; session_id: string; from_player: string; to_player: string; amount: number;
  status: "pending" | "paid" | "confirmed";
}
